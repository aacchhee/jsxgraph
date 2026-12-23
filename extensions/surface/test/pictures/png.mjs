import zlib from 'node:zlib';
export function PNG(buf) {
    let i = 8,
        W,
        H,
        ct;
    const parts = [];
    while (i < buf.length) {
        const len = buf.readUInt32BE(i),
            t = buf.toString('latin1', i + 4, i + 8),
            b = buf.subarray(i + 8, i + 8 + len);
        if (t === 'IHDR') {
            W = b.readUInt32BE(0);
            H = b.readUInt32BE(4);
            ct = b[9];
        } else if (t === 'IDAT') parts.push(b);
        i += len + 12;
    }
    const bpp = ct === 6 ? 4 : 3,
        src = zlib.inflateSync(Buffer.concat(parts)),
        st = W * bpp,
        px = new Uint8Array(st * H),
        out = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) {
        const f = src[y * (st + 1)];
        for (let x = 0; x < st; x++) {
            const v = src[y * (st + 1) + 1 + x],
                a = x >= bpp ? px[y * st + x - bpp] : 0,
                b = y ? px[(y - 1) * st + x] : 0,
                c = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0;
            let p = 0;
            if (f === 1) p = a;
            else if (f === 2) p = b;
            else if (f === 3) p = (a + b) >> 1;
            else if (f === 4) {
                const e = a + b - c,
                    da = Math.abs(e - a),
                    db = Math.abs(e - b),
                    dc = Math.abs(e - c);
                p = da <= db && da <= dc ? a : db <= dc ? b : c;
            }
            px[y * st + x] = v + p;
        }
        for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) out[(y * W + x) * 3 + k] = px[y * st + x * bpp + k];
    }
    return out;
}

// WebGL rows start at the bottom. Composite premultiplied channels onto white.
export function picture({ w, h }, pixels) {
    function chunk(type, data) {
        const b = Buffer.alloc(data.length + 12);
        b.writeUInt32BE(data.length);
        b.write(type, 4);
        data.copy(b, 8);
        b.writeUInt32BE(zlib.crc32(b.subarray(4, b.length - 4)), b.length - 4);
        return b;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(w);
    header.writeUInt32BE(h, 4);
    header[8] = 8;
    header[9] = 2;
    const stride = 3 * w + 1,
        rows = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const at = 4 * ((h - 1 - y) * w + x);
            for (let c = 0; c < 3; c++)
                rows[y * stride + 1 + 3 * x + c] = Math.min(255, Math.round(pixels[at + c] + 255 - pixels[at + 3]));
        }
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(rows)),
        chunk('IEND', Buffer.alloc(0))
    ]);
}
