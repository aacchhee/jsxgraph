/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// GL draw and depth/uv readback passes.
//
// createRenderer(gl, caps) owns the programs, the per-drawable GPU buffers and
// one offscreen framebuffer. It knows nothing about the board: GLLayer passes
// itself (for its drawable list, occluder set, display scale and dpr) and the
// matrix from projection.glMatrix.
//
// Drawables are read through these members only:
//   id, version, kind 'surface' | 'lines', opacity, occluder, visible (optional, default true),
//   mesh()  → surface: Mesh {positions, params, indices, zRange}
//             lines:   {positions, indices /* LINES pairs */, triangles? /* optional fill, TRIANGLES */}
//   style() → {ramp, colorRange, color, colors, backColor, clip, wire, lighting, polygonOffset, lineColor, lineWidth}
// Colours are 0..1 floats; arrays whose largest value exceeds 1 are taken as 0..255.
// For a lines drawable `color` is the fill colour of `triangles`, `lineColor` the line colour.
import { CUTS, DIVIDERS, link, SHADERS } from './programs.js';
import { rampFloat32 } from './colors.js';
import { vertexNormals } from './mesh.js';

// Light direction of the surface shader, in display space.
const LIGHT = (() => {
    const l = [-0.5, -0.32, 1],
        n = Math.hypot(...l);
    return l.map((x) => x / n);
})();


function unit(values, length) {
    if (!values) return null;
    let max = 0;
    for (let i = 0; i < values.length; i++) if (values[i] > max) max = values[i];
    const out = new Float32Array(length ?? values.length);
    const k = max > 1 ? 1 / 255 : 1;
    for (let i = 0; i < out.length; i++) out[i] = (values[i] ?? 0) * k;
    return out;
}

// Component bounds for interpolation at a partially covered pixel. A surface
// with vertex colours has no height ramp, so its first two stops are available.
function colorBounds(data, positions) {
    const stops = new Float32Array(15);
    // The sampler marks unused vertices with NaNs. Their zero-filled colours
    // must not lower the bounds, even when the first vertex is missing.
    let first = 0;
    while (first < data.length && !Number.isFinite(positions[first])) first += 3;
    stops.set(data.subarray(first, first + 3));
    stops.set(data.subarray(first, first + 3), 3);
    for (let i = first + 3; i < data.length; i += 3) {
        if (!Number.isFinite(positions[i])) continue;
        for (let k = 0; k < 3; k++) {
            const v = data[i + k];
            if (v < stops[k]) stops[k] = v;
            if (v > stops[k + 3]) stops[k + 3] = v;
        }
    }
    return stops;
}

// Determinant of a column-major 4×4 matrix. Its sign is the orientation of the projective map
// in front of the camera (w > 0): det < 0 for the usual right-handed world → GL clip space, where
// a triangle that winds counter-clockwise around its normal faces the viewer when it winds
// counter-clockwise in window space (gl_FrontFacing).
export function det4(m) {
    const a = (r, c) => m[c * 4 + r];
    const s0 = a(0, 0) * a(1, 1) - a(1, 0) * a(0, 1),
        s1 = a(0, 0) * a(1, 2) - a(1, 0) * a(0, 2),
        s2 = a(0, 0) * a(1, 3) - a(1, 0) * a(0, 3),
        s3 = a(0, 1) * a(1, 2) - a(1, 1) * a(0, 2),
        s4 = a(0, 1) * a(1, 3) - a(1, 1) * a(0, 3),
        s5 = a(0, 2) * a(1, 3) - a(1, 2) * a(0, 3),
        c5 = a(2, 2) * a(3, 3) - a(3, 2) * a(2, 3),
        c4 = a(2, 1) * a(3, 3) - a(3, 1) * a(2, 3),
        c3 = a(2, 1) * a(3, 2) - a(3, 1) * a(2, 2),
        c2 = a(2, 0) * a(3, 3) - a(3, 0) * a(2, 3),
        c1 = a(2, 0) * a(3, 2) - a(3, 0) * a(2, 2),
        c0 = a(2, 0) * a(3, 1) - a(3, 0) * a(2, 1);
    return s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0;
}

function rgb(color, fallback) {
    if (!color) return fallback;
    const c = unit(color, 3);
    return [c[0], c[1], c[2]];
}

/** Occluders enter the depth and uv passes: occluder === true, or 'auto' with opacity ≥ 0.75. */
export function isOccluder(drawable) {
    if (!drawable || drawable.kind === 'lines' || drawable.visible === false) return false;
    const o = drawable.occluder;
    return o === true || (o === 'auto' && (drawable.opacity ?? 1) >= 0.75);
}

function centroidOf(positions) {
    let x = 0,
        y = 0,
        z = 0,
        n = 0;
    for (let i = 0; i + 2 < positions.length; i += 3) {
        const a = positions[i],
            b = positions[i + 1],
            c = positions[i + 2];
        if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
            x += a;
            y += b;
            z += c;
            n++;
        }
    }
    return n ? [x / n, y / n, z / n] : null;
}

// NDC z of a world point under a column-major matrix.
function ndcZ(m, p) {
    const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
        w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return z / w;
}

// ---- Painting order of translucent surfaces (WebGL 2; see plan) ----

const vector = (f) => [f(0), f(1), f(2)],
    clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi),
    // How far a box with these sizes reaches along a normal
    along = (normal, box) => Math.abs(normal[0]) * box[0] + Math.abs(normal[1]) * box[1] + Math.abs(normal[2]) * box[2];

// The eye as a homogeneous world point: the matrix maps it to (0, 0, -c, 0) with c > 0. With a central
// projection w is 1. With a parallel projection w is 0 and xyz points towards the viewer.
export function eyeOf(m) {
    const a = (r, c) => m[c * 4 + r],
        e = [0, 1, 2, 3].map((i) => {
            const [p, q, s] = [0, 1, 2, 3].filter((c) => c !== i);
            return (
                (i % 2 ? 1 : -1) *
                (a(0, p) * (a(1, q) * a(3, s) - a(1, s) * a(3, q)) -
                    a(0, q) * (a(1, p) * a(3, s) - a(1, s) * a(3, p)) +
                    a(0, s) * (a(1, p) * a(3, q) - a(1, q) * a(3, p)))
            );
        }),
        z = a(2, 0) * e[0] + a(2, 1) * e[1] + a(2, 2) * e[2] + a(2, 3) * e[3],
        k = e[3] ? 1 / e[3] : z > 0 ? -1 : 1;
    return e.map((v) => v * k);
}

// The plane [nx, ny, nz, d] (unit normal) of a flat mesh, else null: the plane through three points far from each
// other, when no point is farther from it than the tolerance (see shapeOf).
function planeOf(p, ext, tol) {
    // In parts of the box, so that the units of the axes do not matter
    const [a, b, c] = ext.map((v) => 1 / (v || 1));
    let i = 0,
        k = 0,
        most = 0,
        nx = 0,
        ny = 0,
        nz = 0;
    // Points that no triangle uses are NaN; no comparison with them is true.
    while (i < p.length && p[i] !== p[i]) i += 3;
    const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
    for (let o = i; o < p.length; o += 3) {
        const d = (a * (p[o] - x)) ** 2 + (b * (p[o + 1] - y)) ** 2 + (c * (p[o + 2] - z)) ** 2;
        if (d > most) {
            most = d;
            k = o;
        }
    }
    const ux = a * (p[k] - x),
        uy = b * (p[k + 1] - y),
        uz = c * (p[k + 2] - z);
    most = 0;
    for (let o = i; o < p.length; o += 3) {
        const vx = a * (p[o] - x),
            vy = b * (p[o + 1] - y),
            vz = c * (p[o + 2] - z),
            mx = uy * vz - uz * vy,
            my = uz * vx - ux * vz,
            mz = ux * vy - uy * vx,
            d = mx * mx + my * my + mz * mz;
        if (d > most) {
            most = d;
            nx = mx;
            ny = my;
            nz = mz;
        }
    }
    if (!most) return null;
    const f = 1 / Math.hypot(a * nx, b * ny, c * nz);
    nx *= a * f;
    ny *= b * f;
    nz *= c * f;
    const d = -(nx * x + ny * y + nz * z),
        rough = along([nx, ny, nz], tol);
    for (let o = i; o < p.length; o += 3) if (Math.abs(nx * p[o] + ny * p[o + 1] + nz * p[o + 2] + d) > rough) return null;
    return [nx, ny, nz, d];
}

// The grid of a lattice mesh whose points lie over a rectangular grid in two world axes A and B, so that it is a
// height field in the third one, C: {A, B, C, a, b: the grid lines, tri: for the two triangles of each cell, is it
// there (1)?, holes: is one of them missing?}. Null for other meshes. Every function graph has it. `last`: the grid of
// the mesh before, if it has the same triangles.
function gridOf(mesh, p, last) {
    const idx = mesh.indices,
        nu = mesh.nu,
        nv = mesh.nv,
        W = nu + 1;
    if (!(nu >= 1 && nv >= 1) || p.length !== 3 * W * (nv + 1) || !idx) return null;
    // The triangles of the cell at p are (p, p+1, p+W) and (p+1, p+W+1, p+W), cell after cell; some may be left out.
    const tri = last ? last.tri : new Uint8Array(2 * nu * nv);
    let t = last ? idx.length : 0;
    for (let j = 0, n = 0; j < nv && !last; j++)
        for (let i = 0, p = j * W; i < nu; i++, p++, n += 2) {
            if (idx[t] === p && idx[t + 1] === p + 1 && idx[t + 2] === p + W) {
                tri[n] = 1;
                t += 3;
            }
            if (idx[t] === p + 1 && idx[t + 1] === p + W + 1 && idx[t + 2] === p + W) {
                tri[n + 1] = 1;
                t += 3;
            }
        }
    if (t < idx.length) return null;
    // Lines without a point, at a hole of the surface: evenly between their neighbours, or on with the last step.
    const fill = (c) => {
        for (let i = 0; i < c.length; i++) {
            let j = i;
            while (j < c.length && c[j] !== c[j]) j++;
            if (j === i) continue;
            const step = !i ? c[j + 1] - c[j] : j < c.length ? (c[j] - c[i - 1]) / (j - i + 1) : c[i - 1] - c[i - 2],
                from = i ? c[i - 1] : c[j] - (j + 1) * step;
            for (let k = i; k < j; k++) c[k] = from + (k - i + 1) * step;
        }
        return c;
    };
    const rising = (c) => c.every((v, i) => !i || (v - c[i - 1]) * (c[1] - c[0]) > 0);
    for (const [A, B] of [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]]) {
        const a = new Float64Array(W).fill(NaN),
            b = new Float64Array(nv + 1).fill(NaN);
        let ok = true;
        for (let j = 0, o = 0; ok && j <= nv; j++)
            for (let i = 0; i < W; i++, o += 3) {
                const x = p[o + A],
                    y = p[o + B];
                if (x !== x || y !== y) continue;
                if (a[i] !== a[i]) a[i] = x;
                if (b[j] !== b[j]) b[j] = y;
                if (a[i] !== x || b[j] !== y) {
                    ok = false;
                    break;
                }
            }
        if (ok && rising(fill(a)) && rising(fill(b))) return { A, B, C: 3 - A - B, a, b, tri, holes: idx.length < 3 * tri.length };
    }
    return null;
}

