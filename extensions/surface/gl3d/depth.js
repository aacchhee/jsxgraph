// Depth/id/uv buffers for occlusion tests and picking (C5). Pure: no window, document, JXG
// or WebGL. Owner WP1.
//
// DepthBuffer = { width, height, scale /* buffer px per CSS px */, W, H /* CSS size */,
//                 depth: Float32Array /* window z ∈ [0, 1], +Infinity where empty */,
//                 id: Uint8Array /* 1..254, 0 empty */,
//                 u, v: Float32Array|null /* normalised params, NaN where empty */,
//                 key: string, source: 'gpu'|'cpu' }
// Rows run top to bottom (row 0 is the top of the container), as CSS px do.
//
// The GPU writes two RGBA8 passes over the occluders (C7):
//   pass 1: RGB = packDepth(gl_FragCoord.z) (24 bit, big-endian), A = id / 255
//   pass 2: RG = packUnit16(u), BA = packUnit16(v)
// and `unpackGPU` decodes them. `rasterize` is the CPU twin: it produces the same quantised
// values (24-bit depth, 16-bit params), so every test below behaves the same on both sources.
// GLSL equivalents of the packing, for parity:
//   float d = floor(clamp(z, 0., 1.) * 16777215.);
//   vec3 rgb = vec3(floor(d / 65536.), mod(floor(d / 256.), 256.), mod(d, 256.)) / 255.;
//   float k = floor(clamp(t, 0., 1.) * 65535. + .5);
//   vec2 hl = vec2(floor(k / 256.), mod(k, 256.)) / 255.;
import { applyMat } from './projection.js';

const DEPTH_MAX = 16777215; // 2^24 − 1
const UV_MAX = 65535; // 2^16 − 1
const SUB = 256; // sub-pixel steps of the CPU rasteriser (fixed point)
const GUARD = 16; // clip-space guard band |x|, |y| ≤ GUARD·w

const clamp01 = (t) => (t >= 0 ? (t <= 1 ? t : 1) : t < 0 ? 0 : 1); // NaN → 1

/** floor(wz·(2^24−1)) as big-endian bytes [r, g, b]; wz is clamped to [0, 1]. */
export function packDepth(wz) {
    const d = Math.floor(clamp01(wz) * DEPTH_MAX);
    return [(d >>> 16) & 255, (d >>> 8) & 255, d & 255];
}

/** Inverse of packDepth (as stored in DepthBuffer.depth). */
export function unpackDepth(r, g, b) {
    return Math.fround((r * 65536 + g * 256 + b) / DEPTH_MAX);
}

/** The value a window depth has after packDepth/unpackDepth. */
export function quantizeDepth(wz) {
    return Math.fround(Math.floor(clamp01(wz) * DEPTH_MAX) / DEPTH_MAX);
}

/** round(t·(2^16−1)) as big-endian bytes [hi, lo]; t is clamped to [0, 1]. */
export function packUnit16(t) {
    const k = Math.floor(clamp01(t) * UV_MAX + 0.5);
    return [k >>> 8, k & 255];
}

/** The value a parameter has after packUnit16 and decoding. */
export function quantizeUnit16(t) {
    return Math.fround(Math.floor(clamp01(t) * UV_MAX + 0.5) / UV_MAX);
}

function emptyBuffer(width, height, withUV, scale, key, source, W, H) {
    const N = width * height;
    return {
        width,
        height,
        scale,
        W,
        H,
        depth: new Float32Array(N).fill(Infinity),
        id: new Uint8Array(N),
        u: withUV ? new Float32Array(N).fill(NaN) : null,
        v: withUV ? new Float32Array(N).fill(NaN) : null,
        key,
        source
    };
}

/**
 * Decodes the two GPU readbacks (`readPixels` order: row 0 at the bottom) into a DepthBuffer
 * with rows top to bottom. `rgbaUV` may be null (no uv pass). `opts.W/H` give the CSS size
 * when width/scale is not exact (rounded backing store); the default is width/scale.
 * @returns {object} DepthBuffer (source 'gpu')
 */
