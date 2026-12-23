// CPU reference: every layer under the pixel centre, sorted by depth, mixed front to back (premultiplied).
const f32 = (s) => {
    const b = Buffer.from(s, 'base64');
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const u32 = (s) => {
    const b = Buffer.from(s, 'base64');
    return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const LIGHT = (() => {
    const l = [-0.5, -0.32, 1],
        n = Math.hypot(...l);
    return l.map((x) => x / n);
})();
const cl = (x) => Math.max(0, Math.min(1, x)),
    mix = (a, b, t) => a + (b - a) * t;
export function layers(g0, kk = 1, mask = null) {
    const g = { ...g0, w: g0.w * kk, h: g0.h * kk };
    const { w, h, matrix: m } = g,
        N = w * h,
        lists = new Array(N).fill(null);
    g.d.forEach((d, di) => {
        const P = f32(d.pos),
            U = f32(d.par),
            I = u32(d.idx),
            C = d.colors && f32(d.colors),
            n = P.length / 3,
            X = new Float64Array(n),
            Y = new Float64Array(n),
            Z = new Float64Array(n),
            Q = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            const x = P[3 * i],
                y = P[3 * i + 1],
                z = P[3 * i + 2],
                q = m[3] * x + m[7] * y + m[11] * z + m[15];
            Q[i] = 1 / q;
            X[i] = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / q + 1) * w) / 2;
            Y[i] = (((m[1] * x + m[5] * y + m[9] * z + m[13]) / q + 1) * h) / 2;
            Z[i] = ((m[2] * x + m[6] * y + m[10] * z + m[14]) / q + 1) / 2;
        }
        const max = C ? C.reduce((a, b) => Math.max(a, b), 0) : 0,
            k = max > 1 ? 1 / 255 : 1;
        for (let t = 0; t < I.length; t += 3) {
            const a = I[t],
                b = I[t + 1],
                c = I[t + 2],
                ar = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
            if (!ar) continue;
            const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)),
                x1 = Math.min(w - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5)),
                y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)),
                y1 = Math.min(h - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5));
            if (x1 < x0 || y1 < y0) continue;
            const bary = (px, py) => {
                const B = ((px - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (py - Y[a])) / ar,
                    Cc = ((X[b] - X[a]) * (py - Y[a]) - (px - X[a]) * (Y[b] - Y[a])) / ar;
                return [1 - B - Cc, B, Cc];
            };
            const at = (f, B) => {
                const s = B[0] * Q[a] + B[1] * Q[b] + B[2] * Q[c];
                return (B[0] * Q[a] * f(a) + B[1] * Q[b] * f(b) + B[2] * Q[c] * f(c)) / s;
            };
            let light = 1;
            if (d.light) {
                const D = g.display,
                    e = (p, q) => [0, 1, 2].map((j) => (P[3 * q + j] - P[3 * p + j]) * D[j]),
                    u = e(a, b),
                    v = e(a, c),
                    nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
                    l = Math.hypot(...nn);
                light = 0.8 + 0.26 * Math.abs((nn[0] * LIGHT[0] + nn[1] * LIGHT[1] + nn[2] * LIGHT[2]) / l);
            }
            const zc = (Z[a] + Z[b] + Z[c]) / 3;
            for (let y = y0; y <= y1; y++)
                for (let x = x0; x <= x1; x++) {
                    if (mask && !mask[((y / kk) | 0) * g0.w + ((x / kk) | 0)]) continue;
                    const B = bary(x + 0.5, y + 0.5);
                    if (B.some((v) => v < -1e-12)) continue;
                    const z = B[0] * Z[a] + B[1] * Z[b] + B[2] * Z[c];
                    let col;
                    if (C) col = [0, 1, 2].map((j) => k * at((i) => C[3 * i + j], B));
                    else if (d.color) col = d.color.slice();
                    else {
                        const v = at((i) => P[3 * i + 2], B),
                            s = (4 * (v - d.range[0])) / (d.range[1] - d.range[0]),
                            R = d.ramp;
                        col = [0, 1, 2].map((j) =>
                            mix(
                                mix(mix(mix(R[j], R[3 + j], cl(s)), R[6 + j], cl(s - 1)), R[9 + j], cl(s - 2)),
                                R[12 + j],
                                cl(s - 3)
                            )
                        );
                    }
                    let f = light;
                    if (d.wire.visible) {
                        // same formula as the shader, with quad differences
                        const L = d.wire.lines,
                            uv = (px, py) => {
                                const q = bary(px + 0.5, py + 0.5);
                                return [at((i) => U[2 * i], q) * L, at((i) => U[2 * i + 1], q) * L];
                            },
                            c0 = uv(x, y),
                            qx = x & ~1,
                            qy = y & ~1,
                            dx = [uv(qx, y), uv(qx + 1, y)],
                            dy = [uv(x, qy), uv(x, qy + 1)];
                        let mn = 1e9;
                        for (const j of [0, 1]) {
                            const fw = Math.max(
                                    1e-4,
                                    kk * (Math.abs(dx[1][j] - dx[0][j]) + Math.abs(dy[1][j] - dy[0][j]))
                                ),
                                t0 = c0[j] - 0.5;
                            mn = Math.min(mn, Math.abs(t0 - Math.floor(t0) - 0.5) / fw);
                        }
                        const s = cl((mn - 0.1) / 0.78);
                        f *= 1 - d.wire.strength * (1 - s * s * (3 - 2 * s));
                    }
                    (lists[y * w + x] ??= []).push({ z, di, c: col.map((v) => cl(v * f)), a: d.opacity, zc });
                }
        }
    });
    for (const L of lists) {
        if (!L || L.length < 2) continue;
        // A shared side or vertex contributes once, even if several surfaces coincide.
        L.sort((a, b) => a.di - b.di || a.z - b.z);
        for (let j = L.length - 1; j > 0; j--) {
            if (L[j].di === L[j - 1].di && Math.abs(L[j].z - L[j - 1].z) < 1e-9) L.splice(j, 1);
        }
    }
    return lists;
}
// order 'exact' or 'centroid' (what sorting whole triangles by one number gives)
function blend(L, px, i, order, divisor = 1) {
    // A global centroid sort of all translucent triangles, including folds.
    // A separate depth test keeps the closest opaque hit in either order.
    L.sort((p, q) => p.z - q.z);
    if (order === 'centroid') {
        const opaque = L.findIndex((e) => e.a === 1);
        if (opaque >= 0) L = L.slice(0, opaque + 1);
        L.sort((p, q) => (p.a === 1) - (q.a === 1) || p.zc - q.zc);
    }
    let T = 1;
    for (const e of L) {
        if (T <= 0) break;
        for (let j = 0; j < 3; j++) px[4 * i + j] += (T * e.a * e.c[j] * 255) / divisor;
        T *= 1 - e.a;
    }
    px[4 * i + 3] += ((1 - T) * 255) / divisor;
}
export function compose(g, lists, order = 'exact') {
    const N = g.w * g.h,
        px = new Float64Array(4 * N),
        key = new Array(N).fill('');
    lists.forEach((L, i) => {
        if (!L) return;
        blend(L, px, i, order);
        key[i] = L.map((e) => e.di).join(',');
    });
    return { px, key };
}
export const pixels = (s) => new Uint8Array(Buffer.from(s, 'base64'));
export function rim(key, w, h, r) {
    const e = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const k = key[y * w + x];
            o: for (let j = -r; j <= r; j++)
                for (let i = -r; i <= r; i++) {
                    const X = x + i,
                        Y = y + j;
                    if (X < 0 || Y < 0 || X >= w || Y >= h || key[Y * w + X] !== k) {
                        e[y * w + x] = 1;
                        break o;
                    }
                }
        }
    return e;
}
// diff of two premultiplied pictures shown on white
export function diffs(A, B, N) {
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        let m = 0;
        const wa = 255 - A[4 * i + 3],
            wb = 255 - B[4 * i + 3];
        for (let j = 0; j < 3; j++) m = Math.max(m, Math.abs(A[4 * i + j] + wa - B[4 * i + j] - wb));
        d[i] = m;
    }
    return d;
}
export function stat(d, sel, tol) {
    let n = 0,
        bad = 0,
        mx = 0,
        s = 0;
    for (let i = 0; i < d.length; i++)
        if (sel(i)) {
            n++;
            s += d[i];
            if (d[i] > mx) mx = d[i];
            if (d[i] > tol) bad++;
        }
    return { n, bad, pct: n ? (100 * bad) / n : null, max: mx, mean: n ? s / n : null };
}

// antialiased reference for the pixels of a mask: mean of kk x kk exact samples

export function smooth(g, mask, kk = 4, order = 'exact') {
    const L = layers(g, kk, mask),
        out = new Float64Array(4 * g.w * g.h);
    for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const y = Math.floor(i / g.w),
            x = i % g.w;
        for (let b = 0; b < kk; b++)
            for (let a = 0; a < kk; a++) {
                const hit = L[(y * kk + b) * g.w * kk + x * kk + a];
                if (hit) blend(hit, out, i, order, kk * kk);
            }
    }
    return out;
}