function sameList(a, b) {
    if (a === b || a.length !== b.length) return a === b;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

// The points of a grid mesh with holes, with a point also where no triangle uses it: any height will do, but the lines of
// the grid must be there, and a number at all.
function filled({ A, B, C, a, b }, p) {
    const q = p.slice(),
        some = p.find((v, o) => o % 3 === C && v === v);
    for (let k = 0; k < q.length / 3; k++) {
        if (q[3 * k] === q[3 * k]) continue;
        q[3 * k + A] = a[k % a.length];
        q[3 * k + B] = b[Math.floor(k / a.length)];
        q[3 * k + C] = some;
    }
    return q;
}

// Do two grids have the same lines? Then their surfaces can be woven (see weaveGraphs).
function sameLines(s, t) {
    const same = (c, d) => c.length === d.length && c.every((x, i) => Math.abs(x - d[i]) <= 1e-4 * Math.abs(c[1] - c[0]));
    return s.A === t.A && s.B === t.B && same(s.a, t.a) && same(s.b, t.b);
}

// Far-to-near order of the cells along one axis of a grid. `c` are the grid lines, x / w is the eye (w = 0: at
// infinity towards x). Cells come nearer towards the eye from both sides; the cell under the eye is last.
function sweep(c, x, w) {
    const n = c.length - 1,
        up = c[n] > c[0],
        seq = [];
    let at = w || (x > 0) === up ? n - 1 : 0;
    if (w) for (at = 0; at < n - 1 && (up ? c[at + 1] < x : c[at + 1] > x); ) at++;
    for (let i = 0; i < at; i++) seq.push(i);
    for (let i = n - 1; i >= at; i--) seq.push(i);
    return seq;
}

/**
 * The index list that paints a grid mesh from far to near for an eye (see gridOf and eyeOf). A line of sight passes over
 * the triangles of the grid in a fixed order, whatever the heights are, so painting in this order is right for every pixel
 * and for any number of sheets. Nothing is sorted, and the list stays good when the heights change.
 *
 * Several meshes over the same grid are painted in one list. Over one triangle of the grid each has a flat piece. The
 * piece of the last mesh divides the others: first comes what lies behind its plane, then the piece, then what lies in
 * front; and both of these parts are divided by the last mesh but one in the same way. So with n meshes there are
 * 2^n - 1 triangles over each triangle of the grid. The first mesh is drawn in 2^(n-1) copies, the last one in one. Each
 * copy holds one side of the later meshes: bit i of its number is 1 if it is cut to what lies above the mesh i + 1 places
 * later, 0 below (JXG_WOVEN in programs.js). `below[i]`: for each triangle of mesh i + 1, is it seen from below (1)? Then
 * what lies above it is behind it. The number of a vertex is its number in the mesh + (number of the mesh + n * copy) *
 * vertices of a mesh.
 *
 * Meshes that do not cross need no cuts: with `below` for each of them, and `grids` in the order of their heights, there is one
 * triangle for each mesh. First come those that are seen from above, from the lowest to the highest one, then those that are
 * seen from below, from the highest to the lowest one.
 *
 * Returns {list, count, changed}: count indices in the list. `old`: the last result; its list is used again.
 */
export function paintOrder(grids, eye, below = [], old = null) {
    const { A, B, a, b } = grids[0],
        n = grids.length,
        stack = n > 1 && below.length === n,
        turns = grids.map((_, k) => k),
        copies = stack ? 1 : 2 ** (n - 1),
        W = a.length,
        nu = W - 1,
        points = W * b.length,
        ea = eye[A],
        eb = eye[B],
        w = eye[3],
        columns = sweep(a, ea, w),
        // Place k = 1, 2, ... holds the mesh whose number is the number of zero bits at the end of k. from: its first
        // vertex for each combination of the sides from which the later meshes are seen.
        places = Array.from({ length: stack ? n : 2 ** n - 1 }, (_, k) => {
            const mesh = stack ? k : 31 - Math.clz32((k + 1) & -(k + 1));
            return {
                tri: grids[mesh].tri,
                from: Array.from({ length: copies }, (_, sides) => points * (mesh + (stack ? 0 : n * (((k + 1) >> (mesh + 1)) ^ (sides >> mesh)))))
            };
        }),
        Type = points * n * copies > 65535 ? Uint32Array : Uint16Array,
        size = 6 * nu * (b.length - 1) * places.length,
        fits = old?.list instanceof Type && old.list.length === size,
        list = fits ? old.list : new Type(size);
    let count = 0,
        changed = !fits;
    for (const j of sweep(b, eb, w))
        for (const i of columns) {
            // Of the two triangles of a cell, the one on the eye's side of their common edge is the nearer one.
            const da = a[i + 1] - a[i],
                db = b[j + 1] - b[j],
                first = (-da * (eb - b[j] * w) - db * (ea - a[i + 1] * w)) * da * db > 0 ? 1 : 0;
            for (let t = 0; t < 2; t++) {
                const second = t ? 1 - first : first,
                    o = 2 * (j * nu + i) + second;
                let sides = 0;
                if (stack) for (let k = 0, first = 0, last = n - 1; k < n; k++) turns[below[k][o] ? last-- : first++] = k;
                else for (let k = 0; k < n - 1; k++) sides |= below[k][o] << k;
                for (let k = 0; k < places.length; k++) {
                    const place = places[stack ? turns[k] : k];
                    if (!place.tri[o]) continue;
                    const p = place.from[sides] + j * W + i;
                    if (list[count] !== p + second || list[count + 2] !== p + W) changed = true;
                    list[count] = p + second;
                    list[count + 1] = p + 1 + second * W;
                    list[count + 2] = p + W;
                    count += 3;
                }
            }
        }
    return { list, count, changed: changed || count !== old.count };
}

const BUCKETS = 4096;
const starts = new Uint32Array(BUCKETS + 1);
/**
 * The index list that paints the triangles of any mesh from far to near by the mean depth of their corners. That is right as
 * long as the sheets of the surface are farther apart, where one hides the other, than its triangles are large. Measured for
 * tori, helicoids, tubes, Klein bottles and surfaces of revolution: right in at least 99.9 % of the pixels from 24 x 12 cells on.
 * It depends on the points and on the camera. Returns the same as paintOrder.
 */
export function depthOrder({ indices: idx }, p, m, old) {
    const n = idx.length / 3,
        points = p.length / 3,
        Type = points > 65535 ? Uint32Array : Uint16Array,
        fits = old?.depth?.length === points && old.list.length === idx.length,
        { list, depth, place } = fits ? old : { list: new Type(3 * n), depth: new Float32Array(points), place: new Uint16Array(n) };
    let near = Infinity,
        far = -Infinity,
        changed = !fits;
    for (let i = 0, o = 0; i < points; i++, o += 3) {
        const x = p[o],
            y = p[o + 1],
            z = p[o + 2],
            d = (m[2] * x + m[6] * y + m[10] * z + m[14]) / (m[3] * x + m[7] * y + m[11] * z + m[15]);
        depth[i] = d;
        if (d < near) near = d;
        if (d > far) far = d;
    }
    // Counting: how many triangles are in each slice of depth, the farthest slice first; then where each slice starts.
    const scale = (BUCKETS - 1) / (3 * (far - near) || 1);
    starts.fill(0);
    for (let t = 0, i = 0; t < n; t++, i += 3) {
        place[t] = Math.max(0, scale * (3 * far - depth[idx[i]] - depth[idx[i + 1]] - depth[idx[i + 2]]));
        starts[place[t] + 1]++;
    }
    for (let k = 0; k < BUCKETS; k++) starts[k + 1] += starts[k];
    for (let t = 0, i = 0; t < n; t++, i += 3) {
        const o = 3 * starts[place[t]]++;
        if (list[o] !== idx[i] || list[o + 1] !== idx[i + 1] || list[o + 2] !== idx[i + 2]) {
            list[o] = idx[i];
            list[o + 1] = idx[i + 1];
            list[o + 2] = idx[i + 2];
            changed = true;
        }
    }
    return { list, count: 3 * n, changed, depth, place };
}

// What the painting order needs to know about the mesh of a surface: its box, its plane or its grid if it has one, and `sides`: what
// is known about others next to it. `old`: the same for the data before; its grid stays if it still fits, and so do the lists for it.
export function shapeOf(mesh, p, old) {
    const lo = [0, 0, 0],
        hi = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
        let l = Infinity,
            h = -Infinity;
        for (let o = c; o < p.length; o += 3) {
            const v = p[o];
            if (v < l) l = v;
            if (v > h) h = v;
        }
        lo[c] = l;
        hi[c] = h;
    }
    // The axes may have very different units, so each one has a size and a tolerance of its own.
    const ext = vector((c) => hi[c] - lo[c]),
        tol = vector((c) => TOUCH * ext[c] + 2 ** -22 * Math.max(Math.abs(lo[c]), Math.abs(hi[c]))),
        some = !!mesh.indices && Math.max(...ext) > 0,
        plane = some ? planeOf(p, ext, tol) : null,
        last = old?.grid;
    let grid = some && !plane ? gridOf(mesh, p, mesh.reuses && old?.indices === mesh.indices && last) : null;
    if (grid && last && sameLines(grid, last) && sameList(grid.tri, last.tri)) grid = last;
    return { lo, hi, ext, tol, plane, grid, indices: mesh.indices, sides: new WeakMap() };
}

// What is known about a surface T next to S, kept until the data of one of them change.
function beside(S, T) {
    let known = S.shape.sides.get(T);
    if (known?.changed !== T.changed) S.shape.sides.set(T, (known = { changed: T.changed }));
    return known;
}

// Do two boxes touch each other?
const touch = (s, t) => [0, 1, 2].every((c) => s.lo[c] <= t.hi[c] && t.lo[c] <= s.hi[c]);

// Are two planes parallel, as seen in a box with the sizes `ext`? 1: with normals to the same side, -1: to opposite sides, 0: no.
function parallel(p, q, ext) {
    const s = vector((c) => p[c] * ext[c]),
        t = vector((c) => q[c] * ext[c]),
        d = (s[0] * t[0] + s[1] * t[1] + s[2] * t[2]) / (Math.hypot(...s) * Math.hypot(...t));
    return Math.abs(d) > 1 - 1e-12 ? Math.sign(d) : 0;
}

// Two surfaces touch if they come no farther than this part of their box on the other side of each other.
const TOUCH = 1e-6;

/**
 * Which of two curved surfaces can be painted whole before the other, so that every line of sight is right? -1: S, 1: T,
 * 0: any of them, null: neither, they cross or lie over each other in turns, or nothing is known.
 * `S`, `T`: records with shape and positions. What does not depend on the eye is kept until their data change.
 */
export function before(S, T, eye) {
    const s = S.shape,
        t = T.shape;
    // Their boxes lie side by side: the one on the side of the eye is the nearer one. If that is not the same one along two axes, no
    // line of sight meets both.
    let near = null;
    for (let c = 0; c < 3; c++) {
        const tol = Math.max(s.tol[c], t.tol[c]),
            side = s.hi[c] <= t.lo[c] + tol ? -Math.sign(eye[c] - eye[3] * s.hi[c]) : t.hi[c] <= s.lo[c] + tol ? Math.sign(eye[c] - eye[3] * t.hi[c]) : near;
        near = near === null || near === side ? side : 0;
    }
    if (near !== null) return near;
    // Graphs over the same grid, one over the other one, and one of them with a single sheet, seen from above or from below:
    // then all of the other one lies before it, or behind it.
    if (!s.grid || !t.grid || !sameLines(s.grid, t.grid)) return null;
    return -above(S, T) * (sheetOf(S, eye) || sheetOf(T, eye)) || null;
}

// Of two surfaces over the same grid, is T higher (1) or lower (-1) than S, or do they cross (0)? If they are the same, the one
// of the higher rank (see plan) counts as the higher one.
function above(S, T) {
    const known = beside(S, T);
    if (known.lo === undefined) {
        // The lowest and the highest height of T over S, 0 at most and at least
        const p = S.positions,
            q = T.positions,
            C = S.shape.grid.C,
            tol = Math.max(S.shape.tol[C], T.shape.tol[C]);
        let lo = -tol,
            hi = tol;
        for (let o = C; o < p.length; o += 3) {
            const d = q[o] - p[o];
            if (d < lo) lo = d;
            if (d > hi) hi = d;
        }
        known.lo = lo + tol;
        known.hi = hi - tol;
    }
    return known.lo < 0 && known.hi > 0 ? 0 : Math.sign(known.lo + known.hi) || (S.rank < T.rank ? 1 : -1);
}

// Which part of the points of graph T lies below, and which part above the triangles of graph S? Asked at up to 50 x 50 points, and
// not further when both parts are large. All of them (Infinity) if one lies farther away than the triangles of S are from a smooth
// surface: then the two really cross.
function heights(S, T) {
    const p = S.positions,
        q = T.positions,
        { a, b, C } = S.shape.grid,
        t = T.shape.grid,
        W = 3 * a.length,
        tol = Math.max(S.shape.tol[C], T.shape.tol[C]),
        // Up to 50 of the lines d of T: i, k, x: its number, that of the line of S before it (one of c), and where between two lines
        // of S it is, 0 to 1
        between = (c, d) => {
            const found = [],
                most = Math.min(d.length - 1, 49);
            for (let l = 0; l <= most; l++) {
                const i = Math.round((l * (d.length - 1)) / most),
                    at = (v) => (v - d[i]) * (c[1] - c[0]),
                    k = at(c[0]) > 0 ? -1 : c.findIndex((v, m) => m && at(v) >= 0) - 1;
                if (k >= 0) found.push({ i, k, x: (d[i] - c[k]) / (c[k + 1] - c[k]) });
            }
            return found;
        },
        // How far are the triangles of the cell at point o of S from a smooth surface? As the second differences there or beside it.
        far = (o, m, n) => {
            const e = clamp(n * W, W, W * (b.length - 2)) + clamp(3 * m, 3, W - 6) + C;
            return tol + (Math.abs(p[e - 3] - 2 * p[e] + p[e + 3]) + Math.abs(p[e - W] - 2 * p[e] + p[e + W])) / 4 + Math.abs(p[o] - p[o + 3] - p[o + W] + p[o + W + 3]) / 2;
        },
        columns = between(a, t.a);
    let all = 0,
        below = 0,
        above = 0;
    for (const { i: j, k: n, x: y } of between(b, t.b)) {
        for (const { i, k: m, x } of columns) {
            const o = n * W + 3 * m + C,
                u = p[o + 3],
                v = p[o + W],
                w = p[o + W + 3],
                d = q[3 * (j * t.a.length + i) + C] - (x + y < 1 ? p[o] + x * (u - p[o]) + y * (v - p[o]) : w + (1 - x) * (v - w) + (1 - y) * (u - w));
            if (d === d) all++;
            if (d < -tol) below += below < Infinity && d < -far(o, m, n) ? Infinity : 1;
            if (d > tol) above += above < Infinity && d > far(o, m, n) ? Infinity : 1;
        }
        if (Math.min(below, above) > 25) break;
    }
    return [below / all, above / all];
}

// The same as `above` for any two surfaces: 0 if they are no graphs over the same two axes. If the grid lines are not the same, the
// triangles may cross at so few points that nobody sees it.
function higher(S, T) {
    const s = S.shape.grid,
        t = T.shape.grid;
    if (!s || !t || s.A !== t.A || s.B !== t.B) return 0;
    if (sameLines(s, t)) return above(S, T);
    if (Math.min(s.a.length, s.b.length, t.a.length, t.b.length) < 3) return 0;
    const known = beside(S, T);
    if (known.over === undefined) {
        const [low, high] = heights(S, T),
            [under, over] = Math.min(low, high) < 0.01 ? heights(T, S) : [1, 1];
        known.over = Math.max(low, over) < 0.01 && high + under > 0 ? 1 : Math.max(high, under) < 0.01 && low + over > 0 ? -1 : 0;
    }
    return known.over;
}