export function unpackGPU(rgbaDepthId, rgbaUV, width, height, scale, key, { W, H } = {}) {
    const buf = emptyBuffer(width, height, !!rgbaUV, scale, key, 'gpu', W ?? width / scale, H ?? height / scale),
        D = rgbaDepthId;
    for (let g = 0; g < height; g++) {
        const row = (height - 1 - g) * width;
        for (let i = 0; i < width; i++) {
            const s = 4 * (g * width + i),
                a = D[s + 3];
            if (!a) continue;
            const k = row + i;
            buf.depth[k] = unpackDepth(D[s], D[s + 1], D[s + 2]);
            buf.id[k] = a;
            if (rgbaUV) {
                buf.u[k] = Math.fround((rgbaUV[s] * 256 + rgbaUV[s + 1]) / UV_MAX);
                buf.v[k] = Math.fround((rgbaUV[s + 2] * 256 + rgbaUV[s + 3]) / UV_MAX);
            }
        }
    }
    return buf;
}

// ------------------------------------------------------------------------------ rasterize

// Vertex record: [cx, cy, cz, cw, u, v, zWorld] (clip space and attributes).
const lerpV = (a, b, t) => a.map((x, k) => x + t * (b[k] - x));
const PLANES = [
    (q) => q[2] + q[3], // near: ndc z ≥ −1
    (q) => q[3] - q[2], // far:  ndc z ≤ 1
    (q) => GUARD * q[3] - q[0],
    (q) => GUARD * q[3] + q[0],
    (q) => GUARD * q[3] - q[1],
    (q) => GUARD * q[3] + q[1]
];
function clipPolygon(poly) {
    for (const plane of PLANES) {
        const out = [];
        for (let k = 0; k < poly.length; k++) {
            const A = poly[k],
                B = poly[(k + 1) % poly.length],
                da = plane(A),
                db = plane(B);
            if (da >= 0) out.push(A);
            if (da >= 0 !== db >= 0) out.push(lerpV(A, B, da / (da - db)));
        }
        poly = out;
        if (poly.length < 3) return poly;
    }
    return poly;
}
const insideAll = (q) => {
    for (const plane of PLANES) if (!(plane(q) >= 0)) return false;
    return true;
};

/**
 * CPU twin of the GPU depth/id/uv passes. Triangles of each item are clipped to the near and
 * far planes, snapped to 1/256 px and filled with the top-left rule (pixel centres on a shared
 * edge belong to exactly one of the two triangles). Window depth is interpolated linearly in
 * screen space, params and the world z perspective-correctly (param/w and 1/w), as the GPU
 * does. `clip: [zlo, zhi]` discards pixels whose world z is outside (the shader z-clip).
 * Depth test LESS: a nearer pixel replaces a farther one; on a tie the earlier item stays.
 * @param {{id: number, positions: ArrayLike<number>, params?: ArrayLike<number>|null,
 *          indices: ArrayLike<number>, clip?: number[]|null}[]} items the occluders
 * @param {ArrayLike<number>} matrix glMatrix (column-major)
 * @param {number} W CSS width of the container
 * @param {number} H CSS height
 * @param {number} scale buffer px per CSS px; the buffer is round(W·scale) × round(H·scale)
 * @param {string} key
 * @returns {object} DepthBuffer (source 'cpu')
 */
