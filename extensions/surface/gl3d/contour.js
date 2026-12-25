/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Level curves by marching triangles, chained into polylines. Pure.
//
// The input is any triangle mesh `{positions, indices, params?, kind?, uRange?, vRange?}`
// with array-like positions (Float32Array meshes from mesh.js, or Float64 arrays
// supplied by the caller). Each triangle edge whose end points lie on
// different sides of the level gets one crossing; "z ≥ level" counts as above. The crossing
// of an edge is keyed by its sorted vertex-index pair and computed from the lower index to
// the higher, so the two triangles sharing an edge share the exact same point, and the
// per-triangle segments chain through those keys into polylines. Every crossing point has
// z = level exactly.

// Opposite edges of a periodic or flipped lattice may differ by roundoff.
// Give coincident vertices the same side of every level before marching,
// retaining both parameter charts and leaving the rendering mesh intact.
function alignSeams(mesh) {
    const { nu, nv, positions } = mesh;
    if (mesh.kind !== 'parametric' || !(nu > 0 && nv > 0) || positions.length !== 3 * (nu + 1) * (nv + 1)) return mesh;
    let copy;
    const align = (n, first, last) => {
        for (const flip of [false, true]) {
            let k = 0;
            for (; k <= n; k++) {
                const a = 3 * first(flip ? n - k : k), b = 3 * last(k);
                if (![0, 1, 2].every((c) => Math.abs(positions[a + c] - positions[b + c]) <= tol)) break;
            }
            if (k <= n) continue;
            copy ??= positions.slice();
            for (k = 0; k <= n; k++) {
                const a = 3 * first(flip ? n - k : k);
                copy.copyWithin(3 * last(k), a, a + 3);
            }
            return;
        }
    };
    // Scale to the mesh itself, independent of its distance from the origin.
    let extent = 0;
    for (let c = 0; c < 3; c++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = c; i < positions.length; i += 3) {
            if (!Number.isFinite(positions[i])) continue;
            lo = Math.min(lo, positions[i]);
            hi = Math.max(hi, positions[i]);
        }
        extent = Math.max(extent, hi - lo);
    }
    const tol = 1e-9 * extent, w = nu + 1;
    align(nv, (j) => j * w, (j) => j * w + nu);
    align(nu, (i) => i, (i) => nv * w + i);
    return copy ? { ...mesh, positions: copy } : mesh;
}

/**
 * @param {{positions: ArrayLike<number>, indices: ArrayLike<number>, params?: ArrayLike<number>|null,
 *          kind?: string, uRange?: number[], vRange?: number[]}} mesh
 * @param {number} level
 * @param {{z?: number|null}} [opts] z: a number gives every output point that z (floor copies)
 * @returns {{points: number[][], closed: boolean}[]} points are [x, y, z, u, v]; u, v are the
 *   surface parameters (de-normalised; x, y for graphs); closed loops repeat point 0 at the end.
 */
export function contourLines(mesh, level, { z = null } = {}) {
    if (!Number.isFinite(level)) return [];
    mesh = alignSeams(mesh);
    const { positions: P, indices: I } = mesh,
        builder = contourBuilder(mesh, level, z);
    for (let t = 0; t + 2 < I.length; t += 3) {
        const a = I[t],
            b = I[t + 1],
            c = I[t + 2],
            za = P[3 * a + 2],
            zb = P[3 * b + 2],
            zc = P[3 * c + 2];
        if (!(Number.isFinite(za) && Number.isFinite(zb) && Number.isFinite(zc))) continue;
        const A = za >= level,
            B = zb >= level,
            C = zc >= level;
        if (A === B && B === C) continue;
        builder.add(a, b, c, A, B, C);
    }
    return builder.lines();
}