// The same as `before` for two graphs over other grid lines, if the one that reaches as far as the other one has a single sheet.
function over(S, T, eye) {
    const s = S.shape,
        t = T.shape,
        side = higher(S, T),
        covers = (g, h) => [s.grid.A, s.grid.B].every((c) => g.lo[c] <= h.lo[c] + 1e-6 * h.ext[c] && g.hi[c] >= h.hi[c] - 1e-6 * h.ext[c]);
    return (side && -side * ((covers(s, t) && sheetOf(S, eye)) || (covers(t, s) && sheetOf(T, eye)))) || null;
}

// Are two eyes the same for a box with the sizes `ext`, up to the rounding of a matrix with 32-bit numbers?
function sameEye(a, b, ext) {
    const size = [...ext.map((v) => v || 1), 1],
        tol = 1e-6 * Math.max(...a.map((v, i) => Math.abs(v) / size[i]));
    return a.every((v, i) => Math.abs(v - b[i]) <= tol * size[i]);
}

/**
 * From which side is each triangle of a grid mesh seen? Returns {below: 1 for each triangle that is seen from below (the side
 * of lower heights), 0 for the others, version: a new number when `below` changes, sheet: 1 if all are seen from above, -1 if
 * all are seen from below, else 0}. It is kept in the record and brought up to date when the data or the eye change.
 */
export function facesFor(rec, eye) {
    const { positions: p, shape } = rec,
        { A, B, C, a, b, tri } = shape.grid,
        w = eye[3],
        up = 3 * a.length;
    if (rec.faces?.below.length !== tri.length) rec.faces = { below: new Uint8Array(tri.length), version: 0 };
    const f = rec.faces,
        below = f.below;
    if (f.changed === rec.changed && sameEye(f.eye, eye, shape.ext)) return f;
    let sum = 0,
        changed = false;
    for (let j = 0, n = 0; j < b.length - 1; j++) {
        const y = (eye[B] - w * b[j]) / (b[j + 1] - b[j]);
        for (let i = 0, o = j * up + C; i < a.length - 1; i++, o += 3, n += 2) {
            // Is the eye under the planes of the two triangles of a cell?
            const x = (eye[A] - w * a[i]) / (a[i + 1] - a[i]),
                z1 = p[o + 3],
                z2 = p[o + up],
                z3 = p[o + up + 3],
                s = tri[n] && eye[C] - w * p[o] < (z1 - p[o]) * x + (z2 - p[o]) * y ? 1 : 0,
                t = tri[n + 1] && eye[C] - w * z3 < (z3 - z2) * (x - w) + (z3 - z1) * (y - w) ? 1 : 0;
            if (below[n] !== s || below[n + 1] !== t) {
                below[n] = s;
                below[n + 1] = t;
                changed = true;
            }
            sum += s + t;
        }
    }
    f.changed = rec.changed;
    f.eye = eye;
    f.sheet = sum === 0 ? 1 : sum === tri.length ? -1 : 0;
    if (changed) f.version++;
    return f;
}

// Is a grid mesh without holes seen from one side only? Then no line of sight meets it twice. 1: from above, -1: from below,
// 0: no.
const sheetOf = (rec, eye) => (rec.shape.grid && !rec.shape.grid.holes ? facesFor(rec, eye).sheet : 0);

// Does T, on one side of all triangles of graph S, lie above it (1) or below it (-1)?
function sideOf(T, S) {
    const { A, B, C, a, b } = S.shape.grid,
        p = S.positions,
        c = T.centroid,
        x = (c[A] - a[0]) / (a[1] - a[0]),
        y = (c[B] - b[0]) / (b[1] - b[0]);
    return Math.sign(c[C] - p[C] - x * (p[3 + C] - p[C]) - y * (p[3 * a.length + C] - p[C]));
}

const PLACES = 48;
/**
 * How often does the line of sight meet a mesh at PLACES x PLACES places all over the canvas? Adds that to the numbers in
 * `count`. `m`: the matrix, column by column.
 */
function countLayers({ indices: idx }, p, m, count) {
    const x = new Float32Array(p.length / 3),
        y = new Float32Array(p.length / 3);
    for (let i = 0, o = 0; i < x.length; i++, o += 3) {
        const a = p[o],
            b = p[o + 1],
            c = p[o + 2],
            k = PLACES / 2 / (m[3] * a + m[7] * b + m[11] * c + m[15]);
        // Odd fractions, so that no edge of a symmetric figure runs through the places
        x[i] = k * (m[0] * a + m[4] * b + m[8] * c + m[12]) + PLACES / 2 - 0.37;
        y[i] = k * (m[1] * a + m[5] * b + m[9] * c + m[13]) + PLACES / 2 - 0.41;
    }
    for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t],
            b = idx[t + 1],
            c = idx[t + 2],
            left = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[c]))),
            right = Math.min(PLACES - 1, Math.max(x[a], x[b], x[c]));
        if (left > right) continue;
        const top = Math.min(PLACES - 1, Math.max(y[a], y[b], y[c]));
        for (let j = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[c]))); j <= top; j++)
            for (let i = left; i <= right; i++) {
                const u = (x[b] - x[a]) * (j - y[a]) > (y[b] - y[a]) * (i - x[a]),
                    v = (x[c] - x[b]) * (j - y[b]) > (y[c] - y[b]) * (i - x[b]),
                    w = (x[a] - x[c]) * (j - y[c]) > (y[a] - y[c]) * (i - x[c]);
                if (u === v && v === w) count[j * PLACES + i]++;
            }
    }
}

// Is a mesh in convex position: do all points lie behind each triangle (1, the triangles are wound to face outward), or all in
// front of it (-1)? 0 otherwise. Then no line of sight meets the mesh more than twice, and first through a face that is seen
// from outside. Tested are for every triangle the corners across its edges (in a lattice), which finds the smallest dent, and
// for some triangles many points all over the mesh.
function hullOf({ indices: idx, nu = 1 }, p, ext) {
    const n = idx.length,
        tiny = 1e-9 * ext[0] * ext[1] * ext[2],
        some = 3 * (Math.ceil(n / 144) | 1),
        jump = 3 * (Math.ceil(p.length / 750) | 1);
    let turn = 0;
    for (let i = 0; i < n; i += 3) {
        const a = 3 * idx[i],
            b = 3 * idx[i + 1],
            c = 3 * idx[i + 2],
            x = p[a],
            y = p[a + 1],
            z = p[a + 2],
            ux = p[b] - x,
            uy = p[b + 1] - y,
            uz = p[b + 2] - z,
            vx = p[c] - x,
            vy = p[c + 1] - y,
            vz = p[c + 2] - z,
            nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx,
            area = along([nx, ny, nz], ext),
            tol = 1e-5 * area,
            beside = i + 4 < n ? 3 * idx[i + 4] : a,
            above = i + 6 * nu - 1 < n ? 3 * idx[i + 6 * nu - 1] : a;
        let lo = 0,
            hi = 0;
        // A triangle without an area, as at the poles of a ball, has no side.
        if (area <= tiny) continue;
        for (let k = -2 * jump, end = i % some ? 0 : p.length; k < end; k += jump) {
            const o = k >= 0 ? k : k === -jump ? beside : above,
                d = nx * (p[o] - x) + ny * (p[o + 1] - y) + nz * (p[o + 2] - z);
            if (d < lo) lo = d;
            if (d > hi) hi = d;
        }
        if (hi > tol) {
            if (lo < -tol || turn > 0) return 0;
            turn = -1;
        } else if (lo < -tol) {
            if (turn < 0) return 0;
            turn = 1;
        }
    }
    return turn;
}

/**
 * Does T lie inside of S, a surface in convex position (see hullOf), that is on the inner side of each of its triangles? Then all
 * of T is before what is seen of S from inside, and behind what is seen from outside. Tested is a round body around T, so the
 * answer may be false for a T with corners: an ellipsoid, or an elliptic cylinder along one of the axes, whatever fits better.
 */
function within(T, S) {
    const { lo, hi } = T.shape,
        [x, y, z] = lo.map((v, k) => (v + hi[k]) / 2),
        [a, b, c] = lo.map((v, k) => (hi[k] - v) / 2),
        p = S.positions,
        idx = S.mesh.indices,
        { ext } = S.shape,
        tiny = 1e-9 * ext[0] * ext[1] * ext[2],
        // The largest distance from the centre, and from the lines through it along the axes, in halves of the box
        r = (T.shape.round ??= (() => {
            const q = T.positions;
            let all = 0,
                rx = 0,
                ry = 0,
                rz = 0;
            for (let o = 0; o < q.length; o += 3) {
                const u = ((q[o] - x) / a) ** 2,
                    v = ((q[o + 1] - y) / b) ** 2,
                    w = ((q[o + 2] - z) / c) ** 2;
                if (u + v + w > all) all = u + v + w;
                if (v + w > rx) rx = v + w;
                if (u + w > ry) ry = u + w;
                if (u + v > rz) rz = u + v;
            }
            return [all, rx, ry, rz].map(Math.sqrt);
        })());
    for (let i = 0; i < idx.length; i += 3) {
        const k = 3 * idx[i],
            l = 3 * idx[i + 1],
            m = 3 * idx[i + 2],
            ux = p[l] - p[k],
            uy = p[l + 1] - p[k + 1],
            uz = p[l + 2] - p[k + 2],
            vx = p[m] - p[k],
            vy = p[m + 1] - p[k + 1],
            vz = p[m + 2] - p[k + 2],
            nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx,
            u = Math.abs(nx * a),
            v = Math.abs(ny * b),
            w = Math.abs(nz * c),
            // How far the round body reaches along the normal
            reach = Math.min(
                r[0] * Math.sqrt(u * u + v * v + w * w),
                u + r[1] * Math.sqrt(v * v + w * w),
                v + r[2] * Math.sqrt(u * u + w * w),
                w + r[3] * Math.sqrt(u * u + v * v)
            );
        if (S.shape.hull * (nx * (p[k] - x) + ny * (p[k + 1] - y) + nz * (p[k + 2] - z)) < reach && along([nx, ny, nz], ext) > tiny) return false;
    }
    return true;
}

// The 3 x 3 points of a grid mesh around its point k: `at`, the number of the middle one, never on the border, and the steps
// and second differences there, for a smooth surface through these points. NaN next to a hole.
function around({ mesh: { nu, nv }, positions: p }, k) {
    const W = 3 * (nu + 1),
        i = clamp(k % (nu + 1), 1, nu - 1),
        j = clamp(Math.floor(k / (nu + 1)), 1, nv - 1),
        m = j * W + 3 * i;
    return {
        i,
        j,
        m,
        u: vector((c) => (p[m + c + 3] - p[m + c - 3]) / 2),
        v: vector((c) => (p[m + c + W] - p[m + c - W]) / 2),
        uu: vector((c) => p[m + c + 3] - 2 * p[m + c] + p[m + c - 3]),
        vv: vector((c) => p[m + c + W] - 2 * p[m + c] + p[m + c - W]),
        uv: vector((c) => (p[m + c + W + 3] - p[m + c + W - 3] - p[m + c - W + 3] + p[m + c - W - 3]) / 4)
    };
}

/**
 * Do two surfaces with different grids coincide, like a surface and a patch of it in another colour? Their triangles cross
 * everywhere, so the exact order of each pixel would show stripes. Returns null if not, else {all: all of T with a part of S?,
 * miss: how far their meshes may be apart in x, y and z}. `T`: the smaller one, or if they are about as large the one with the
 * larger triangles.
 *
 * For up to 9 x 9 inner points of T: how far is it from the smooth surface through the points of S, and how far do the triangles
 * of both reach above and below their smooth surfaces there? All of T coincides with S if at each point one mesh may be above
 * or below the other one. A part of it does if a third of the points lie on S: a surface that only crosses S, or touches it,
 * has fewer such points.
 *
 * A mesh that is much coarser may be no patch but a figure of its own, an approximation by a few triangles, and is painted where
 * it is: if one can see how far it is away, or if it is as large as the other surface and all of it lies on one side of it.
 * `scale`: the units of x, y and z on the screen. While the view is dragged the meshes have fewer points. The answer is the one
 * for all points then, so nothing changes when the view is let go.
 *
 * `found` gets for two surfaces that do not cross, though they may touch:
 * sides: for T and S, does it lie on the side of the other one to which its own normal points (1), or on the opposite side (-1)?
 *   0 if that is not known, for T also if the two are nowhere closer to each other than a step of the grid.
 * better: 1 if T is the better one to divide the other, -1 if S is, 0 if there is no great difference. At the border of a triangle
 *   its depth is taken at the centre of a pixel that it does not cover, so on the plane of the triangle beyond its edge. On a dome
 *   this plane lies above the surface, in a bowl below it. The surface whose triangles would get to the wrong side of the other one
 *   more often in this way is not divided, but divides: of two domes that touch in a point the lower one.
 */