export function rasterize(items, matrix, W, H, scale, key) {
    const width = Math.max(1, Math.round(W * scale)),
        height = Math.max(1, Math.round(H * scale)),
        withUV = items.some((it) => it.params),
        buf = emptyBuffer(width, height, withUV, scale, key, 'cpu', W, H),
        zbuf = new Float64Array(width * height).fill(Infinity),
        m = matrix;
    for (const item of items) {
        const P = item.positions,
            T = item.params || null,
            I = item.indices,
            clip = item.clip || null,
            n = P.length / 3,
            verts = new Array(n);
        for (let k = 0; k < n; k++) {
            const x = P[3 * k],
                y = P[3 * k + 1],
                z = P[3 * k + 2];
            if (!Number.isFinite(x + y + z)) continue;
            verts[k] = [
                m[0] * x + m[4] * y + m[8] * z + m[12],
                m[1] * x + m[5] * y + m[9] * z + m[13],
                m[2] * x + m[6] * y + m[10] * z + m[14],
                m[3] * x + m[7] * y + m[11] * z + m[15],
                T ? T[2 * k] : NaN,
                T ? T[2 * k + 1] : NaN,
                z
            ];
        }
        for (let t = 0; t + 2 < I.length; t += 3) {
            const a = verts[I[t]],
                b = verts[I[t + 1]],
                c = verts[I[t + 2]];
            if (!a || !b || !c) continue;
            if (insideAll(a) && insideAll(b) && insideAll(c)) {
                fill(a, b, c);
                continue;
            }
            const poly = clipPolygon([a, b, c]);
            for (let k = 1; k + 1 < poly.length; k++) fill(poly[0], poly[k], poly[k + 1]);
        }

        function fill(A, B, C) {
            // Screen position in 1/256 buffer px (y down), window depth, 1/w.
            const sv = [A, B, C].map((q) => {
                const iw = 1 / q[3];
                return [
                    Math.round(((q[0] * iw + 1) / 2) * width * SUB),
                    Math.round(((1 - q[1] * iw) / 2) * height * SUB),
                    (q[2] * iw + 1) / 2,
                    iw,
                    q[4] * iw,
                    q[5] * iw,
                    q[6] * iw
                ];
            });
            let [p0, p1, p2] = sv;
            let area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
            if (area === 0 || !Number.isFinite(area)) return;
            if (area < 0) {
                [p1, p2] = [p2, p1];
                area = -area;
            }
            const minX = Math.min(p0[0], p1[0], p2[0]),
                maxX = Math.max(p0[0], p1[0], p2[0]),
                minY = Math.min(p0[1], p1[1], p2[1]),
                maxY = Math.max(p0[1], p1[1], p2[1]),
                i0 = Math.max(0, Math.ceil((minX - SUB / 2) / SUB)),
                i1 = Math.min(width - 1, Math.floor((maxX - SUB / 2) / SUB)),
                j0 = Math.max(0, Math.ceil((minY - SUB / 2) / SUB)),
                j1 = Math.min(height - 1, Math.floor((maxY - SUB / 2) / SUB));
            if (i0 > i1 || j0 > j1) return;
            // Edge e opposite vertex e: E_e(p) = (b−a)×(p−a) for the edge a→b; inside: all ≥ 0.
            // Top-left rule: a pixel centre exactly on an edge counts only for edges that go up
            // (dy < 0) or right along the top (dy = 0, dx > 0).
            const edges = [
                [p1, p2],
                [p2, p0],
                [p0, p1]
            ].map(([q, r]) => {
                const dx = r[0] - q[0],
                    dy = r[1] - q[1],
                    px = i0 * SUB + SUB / 2,
                    py = j0 * SUB + SUB / 2;
                return {
                    e0: dx * (py - q[1]) - dy * (px - q[0]), // at (i0, j0)
                    sx: -dy * SUB,
                    sy: dx * SUB,
                    bias: dy < 0 || (dy === 0 && dx > 0) ? 0 : 1
                };
            });
            const [E0, E1, E2] = edges,
                inv = 1 / area,
                id = item.id;
            for (let j = j0; j <= j1; j++) {
                let w0 = E0.e0 + (j - j0) * E0.sy,
                    w1 = E1.e0 + (j - j0) * E1.sy,
                    w2 = E2.e0 + (j - j0) * E2.sy;
                for (let i = i0; i <= i1; i++, w0 += E0.sx, w1 += E1.sx, w2 += E2.sx) {
                    if (w0 < E0.bias || w1 < E1.bias || w2 < E2.bias) continue;
                    const l0 = w0 * inv,
                        l1 = w1 * inv,
                        l2 = w2 * inv,
                        zw = l0 * p0[2] + l1 * p1[2] + l2 * p2[2],
                        k = j * width + i;
                    if (!(zw < zbuf[k])) continue;
                    const q = l0 * p0[3] + l1 * p1[3] + l2 * p2[3];
                    if (clip) {
                        const z = (l0 * p0[6] + l1 * p1[6] + l2 * p2[6]) / q;
                        if (z < clip[0] || z > clip[1]) continue;
                    }
                    zbuf[k] = zw;
                    buf.depth[k] = quantizeDepth(zw);
                    buf.id[k] = id;
                    if (withUV) {
                        if (T) {
                            buf.u[k] = quantizeUnit16((l0 * p0[4] + l1 * p1[4] + l2 * p2[4]) / q);
                            buf.v[k] = quantizeUnit16((l0 * p0[5] + l1 * p1[5] + l2 * p2[5]) / q);
                        } else buf.u[k] = buf.v[k] = NaN;
                    }
                }
            }
        }
    }
    return buf;
}

// ------------------------------------------------------------------------------ queries

