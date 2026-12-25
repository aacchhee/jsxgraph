/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Typed-array triangle meshes for graphs and parametric surfaces. Pure.
//
// Mesh = { kind: 'graph'|'parametric', nu, nv,
//          positions: Float32Array(3·(nu+1)(nv+1))  xyz relative to origin (default zero), NaN for vertices no triangle uses,
//          params:    Float32Array(2·(nu+1)(nv+1))  u, v normalised to [0, 1],
//          indices:   Uint16Array                   triangles,
//          uRange, vRange, zRange }
// Vertex (i, j) has index j·(nu+1) + i; each cell has the triangles (p, p+1, p+nu+1) and
// (p+1, p+nu+2, p+nu+1), matching the diagonal used by the sampled grid.
// With nu, nv ≤ 250, at most 251² = 63001 vertices fit the Uint16 indices WebGL1 needs.

/** Largest number of steps per parameter direction. */
export const MAX_STEPS = 250;

const steps = (n, fallback) => {
    const v = Math.round(Number(n));
    return Number.isFinite(v) ? Math.max(1, Math.min(MAX_STEPS, v)) : fallback;
};

/** Check the lattice dimensions before registering a surface, including cached grids. */
export function gridSize(grid) {
    const n = grid.n,
        size = (n + 1) ** 2;
    if (!Number.isInteger(n) || n < 1) throw RangeError('fromGrid: expected a positive integer step count');
    if (size > 65536) throw RangeError('fromGrid: more than 65536 vertices');
    if (grid.vertices.length !== size) throw RangeError('fromGrid: wrong number of vertices');
    return size;
}

/**
 * The mesh of a sampled grid: positions from `grid.vertices`, normalised params from
 * (x, y), indices = `grid.triangles`, zRange = [grid.lo, grid.hi] (the clipped colour range).
 * @returns {object} Mesh
 */
export function fromGrid(grid, origin = null) {
    const n = grid.n,
        N = gridSize(grid);
    const [[a, b], [c, d]] = grid.domain,
        positions = new Float32Array(3 * N).fill(NaN),
        params = new Float32Array(2 * N),
        indices = new Uint16Array(3 * grid.triangles.length),
        used = new Uint8Array(N);
    grid.triangles.forEach((t, k) => {
        indices[3 * k] = t[0];
        indices[3 * k + 1] = t[1];
        indices[3 * k + 2] = t[2];
        used[t[0]] = used[t[1]] = used[t[2]] = 1;
    });
    for (let k = 0; k < N; k++) {
        const p = grid.vertices[k];
        params[2 * k] = (p[0] - a) / (b - a);
        params[2 * k + 1] = (p[1] - c) / (d - c);
        if (used[k]) {
            for (let j = 0; j < 3; j++) positions[3 * k + j] = p[j] - (origin?.[j] ?? 0);
        }
    }
    let { lo, hi } = grid;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        [lo, hi] = [Infinity, -Infinity];
        for (let k = 0; k < N; k++) {
            const z = used[k] ? grid.vertices[k][2] : NaN;
            if (Number.isFinite(z)) [lo, hi] = [Math.min(lo, z), Math.max(hi, z)];
        }
        if (lo > hi) [lo, hi] = [0, 1];
    }
    return {
        kind: 'graph',
        nu: n,
        nv: n,
        origin,
        positions,
        params,
        indices,
        uRange: [a, b],
        vRange: [c, d],
        zRange: [lo, hi]
    };
}

// Contours and user callbacks operate in world coordinates.
export function worldPositions(mesh) {
    const { positions, origin } = mesh;
    return origin ? Float64Array.from(positions, (x, i) => x + origin[i % 3]) : positions;
}

// Only the graph sampler guarantees a regular XY lattice. A pre-sampled
// grid can have the same dimensions and index count with different topology.
const sampledGraphs = new WeakSet();

