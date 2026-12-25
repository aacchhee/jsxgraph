/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Depth/id/uv buffers for occlusion tests and picking. Pure: no window, document, JXG
// or WebGL.
//
// DepthBuffer = { width, height, scale /* buffer px per CSS px */, W, H /* CSS size */,
//                 depth: Float32Array /* window z ∈ [0, 1], +Infinity where empty */,
//                 id: Uint8Array /* 1..254, 0 empty */,
//                 u, v: Float32Array|null /* normalised params, NaN where empty */,
//                 key: string, source: 'gpu'|'cpu' }
// Rows run top to bottom (row 0 is the top of the container), as CSS px do.
//
// The GPU writes two RGBA8 passes over the occluders:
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
const PLANES = [
    (q) => q[2] + q[3], // near: ndc z ≥ −1
    (q) => q[3] - q[2], // far:  ndc z ≤ 1
    (q) => GUARD * q[3] - q[0],
    (q) => GUARD * q[3] + q[0],
    (q) => GUARD * q[3] - q[1],
    (q) => GUARD * q[3] + q[1]
];
function insideAll(q) {
    for (let i = 0; i < PLANES.length; i++) if (!(PLANES[i](q) >= 0)) return false;
    return true;
}

// Alternate two lists of vertex references and reuse the intersection records
// across triangles. A vertex may remain in the polygon across several planes.
function clipPolygon(poly, out, intersections) {
    let used = 0;
    for (const plane of PLANES) {
        out.length = 0;
        for (let k = 0; k < poly.length; k++) {
            const A = poly[k],
                B = poly[(k + 1) % poly.length],
                da = plane(A),
                db = plane(B);
            if (da >= 0) out.push(A);
            if (da >= 0 !== db >= 0) {
                const v = (intersections[used++] ||= []),
                    t = da / (da - db);
                for (let i = 0; i < A.length; i++) v[i] = A[i] + t * (B[i] - A[i]);
                out.push(v);
            }
        }
        const swap = poly;
        poly = out;
        out = swap;
        if (poly.length < 3) return poly;
    }
    return poly;
}

// Screen records are packed as x, y (in 1/256 px), window depth, 1/w, u/w, v/w, zWorld.
const STRIDE = 7;
function project(out, i, v, width, height) {
    const iw = 1 / v[3];
    out[i] = Math.round(((v[0] * iw + 1) / 2) * width * SUB);
    out[i + 1] = Math.round(((1 - v[1] * iw) / 2) * height * SUB);
    out[i + 2] = (v[2] * iw + 1) / 2;
    out[i + 3] = iw;
    out[i + 4] = v[4] * iw;
    out[i + 5] = v[5] * iw;
    out[i + 6] = v[6];
}

// E(p) = (b−a)×(p−a). Step by one whole pixel in either direction. A centre exactly
// on the edge is inside only for an upward edge or one running right along the top.
function setEdge(edge, sv, a, b, px, py) {
    const dx = sv[b] - sv[a],
        dy = sv[b + 1] - sv[a + 1];
    edge.e0 = dx * (py - sv[a + 1]) - dy * (px - sv[a]);
    edge.sx = -dy * SUB;
    edge.sy = dx * SUB;
    edge.bias = dy < 0 || (dy === 0 && dx > 0) ? 0 : 1;
}