export function patchOf(T, S, scale = [1, 1, 1], found = {}) {
    const { mesh: t, positions: p } = T,
        { mesh: s, positions: q, shape } = S,
        W = s.nu + 1,
        points = W * (s.nv + 1),
        // Lengths are as on the screen, in parts of the size of S.
        size = Math.hypot(...vector((c) => shape.ext[c] * scale[c])),
        unit = vector((c) => scale[c] / size),
        [a, b, c] = unit.map((v) => v ** 2),
        steps = [1, -1, W, -W, W + 1, -W - 1, W - 1, 1 - W],
        rows = Math.min(9, t.nv - 1),
        columns = Math.min(9, t.nu - 1),
        miss = [0, 0, 0],
        // How far the triangles of each reach below and above, summed up
        sums = [0, 0, 0, 0];
    if (!(t.nu > 1 && t.nv > 1 && s.nu > 1 && s.nv > 1) || q.length !== 3 * points || p.length !== 3 * (t.nu + 1) * (t.nv + 1)) return null;
    let x = 0,
        y = 0,
        z = 0,
        start = 0,
        tested = 0,
        known = 0,
        near = 0,
        on = 0,
        above = 0,
        below = 0,
        turned = 0,
        riskT = 0,
        riskS = 0;
    // The squared distance of point n of S from x, y, z, and the product of two vectors
    const apart = (n) => a * (q[3 * n] - x) ** 2 + b * (q[3 * n + 1] - y) ** 2 + c * (q[3 * n + 2] - z) ** 2,
        dot = (g, h) => a * g[0] * h[0] + b * g[1] * h[1] + c * g[2] * h[2],
        cross = (u, v) => vector((c) => u[(c + 1) % 3] * v[(c + 2) % 3] - u[(c + 2) % 3] * v[(c + 1) % 3]);
    for (let j = 0.5; j < rows; j++) {
        // From the start of the row before
        let n = start;
        for (let i = 0.5; i < columns; i++) {
            const k = Math.ceil((j * (t.nv - 1)) / rows) * (t.nu + 1) + Math.ceil((i * (t.nu - 1)) / columns);
            x = p[3 * k];
            y = p[3 * k + 1];
            z = p[3 * k + 2];
            if (x !== x) continue;
            // The nearest point of S, found by going from point to point of its grid. The way may end in a wrong part of S, so
            // now and then it starts at the nearest one of about 500 points.
            let d = apart(n);
            if (d !== d || (i < 1 && j % 4 < 1)) {
                d = Infinity;
                for (let m = 0; m < points; m += Math.ceil(points / 500)) {
                    const e = apart(m);
                    if (e < d) {
                        d = e;
                        n = m;
                    }
                }
            }
            for (let last = -1; n !== last; ) {
                last = n;
                for (const step of steps) {
                    const m = last + step,
                        e = m >= 0 && m < points ? apart(m) : Infinity;
                    if (e < d) {
                        d = e;
                        n = m;
                    }
                }
            }
            if (i < 1) start = n;
            const base = around(S, n),
                { i: col, j: row, m, u, v, uu, vv, uv } = base,
                D = vector((c) => p[3 * k + c] - q[m + c]),
                normal = cross(u, v),
                steep = Math.hypot(...vector((c) => normal[c] / unit[c])),
                height = (d) => (normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2]) / steep;
            // Farther away than a step of the grid
            if (d > dot(u, u) + dot(v, v)) {
                tested++;
                if (n % W && (n + 1) % W && n > W && n < points - W) height(D) < 0 ? below++ : above++;
                continue;
            }
            // The place of the point of T, in steps from the middle point
            const det = dot(u, u) * dot(v, v) - dot(u, v) ** 2,
                f = (dot(D, u) * dot(v, v) - dot(D, v) * dot(u, v)) / det,
                g = (dot(D, v) * dot(u, u) - dot(D, u) * dot(u, v)) / det,
                off = height(D) - (f * f * height(uu) + g * g * height(vv)) / 2 - f * g * height(uv),
                // The triangles of a mesh between its points: from an eighth of the second differences below the smooth surface to
                // as much above it
                own = around(T, k),
                reach = [base, own].flatMap((r) => {
                    const [a, b, c] = [height(r.uu) / 8, height(r.vv) / 8, height(r.uv) / 4];
                    return [Math.min(a, 0) + Math.min(b, 0) - Math.max(c, 0), Math.max(a, 0) + Math.max(b, 0) - Math.min(c, 0)];
                }),
                [lowS, highS, lowT, highT] = reach,
                both = highS - lowS + highT - lowT,
                // The mesh of T lies above the mesh of S by off + lowT - highS up to off + highT - lowS. How much of that is this?
                share = (low, high) => Math.max(0, Math.min(off + highT - lowS, high) - Math.max(off + lowT - highS, low)) / (both || 1);
            // Nothing is known next to a hole or at a pole.
            if (!(Math.abs(off) < Infinity && both < Infinity)) continue;
            tested++;
            known++;
            reach.forEach((v, i) => (sums[i] += v));
            // Beyond the border of S
            if (col + f < -0.1 || col + f > s.nu + 0.1 || row + g < -0.1 || row + g > s.nv + 0.1) continue;
            if (off > both / 20 + 1e-5) above++;
            if (off < -both / 20 - 1e-5) below++;
            // Do the normals of both point to the same side?
            turned += Math.sign(cross(own.u, own.v).reduce((sum, d, c) => sum + (d * normal[c]) / unit[c] ** 2, 0));
            // Half a step beyond its edge a triangle has left the surface by four times its reach, to the other side.
            riskT += share(4 * lowT, 4 * highT);
            riskS += share(-4 * highS, -4 * lowS);
            // T is above S or below it
            if (off > highS - lowT + both / 10 + 1e-4 || off < lowS - highT - both / 10 - 1e-4) continue;
            near++;
            if (Math.abs(off) < both / 20 + 1e-5) on++;
            for (let c = 0; c < 3; c++) miss[c] = Math.max(miss[c], ((Math.abs(off) + 1.5 * both + 1e-5) * Math.abs(normal[c])) / (unit[c] ** 2 * steep));
        }
    }
    if (t.whole || s.whole) {
        const all = (r) => (r.mesh.whole ? { ...r, mesh: r.mesh.whole, positions: r.mesh.whole.positions } : r),
            rest = patchOf(all(T), all(S), scale, found);
        return rest && { all: rest.all, miss };
    }
    const [lowS, highS, lowT, highT] = sums,
        coarse = highT - lowT,
        large = Math.hypot(...vector((c) => T.shape.ext[c] * unit[c])) > 0.8,
        // Does T lie above S?
        side = above && below ? 0 : Math.sign(above - below);
    found.sides = [side * Math.sign(turned), -side];
    found.better = !side ? 0 : riskT > 1.5 * riskS ? 1 : riskS > 1.5 * riskT ? -1 : 0;
    if (coarse > 5 * (highS - lowS) && (coarse > 0.002 * known || (large && Math.min(-lowT, highT) < coarse / 20))) return null;
    return tested && (near === tested || on > tested / 3) ? { all: near === tested, miss } : null;
}

// The uniforms that hold the style of a surface, with the numbers in one vector of each.
const STYLE = { uRamp: 3, uColorRange: 2, uColor: 4, uBack: 4, uClip: 3, uWire: 3, uLight: 4, uOpacity: 1, uOffset: 2 };

/**
 * @param {WebGLRenderingContext|WebGL2RenderingContext} gl
 * @param {{webgl2:boolean, derivatives:boolean, highp:boolean}} caps
 */