// Match the sampler's triangles in order, allowing omissions only. Keep both
// edges of every affected cell on each axis. Those cells then remain 1×1 in
// source coordinates, with their original diagonal and half-cell coverage.
function preserveHoles({ nu, nv, indices }, cols, rows, remaining) {
    const w = nu + 1, holes = new Map();
    let t = 0;
    for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
            const p = j * w + i;
            let mask = 0;
            if (indices[t] === p && indices[t + 1] === p + 1 && indices[t + 2] === p + w) t += 3;
            else mask = 1;
            if (indices[t] === p + 1 && indices[t + 1] === p + w + 1 && indices[t + 2] === p + w) t += 3;
            else mask |= 2;
            if (mask) {
                remaining -= mask === 3 ? 2 : 1;
                if (remaining < 0) return null;
                holes.set(p, mask);
                cols.add(i).add(i + 1);
                rows.add(j).add(j + 1);
            }
        }
    }
    return t === indices.length ? holes : null;
}

// An orbit changes only the projection. Reuse a subset of the same samples in
// both passes without re-evaluating the function, changing its colour range or
// invalidating the full mesh. Each reduced vertex keeps its original number
// in sourceIndices so per-vertex colours can use exactly the same samples.
// `whole`: the full mesh.
const previews = new WeakMap();
export function motionMesh(mesh) {
    if (previews.has(mesh)) return previews.get(mesh);
    // Narrow parametric fans can already fit the triangle budget even with
    // many samples around the rim. Keep all corners of these small meshes.
    if (mesh.kind === 'parametric' && mesh.nu * mesh.nv <= 32 * 32) return mesh;
    if (mesh.nu <= 32 && mesh.nv <= 32) return mesh;
    const missing = 2 * mesh.nu * mesh.nv - mesh.indices.length / 3;
    // Each omitted triangle adds at most two cuts per axis. Bound the preview
    // at 64×64 and leave extended discontinuities on their original mesh.
    if (missing && (!sampledGraphs.has(mesh) || missing > 16 || missing < 0)) return mesh;
    const axis = (n) => {
        // A flipped seam needs mirrored samples. An odd denominator avoids
        // asymmetric rounding when a step lands halfway between two samples.
        const count = mesh.kind === 'parametric' && n > 32 && n % 32 ? 31 : Math.min(n, 32);
        return new Set(Array.from({ length: count + 1 }, (_, i) => Math.round((i * n) / count)));
    };
    // A supplied grid may have all its triangles but a different winding
    // or diagonal. Rebuilding such a grid would change the visible face.
    const cols = axis(mesh.nu), rows = axis(mesh.nv),
        check = missing || (mesh.kind === 'graph' && !sampledGraphs.has(mesh)),
        holes = check ? preserveHoles(mesh, cols, rows, missing) : null;
    if (check && !holes) return mesh;
    const x = [...cols].sort((a, b) => a - b), y = [...rows].sort((a, b) => a - b),
        nu = x.length - 1, nv = y.length - 1;
    if (nu === mesh.nu && nv === mesh.nv) return mesh;
    const w = nu + 1,
        n = w * (nv + 1),
        positions = new Float32Array(3 * n),
        params = new Float32Array(2 * n),
        sourceIndices = new Uint16Array(n),
        indices = new Uint16Array(6 * nu * nv - 3 * missing);
    let t = 0;
    for (let j = 0; j <= nv; j++) {
        const row = y[j] * (mesh.nu + 1);
        for (let i = 0; i <= nu; i++) {
            const p = row + x[i],
                k = j * w + i;
            sourceIndices[k] = p;
            for (let c = 0; c < 3; c++) positions[3 * k + c] = mesh.positions[3 * p + c];
            params[2 * k] = mesh.params[2 * p];
            params[2 * k + 1] = mesh.params[2 * p + 1];
            if (i < nu && j < nv) {
                const mask = holes?.get(p) || 0;
                if (!(mask & 1)) {
                    indices[t++] = k;
                    indices[t++] = k + 1;
                    indices[t++] = k + w;
                }
                if (!(mask & 2)) {
                    indices[t++] = k + 1;
                    indices[t++] = k + w + 1;
                    indices[t++] = k + w;
                }
            }
        }
    }
    const preview = { ...mesh, nu, nv, positions, params, indices, sourceIndices, whole: mesh };
    previews.set(mesh, preview);
    return preview;
}