/**
 * CPU twin of the GPU depth/id/uv passes. Triangles of each item are clipped to the near and
 * far planes, snapped to 1/256 px and filled with the top-left rule (pixel centres on a shared
 * edge belong to exactly one of the two triangles). Window depth is interpolated linearly in
 * screen space, params and the world z perspective-correctly (param/w and 1/w), as the GPU
 * does. `clip: [zlo, zhi]` discards pixels whose world z is outside (the shader z-clip).
 * Depth test LESS: a nearer pixel replaces a farther one. At equal depth the earlier item stays.
 * polygonOffset scales both the triangle's maximum depth slope per CSS pixel and one depth unit.
 * @param {{id: number, positions: ArrayLike<number>, params?: ArrayLike<number>|null,
 *          indices: ArrayLike<number>, clip?: number[]|null, polygonOffset?: number}[]} items the occluders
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
        m = matrix;
    for (const item of items) {
        const P = item.positions,
            T = item.params || null,
            I = item.indices,
            clip = item.clip || null,
            offset = item.polygonOffset || 0,
            // WebGL uploads both the positions and the clip uniforms as Float32.
            lo = clip && Math.fround(clip[0]),
            hi = clip && Math.fround(clip[1]),
            n = P.length / 3,
            // Each shared vertex is transformed and snapped once on the in-bounds path.
            // Keep three extra records for the fan of a triangle crossing a clip plane.
            base = n * STRIDE,
            sv = new Float64Array(base + 3 * STRIDE),
            status = new Uint8Array(n), // 0 invalid, 1 inside, 2 needs clipping
            vertex = [],
            E0 = {},
            E1 = {},
            E2 = {};
        let clipping;

        function transform(k, out) {
            const x = P[3 * k],
                y = P[3 * k + 1],
                z = P[3 * k + 2];
            if (!Number.isFinite(x + y + z)) return null;
            out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
            out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
            out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
            out[3] = m[3] * x + m[7] * y + m[11] * z + m[15];
            out[4] = T ? T[2 * k] : NaN;
            out[5] = T ? T[2 * k + 1] : NaN;
            out[6] = Math.fround(z);
            return out;
        }

        for (let k = 0; k < n; k++) {
            if (!transform(k, vertex)) continue;
            if (insideAll(vertex)) {
                status[k] = 1;
                project(sv, k * STRIDE, vertex, width, height);
            } else status[k] = 2;
        }
        for (let t = 0; t + 2 < I.length; t += 3) {
            const a = I[t],
                b = I[t + 1],
                c = I[t + 2];
            if (!status[a] || !status[b] || !status[c]) continue;
            if (status[a] === 1 && status[b] === 1 && status[c] === 1) fill(a * STRIDE, b * STRIDE, c * STRIDE);
            else fillClipped(a, b, c);
        }

        // Clip in homogeneous coordinates. Recreate just these vertices to avoid
        // retaining a second copy of the whole mesh in clip space.
        function fillClipped(a, b, c) {
            clipping ||= { input: [], output: [], intersections: [], a: [], b: [], c: [] };
            const { input, output, intersections } = clipping;
            input.length = 3;
            input[0] = transform(a, clipping.a);
            input[1] = transform(b, clipping.b);
            input[2] = transform(c, clipping.c);
            const poly = clipPolygon(input, output, intersections);
            if (poly.length < 3) return;
            project(sv, base, poly[0], width, height);
            let prev = base + STRIDE,
                next = prev + STRIDE;
            project(sv, prev, poly[1], width, height);
            for (let k = 2; k < poly.length; k++) {
                project(sv, next, poly[k], width, height);
                fill(base, prev, next);
                const swap = prev;
                prev = next;
                next = swap;
            }
        }

        function fill(p0, p1, p2) {
            let area = (sv[p1] - sv[p0]) * (sv[p2 + 1] - sv[p0 + 1]) - (sv[p1 + 1] - sv[p0 + 1]) * (sv[p2] - sv[p0]);
            if (area === 0 || !Number.isFinite(area)) return;
            if (area < 0) {
                const swap = p1;
                p1 = p2;
                p2 = swap;
                area = -area;
            }
            const minX = Math.min(sv[p0], sv[p1], sv[p2]),
                maxX = Math.max(sv[p0], sv[p1], sv[p2]),
                minY = Math.min(sv[p0 + 1], sv[p1 + 1], sv[p2 + 1]),
                maxY = Math.max(sv[p0 + 1], sv[p1 + 1], sv[p2 + 1]),
                i0 = Math.max(0, Math.ceil((minX - SUB / 2) / SUB)),
                i1 = Math.min(width - 1, Math.floor((maxX - SUB / 2) / SUB)),
                j0 = Math.max(0, Math.ceil((minY - SUB / 2) / SUB)),
                j1 = Math.min(height - 1, Math.floor((maxY - SUB / 2) / SUB));
            if (i0 > i1 || j0 > j1) return;
            const px = i0 * SUB + SUB / 2,
                py = j0 * SUB + SUB / 2,
                inv = 1 / area,
                id = item.id;
            setEdge(E0, sv, p1, p2, px, py);
            setEdge(E1, sv, p2, p0, px, py);
            setEdge(E2, sv, p0, p1, px, py);
            const dz1 = sv[p1 + 2] - sv[p0 + 2],
                dz2 = sv[p2 + 2] - sv[p0 + 2];
            let z0 = sv[p0 + 2];
            if (offset) {
                // The edge increments give the change in each weight per buffer pixel.
                const dx = E1.sx * dz1 + E2.sx * dz2,
                    dy = E1.sy * dz1 + E2.sy * dz2,
                    slope = Math.max(Math.abs(dx), Math.abs(dy)) * inv * scale;
                z0 += offset * (slope + 1 / DEPTH_MAX);
            }
            for (let j = j0; j <= j1; j++) {
                let w0 = E0.e0 + (j - j0) * E0.sy,
                    w1 = E1.e0 + (j - j0) * E1.sy,
                    w2 = E2.e0 + (j - j0) * E2.sy;
                for (let i = i0; i <= i1; i++, w0 += E0.sx, w1 += E1.sx, w2 += E2.sx) {
                    if (w0 < E0.bias || w1 < E1.bias || w2 < E2.bias) continue;
                    const l0 = w0 * inv,
                        l1 = w1 * inv,
                        l2 = w2 * inv,
                        zw = quantizeDepth(z0 + l1 * dz1 + l2 * dz2),
                        k = j * width + i;
                    // Empty pixels use Infinity for queries. GL clears to 1 with LESS.
                    if (zw >= buf.depth[k] || zw === 1) continue;
                    const a = l0 * sv[p0 + 3],
                        b = l1 * sv[p1 + 3],
                        c = l2 * sv[p2 + 3],
                        q = a + b + c;
                    if (clip) {
                        // Interpolate signed distances like the shader. The positive
                        // denominator q does not affect the sign at either face.
                        const za = sv[p0 + 6],
                            zb = sv[p1 + 6],
                            zc = sv[p2 + 6];
                        if (
                            a * (za - lo) + b * (zb - lo) + c * (zc - lo) < 0 ||
                            a * (hi - za) + b * (hi - zb) + c * (hi - zc) < 0
                        ) continue;
                    }
                    buf.depth[k] = zw;
                    buf.id[k] = id;
                    if (withUV) {
                        if (T) {
                            buf.u[k] = quantizeUnit16((l0 * sv[p0 + 4] + l1 * sv[p1 + 4] + l2 * sv[p2 + 4]) / q);
                            buf.v[k] = quantizeUnit16((l0 * sv[p0 + 5] + l1 * sv[p1 + 5] + l2 * sv[p2 + 5]) / q);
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

// Joint tolerance τ, refined per parameter. With the pairs of horizontally or vertically adjacent pixels
// of the neighbourhood that both show `id` (any non-empty id if id is null, the pair then
// sharing one id), the joint tolerance is τ = max(3·median |Δuv|∞, floor), floor = max(1e-6, one
// 16-bit step), and 2 / min(width, height) when there is no pair. Here, when there are pairs
// in both directions, each parameter c gets
// τc = max(min(3·median |Δuv|∞, 3·max(median_h |Δc|, median_v |Δc|)), floor) ≤ τ: the same
// tolerance where both parameters vary, but a parameter that degenerates on screen (u near
// the pole of a sphere, where it changes by large steps) does not widen the tolerance of the
// other one, so back-sheet points behind a pole stay hidden. Never more visible than the joint test,
// except at a rim (`rim`: the point lies on the edge of the parameter domain, and some pixel of
// the 3×3 does not show the surface, so it is at the edge of what the surface covers on screen;
// a curve that passes behind a fold stays under the joint test). A curve along the rim of a surface seen at a
// grazing angle lies up to about a pixel outside the outermost drawn pixel centre, where its
// parameter changes fast across the rim and slowly along it; the joint median there follows
// the slow direction and hid such curves in dashes. At a rim each parameter therefore keeps
// 3× its own larger rate (no joint cap), taken from the 5×5 when the 3×3 has pairs in one
// direction only.
function median(d) {
    if (!d.length) return 0;
    d.sort((a, b) => a - b);
    const h = d.length >> 1;
    return d.length % 2 ? d[h] : (d[h - 1] + d[h]) / 2;
}
function tau(buf, ci, cj, id, wrap = null, rim = false) {
    const floor = Math.max(1e-6, 1 / UV_MAX);
    let pairs = ratePairs(buf, ci, cj, id, wrap, 1);
    // At a rim, a silhouette may leave pairs in one direction only (or none) inside the 3×3:
    // the rate across it is unknown there. Take the rates from the 5×5 instead.
    if (rim && (!pairs.du[0].length || !pairs.du[1].length)) {
        const wide = ratePairs(buf, ci, cj, id, wrap, 2);
        if (wide.du[0].length && wide.du[1].length) pairs = wide;
    }
    const { joint, du, dv } = pairs;
    if (!joint.length) {
        const t = 2 / Math.min(buf.width, buf.height);
        return [t, t];
    }
    const t = Math.max(3 * median(joint), floor);
    // Without pairs in both directions the rate of one direction is unknown: keep the joint τ.
    if (!du[0].length || !du[1].length) return [t, t];
    const cap = rim ? Infinity : t,
        per = (d) => Math.max(Math.min(cap, 3 * Math.max(median(d[0]), median(d[1]))), floor);
    return [per(du), per(dv)];
}

// |Δu|, |Δv| of the horizontally (dir 0) and vertically (dir 1) adjacent pixel pairs inside the
// (2r+1)² window around (ci, cj) that both show `id` (any one non-empty id if id is null).
function ratePairs(buf, ci, cj, id, wrap, r) {
    const joint = [],
        du = [[], []],
        dv = [[], []],
        { width, height, u, v } = buf,
        ok = (k) => (id == null ? buf.id[k] !== 0 : buf.id[k] === id) && u[k] === u[k]; // NaN: no params
    for (let j = cj - r; j <= cj + r; j++)
        for (let i = ci - r; i <= ci + r; i++) {
            if (i < 0 || j < 0 || i >= width || j >= height) continue;
            const k = j * width + i;
            if (!ok(k)) continue;
            for (let dir = 0; dir < 2; dir++) {
                const i2 = i + 1 - dir,
                    j2 = j + dir;
                if (i2 > ci + r || j2 > cj + r || i2 >= width || j2 >= height) continue;
                const k2 = j2 * width + i2;
                if (!ok(k2) || (id == null && buf.id[k2] !== buf.id[k])) continue;
                const a = Math.abs(u[k] - u[k2]),
                    b = Math.abs(v[k] - v[k2]);
                // A pair that straddles a seam of a wrapped surface (u ≈ 0 next to u ≈ 1) says
                // nothing about the rate of the params: skip it.
                if (wrap && ((wrapped(wrap.u) && a > 0.5) || (wrapped(wrap.v) && b > 0.5))) continue;
                joint.push(Math.max(a, b));
                du[dir].push(a);
                dv[dir].push(b);
            }
        }
    return { joint, du, dv };
}

// τ per buffer pixel: a curve is classified every CSS px, so neighbouring samples share pixels.
// The buffer never changes after its readback (a new camera gives a new buffer).
const TAU_CACHE = new WeakMap(),
    WRAP_CODE = { none: 0, periodic: 1, flip: 2 };
function cachedTau(buf, ci, cj, id, wrap, rim) {
    let cache = TAU_CACHE.get(buf);
    if (!cache) TAU_CACHE.set(buf, (cache = new Map()));
    const w = wrap ? 3 * (WRAP_CODE[wrap.u] ?? 0) + (WRAP_CODE[wrap.v] ?? 0) : 0,
        key = (((cj * buf.width + ci) * 256 + (id == null ? 255 : id)) * 9 + w) * 2 + (rim ? 1 : 0);
    let t = cache.get(key);
    if (!t) cache.set(key, (t = tau(buf, ci, cj, id, wrap, rim)));
    return t;
}

// Normalised params on the edge of the parameter domain (not on a seam, which is glued).
const EDGE = 1e-6;
function onDomainEdge([u, v], wrap) {
    const edge = (c) => c <= EDGE || c >= 1 - EDGE;
    return (!(wrap && wrapped(wrap.u)) && edge(u)) || (!(wrap && wrapped(wrap.v)) && edge(v));
}
const wrapped = (w) => w === 'periodic' || w === 'flip';

// On a full 3×3 patch away from seams, bound the five medians before sorting.
// Replacing each median by a minimum can only shrink tau, so a centre match
// is sufficient. The largest joint rate bounds both tolerances from above
// (including the 16-bit floor). If no pixel can match even at that tolerance,
// the point is hidden. All other cases still use the full neighbourhood rule.
function matchPatch(buf, ci, cj, id, uv, hasSeam) {
    const { width, height, u, v } = buf;
    if (ci < 1 || cj < 1 || ci >= width - 1 || cj >= height - 1) return null;
    const centre = cj * width + ci;
    let minJoint = Infinity, maxJoint = 0, nearest = Infinity,
        uHorizontal = Infinity, uVertical = Infinity,
        vHorizontal = Infinity, vVertical = Infinity;
    for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
            const k = centre + j * width + i;
            if (buf.id[k] !== id) return null;
            const a = u[k], b = v[k];
            nearest = Math.min(nearest, Math.max(Math.abs(a - uv[0]), Math.abs(b - uv[1])));
            if (i < 1) {
                const du = Math.abs(a - u[k + 1]), dv = Math.abs(b - v[k + 1]);
                uHorizontal = Math.min(uHorizontal, du);
                vHorizontal = Math.min(vHorizontal, dv);
                minJoint = Math.min(minJoint, Math.max(du, dv));
                maxJoint = Math.max(maxJoint, du, dv);
            }
            if (j < 1) {
                const du = Math.abs(a - u[k + width]), dv = Math.abs(b - v[k + width]);
                uVertical = Math.min(uVertical, du);
                vVertical = Math.min(vVertical, dv);
                minJoint = Math.min(minJoint, Math.max(du, dv));
                maxJoint = Math.max(maxJoint, du, dv);
            }
        }
    }
    // A jump across a glued edge is excluded from the median. Only
    // accept the bound when every pair contributed. A miss can still
    // match an identified copy on the opposite side of a seam.
    if (hasSeam && maxJoint > 0.5) return null;
    const tu = 3 * Math.min(minJoint, Math.max(uHorizontal, uVertical)),
        tv = 3 * Math.min(minJoint, Math.max(vHorizontal, vVertical));
    if (Math.abs(u[centre] - uv[0]) <= tu && Math.abs(v[centre] - uv[1]) <= tv) return true;
    if (!hasSeam && nearest > Math.max(3 * maxJoint, 1 / UV_MAX)) return false;
    return null;
}

/**
 * Normalised params reduced into [0, 1) per the surface's seams: periodic
 * directions are taken mod 1; a flip seam in u (F(u0, v) = F(u1, v0 + v1 − v), the Möbius
 * identification) maps v to 1 − v when u moves by an odd number of periods, and the same with
 * u and v swapped. Directions without a seam stay as they are.
 */