// Buffer position of a world point, as the GPU maps NDC to the buffer: [bx, by, wz] or null.
function bufferPos(buf, m, p) {
    const q = applyMat(m, p);
    if (!(q[3] > 0)) return null;
    const bx = ((q[0] + 1) / 2) * buf.width,
        by = ((1 - q[1]) / 2) * buf.height;
    if (!(bx >= 0 && by >= 0 && bx < buf.width && by < buf.height)) return null;
    return [bx, by, (q[2] + 1) / 2];
}

const neighbours = (buf, ci, cj) => {
    const out = [];
    for (let j = cj - 1; j <= cj + 1; j++)
        for (let i = ci - 1; i <= ci + 1; i++)
            if (i >= 0 && j >= 0 && i < buf.width && j < buf.height) out.push(j * buf.width + i);
    return out;
};

/**
 * Is the world point p behind what the buffer holds? Hidden iff its window depth exceeds the
 * largest (farthest) non-empty depth of the 3×3 neighbourhood plus `bias` (4 LSB of the 24-bit
 * depth by default). Outside the buffer, or nothing drawn around it: false.
 */
export function occludedAt(buf, m, p, { bias = 4 / DEPTH_MAX } = {}) {
    const at = bufferPos(buf, m, p);
    if (!at) return false;
    let far = -Infinity;
    for (const k of neighbours(buf, Math.floor(at[0]), Math.floor(at[1]))) {
        const d = buf.depth[k];
        if (d !== Infinity && d > far) far = d;
    }
    if (far === -Infinity) return false;
    return at[2] > far + bias;
}

// τ of C5, refined per parameter. With the pairs of horizontally or vertically adjacent pixels
// of the neighbourhood that both show `id` (any non-empty id if id is null, the pair then
// sharing one id), the C5 tolerance is τ = max(3·median |Δuv|∞, floor), floor = max(1e-6, one
// 16-bit step), and 2 / min(width, height) when there is no pair. Here, when there are pairs
// in both directions, each parameter c gets
// τc = max(min(3·median |Δuv|∞, 3·max(median_h |Δc|, median_v |Δc|)), floor) ≤ τ: the same
// tolerance where both parameters vary, but a parameter that degenerates on screen (u near
// the pole of a sphere, where it changes by large steps) no longer widens the tolerance of the
// other one, so back-sheet points behind a pole stay hidden. Never more visible than C5.
function median(d) {
    if (!d.length) return 0;
    d.sort((a, b) => a - b);
    const h = d.length >> 1;
    return d.length % 2 ? d[h] : (d[h - 1] + d[h]) / 2;
}
function tau(buf, ci, cj, id) {
    const joint = [],
        du = [[], []],
        dv = [[], []],
        { width, height, u, v } = buf,
        ok = (k) => (id == null ? buf.id[k] !== 0 : buf.id[k] === id) && u[k] === u[k]; // NaN: no params
    for (let j = cj - 1; j <= cj + 1; j++)
        for (let i = ci - 1; i <= ci + 1; i++) {
            if (i < 0 || j < 0 || i >= width || j >= height) continue;
            const k = j * width + i;
            if (!ok(k)) continue;
            for (let dir = 0; dir < 2; dir++) {
                const i2 = i + 1 - dir,
                    j2 = j + dir;
                if (i2 > ci + 1 || j2 > cj + 1 || i2 >= width || j2 >= height) continue;
                const k2 = j2 * width + i2;
                if (!ok(k2) || (id == null && buf.id[k2] !== buf.id[k])) continue;
                const a = Math.abs(u[k] - u[k2]),
                    b = Math.abs(v[k] - v[k2]);
                joint.push(Math.max(a, b));
                du[dir].push(a);
                dv[dir].push(b);
            }
        }
    if (!joint.length) {
        const t = 2 / Math.min(width, height);
        return [t, t];
    }
    const floor = Math.max(1e-6, 1 / UV_MAX),
        t = Math.max(3 * median(joint), floor);
    // Without pairs in both directions (a one-pixel strip at a silhouette) the rate of one
    // direction is unknown: keep the joint τ.
    if (!du[0].length || !du[1].length) return [t, t];
    const per = (d) => Math.max(Math.min(t, 3 * Math.max(median(d[0]), median(d[1]))), floor);
    return [per(du), per(dv)];
}