// Shared sampler: X, Y, Z of (u, v) on a regular (nu+1)×(nv+1) lattice. `last`: the mesh before. With as many steps the
// new one has the same parameters and, if the holes stay the same, the same triangles. Then it has the arrays of the mesh
// before (`reuses`: it may have), and the renderer does not send them again.
function sampleLattice(X, Y, Z, [u0, u1], [v0, v1], nu, nv, jumps, kind, origin, last) {
    const N = (nu + 1) * (nv + 1),
        // Only a mesh of this function has `reuses`. The triangles of a supplied grid may be others.
        same = last?.reuses !== undefined && last.kind === kind && last.nu === nu && last.nv === nv ? last : null,
        xyz = new Float64Array(3 * N),
        params = same ? same.params : new Float32Array(2 * N),
        at = (u, v, out, o) => {
            out[o] = X(u, v);
            out[o + 1] = Y(u, v);
            out[o + 2] = Z(u, v);
        };
    const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
    let missing;
    for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
            const k = j * (nu + 1) + i;
            at(u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv, xyz, 3 * k);
            if (!same) {
                params[2 * k] = i / nu;
                params[2 * k + 1] = j / nv;
            }
            for (let c = 0; c < 3; c++) {
                const val = xyz[3 * k + c];
                if (Number.isFinite(val)) {
                    if (val < lo[c]) lo[c] = val;
                    if (val > hi[c]) hi[c] = val;
                } else {
                    xyz[3 * k + c] = NaN;
                    (missing ??= new Uint8Array(N))[k] = 1;
                }
            }
        }
    // Edge centres use just 2n+1 coordinates along each axis. Keep the order of
    // arithmetic, even at the even indices, to get exactly the same samples.
    const axis = (a, b, n) => {
        const values = new Float64Array(2 * n + 1);
        for (let i = 0; i <= 2 * n; i++) values[i] = a + ((b - a) * i) / (2 * n);
        return values;
    };
    const u = jumps && axis(u0, u1, nu),
        v = jumps && axis(v0, v1, nv);
    const span = [0, 1, 2].map((c) => (hi[c] >= lo[c] ? hi[c] - lo[c] : 0)),
        mid = new Float64Array(3);
    // Curvature can fail the midpoint test too. Check both halves: near
    // an even-order pole the steeper half can lie entirely on one side.
    function shrinks(f, i, j, i2, j2, a, b, m) {
        const initial = Math.max(Math.abs(m - a), Math.abs(b - m));
        // Bound the work even for noise or unresolved oscillations.
        let probes = 256;
        function refine(left, right, x, y, peak, depth) {
            if (depth === 0 || probes === 0) return false;
            probes--;
            const t = (left + right) / 2,
                u = u0 + ((u1 - u0) * (i + (i2 - i) * t)) / nu,
                v = v0 + ((v1 - v0) * (j + (j2 - j) * t)) / nv,
                z = f(u, v);
            if (!Number.isFinite(z)) return false;
            const change = Math.max(Math.abs(z - x), Math.abs(y - z));
            if (change < peak / 8) return true;
            const next = Math.max(peak, change);
            return refine(left, t, x, z, next, depth - 1) && refine(t, right, z, y, next, depth - 1);
        }
        return refine(0, 0.5, a, m, initial, 16) && refine(0.5, 1, m, b, initial, 16);
    }
    const coordinates = [X, Y, Z];
    function connected(p, q, i, j, i2, j2) {
        if (missing && (missing[p] || missing[q])) return false;
        if (!jumps) return true;
        at(u[i + i2], v[j + j2], mid, 0);
        for (let c = 0; c < 3; c++) {
            if (!Number.isFinite(mid[c])) return false;
            const a = xyz[3 * p + c], b = xyz[3 * q + c],
                dev = Math.abs(mid[c] - (a + b) / 2);
            // A centred step can hit the mean exactly. Check graph edges
            // spanning nearly the entire height range even in that case.
            const steep = kind === 'graph' && c === 2 && Math.abs(a - b) > 0.8 * span[c];
            if ((steep || (dev > 0 && dev >= 0.1 * span[c])) && !shrinks(coordinates[c], i, j, i2, j2, a, b, mid[c])) return false;
        }
        return true;
    }
    // Store only failures. Bits 1, 2 and 4 mark a broken horizontal, vertical
    // and diagonal edge, respectively. A complete mesh needs no such array.
    const W = nu + 1,
        full = 6 * nu * nv;
    let broken;
    for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
            const p = j * W + i;
            let mask = 0;
            if (i < nu && !connected(p, p + 1, i, j, i + 1, j)) mask |= 1;
            if (j < nv && !connected(p, p + W, i, j, i, j + 1)) mask |= 2;
            if (i < nu && j < nv && !connected(p + 1, p + W, i + 1, j, i, j + 1)) mask |= 4;
            if (mask) (broken ??= new Uint8Array(N))[p] = mask;
        }
    const kept = same && same.indices.length === full && !broken,
        used = broken && new Uint8Array(N);
    let count = kept ? full : 0,
        indices = same ? null : new Uint16Array(full);
    function emit(a, b, c) {
        // With holes too, reuse the index buffer until a triangle differs.
        if (!indices && (same.indices[count] !== a || same.indices[count + 1] !== b || same.indices[count + 2] !== c)) {
            indices = new Uint16Array(full);
            indices.set(same.indices.subarray(0, count));
        }
        if (indices) {
            indices[count] = a;
            indices[count + 1] = b;
            indices[count + 2] = c;
        }
        count += 3;
        if (used) used[a] = used[b] = used[c] = 1;
    }
    for (let j = 0; j < nv && !kept; j++)
        for (let i = 0; i < nu; i++) {
            const p = j * W + i;
            if (!broken || !broken[p]) emit(p, p + 1, p + W);
            if (!broken || !(broken[p + 1] & 2 || broken[p + W] & 1 || broken[p] & 4)) emit(p + 1, p + W + 1, p + W);
        }
    indices ??= same.indices;
    if (origin) {
        for (let k = 0; k < xyz.length; k++) xyz[k] -= origin[k % 3];
    }
    const positions = new Float32Array(xyz);
    if (count < full) {
        for (let k = 0; k < N; k++)
            if (!used[k]) positions[3 * k] = positions[3 * k + 1] = positions[3 * k + 2] = NaN;
    }
    const zlo = hi[2] >= lo[2] ? lo[2] : NaN,
        zhi = hi[2] >= lo[2] ? hi[2] : NaN;
    return {
        kind,
        nu,
        nv,
        origin,
        positions,
        params,
        indices: count === indices.length ? indices : indices.slice(0, count),
        reuses: !!same,
        uRange: [u0, u1],
        vRange: [v0, v1],
        zRange: [zlo, zhi],
        lo: zlo,
        hi: zhi
    };
}