export function reduceUV(uv, wrap) {
    let [u, v] = uv;
    if (!wrap) return [u, v];
    if (wrapped(wrap.u)) {
        const k = Math.floor(u);
        u -= k;
        if (wrap.u === 'flip' && k % 2 !== 0) v = 1 - v;
    }
    if (wrapped(wrap.v)) {
        const k = Math.floor(v);
        v -= k;
        if (wrap.v === 'flip' && k % 2 !== 0) u = 1 - u;
    }
    return [u, v];
}

/**
 * The copies of reduced normalised params under the seam identifications: (u ± 1, v) for a
 * periodic u, (u ± 1, 1 − v) for a flip in u, likewise for v, and their combinations.
 */
export function uvCopies(uv, wrap) {
    let out = [uv];
    if (!wrap) return out;
    if (wrapped(wrap.u)) {
        const f = wrap.u === 'flip';
        out = out.flatMap(([u, v]) => [
            [u, v],
            [u + 1, f ? 1 - v : v],
            [u - 1, f ? 1 - v : v]
        ]);
    }
    if (wrapped(wrap.v)) {
        const f = wrap.v === 'flip';
        out = out.flatMap(([u, v]) => [
            [u, v],
            [f ? 1 - u : u, v + 1],
            [f ? 1 - u : u, v - 1]
        ]);
    }
    return out;
}