/**
 * The uv-identity test (F3) for a point that lies on surface `id` at normalised params `uv`:
 * visible (true) iff some pixel of the 3×3 neighbourhood shows that surface with |Δu| ≤ τu and
 * |Δv| ≤ τv from `uv` (see `tau`; each ≤ the C5 τ). No depth tolerance is involved, so
 * analytic points slightly behind or in front of the piecewise-linear mesh are classified
 * alike, and back-sheet points of a folded surface are hidden. null when the point is outside
 * the buffer, the buffer has no params, nothing at all is drawn around the point, or surface
 * `id` is drawn there only without params (then use occludedAt).
 * @returns {boolean|null}
 */
export function onSurfaceAt(buf, m, p, { id = null, uv } = {}) {
    if (!buf.u || !uv) return null;
    const at = bufferPos(buf, m, p);
    if (!at) return null;
    const ci = Math.floor(at[0]),
        cj = Math.floor(at[1]),
        N = neighbours(buf, ci, cj);
    if (N.every((k) => buf.id[k] === 0)) return null;
    const mine = N.filter((k) => (id == null ? buf.id[k] !== 0 : buf.id[k] === id));
    // The surface is drawn here without params (an item with params: null): no uv identity.
    if (mine.length && mine.every((k) => Number.isNaN(buf.u[k]))) return null;
    const [tu, tv] = tau(buf, ci, cj, id);
    for (const k of mine) if (Math.abs(buf.u[k] - uv[0]) <= tu && Math.abs(buf.v[k] - uv[1]) <= tv) return true;
    return false;
}

/**
 * What is drawn at CSS position (sx, sy): {id, u, v, depth} or null. Inside a smooth patch of
 * one surface the values are interpolated bilinearly between the four pixel centres around
 * the position (A4); otherwise they are those of the pixel itself or, if it is empty, of the
 * nearest non-empty pixel of its 3×3 neighbourhood. u, v are normalised (null without params).
 */
export function pickAt(buf, sx, sy) {
    const { width, height } = buf,
        fx = buf.W ? width / buf.W : buf.scale,
        fy = buf.H ? height / buf.H : buf.scale,
        bx = sx * fx,
        by = sy * fy;
    if (!(bx >= 0 && by >= 0 && bx < width && by < height)) return null;
    const ci = Math.floor(bx),
        cj = Math.floor(by),
        hit = cj * width + ci,
        result = (k) => ({
            id: buf.id[k],
            u: buf.u ? buf.u[k] : null,
            v: buf.v ? buf.v[k] : null,
            depth: buf.depth[k]
        });
    if (buf.id[hit] === 0) {
        let best = -1,
            dist = Infinity;
        for (const k of neighbours(buf, ci, cj)) {
            if (!buf.id[k]) continue;
            const i = k % width,
                j = (k - i) / width,
                d = (i + 0.5 - bx) ** 2 + (j + 0.5 - by) ** 2;
            if (d < dist) {
                dist = d;
                best = k;
            }
        }
        return best < 0 ? null : result(best);
    }
    const id = buf.id[hit];
    if (buf.u) {
        const i0 = Math.floor(bx - 0.5),
            j0 = Math.floor(by - 0.5);
        if (i0 >= 0 && j0 >= 0 && i0 + 1 < width && j0 + 1 < height) {
            const ks = [j0 * width + i0, j0 * width + i0 + 1, (j0 + 1) * width + i0, (j0 + 1) * width + i0 + 1];
            if (ks.every((k) => buf.id[k] === id)) {
                const [tu, tv] = tau(buf, ci, cj, id);
                let smooth = true;
                for (let a = 0; a < 4 && smooth; a++)
                    for (let b = a + 1; b < 4; b++)
                        if (Math.abs(buf.u[ks[a]] - buf.u[ks[b]]) > tu || Math.abs(buf.v[ks[a]] - buf.v[ks[b]]) > tv) {
                            smooth = false;
                            break;
                        }
                if (smooth) {
                    const x = bx - 0.5 - i0,
                        y = by - 0.5 - j0,
                        w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y],
                        mix = (arr) => w[0] * arr[ks[0]] + w[1] * arr[ks[1]] + w[2] * arr[ks[2]] + w[3] * arr[ks[3]];
                    return { id, u: mix(buf.u), v: mix(buf.v), depth: mix(buf.depth) };
                }
            }
        }
    }
    return result(hit);
}