/**
 * Samples z = F(x, y) on a regular grid. `jumps` drops triangles across discontinuities
 * (midpoint rule followed by bisection). lo/hi are the finite min/max of z (NaN when
 * there is none; the mesh is then empty). `last`: the mesh of the surface before its data changed, if there is one.
 * @returns {object} Mesh & {lo, hi}
 */
export function sampleGraph(F, xRange, yRange, { nu = 96, nv = nu, jumps = true, origin = null, last = null } = {}) {
    const a = steps(nu, 96),
        b = steps(nv, a),
        mesh = sampleLattice((u) => u, (u, v) => v, F, xRange, yRange, a, b, jumps, 'graph', origin, last);
    if (mesh.indices.length < 6 * a * b) sampledGraphs.add(mesh);
    return mesh;
}

/**
 * Samples the parametric surface (X, Y, Z)(u, v). `jumps` applies the midpoint rule to each
 * coordinate against its own finite range. lo/hi are the finite min/max of Z. `last` as in sampleGraph.
 * @returns {object} Mesh & {lo, hi}
 */
export function sampleParametric(X, Y, Z, uRange, vRange, { nu = 96, nv = nu, jumps = true, origin = null, last = null } = {}) {
    const a = steps(nu, 96),
        b = steps(nv, a);
    return sampleLattice(X, Y, Z, uRange, vRange, a, b, jumps, 'parametric', origin, last);
}

/**
 * Adaptive resolution: clamp(round(min(W, H) / 6 / √count), 32, 160). 96 when the size is
 * unknown (NaN), 32 for an empty container.
 */
export function autoSteps(widthPx, heightPx, count = 1) {
    const size = Math.min(Number(widthPx), Number(heightPx)),
        k = Number(count) >= 1 ? Number(count) : 1;
    if (size !== size) return 96;
    return Math.max(32, Math.min(160, Math.round(size / 6 / Math.sqrt(k)) || 0));
}