/** Traces multiple levels in one pass through the triangles, returning line arrays in input order. */
export function contourLinesForLevels(mesh, levels) {
    if (levels.length === 1) return [contourLines(mesh, levels[0])];
    mesh = alignSeams(mesh);
    const result = Array.from(levels, () => []),
        ordered = [];
    for (let i = 0; i < levels.length; i++) {
        const level = levels[i];
        if (Number.isFinite(level)) ordered.push({ level, i, builder: contourBuilder(mesh, level, null) });
    }
    if (!ordered.length) return result;
    ordered.sort((a, b) => a.level - b.level);

    const { positions: P, indices: I } = mesh,
        bands = new Int32Array(P.length / 3);
    // Each vertex records the number of levels at or below its height. The triangles
    // can then select exactly the levels they cross without testing them one by one.
    for (let i = 0; i < bands.length; i++) {
        const height = P[3 * i + 2];
        if (!Number.isFinite(height)) {
            bands[i] = -1;
            continue;
        }
        let lo = 0,
            hi = ordered.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (ordered[mid].level <= height) lo = mid + 1;
            else hi = mid;
        }
        bands[i] = lo;
    }
    for (let t = 0; t + 2 < I.length; t += 3) {
        const a = I[t],
            b = I[t + 1],
            c = I[t + 2],
            A = bands[a],
            B = bands[b],
            C = bands[c];
        if (A === B && B === C) continue;
        const first = Math.min(A, B, C);
        if (!(first >= 0)) continue;
        const end = Math.max(A, B, C);
        for (let k = first; k < end; k++) ordered[k].builder.add(a, b, c, A > k, B > k, C > k);
    }
    for (const { i, builder } of ordered) result[i] = builder.lines();
    return result;
}

function contourBuilder(mesh, level, z) {
    const P = mesh.positions,
        T = mesh.params,
        graph = mesh.kind === 'graph' || !T,
        [u0, u1] = mesh.uRange || [0, 1],
        [v0, v1] = mesh.vRange || [0, 1],
        outZ = typeof z === 'number' ? z : level,
        N = P.length / 3,
        crossings = new Map(), // edge key → point index
        points = [],
        segA = [],
        segB = []; // segment s joins crossings segA[s] and segB[s]

    function crossing(i, j) {
        if (i > j) [i, j] = [j, i];
        const key = i * N + j;
        let k = crossings.get(key);
        if (k !== undefined) return k;
        const zi = P[3 * i + 2],
            t = (level - zi) / (P[3 * j + 2] - zi),
            lerp = (a, b) => a + t * (b - a);
        const x = lerp(P[3 * i], P[3 * j]),
            y = lerp(P[3 * i + 1], P[3 * j + 1]);
        const u = graph ? x : u0 + lerp(T[2 * i], T[2 * j]) * (u1 - u0),
            v = graph ? y : v0 + lerp(T[2 * i + 1], T[2 * j + 1]) * (v1 - v0);
        k = points.length;
        points.push([x, y, outZ, u, v]);
        crossings.set(key, k);
        return k;
    }

    function add(a, b, c, A, B, C) {
        // Exactly two edges cross; keep the triangle's edge order (ab, bc, ca).
        if (A !== B) {
            segA.push(crossing(a, b));
            segB.push(B !== C ? crossing(b, c) : crossing(c, a));
        } else {
            segA.push(crossing(b, c));
            segB.push(crossing(c, a));
        }
    }
    return { add, lines: () => chain(points, segA, segB) };
}

// Chains segments that share crossing indices into polylines. Open chains start at
// crossings used by one segment (boundary or invalid neighbour); the remaining segments
// form closed loops. Afterwards open chains whose end points coincide in space (parameter
// seams of closed parametric surfaces) are joined.
function chain(points, segA, segB) {
    const S = segA.length,
        at = new Map(); // crossing → segments
    const link = (k, s) => {
        const list = at.get(k);
        if (list) list.push(s);
        else at.set(k, [s]);
    };
    for (let s = 0; s < S; s++) {
        link(segA[s], s);
        link(segB[s], s);
    }
    const used = new Uint8Array(S),
        lines = [];
    function walk(s, from) {
        const ids = [from];
        let k = from;
        for (;;) {
            used[s] = 1;
            k = segA[s] === k ? segB[s] : segA[s];
            ids.push(k);
            const next = (at.get(k) || []).find((q) => !used[q]);
            if (next === undefined) break;
            s = next;
        }
        return ids;
    }
    // Open chains first, in segment order, starting at an end crossing.
    for (let s = 0; s < S; s++) {
        if (used[s]) continue;
        let start = -1;
        if (at.get(segA[s]).length === 1) start = segA[s];
        else if (at.get(segB[s]).length === 1) start = segB[s];
        if (start < 0) continue;
        lines.push({ ids: walk(s, start), closed: false });
    }
    // Closed loops (and leftovers of non-manifold meshes).
    for (let s = 0; s < S; s++) {
        if (used[s]) continue;
        const ids = walk(s, segA[s]);
        lines.push({ ids, closed: ids.length > 2 && ids[0] === ids[ids.length - 1] });
    }
    let out = lines.map(({ ids, closed }) => ({ points: ids.map((k) => points[k]), closed }));
    out = joinSeams(out);
    return out.map(({ points: pts, closed }) => ({ points: pts.map((p) => p.slice()), closed }));
}