export function createRenderer(gl, caps = {}) {
    const webgl2 = !!caps.webgl2,
        derivatives = webgl2 || !!caps.derivatives,
        fragDepth = webgl2 || (derivatives && caps.highp && !!gl.getExtension('EXT_frag_depth')),
        opts = { webgl2, derivatives, fragDepth },
        uint32 = webgl2 || !!gl.getExtension('OES_element_index_uint');
    const programs = {
        surface: link(gl, SHADERS.surface.vs, SHADERS.surface.fs, opts),
        lines: link(gl, SHADERS.lines.vs, SHADERS.lines.fs, { webgl2, derivatives }),
        pick: link(gl, SHADERS.pick.vs, SHADERS.pick.fs, opts)
    };
    // Keep previews of a single surface on the ordinary hardware depth path.
    if (fragDepth) programs.preview = link(gl, SHADERS.surface.vs, SHADERS.surface.fs, { webgl2, derivatives });
    // WebGL2: depth + id and uv in one pass with two colour attachments (halves the readback cost).
    let mrt = false;
    if (webgl2) {
        try {
            programs.pickMRT = link(gl, SHADERS.pick.vs, SHADERS.pick.fs, { ...opts, mrt: true });
            mrt = true;
        } catch (e) {
            mrt = false;
        }
    }
    // Match the default framebuffer used for colour. WebGL 1 exposes 24-bit
    // depth via the packed depth/stencil renderbuffer, without a texture extension.
    const depthBits = gl.getParameter(gl.DEPTH_BITS),
        samples = webgl2 ? gl.getParameter(gl.SAMPLES) : 0,
        packed = !webgl2 && depthBits > 16,
        depthAttachment = packed ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT;
    let depthFormat = gl.DEPTH_COMPONENT16;
    if (packed) depthFormat = gl.DEPTH_STENCIL;
    else if (depthBits === 32) depthFormat = gl.DEPTH_COMPONENT32F;
    else if (depthBits > 16) depthFormat = gl.DEPTH_COMPONENT24;
    const lineRange = gl.getParameter(gl.ALIASED_LINE_WIDTH_RANGE) || [1, 1];
    const store = new Map(),
        enabled = new Set();
    // For the painting order of translucent surfaces: the eye of the frame (see eyeOf), half the size of the canvas, the
    // texture with the depth layers of dividing surfaces (null: none yet, false: there is none to be had), the buffers
    // of each group of surfaces that are woven into one draw, the largest size of the surfaces in x, y and z, the units of x, y and
    // z on the screen, the number of all data changes until now, and are all surfaces painted whole, because the programs for parts
    // cannot be made?
    let fbo = null,
        eye = null,
        half = [1, 1],
        layers = null,
        weaves = [],
        scene = [1, 1, 1],
        scale = [1, 1, 1],
        changes = 0,
        whole = false;

    function buffer(target, data, old) {
        const b = old || gl.createBuffer();
        gl.bindBuffer(target, b);
        gl.bufferData(target, data, gl.STATIC_DRAW);
        return b;
    }

    // WebGL 2 reserves 0xffff for primitive restart with UNSIGNED_SHORT.
    // WebGL 1 can use all 65536 vertices without OES_element_index_uint.
    function indexData(indices, vertices) {
        if (indices instanceof Uint16Array) {
            if (webgl2 && vertices >= 65536 && indices.includes(65535))
                return { data: Uint32Array.from(indices), type: gl.UNSIGNED_INT };
            return { data: indices, type: gl.UNSIGNED_SHORT };
        }
        if (indices instanceof Uint32Array && uint32) return { data: indices, type: gl.UNSIGNED_INT };
        let max = 0;
        for (const i of indices) if (i > max) max = i;
        if (max < (webgl2 ? 65535 : 65536)) return { data: Uint16Array.from(indices), type: gl.UNSIGNED_SHORT };
        if (!uint32) throw Error('GL3D: 32-bit indices need WebGL2 or OES_element_index_uint');
        return { data: Uint32Array.from(indices), type: gl.UNSIGNED_INT };
    }

    function free(rec) {
        for (const key of ['position', 'param', 'normal', 'color', 'index', 'fill', 'panelIndex']) {
            if (rec[key]) gl.deleteBuffer(rec[key]);
            rec[key] = null;
        }
        if (rec.order) gl.deleteBuffer(rec.order.index);
        rec.order = null;
    }

    function uploadFill(rec, triangles) {
        if (triangles?.length) {
            const fill = indexData(triangles, rec.vertices);
            rec.fill = buffer(gl.ELEMENT_ARRAY_BUFFER, fill.data, rec.fill);
            rec.fillCount = fill.data.length;
            rec.fillType = fill.type;
        } else {
            if (rec.fill) gl.deleteBuffer(rec.fill);
            rec.fill = null;
            rec.fillCount = 0;
        }
    }

    function upload(drawable) {
        let rec = store.get(drawable);
        if (rec && rec.version === drawable.version) {
            // Wall fill can be toggled without changing the grid or the depth pass.
            if (rec.kind === 'lines') {
                const triangles = drawable.mesh()?.triangles;
                if (!!triangles?.length !== !!rec.fill) uploadFill(rec, triangles);
            }
            return rec;
        }
        if (!rec) {
            rec = { version: undefined, sent: {} };
            // Is a surface in convex position wound to face inward? Worked out when it is asked for.
            Object.defineProperty(rec, 'inward', {
                get() {
                    shapeFor(rec);
                    return hull(rec) < 0;
                }
            });
            store.set(drawable, rec);
        }
        const mesh = drawable.mesh() || {};
        const positions =
            mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions || []);
        rec.mesh = mesh;
        rec.positions = positions;
        rec.changed = rec.sent.position = ++changes;
        rec.kind = drawable.kind === 'lines' ? 'lines' : 'surface';
        rec.vertices = positions.length / 3;
        rec.position = buffer(gl.ARRAY_BUFFER, positions, rec.position);
        rec.centroid = centroidOf(positions);
        // Reversing just one parameter flips triangle winding relative to
        // F_u × F_v. Keep the original UV lattice for picking and interpolation.
        rec.reversed = (mesh.uRange?.[0] > mesh.uRange?.[1]) !== (mesh.vRange?.[0] > mesh.vRange?.[1]);
        rec.zRange = mesh.zRange || null;
        // The parameters and the triangles mostly stay when the data change (see sampleLattice). They are not sent again then.
        if (rec.kind === 'surface' && mesh.params) {
            if (!rec.param || !mesh.reuses || mesh.params !== rec.params) {
                const params = mesh.params instanceof Float32Array ? mesh.params : Float32Array.from(mesh.params);
                rec.param = buffer(gl.ARRAY_BUFFER, params, rec.param);
                rec.params = mesh.params;
                rec.sent.param = changes;
            }
        } else if (rec.param) {
            gl.deleteBuffer(rec.param);
            rec.param = null;
        }
        rec.lit = true;
        if (rec.kind === 'surface' && !derivatives) {
            const normals = vertexNormals(mesh);
            if (normals) rec.normal = buffer(gl.ARRAY_BUFFER, normals, rec.normal);
            else rec.lit = false;
        }
        if (!rec.index || !mesh.reuses || mesh.indices !== rec.indices) {
            const idx = indexData(mesh.indices || [], rec.vertices);
            rec.index = buffer(gl.ELEMENT_ARRAY_BUFFER, idx.data, rec.index);
            rec.count = idx.data.length;
            rec.indexType = idx.type;
            rec.indices = mesh.indices;
        }
        if (rec.kind === 'lines') uploadFill(rec, mesh.triangles);
        rec.colorsRef = undefined;
        rec.version = drawable.version;
        return rec;
    }

    function release(drawable) {
        const rec = store.get(drawable);
        if (!rec) return;
        free(rec);
        store.delete(drawable);
    }

    // Enables exactly the given attribute arrays; the others get constant values.
    function attributes(program, arrays) {
        const want = new Set();
        for (const [name, buf, size, from = 0] of arrays) {
            const loc = program.a[name];
            if (loc === undefined || loc < 0 || !buf) continue;
            want.add(loc);
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, from);
            if (!enabled.has(loc)) {
                gl.enableVertexAttribArray(loc);
                enabled.add(loc);
            }
        }
        for (const loc of [...enabled]) {
            if (!want.has(loc)) {
                gl.disableVertexAttribArray(loc);
                enabled.delete(loc);
            }
        }
        const constant = (name, values) => {
            const loc = program.a[name];
            if (loc !== undefined && loc >= 0 && !want.has(loc)) gl.vertexAttrib4f(loc, ...values);
        };
        constant('aParam', [0, 0, 0, 1]);
        constant('aNormal', [0, 0, 0, 1]);
        constant('aColor', [1, 1, 1, 1]);
    }

    // Express slope in depth per CSS pixel, independent of the backing-store
    // resolution and the smaller pick and motion buffers.
    function offset(value, scale = 1) {
        if (value) {
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(value * scale, value);
        } else gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    function clipOf(style) {
        const c = style && style.clip;
        return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[0], c[1], 1] : [0, 0, 0];
    }

    // A surface with the values of its style for the uniforms in STYLE.
    function styled(d, rec, dpr) {
        const style = d.style() || {},
            range = style.colorRange || rec.zRange || [0, 1],
            back = style.backColor ? rgb(style.backColor, null) : null,
            // No `wire` in the style: no grid. `wire: {}` uses the glsurface3d defaults (24 lines, .29).
            wire = style.wire || {},
            shift = style.polygonOffset || 0;
        let source = 0,
            c = [1, 1, 1];
        if (style.colors && style.colors.length >= rec.vertices * 3) {
            if (rec.colorsRef !== style.colors) {
                const data = unit(style.colors, rec.vertices * 3);
                rec.color = buffer(gl.ARRAY_BUFFER, data, rec.color);
                rec.bounds = colorBounds(data, rec.positions);
                rec.colorsRef = style.colors;
                rec.sent.color = ++changes;
            }
            source = webgl2 && d.opacity < 1 ? 3 : 2;
        } else if (style.color) {
            c = rgb(style.color, c);
            source = 1;
        }
        // A woven group copies a full grid from each colour buffer it finds.
        // Discard the old vertex map before a solid or ramp graph can grow.
        if (source < 2 && rec.color) {
            gl.deleteBuffer(rec.color);
            rec.color = rec.colorsRef = rec.bounds = null;
            rec.sent.color = ++changes;
        }
        return {
            rec,
            style,
            uRamp: source === 3 ? rec.bounds : style.ramp ? unit(style.ramp, 15) : rampFloat32(),
            uColorRange: [range[0], range[1]],
            uColor: [...c, source],
            uBack: back ? [...back, 1] : [0, 0, 0, 0],
            uClip: clipOf(style),
            uWire: [wire.lines ?? 24, wire.strength ?? 0.29, style.wire && wire.visible !== false && derivatives ? 1 : 0],
            uLight: [...LIGHT, style.lighting !== false && rec.lit ? 1 : 0],
            uOpacity: [Math.max(0, Math.min(1, d.opacity ?? 1))],
            uOffset: [shift * dpr, shift * 2 ** -24]
        };
    }

    // Sets a uniform of a program (`type`: 3fv, 1iv ...), if it has not got this value yet. Programs keep their uniforms, and most
    // of them are the same for many draws. `p.has`: what was set since the picture began.
    function give(p, name, type, value) {
        const at = p.u[name],
            old = p.has[name];
        if (!at || (old && (old === value || (old.length === value.length && old.every((v, i) => v === value[i]))))) return;
        p.has[name] = value;
        if (type === 'Matrix4fv') gl.uniformMatrix4fv(at, false, value);
        else gl[`uniform${type}`](at, value);
    }

    /**
     * Draws a surface, or several that are woven into one draw. `list`: the surfaces, see styled. `buffers`: position,
     * param, normal and color of the vertices, `index`, `count` and `indexType` of the triangles.
     */
    function drawSurface(p, list, buffers, matrix, display, dpr) {
        gl.useProgram(p.program);
        give(p, 'uMatrix', 'Matrix4fv', matrix);
        give(p, 'uDisplay', '3fv', display);
        give(p, 'uHalfViewport', '2fv', half);
        give(p, 'uMode', '1iv', [0]);
        give(p, 'uId', '1fv', [0]);
        give(p, 'uWinding', '1fv', list.map(({ rec }) => ((det4(matrix) > 0) !== rec.reversed ? 1 : 0)));
        for (const name in STYLE) give(p, name, `${STYLE[name]}fv`, list.length > 1 ? list.flatMap((e) => [...e[name]]) : list[0][name]);
        offset(p.u.uOffset ? 0 : list[0].style.polygonOffset || 0, dpr);
        attributes(p, [
            ['aPosition', buffers.position, 3],
            ['aParam', buffers.param, 2],
            ['aNormal', buffers.normal, 3],
            ['aColor', list.some((e) => e.uColor[3] >= 2) ? buffers.color : null, 3],
            ['aNext', buffers.position, 3, 12 * buffers.points],
            ['aThird', buffers.position, 3, 24 * buffers.points],
            ['aFourth', buffers.position, 3, 36 * buffers.points]
        ]);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index);
        gl.drawElements(gl.TRIANGLES, buffers.count, buffers.indexType, 0);
    }

    function drawLines(rec, style, matrix, opacity, dpr) {
        const p = programs.lines,
            u = p.u;
        gl.useProgram(p.program);
        gl.uniformMatrix4fv(u.uMatrix, false, matrix);
        gl.uniform1f(u.uOpacity, opacity);
        attributes(p, [['aPosition', rec.position, 3]]);
        if (rec.fill) {
            const fill = rgb(style.color, [1, 1, 1]);
            gl.uniform4f(u.uColor, fill[0], fill[1], fill[2], 1);
            // Push the fill back so lines lying on it win the depth test.
            offset(1 + (style.polygonOffset || 0));
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.fill);
            gl.drawElements(gl.TRIANGLES, rec.fillCount, rec.fillType, 0);
        }
        offset(0);
        if (rec.count) {
            const line = rgb(style.lineColor || style.color, [0, 0, 0]);
            gl.uniform4f(u.uColor, line[0], line[1], line[2], 1);
            const width = (style.lineWidth ?? 1) * dpr;
            gl.lineWidth(Math.max(lineRange[0], Math.min(lineRange[1], width)));
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.index);
            gl.drawElements(gl.LINES, rec.count, rec.indexType, 0);
        }
    }

    // Draws with one side of the triangles left out; 0: draws all.
    function culled(face, draw) {
        if (!face) return draw();
        gl.enable(gl.CULL_FACE);
        gl.cullFace(face);
        draw();
        gl.disable(gl.CULL_FACE);
    }

    // What the painting order needs to know about the data that a surface has now. Lines have a box only.
    function shapeFor(rec) {
        if (rec.shaped !== rec.changed) rec.shape = shapeOf(rec.kind === 'lines' ? {} : rec.mesh, rec.positions, rec.shape);
        rec.shaped = rec.changed;
        return rec.shape;
    }

    // Is a surface in convex position (see hullOf)? Tested when it is first needed.
    const hull = ({ shape, positions, mesh }) => (shape.hull ??= hullOf(mesh, positions, shape.ext));

    // The faces to leave out for the far half and for the near half of a surface in convex position: far is what is seen from
    // inside, however its triangles are wound.
    const halves = (rec, matrix) => (hull(rec) > 0 === det4(matrix) > 0 ? [gl.BACK, gl.FRONT] : [gl.FRONT, gl.BACK]);

    // Signed distances [lowest, highest] of the points of a body from the plane of a flat surface. Those of whole surfaces are
    // kept until the data change. A cut at a parallel plane narrows them.
    function range(s, e) {
        const [a, b, c, d] = s.plane;
        let lo = Infinity,
            hi = -Infinity;
        for (const { rec } of e.list) {
            const p = rec.positions,
                r = beside(s.rec, rec);
            if (r.lo === undefined) {
                r.lo = Infinity;
                r.hi = -Infinity;
                for (let o = 0; o < p.length; o += 3) {
                    const v = a * p[o] + b * p[o + 1] + c * p[o + 2] + d;
                    if (v < r.lo) r.lo = v;
                    if (v > r.hi) r.hi = v;
                }
            }
            lo = Math.min(lo, r.lo);
            hi = Math.max(hi, r.hi);
        }
        for (const { plane: q } of e.cuts) {
            const same = parallel(s.plane, q, scene);
            if (same > 0) lo = Math.max(lo, d - q[3]);
            if (same < 0) hi = Math.min(hi, d + q[3]);
        }
        return [lo, hi];
    }

    // Does a body with these distances from the plane of a flat surface lie on both sides of it?
    const crossed = (s, [lo, hi]) => lo < -s.tol && hi > s.tol;

    // Where body e and the dividing surface s are so close that their depths do not tell which one is nearer: [the depth by which e
    // counts as the nearer one, the same per steepness, side], for uPart and uSide (see programs.js). If e lies on one side of s, that
    // decides, and for graphs of which one is higher everywhere in a wider margin, because the corners of the triangles are rounded to
    // a part of a pixel. Else, or where they coincide, the one of the higher rank is on top.
    function margin(e, s) {
        const side = common(sides(e, s)),
            ordered = e.list.every(({ rec: S }) => s.list.every(({ rec: T }) => higher(S, T)));
        return [...(e.shared.get(s.rec) || (side && ordered ? [1e-4, 0.3] : [2e-6, 0])).map((v) => (side || e.rank > s.rank ? v : -v)), side];
    }

    // On which side of each surface of body b does each one of body a lie (see patchOf)? 0 if that is not known or not the same
    // everywhere.
    const sides = (a, b) => a.list.flatMap(({ rec: S }) => b.list.map(({ rec: T }) => (a.shared.has(T) ? 0 : (S.reversed ? -1 : 1) * (beside(S, T).side || 0)))),
        common = (list) => (list.every((v) => v === list[0]) ? list[0] || 0 : 0);

    // Must body e be painted after body f? A half of a convex surface (e.near: 0 the far one, 1 the near one) lies behind or
    // before what the surface holds.
    const waits = (e, f) =>
        e.after.includes(f.rec) || (e.near === 1 && (e.holds.includes(f.rec) || (f.near === 0 && f.rec === e.rec))) || (f.near === 0 && f.holds.includes(e.rec));

    // An axis-aligned wall can stay whole when the other plane is entirely on
    // the required side. At a partially covered pixel the divider can miss the
    // centre, so cutting such a wall would also lose its known drawing order.
    function wallFits(e, f, behind) {
        if (!e.plane || !f.plane) return false;
        const wall = e.rec.shape, other = f.rec.shape;
        for (let i = 0; i < 3; i++) {
            const x = wall.lo[i];
            if (wall.hi[i] !== x) continue;
            const side = (eye[i] - eye[3] * x) * (behind ? 1 : -1);
            if (side > 0) return other.lo[i] >= x && other.hi[i] > x;
            if (side < 0) return other.hi[i] <= x && other.lo[i] < x;
        }
        return false;
    }

    /**
     * Returns the bodies in painting order, from far to near. `bodies` is in the order of their centres. One body after the other
     * divides the rest into parts, which are ordered in the same way:
     * - a flat surface: first comes what lies behind its plane, then the surface, then what lies before the plane;
     * - a dividing surface (see plan): what lies behind its farthest layer, its far half, what lies between its layers, its near
     *   half, and the rest. With one layer: what lies behind it, the surface, the rest.
     * Where two surfaces coincide, the one of the higher rank is on top, unless one of them lies nowhere below the other one.
     * This goes level by level: if there are more cuts than may be made, the finest ones are left out everywhere.
     */
    function arrange(bodies) {
        const order = [],
            queue = [[bodies, order]],
            // Keeps a place in the order for a part.
            later = (list, out) => queue.push([list, out[out.push([]) - 1]]);
        let budget = 64;
        for (const [list, out] of queue) {
            const flat = list.filter((e) => e.plane),
                // A flat surface that need not cut any other one goes first: the walls of boxes side by side before their tops.
                clean = (s) => list.every((e) => e === s || e.rec.kind === 'lines' || !crossed(s, range(s, e))),
                // Of the dividing surfaces first one with no other one behind it
                rear = (e) => e.divides && !list.some((f) => f.divides && waits(e, f)),
                s = list.length > 1 && (list.find((e) => e.crowd && e.divides) || flat.find(clean) || flat[0] || list.find(rear) || list.find((e) => e.divides)),
                at = list.indexOf(s);
            if (!s) {
                const rest = [...list];
                while (rest.length) {
                    // The next one that need not wait for another one
                    const next = rest.findIndex((e) => !rest.some((f) => waits(e, f)));
                    out.push(...rest.splice(Math.max(next, 0), 1));
                }
            } else if (s.plane) {
                const q = s.plane,
                    // On which side of the plane is the eye?
                    turn = q[0] * eye[0] + q[1] * eye[1] + q[2] * eye[2] + q[3] * eye[3] < 0 ? -1 : 1,
                    behind = [],
                    front = [];
                for (const e of list) {
                    if (e === s) continue;
                    const r = range(s, e),
                        lo = turn < 0 ? -r[1] : r[0],
                        hi = turn < 0 ? -r[0] : r[1],
                        c = e.rec.centroid,
                        // The part on one side of the plane. What coincides with the flat surface shall be in one part only, so the
                        // cut is a tiny bit beside the plane. An earlier cut at a parallel plane on that side is not needed any more.
                        // The clip plane can make one of the cuts, the first in the list, and the others are made pixel by pixel (see
                        // drawBody). A cut must be made in the same way on both of its sides, or there is a line of light and dark points.
                        shift = (turn * (e.rank < s.rank ? -s.tol : s.tol)) / 2,
                        clip = !e.cuts[0]?.clip,
                        cut = (sign) => {
                            const plane = [q[0] * sign, q[1] * sign, q[2] * sign, (q[3] + shift) * sign],
                                next = { plane, clip, reach: Math.max(-lo, hi) + s.tol },
                                others = e.cuts.filter((k) => parallel(plane, k.plane, scene) <= 0);
                            return { ...e, cuts: clip ? [next, ...others] : [...others, next] };
                        };
                    if (hi <= s.tol && (lo < -s.tol || e.rank < s.rank)) behind.push(e);
                    else if (lo >= -s.tol) front.push(e);
                    else if (e.rec.kind !== 'lines' && e.cuts.length < CUTS && budget-- > 0) {
                        behind.push(cut(-turn));
                        front.push(cut(turn));
                    } else ((q[0] * c[0] + q[1] * c[1] + q[2] * c[2] + q[3]) * turn < 0 ? behind : front).push(e);
                }
                later(behind, out);
                out.push(s);
                later(front, out);
            } else {
                const { layer, two, faces, rect } = s.divides,
                    // The other bodies with their places: 0 behind the farthest layer, 1 between the layers, 2 before the nearest
                    // one, null: in several of them, so they are divided. Lines are not divided.
                    others = list.flatMap((e, i) => {
                        const lines = e.rec.kind === 'lines';
                        return e === s ? [] : { e, lines, place: waits(e, s) ? 2 : waits(s, e) ? 0 : s.holds.includes(e.rec) ? 1 : !lines ? null : i < at ? 0 : 2 };
                    }),
                    all = two ? [0, 1, 2] : [0, 2],
                    // Where the divider is not on the line of sight, all of a divided body is painted at one of the places. Which ones
                    // of the bodies that are painted whole at another place have no order with it there?
                    fits = (e, f, place, k) => f.apart.has(e.rec) || (place < k ? waits(f, e) : waits(e, f)) || wallFits(e, f, place < k),
                    misfits = (k) => others.filter(({ e, lines, place }) => !lines && (place ?? k) !== k && others.some((f) => f.place === null && !fits(e, f.e, place, k))),
                    free = (two ? [2, 0, 1] : [2, 0]).reduce((a, b) => (misfits(b).length < misfits(a).length ? b : a)),
                    // The rule for uPart and uSide (see programs.js), and where the divider is on the canvas
                    part = (e, ...rule) => ({ ...e, part: e.part.map((r, i) => (i === layer ? { rule, rect } : r)) }),
                    count = !two ? 1 : s.holds.length ? 3 : 2,
                    // Its own halves: by the sides of its triangles, or by its layers. There the steepness counts, because the depth
                    // of a triangle that does not cover the centre of the pixel is not a depth inside of it. What it has between its
                    // two layers belongs to the near half where the divided bodies are behind it, if one knows on which side they are.
                    side = common(others.flatMap(({ e, place }) => (place === null ? sides(s, e).filter(Boolean) : []))),
                    half = (k) => (faces ? { ...s, face: faces[k] } : part(s, 2 * k, side ? 4 : 2 * k - 1, 2e-6, 1, side));
                // They are divided too.
                for (let list = misfits(free); list.length; list = misfits(free)) for (const f of list) f.place = null;
                for (const k of all) {
                    // What is never on one line of sight with the divider is where the rest of the divided bodies is.
                    const here = others.filter(({ e, place }) => (place ?? (e.apart.has(s.rec) ? free : k)) === k);
                    later(
                        here.map(({ e, place }) => (place === null && !e.apart.has(s.rec) ? part(e, k, k === free ? count : -count, ...margin(e, s)) : e)),
                        out
                    );
                    if (k < 2) out.push(two ? half(k) : s);
                }
            }
        }
        return order.flat(Infinity);
    }

    const curved = (e) => e.rec.kind !== 'lines' && !e.plane,
        byCentre = (a, b) => b.at - a.at;

    // The order of two bodies as in `before` (or `over`), for all their surfaces together
    function first(a, b, rule = before) {
        let r = 0;
        for (const s of a.list)
            for (const t of b.list) {
                const f = rule(s.rec, t.rec, eye);
                if (f === null || f * r < 0) return null;
                r = r || f;
            }
        return r;
    }

    // Does all of body b lie inside of a, a single convex surface?
    const inside = (b, a) => curved(a) && curved(b) && a.list.length === 1 && hull(a.rec) && b.list.every(({ rec }) => (beside(a.rec, rec).within ??= within(rec, a.rec)));

    // Which of two surfaces is the small one? Below 0 for S: the smaller one, or if they are about as large, the one with the larger
    // triangles. 0: they are alike.
    const cells = ({ mesh }) => (mesh.whole || mesh).indices.length,
        compare = (S, T) => (Math.abs(S.size - T.size) > 0.2 * Math.max(S.size, T.size) ? S.size - T.size : cells(S) - cells(T)),
        // The small one first
        bySize = (S, T) => ((compare(S, T) || S.rank - T.rank) < 0 ? [S, T] : [T, S]);

    // Do two bodies coincide in a part (see patchOf)? Asked for each two of their surfaces. The triangles of two graphs over the same
    // grid do not cross at random, so of these only the sides are of interest, if they do not cross.
    function patch(a, b) {
        const graphs = a.grids && b.grids && sameLines(a.grids[0], b.grids[0]);
        for (const { rec: S } of a.list)
            for (const { rec: T } of b.list) {
                if (graphs && !above(S, T)) continue;
                const [small, large] = bySize(S, T),
                    known = beside(large, small);
                if (known.patch === undefined) {
                    const found = {},
                        turned = {},
                        other = beside(small, large);
                    known.patch = patchOf(small, large, scale, found);
                    known.better = found.better < 0;
                    other.better = found.better > 0;
                    [other.side, known.side] = found.sides || [0, 0];
                    // If they are nowhere close to each other, the second side is found the other way round.
                    if (known.side && !other.side) patchOf(large, small, scale, turned);
                    other.side ||= turned.sides?.[1] || 0;
                    if (graphs) known.patch = null;
                }
                if (known.patch) return known.patch;
            }
        return null;
    }

    // What distances in x, y and z come to at a point: [in depth, in pixels]
    function seen(miss, point, m) {
        const [x, y, z] = point,
            w = Math.abs(m[3] * x + m[7] * y + m[11] * z + m[15]) || 1,
            at = ndcZ(m, point);
        let depth = 2e-6,
            pixels = 0;
        miss.forEach((d, c) => {
            const [u, v, , t] = m.slice(4 * c, 4 * c + 4).map(Math.abs);
            depth += (d * Math.abs(m[4 * c + 2] - at * m[4 * c + 3])) / (2 * w);
            pixels += (d * (half[0] * (u + t) + half[1] * (v + t))) / w;
        });
        return [depth, pixels];
    }

    // Makes one body of curved graphs over the same grid without an order between them. One that lies between two of them has no
    // order with both together, so it joins them. Up to four, or up to twelve if no two of them cross (a stack). The largest group
    // first, and then a further one if all of it lies before or behind those that are `woven` already: they cannot divide each other.
    function weaveGraphs(bodies, woven = []) {
        const graphs = bodies.filter((e) => e.grids).sort((a, b) => a.rank - b.rank);
        if (graphs.length < 2) return bodies;
        const group = (e, most, fits) => {
                const members = [e],
                    joins = (f) => !members.includes(f) && sameLines(e.grids[0], f.grids[0]) && first({ list: members.map((g) => g.list[0]) }, f) === null;
                for (let f = e; f && members.length < most; f && members.push(f)) f = graphs.find((f) => joins(f) && members.every((g) => fits(g, f)));
                return members;
            },
            groups = graphs.map((e) => {
                const stack = group(e, 12, (g, f) => above(g.rec, f.rec));
                return stack.length > 3 ? { stack, members: stack } : { members: group(e, 4, () => true) };
            }),
            { stack, members } = groups.reduce((a, b) => (b.members.length > a.members.length ? b : a)),
            // A ring, say, has more layers than a dividing surface may have. Up to three single graphs that a line of sight meets at
            // most twice can divide it, woven ones cannot.
            ring = (e) => curved(e) && !e.grids && !hull(e.rec) && members.some((f) => first(e, f) === null);
        if (members.length < 2 || woven.some((w) => members.some((e) => first(w, e) === null))) return bodies;
        if (members.length <= 3 && bodies.some(ring) && members.every((e) => sheetOf(e.rec, eye) || hull(e.rec))) return bodies;
        // A stack is in the order of the heights. Else the surface whose data changed last comes first: the list for the draw
        // depends on the later ones only, so it stays while a slider moves one surface.
        members.sort((a, b) => (stack ? -above(a.rec, b.rec) : b.rec.changed - a.rec.changed || a.rank - b.rank));
        const body = {
            ...members[0],
            rank: Math.min(...members.map((e) => e.rank)),
            list: members.map((e) => e.list[0]),
            woven: woven.length,
            cross: !stack,
            grids: members.map((e) => e.grids[0]),
            at: members.reduce((sum, e) => sum + e.at, 0) / members.length
        };
        return [...weaveGraphs(bodies.filter((e) => !members.includes(e)), [...woven, body]), body].sort(byCentre);
    }

    // Do so many flat surfaces lie in the box of a curved one that they would cut it into too many parts, as the walls of columns
    // under a graph? It divides them instead. Parallel ones cut each part at most twice, so there may be twice as many.
    function crowded(e, bodies) {
        const flat = curved(e) && e.list.length === 1 ? bodies.filter((f) => f.plane && touch(e.rec.shape, f.rec.shape)) : [];
        return flat.length > CUTS && (flat.length > 2 * CUTS || flat.some((f) => !parallel(f.plane, flat[0].plane, scene)));
    }

    // The corners of the box around all surfaces of a body, one after the other
    function corners({ list }) {
        const lo = vector((c) => Math.min(...list.map(({ rec }) => rec.shape.lo[c]))),
            hi = vector((c) => Math.max(...list.map(({ rec }) => rec.shape.hi[c])));
        return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => vector((c) => ((k >> c) & 1 ? hi : lo)[c]));
    }

    // Finds the order of each two bodies, that one lies inside of the other one, or that they coincide in a part: fills `after`,
    // `holds` and `shared`. Returns the pairs that need a divider. A flat surface cuts the others, so it is in no pair, unless it
    // is one of a crowd.
    function relate(bodies, matrix) {
        const pairs = [],
            // Where the boxes of the bodies are on the canvas
            rects = new Map(bodies.map((e) => [e, rectOf(corners(e), matrix)])),
            apart = (a, b) => [0, 1].some((k) => a[k] > b[k + 2] || b[k] > a[k + 2]),
            // Body b lies inside of a. If a line of sight meets a only once, all of b lies before it or behind it.
            hold = (a, b) => {
                const sheet = sheetOf(a.rec, eye);
                if (!sheet) a.holds.push(b.rec);
                else if (sheet * sideOf(b.rec, a.rec) > 0) b.after.push(a.rec);
                else a.after.push(b.rec);
            };
        for (const e of bodies) {
            e.crowd = crowded(e, bodies);
            if (samples > 1 && e.plane) {
                // Only a sampled graph guarantees a rectangular cell with the expected parameters and triangles.
                const { mesh } = e.rec,
                    { uClip, uWire } = e.list[0].style;
                e.panel = mesh.kind === 'graph' && mesh.reuses !== undefined && mesh.nu === 1 && mesh.nv === 1 &&
                    mesh.indices.length === 6 && !uClip[2] && !uWire[2];
            }
        }
        bodies.forEach((a, i) =>
            bodies.slice(i + 1).forEach((b) => {
                if (a.plane && b.plane) {
                    // Adjoining rectangles can cover a whole pixel together. Keep ordinary multisampling on both.
                    // Test the four corners of a candidate against the other plane, even if the other mesh is large.
                    if ((a.panel || b.panel) && touch(a.rec.shape, b.rec.shape)) {
                        const s = a.panel ? b : a,
                            [lo, hi] = range(s, a.panel ? a : b);
                        if (lo >= -s.tol && hi <= s.tol) a.panel = b.panel = false;
                    }
                    return;
                }
                if (!(curved(a) || (a.plane && b.crowd)) || !(curved(b) || (b.plane && a.crowd))) return;
                const f = apart(rects.get(a), rects.get(b)) ? 0 : first(a, b);
                if (f) (f < 0 ? b : a).after.push((f < 0 ? a : b).rec);
                // No line of sight meets both.
                if (f === 0) {
                    a.apart.add(b.rec);
                    b.apart.add(a.rec);
                }
                if (f !== null) return;
                const same = !a.plane && !b.plane && patch(a, b),
                    [low, high] = a.rank < b.rank ? [a, b] : [b, a],
                    [small, large] = bySize(a.rec, b.rec),
                    whole = !same && first(a, b, over);
                if (whole) (whole < 0 ? b : a).after.push((whole < 0 ? a : b).rec);
                // All of a patch lies on a surface that is seen from one side only.
                else if (same?.all && a.list.length + b.list.length === 2 && sheetOf(large, eye)) high.after.push(low.rec);
                else if (same) {
                    const miss = seen(same.miss, small.centroid, matrix);
                    a.shared.set(b.rec, miss);
                    b.shared.set(a.rec, miss);
                    pairs.push([a, b]);
                } else if (inside(b, a)) hold(a, b);
                else if (inside(a, b)) hold(b, a);
                else pairs.push([a, b]);
            })
        );
        // What a surface holds is before or behind all of it if a third one lies between them: a ball over two bowls, say.
        const chain = (a, b, seen = new Set()) => bodies.some((c) => a.after.includes(c.rec) && (c === b || (!seen.has(c) && chain(c, b, seen.add(c)))));
        for (const e of bodies)
            for (const held of bodies.filter((f) => e.holds.includes(f.rec))) {
                const near = chain(held, e);
                if (!near && !chain(e, held)) continue;
                (near ? held : e).after.push((near ? e : held).rec);
                e.holds = e.holds.filter((rec) => rec !== held.rec);
            }
        return pairs;
    }

    // Chooses the surfaces that divide the others of the given pairs.
    function chooseDividers(pairs, matrix) {
        const able = (e) => e.list.length === 1 && !e.plane,
            layersOf = (e) => {
                if (!e.counted) for (const { rec } of e.list) countLayers(rec.mesh, rec.positions, matrix, (e.counted ||= new Uint8Array(PLACES * PLACES)));
                return e.counted;
            },
            // Does it touch one of these, and is it the better one to divide that (see patchOf)?
            better = (e, others) => others.some((f) => f.list.some(({ rec }) => beside(e.rec, rec).better)),
            // No line of sight meets such a surface more than twice, so it divides the others rightly. For the better one of two that
            // touch it is enough if that is so nearly everywhere: a ball as a graph has a rough edge.
            exact = (e) => able(e) && (sheetOf(e.rec, eye) || hull(e.rec) || (better(e, pairs.flat()) && layersOf(e).filter((n) => n > 2).length < 4)),
            // At how many places would a divide b wrongly? A place counts for each layer of a over two.
            wrong = (a, b) => layersOf(a).reduce((sum, n, i) => sum + (n > 2 && layersOf(b)[i] ? n - 2 : 0), 0),
            choose = (careful) => {
                const chosen = [];
                let rest = pairs;
                while (rest.length && chosen.length < DIVIDERS) {
                    const partners = (e) => rest.filter((p) => p.includes(e)).map(([a, b]) => (a === e ? b : a)),
                        all = [...new Set(rest.flat())].filter(able).sort((a, b) => a.rank - b.rank),
                        good = careful ? all.filter(exact) : [],
                        value =
                            good.length || !careful
                                ? (e) => 8 * partners(e).length + (better(e, partners(e)) ? 4 : 0) + (sheetOf(e.rec, eye) ? 3 : hull(e.rec) ? 2 : 0)
                                : (e) => partners(e).reduce((sum, f) => sum + (able(f) ? wrong(f, e) - wrong(e, f) : 1e9), 0),
                        far = (e) => partners(e).reduce((sum, { rec }) => sum + Math.hypot(...vector((c) => (e.rec.centroid[c] - rec.centroid[c]) / (scene[c] || 1))), 0),
                        after = (a, b) => (value(b) - value(a) || compare(a.rec, b.rec) || 0.98 * far(a) - far(b)) > 0,
                        s = (good.length ? good : all).reduce((a, b) => (after(a, b) ? b : a));
                    rest = rest.filter((p) => !p.includes(s));
                    chosen.push(s);
                }
                return !rest.length || !careful ? chosen : null;
            };
        // First the exact ones, those with the most partners before the others, then the better one of two that touch, then one with a
        // single sheet, then the small one (see compare), then the one that is clearly closer to its partners: if there are too many
        // pairs, those are left over that cross the least. Of two that are about as large the one with the larger triangles divides:
        // the depth of a triangle beyond its edge (see patchOf) is the more wrong the larger the angle to the next triangle is, but
        // only for the surfaces that are divided.
        // Where no surface is exact, the one that is wrong at fewer places. If they are not enough for all pairs, those with the
        // most partners in any case.
        const dividers = choose(true) || choose(false);
        dividers.forEach((s, layer) => {
            const two = !sheetOf(s.rec, eye) || s.holds.length > 0;
            s.divides = { layer, two, faces: two && hull(s.rec) ? halves(s.rec, matrix) : null, rect: rectOf(s.rec.positions, matrix) };
        });
        return dividers;
    }

    /**
     * What to paint for the translucent drawables, from far to near: a list of bodies (see drawBody). A body is a surface, a part of
     * one, or several surfaces that are woven into one draw:
     * {rank: higher for a lower polygonOffset, or else for what was made later; list: its surfaces, with d: the drawable, rec: its
     * record and style: the values of its style (see styled); rec: the first record; at: the depth of its centre; plane or grids:
     * of its shape; tol: how far from its plane a point still counts as on it; cross: may its surfaces cross?; woven: the number of
     * the group (see weaveGraphs); after, holds, apart: records of what is behind it, of what is inside of it, and of what no line
     * of sight meets together with it; shared: what it coincides with in a part, and how closely (see `margin`);
     * cuts: the planes that cut it; part: what to keep of it at each divider; face: the side to leave out; near: 0 for the far half
     * of a convex surface, 1 for the near one}.
     *
     * The order of the centres is right as long as every surface can be painted whole before or after every other one. That
     * is all for WebGL 1. With WebGL 2 the shapes of the surfaces tell the rest:
     * - flat surfaces cut the others at their plane (see arrange);
     * - curved graphs over the same grid are woven into one draw (see weaveGraphs and paintOrder);
     * - what lies inside of a convex surface is painted between the two halves of that surface;
     * - of other curved surfaces without an order one divides the others by the depth of its layers. That is right where a line
     *   of sight meets the dividing surface at most twice, or at most three times if the two do not cross (see patchOf).
     */
    function plan(translucent, matrix, w, h, dpr, motion) {
        let bodies = translucent
            .map((d) => {
                const rec = upload(d),
                    style = rec.kind === 'lines' ? null : styled(d, rec, dpr);
                rec.rank = d.id - 1e6 * (style?.style.polygonOffset || 0);
                return { rank: rec.rank, list: [{ d, rec, style }], rec, after: [], holds: [], apart: new Set(), shared: new Map(), cuts: [], part: Array(DIVIDERS).fill(null) };
            })
            // Without a centre it has no points at all, for example a function without real values.
            .filter((e) => e.rec.centroid);
        if (!bodies.length) return bodies;
        for (const e of bodies) e.at = ndcZ(matrix, e.rec.centroid);
        bodies.sort(byCentre);
        eye = eyeOf(matrix);
        let planeCount = 0;
        for (const e of bodies) {
            const { plane, grid } = shapeFor(e.rec);
            e.plane = plane;
            if (plane) planeCount++;
            e.grids = grid && [grid];
        }
        scene = vector((c) => Math.max(...bodies.map((e) => e.rec.shape.ext[c])));
        const tol = vector((c) => Math.max(...bodies.map((e) => e.rec.shape.tol[c])));
        for (const e of bodies) {
            e.rec.size = Math.hypot(...vector((c) => e.rec.shape.ext[c] / (scene[c] || 1)));
            if (e.plane) {
                e.tol = along(e.plane, tol);
                // Overlapping planes can depend on matching subpixel edges.
                // Keep their original triangles, even when their colours agree.
                e.onlyPlane = planeCount === 1;
            }
        }
        if (!webgl2 || whole || bodies.length < 2) return bodies;
        bodies = weaveGraphs(bodies);
        const pairs = relate(bodies, matrix),
            dividers = layers === false ? [] : chooseDividers(pairs, matrix);
        if (dividers.length && !drawLayers(dividers, matrix, w, h, dpr, motion)) for (const s of dividers) s.divides = null;
        return arrange(bodies.flatMap((e) => (e.holds.length && !e.divides ? halves(e.rec, matrix).map((face, near) => ({ ...e, face, near })) : [e])));
    }

    function freeLayers() {
        if (layers) {
            for (const fb of layers.fb) gl.deleteFramebuffer(fb);
            gl.deleteTexture(layers.tex);
        }
        layers = null;
    }

    // Draws the depth of the nearest and of the farthest layer of each dividing surface into a texture with layers of the size
    // of the canvas. A surface with a single sheet has no farthest layer. False if no such texture can be had.
    function drawLayers(dividers, matrix, w, h, dpr, motion) {
        const n = 2 * dividers.length - (dividers[dividers.length - 1].divides.two ? 0 : 1);
        // While the view is dragged the canvas is smaller. The texture stays then, unless it is too small.
        if (layers && (layers.w < w || layers.h < h || layers.n < n || (!motion && (layers.w !== w || layers.h !== h || layers.n !== n)))) freeLayers();
        if (!layers) {
            layers = { w, h, n, fb: [], tex: gl.createTexture() };
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, layers.tex);
            gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, w, h, n);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            for (let i = 0; i < n; i++) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, (layers.fb[i] = gl.createFramebuffer()));
                gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, layers.tex, 0, i);
            }
            // Asked once only, because the answer waits for the drawing to end.
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
                freeLayers();
                layers = false;
                return false;
            }
        }
        gl.viewport(0, 0, w, h);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        for (const s of dividers) {
            const { layer, two, faces } = s.divides;
            for (const far of two ? [0, 1] : [0]) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, layers.fb[2 * layer + far]);
                gl.clearDepth(1 - far);
                gl.clear(gl.DEPTH_BUFFER_BIT);
                gl.depthFunc(far ? gl.GREATER : gl.LESS);
                culled(faces && faces[1 - far], () => pickPass([s.list[0].d], matrix, 1, dpr, programs.pick, { w, h }));
            }
        }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, layers.tex);
        return true;
    }

    // The triangles of a surface, or of several over the same grid, in painting order, kept in `own` as long as they are right:
    // for grids while the eye, the grids, and the sides from which the dividing pieces are seen stay (see paintOrder), for
    // other meshes while the eye and the data stay (see depthOrder).
    function orderFor(own, recs, matrix, stack) {
        const old = own.order,
            [rec] = recs,
            grids = rec.shape.grid && recs.map((r) => r.shape.grid),
            faces = recs.slice(stack ? 0 : 1).map((r) => facesFor(r, eye)),
            key = grids ? [...grids, ...faces.flatMap((f) => [f, f.version])] : [rec.changed];
        if (!old || !sameEye(old.eye, eye, rec.shape.ext) || !sameList(old.key, key)) {
            const next = grids ? paintOrder(grids, eye, faces.map((f) => f.below), old) : depthOrder(rec.mesh, rec.positions, matrix, old),
                { list, count } = next;
            own.order = {
                ...next,
                eye,
                key,
                index: next.changed ? buffer(gl.ELEMENT_ARRAY_BUFFER, list.subarray(0, count), old?.index) : old.index,
                indexType: list instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
            };
        }
        return own.order;
    }

    // Frees the buffers of all groups of woven graphs after the first n.
    function freeWeaves(n) {
        for (const own of weaves.splice(n)) for (const v of Object.values(own)) gl.deleteBuffer(v.buffer || v.index);
    }

    // The buffers of surfaces over the same grid for one draw: the values of the points of each, one after the other, and all of
    // them again for each copy (see paintOrder). They are copied from buffer to buffer on the graphics card. After a change the
    // buffer gets new memory, so nothing has to wait until the frame before is drawn.
    function weaveFor(own, recs, copies) {
        const n = recs.length,
            points = recs[0].vertices,
            fill = (key, size) => {
                const bytes = 4 * size * points,
                    // The numbers of the changes that are in the buffer
                    from = copies + ':' + recs.map((rec) => rec.sent[key]),
                    v = (own[key] ||= { buffer: gl.createBuffer() });
                if (v.from === from) return v.buffer;
                v.from = from;
                gl.bindBuffer(gl.COPY_WRITE_BUFFER, v.buffer);
                gl.bufferData(gl.COPY_WRITE_BUFFER, n * copies * bytes, gl.DYNAMIC_DRAW);
                recs.forEach((rec, m) => {
                    if (!rec[key]) return;
                    const data = key === 'position' && rec.shape.grid.holes ? filled(rec.shape.grid, rec.positions) : null;
                    if (!data) gl.bindBuffer(gl.COPY_READ_BUFFER, rec[key]);
                    for (let c = 0; c < copies; c++) {
                        const to = (m + n * c) * bytes;
                        if (data) gl.bufferSubData(gl.COPY_WRITE_BUFFER, to, data);
                        else gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, to, bytes);
                    }
                });
                return v.buffer;
            };
        return {
            points,
            position: fill('position', 3),
            param: fill('param', 2),
            color: recs.some((rec) => rec.color) ? fill('color', 3) : null
        };
    }

    // The program for parts of a translucent surface or of several woven ones (see prelude), linked when it is first needed. If that
    // is not possible, all surfaces are painted whole from now on.
    function partProgram(part) {
        const key = JSON.stringify(part);
        try {
            return (programs[key] ||= link(gl, SHADERS.surface.vs, SHADERS.surface.fs, { ...opts, part }));
        } catch (e) {
            whole = true;
            return null;
        }
    }

    // The tolerance used for sorting includes the distance to the origin.
    // It can accept a visibly bowed surface at a large offset. Check the
    // actual samples against the corner plane in units of the height span.
    function affine(rec, nu, nv) {
        const p = rec.positions, w = nu + 1, z = p[2],
            du = (p[3 * nu + 2] - z) / nu, dv = (p[3 * w * nv + 2] - z) / nv,
            { ext, tol } = rec.shape, limit = 2 ** -22 * ext[2];
        if (!(ext[0] && ext[1]) || tol[0] > 2e-6 * ext[0] || tol[1] > 2e-6 * ext[1]) return false;
        for (let j = 0; j <= nv; j++) {
            const row = z + j * dv;
            for (let i = 0; i <= nu; i++)
                if (!(Math.abs(p[3 * (j * w + i) + 2] - (row + i * du)) <= limit)) return false;
        }
        return true;
    }

    // A complete graph in a plane fills its rectangle. Seen nearly edge on,
    // short edges snap to different subpixels and make a jagged contour.
    // Use the corners for the translucent fill only. Keep the sampled mesh
    // for cuts, picking, depth, and any colour or line detail on its grid.
    function panel(rec, style) {
        const { kind, nu, nv, indices } = rec.mesh;
        if (kind !== 'graph' || rec.mesh.reuses === undefined || !(nu * nv > 1) || indices.length !== 6 * nu * nv) return rec;
        if (style.uColor[3] !== 1 || style.uClip[2] || style.uWire[2]) return rec;
        if (!(rec.shape.affine ??= affine(rec, nu, nv))) return rec;
        if (!rec.panelIndex || rec.columns !== nu || rec.rows !== nv) {
            const end = (nu + 1) * (nv + 1) - 1;
            rec.panelIndex = buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array([0, nu, end - nu, nu, end, end - nu]), rec.panelIndex);
            rec.columns = nu;
            rec.rows = nv;
        }
        return { ...rec, index: rec.panelIndex, indexType: gl.UNSIGNED_INT, count: 6 };
    }

    // Gives a body its program (`surface`: the one for whole surfaces), the values of its styles and the buffers of its triangles
    // (see drawSurface), and sends what is new. That is done before the first draw into the canvas, because some graphics systems
    // interrupt the drawing for it. False if there is no program.
    function prepare(e, surface, matrix, noOpaque) {
        const { rec, list, grids, cross, cuts, part } = e,
            n = list.length,
            layered = part.some(Boolean);
        if (rec.kind === 'lines') return true;
        e.program = n > 1 || layered || cuts.length ? partProgram({ woven: n, cross, layers: layered }) : surface;
        // The parts of a surface share the values of its style.
        e.styles = list.map((m) => m.style);
        if (n > 1) {
            const recs = list.map((m) => m.rec),
                own = (weaves[e.woven] ||= {});
            e.buffers = { ...weaveFor(own, recs, cross ? 2 ** (n - 1) : 1), ...orderFor(own, recs, matrix, !cross) };
        } else if (webgl2 && noOpaque && e.onlyPlane && !layered && !cuts.length) e.buffers = panel(rec, e.styles[0]);
        else e.buffers = e.plane || (!grids && hull(rec)) ? rec : { ...rec, ...orderFor(rec, [rec], matrix) };
        return !!e.program;
    }

    // Draws a body (see plan) that is prepared.
    function drawBody(e, surface, matrix, display, dpr) {
        const { rec, list, grids, cross, program: p } = e,
            n = list.length;
        if (rec.kind === 'lines') return drawLines(rec, list[0].d.style() || {}, matrix, Math.max(0, Math.min(1, list[0].d.opacity ?? 1)), dpr);
        if (p !== surface) {
            // The far clip plane makes the cut at the next woven surface, or else the first cut at a plane, if w is positive
            // on the whole surface (see programs.js).
            const boxes = list.map((m) => m.rec.shape),
                up = grids && grids[0].C,
                reach = cross ? Math.max(...boxes.map((s) => s.hi[up])) - Math.min(...boxes.map((s) => s.lo[up])) : 0;
            let near = Infinity,
                far = 0;
            for (const { lo, hi } of boxes)
                for (let c = 0; c < 8; c++) {
                    const v = matrix[3] * (c & 1 ? hi : lo)[0] + matrix[7] * (c & 2 ? hi : lo)[1] + matrix[11] * (c & 4 ? hi : lo)[2] + matrix[15];
                    near = Math.min(near, v);
                    far = Math.max(far, v);
                }
            const clip = near > 0.01 * far && !cross && e.cuts[0]?.clip;
            gl.useProgram(p.program);
            if (e.cuts.length) give(p, 'uCut', '4fv', e.cuts.flatMap(({ plane: [a, b, c, d] }) => [a / display[0], b / display[1], c / display[2], d]));
            give(p, 'uCuts', '2iv', [clip ? 1 : 0, e.cuts.length]);
            give(p, 'uFar', '1fv', [near <= 0.01 * far ? 0 : cross ? near / 2 : clip ? near / e.cuts[0].reach : 0]);
            give(p, 'uPart', '4fv', e.part.flatMap((r) => (r ? r.rule.slice(0, 4) : [-1, 0, 0, 0])));
            give(p, 'uSide', '1fv', e.part.map((r) => (r ? r.rule[4] : 0)));
            give(p, 'uSampleArea', '1fv', [e.panel ? 1 / samples : 0]);
            if (n > 1) give(p, 'uPoints', '1iv', [rec.vertices]);
            if (cross) {
                give(p, 'uUp', '3fv', [0, 1, 2].map((c) => (c === up ? 1 / reach : 0)));
                // Which one counts as the higher one where they touch? Of two the one that is nowhere below the other one, or else the
                // one of the higher rank. It must not depend on their order here.
                const recs = list.map((m) => m.rec),
                    score = (T) => recs.reduce((sum, S) => sum + (S === T ? 0 : above(S, T) || Math.sign(T.rank - S.rank)), 0),
                    order = [...recs].sort((S, T) => score(S) - score(T) || S.rank - T.rank);
                give(p, 'uLift', '1fv', recs.map((r) => 1e-6 * order.indexOf(r)));
            }
        }
        // A part that keeps nothing beside a dividing surface: only where that surface is on the canvas
        const inside = e.part.filter((r) => r && r.rule[1] < 0).map((r) => r.rect);
        if (inside.length) {
            const from = [0, 1].map((k) => Math.max(...inside.map((r) => r[k]))),
                to = [2, 3].map((k) => Math.min(...inside.map((r) => r[k])));
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(from[0], from[1], Math.max(0, to[0] - from[0]), Math.max(0, to[1] - from[1]));
        }
        // A convex surface in two halves, the far one first, or the half at hand
        for (const face of e.face ? [e.face] : !grids && !e.plane && hull(rec) ? halves(rec, matrix) : [0])
            culled(face, () => drawSurface(p, e.styles, e.buffers, matrix, display, dpr));
        if (inside.length) gl.disable(gl.SCISSOR_TEST);
    }

    // The rectangle of the canvas around the points of a surface, [left, bottom, right, top] in pixels. Everything if a point is
    // not before the eye.
    function rectOf(p, m) {
        let left = Infinity,
            bottom = Infinity,
            right = -Infinity,
            top = -Infinity;
        for (let o = 0; o < p.length; o += 3) {
            const x = p[o],
                y = p[o + 1],
                z = p[o + 2],
                w = m[3] * x + m[7] * y + m[11] * z + m[15],
                u = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
                v = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
            if (w <= 0) return [0, 0, 2 * half[0], 2 * half[1]];
            if (u < left) left = u;
            if (u > right) right = u;
            if (v < bottom) bottom = v;
            if (v > top) top = v;
        }
        const at = (v, k, out) => Math.max(0, Math.min(2 * half[k], out + Math.round(half[k] * (1 + v))));
        return [at(left, 0, -2), at(bottom, 1, -2), at(right, 0, 2), at(top, 1, 2)];
    }

    // Frees what the last frame at rest did not need: lists of triangles, depth layers, woven buffers.
    function sweepUp(parts) {
        for (const rec of store.values())
            if (rec.order && !parts.some((e) => e.rec === rec && e.list.length === 1)) {
                gl.deleteBuffer(rec.order.index);
                rec.order = null;
            }
        if (layers && !parts.some((e) => e.divides)) freeLayers();
        freeWeaves(Math.max(0, ...parts.map((e) => (e.woven ?? -1) + 1)));
    }

    /**
     * Colour pass into the default framebuffer: opaque drawables first, then the translucent ones from far to near (see
     * plan) with depthMask(false) and premultiplied blending.
     */
    function drawColor(layer, matrix, w, h) {
        const display = (layer.state && layer.state.displayScale) || [1, 1, 1],
            ds = display.map((s) => (Number.isFinite(s) && s !== 0 ? s : 1)),
            dpr = layer.dpr || 1,
            opaque = [],
            translucent = [];
        let surfaces = 0;
        for (const d of layer.drawables) {
            if (d.visible === false) continue;
            const a = d.opacity ?? 1;
            if (a > 0 && d.kind !== 'lines') surfaces++;
            if (a >= 1) opaque.push(d);
            else if (a > 0) translucent.push(d);
        }
        half = [w / 2, h / 2];
        scale = ds;
        const surface = layer.motion && surfaces <= 1 && programs.preview ? programs.preview : programs.surface;
        let bodies;
        // Once more if a program for parts of surfaces cannot be made
        do bodies = plan(translucent, matrix, w, h, dpr, layer.motion);
        while (!bodies.every((e) => prepare(e, surface, matrix, opaque.length === 0)));
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        // The first opaque fragment at equal depth wins, as in both pick passes.
        gl.depthFunc(gl.LESS);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        for (const p of Object.values(programs)) if (p) p.has = {};
        for (const d of opaque) {
            const rec = upload(d);
            if (rec.kind === 'lines') drawLines(rec, d.style() || {}, matrix, 1, dpr);
            else drawSurface(surface, [styled(d, rec, dpr)], rec, matrix, ds, dpr);
        }
        if (bodies.length) {
            gl.depthFunc(gl.LEQUAL);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
            for (const e of bodies) drawBody(e, surface, matrix, ds, dpr);
            gl.depthMask(true);
            gl.disable(gl.BLEND);
        }
        offset(0);
        if (!layer.motion) sweepUp(bodies);
    }

    function colorTexture(tex, w, h) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    // RGBA8 texture(s) + depth renderbuffer; a second colour attachment with MRT.
    function framebuffer(w, h) {
        if (fbo && fbo.w === w && fbo.h === h) return fbo;
        if (!fbo) {
            fbo = { fb: gl.createFramebuffer(), tex: gl.createTexture(), rb: gl.createRenderbuffer() };
            if (mrt) fbo.tex1 = gl.createTexture();
        }
        colorTexture(fbo.tex, w, h);
        if (fbo.tex1) colorTexture(fbo.tex1, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, fbo.rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, depthFormat, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbo.tex, 0);
        if (fbo.tex1) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, fbo.tex1, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, depthAttachment, gl.RENDERBUFFER, fbo.rb);
        let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE && fbo.tex1) {
            // No usable second attachment: fall back to two passes.
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
            gl.deleteTexture(fbo.tex1);
            fbo.tex1 = null;
            mrt = false;
            status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) throw Error('GL3D: incomplete pick framebuffer ' + status);
        fbo.w = w;
        fbo.h = h;
        return fbo;
    }

    function pickPass(list, matrix, mode, scale, p = programs.pick, size = fbo) {
        const u = p.u;
        gl.useProgram(p.program);
        gl.uniformMatrix4fv(u.uMatrix, false, matrix);
        if (u.uHalfViewport) gl.uniform2f(u.uHalfViewport, size.w / 2, size.h / 2);
        gl.uniform1i(u.uMode, mode);
        for (const d of list) {
            const rec = upload(d),
                style = d.style() || {};
            gl.uniform1f(u.uId, d.id);
            gl.uniform3fv(u.uClip, clipOf(style));
            offset(style.polygonOffset || 0, scale);
            attributes(p, [
                ['aPosition', rec.position, 3],
                ['aParam', rec.param, 2]
            ]);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.index);
            gl.drawElements(gl.TRIANGLES, rec.count, rec.indexType, 0);
        }
        offset(0);
    }

    /**
     * Offscreen passes over the occluders at w × h buffer pixels:
     * depth + id: RGB = packed window depth, A = id/255 (clear (1,1,1,0));
     * uv: RG = u16, BA = v16 (clear 0).
     * WebGL2 writes both in one pass to two attachments; WebGL1 draws twice.
     * Rows are in GL order (bottom first); depth.unpackGPU flips them.
     */
    function readDepth(layer, matrix, w, h) {
        const list = layer.occluders ? layer.occluders() : layer.drawables.filter(isOccluder),
            f = framebuffer(w, h),
            rgbaDepthId = new Uint8Array(w * h * 4),
            rgbaUV = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
        gl.viewport(0, 0, w, h);
        gl.colorMask(true, true, true, true);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.clearDepth(1);
        if (mrt && f.tex1) {
            gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
            gl.clearBufferfv(gl.COLOR, 0, [1, 1, 1, 0]);
            gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            pickPass(list, matrix, 1, layer.pickScale, programs.pickMRT);
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaDepthId);
            gl.readBuffer(gl.COLOR_ATTACHMENT1);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaUV);
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            return { rgbaDepthId, rgbaUV };
        }
        gl.clearColor(1, 1, 1, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        pickPass(list, matrix, 1, layer.pickScale);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaDepthId);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        pickPass(list, matrix, 2, layer.pickScale);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaUV);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { rgbaDepthId, rgbaUV };
    }

    function destroy() {
        for (const rec of store.values()) free(rec);
        store.clear();
        freeLayers();
        freeWeaves(0);
        for (const p of Object.values(programs)) gl.deleteProgram(p.program);
        if (fbo) {
            gl.deleteFramebuffer(fbo.fb);
            gl.deleteTexture(fbo.tex);
            if (fbo.tex1) gl.deleteTexture(fbo.tex1);
            gl.deleteRenderbuffer(fbo.rb);
            fbo = null;
        }
        enabled.clear();
    }

    return {
        gl,
        caps: { webgl2, derivatives, uint32 },
        programs,
        get mrt() {
            return mrt;
        },
        upload,
        release,
        drawColor,
        readDepth,
        destroy
    };
}