/**
 * Area-weighted vertex normals (unit length; [0, 0, 1] where no triangle contributes), for
 * the shader path without derivatives. `scale` computes the normals of the displayed surface
 * (positions multiplied by the view's display scale, see boxAspect).
 * @param {object} mesh
 * @param {{scale?: number[]}} [opts]
 * @returns {Float32Array} 3 per vertex
 */
export function vertexNormals(mesh, { scale = [1, 1, 1] } = {}) {
    const P = mesh.positions,
        I = mesh.indices,
        N = P.length / 3,
        acc = new Float64Array(3 * N),
        [sx, sy, sz] = scale;
    for (let t = 0; t + 2 < I.length; t += 3) {
        const a = 3 * I[t],
            b = 3 * I[t + 1],
            c = 3 * I[t + 2];
        const ux = (P[b] - P[a]) * sx,
            uy = (P[b + 1] - P[a + 1]) * sy,
            uz = (P[b + 2] - P[a + 2]) * sz,
            vx = (P[c] - P[a]) * sx,
            vy = (P[c + 1] - P[a + 1]) * sy,
            vz = (P[c + 2] - P[a + 2]) * sz;
        const nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx;
        if (!Number.isFinite(nx + ny + nz)) continue;
        for (const k of [a, b, c]) {
            acc[k] += nx;
            acc[k + 1] += ny;
            acc[k + 2] += nz;
        }
    }
    const out = new Float32Array(3 * N);
    for (let k = 0; k < N; k++) {
        const x = acc[3 * k],
            y = acc[3 * k + 1],
            z = acc[3 * k + 2],
            len = Math.hypot(x, y, z);
        if (len > 0) {
            out[3 * k] = x / len;
            out[3 * k + 1] = y / len;
            out[3 * k + 2] = z / len;
        } else out[3 * k + 2] = 1;
    }
    return out;
}

/**
 * CPU twin of the shader z-clip: the part of the mesh with world z ∈ [zlo, zhi]. Triangles
 * are cut along the planes z = zlo and z = zhi; the cut vertices lie on the original edges,
 * are shared by neighbouring triangles (keyed by edge and plane) and get z = zlo/zhi exactly
 * and interpolated params. Unused vertices are dropped. Positions keep the input's typed-array
 * type (Float32Array for meshes); indices are Uint16Array, or Uint32Array if the cut adds
 * vertices past 65536.
 * @returns {object} Mesh
 */