/**
 * The uv-identity test for a point that lies on surface `id` at normalised params `uv`:
 * visible (true) iff some pixel of the 3×3 neighbourhood shows that surface with |Δu| ≤ τu and
 * |Δv| ≤ τv from `uv` (see `tau`; each ≤ the joint τ). No depth tolerance is involved, so
 * analytic points slightly behind or in front of the piecewise-linear mesh are classified
 * alike, and back-sheet points of a folded surface are hidden. null when the point is outside
 * the buffer, the buffer has no params, nothing at all is drawn around the point, or surface
 * `id` is drawn there only without params (then use occludedAt). `wrap` ({u, v} with 'none',
 * 'periodic' or 'flip') makes the test seam-aware: `uv` is reduced into [0, 1)
 * (reduceUV), a pixel matches any of its identified copies (uvCopies), and τ ignores pixel
 * pairs that straddle a seam.
 * @returns {boolean|null}
 */
export function onSurfaceAt(buf, m, p, { id = null, uv, wrap = null } = {}) {
    if (!buf.u || !uv) return null;
    const at = bufferPos(buf, m, p);
    if (!at) return null;
    const ci = Math.floor(at[0]), cj = Math.floor(at[1]);
    const hasSeam = wrapped(wrap?.u) || wrapped(wrap?.v),
        point = hasSeam ? reduceUV(uv, wrap) : uv;
    if (id) {
        const result = matchPatch(buf, ci, cj, id, point, hasSeam);
        if (result !== null) return result;
    }
    const N = neighbours(buf, ci, cj);
    if (N.every((k) => buf.id[k] === 0)) return null;
    const mine = N.filter((k) => (id == null ? buf.id[k] !== 0 : buf.id[k] === id));
    // The surface is drawn here without params (an item with params: null): no uv identity.
    if (mine.length && mine.every((k) => Number.isNaN(buf.u[k]))) return null;
    // A point on the edge of the parameter domain at the edge of what the surface covers on
    // screen: the rim rule of tau.
    const reduced = hasSeam ? point : reduceUV(uv, wrap),
        rim = mine.length < N.length && onDomainEdge(reduced, wrap),
        [tu, tv] = cachedTau(buf, ci, cj, id, wrap, rim),
        copies = uvCopies(reduced, wrap);
    for (const k of mine)
        for (const c of copies) if (Math.abs(buf.u[k] - c[0]) <= tu && Math.abs(buf.v[k] - c[1]) <= tv) return true;
    return false;
}

/**
 * What is drawn at CSS position (sx, sy): {id, u, v, depth} or null. Inside a smooth patch of
 * one surface the values are interpolated bilinearly between the four pixel centres around
 * the position; otherwise they are those of the pixel itself or, if it is empty, of the
 * nearest non-empty pixel of its 3×3 neighbourhood. u, v are normalised (null without params).
 */
export function pickAt(buf, sx, sy, wrapOf = null) {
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
                // A seam jump cannot estimate the local rate of change.
                const wrap = wrapOf?.(id),
                    [du, dv] = tau(buf, ci, cj, id, wrap),
                    tu = wrapped(wrap?.u) ? Math.min(du, 0.5) : du,
                    tv = wrapped(wrap?.v) ? Math.min(dv, 0.5) : dv;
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