function joinSeams(lines) {
    const open = lines.filter((l) => !l.closed),
        loops = lines.filter((l) => l.closed);
    if (!open.length) return lines;
    let extent = 0;
    for (const l of open) for (const p of l.points) extent = Math.max(extent, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
    const tol = 1e-9 * (1 + extent),
        same = (p, q) => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol && Math.abs(p[2] - q[2]) <= tol;
    // A glued edge has two parameter values for one spatial point. Keep both, with exactly
    // the same xyz so the zero-length step costs no pixels and does not reset dash phase.
    // The segments on either side now interpolate in their own parameter chart.
    const seam = (p, q) => p[3] === q[3] && p[4] === q[4] ? [] : [[p[0], p[1], p[2], q[3], q[4]]];
    let joined = true;
    while (joined) {
        joined = false;
        for (let i = 0; i < open.length && !joined; i++) {
            const a = open[i];
            if (a.closed) continue;
            if (a.points.length > 2 && same(a.points[0], a.points[a.points.length - 1])) {
                const first = a.points[0], last = a.points.pop();
                a.points.push(...seam(first, last), first);
                a.closed = true;
                joined = true;
                break;
            }
            for (let j = i + 1; j < open.length; j++) {
                const b = open[j];
                if (b.closed) continue;
                const aEnd = a.points[a.points.length - 1],
                    bEnd = b.points[b.points.length - 1];
                let merged = null;
                const aStart = a.points[0], bStart = b.points[0];
                if (same(aEnd, bStart)) merged = a.points.concat(seam(aEnd, bStart), b.points.slice(1));
                else if (same(aEnd, bEnd)) merged = a.points.concat(seam(aEnd, bEnd), b.points.slice(0, -1).reverse());
                else if (same(aStart, bEnd)) merged = b.points.concat(seam(bEnd, aStart), a.points.slice(1));
                else if (same(aStart, bStart)) merged = b.points.slice(1).reverse().concat(seam(aStart, bStart), a.points);
                if (merged) {
                    a.points = merged;
                    open.splice(j, 1);
                    joined = true;
                    break;
                }
            }
        }
    }
    return open.concat(loops);
}

/**
 * The `grid.contour()` format: the first `dims` coordinates of each point, with one
 * `null` after each polyline. Closed loops already repeat their first point.
 * @returns {Array<number[]|null>}
 */
export function toNaNSeparated(lines, { dims = 3 } = {}) {
    const out = [];
    for (const line of lines) {
        for (const p of line.points) out.push(p.slice(0, dims));
        out.push(null);
    }
    return out;
}

/**
 * raw = (hi − lo) / parts; the smallest m·10^⌊log10 raw⌋ ≥ raw with
 * m ∈ {1, 2, 2.5, 5, 10}. 0 for an empty or invalid range.
 */
export function niceStep(lo, hi, parts = 12) {
    const raw = (hi - lo) / parts;
    if (!(raw > 0) || !Number.isFinite(raw)) return 0;
    const base = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
}

/**
 * Contour levels. `spec` is a count (multiples of niceStep(lo, hi, count) from
 * ⌈lo/step⌉·step while < hi, at most count + 4), an explicit array, or a function
 * (lo, hi) → array. Non-finite entries are dropped.
 * @returns {number[]}
 */
export function levelsFor(lo, hi, spec = 12) {
    if (typeof spec === 'function') spec = spec(lo, hi);
    if (Array.isArray(spec) || ArrayBuffer.isView(spec)) return Array.from(spec, Number).filter(Number.isFinite);
    const count = Number(spec);
    if (!(count > 0)) return [];
    const step = niceStep(lo, hi, count);
    if (!(step > 0)) return [];
    const levels = [];
    for (let i = 0; i <= count + 3; i++) {
        const z = (Math.ceil(lo / step) + i) * step;
        if (z >= hi) break;
        levels.push(z);
    }
    return levels;
}