export function clipZ(mesh, zlo, zhi) {
    const P = mesh.positions,
        T = mesh.params,
        I = mesh.indices,
        N0 = P.length / 3,
        pos = [],
        par = [],
        out = [],
        remap = new Map();
    // Clip in the precision of the stored vertices. Preserve the original
    // limits below for zRange, the user-facing colour range.
    const Ctor = P instanceof Float64Array ? Float64Array : Float32Array,
        lower = Ctor === Float32Array ? Math.fround(zlo) : zlo,
        upper = Ctor === Float32Array ? Math.fround(zhi) : zhi;
    // A polygon vertex is {o: original index} or {e: [i, j] (i < j), z: plane level}.
    const z = (q) => (q.o !== undefined ? P[3 * q.o + 2] : q.z);
    function index(q) {
        const key = q.o !== undefined ? q.o : N0 + (q.e[0] * N0 + q.e[1]) * 2 + (q.hi ? 1 : 0);
        let k = remap.get(key);
        if (k !== undefined) return k;
        k = pos.length / 3;
        remap.set(key, k);
        if (q.o !== undefined) {
            pos.push(P[3 * q.o], P[3 * q.o + 1], P[3 * q.o + 2]);
            if (T) par.push(T[2 * q.o], T[2 * q.o + 1]);
        } else {
            const [i, j] = q.e,
                zi = P[3 * i + 2],
                t = (q.z - zi) / (P[3 * j + 2] - zi),
                lerp = (a, b) => a + t * (b - a);
            pos.push(lerp(P[3 * i], P[3 * j]), lerp(P[3 * i + 1], P[3 * j + 1]), q.z);
            if (T) par.push(lerp(T[2 * i], T[2 * j]), lerp(T[2 * i + 1], T[2 * j + 1]));
        }
        return k;
    }
    // The original edge a polygon edge lies on (cut edges inside a plane never cross the other plane).
    function edge(A, B) {
        let e;
        if (A.o !== undefined && B.o !== undefined) e = [A.o, B.o];
        else if (A.o === undefined && B.o !== undefined) e = A.e;
        else if (A.o !== undefined) e = B.e;
        else return null;
        return e[0] < e[1] ? e : [e[1], e[0]];
    }
    function clip(poly, level, keepAbove) {
        const res = [],
            inside = (q) => (keepAbove ? z(q) >= level : z(q) <= level);
        for (let k = 0; k < poly.length; k++) {
            const A = poly[k],
                B = poly[(k + 1) % poly.length],
                a = inside(A),
                b = inside(B);
            if (a) res.push(A);
            if (a !== b) {
                const e = edge(A, B);
                if (e) res.push({ e, z: level, hi: !keepAbove });
            }
        }
        return res;
    }
    if (zlo <= zhi)
        for (let t = 0; t + 2 < I.length; t += 3) {
            const tri = [I[t], I[t + 1], I[t + 2]];
            if (!tri.every((k) => Number.isFinite(P[3 * k + 2]))) continue;
            let poly = tri.map((o) => ({ o }));
            poly = clip(poly, lower, true);
            if (poly.length >= 3) poly = clip(poly, upper, false);
            if (poly.length < 3) continue;
            const ids = poly.map(index);
            for (let k = 1; k + 1 < ids.length; k++) out.push(ids[0], ids[k], ids[k + 1]);
        }
    const count = pos.length / 3,
        [lo0, hi0] = mesh.zRange || [-Infinity, Infinity];
    return {
        kind: mesh.kind,
        nu: mesh.nu,
        nv: mesh.nv,
        positions: Ctor.from(pos),
        params: T ? Float32Array.from(par) : null,
        indices: count > 65536 ? Uint32Array.from(out) : Uint16Array.from(out),
        uRange: mesh.uRange,
        vRange: mesh.vRange,
        zRange: [Math.max(lo0, zlo), Math.min(hi0, zhi)]
    };
}

/**
 * Seams of a parametric surface F(u, v) → [x, y, z]: {u, v}, each 'none',
 * 'periodic' (F(u0, v) = F(u1, v)) or 'flip' (F(u0, v) = F(u1, v0 + v1 − v), the Möbius
 * identification; for v: F(u, v0) = F(u0 + u1 − u, v1)). Tested at 9 values of the other
 * parameter with tolerance 1e-6·diag, diag being the diagonal of the bounds of a 9 × 9 sample.
 * Non-finite samples mean 'none'.
 */
export function detectWrap(F, [u0, u1], [v0, v1], { samples = 9 } = {}) {
    const at = (u, v) => {
        try {
            const p = F(u, v);
            return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) ? p : null;
        } catch (e) {
            return null;
        }
    };
    const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity],
        n = samples - 1;
    for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) {
            const p = at(u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * j) / n);
            if (!p) continue;
            for (let k = 0; k < 3; k++) {
                lo[k] = Math.min(lo[k], p[k]);
                hi[k] = Math.max(hi[k], p[k]);
            }
        }
    const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    if (!(diag > 0)) return { u: 'none', v: 'none' };
    const tol = 1e-6 * diag,
        close = (a, b) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol,
        every = (test) => {
            for (let k = 0; k <= n; k++) if (!test(k / n)) return false;
            return true;
        };
    const side = (A, a0, a1, b0, b1) => {
        // A(a, b): the point with the seam parameter a and the other parameter b.
        if (every((s) => close(A(a0, b0 + (b1 - b0) * s), A(a1, b0 + (b1 - b0) * s)))) return 'periodic';
        if (every((s) => close(A(a0, b0 + (b1 - b0) * s), A(a1, b1 - (b1 - b0) * s)))) return 'flip';
        return 'none';
    };
    return {
        u: side((a, b) => at(a, b), u0, u1, v0, v1),
        v: side((a, b) => at(b, a), v0, v1, u0, u1)
    };
}
