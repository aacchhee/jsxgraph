/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// gl3d/mesh.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_STEPS,
    fromGrid,
    sampleGraph,
    sampleParametric,
    autoSteps,
    vertexNormals,
    clipZ,
    detectWrap
} from '../gl3d/mesh.js';
import { contourLines } from '../gl3d/contour.js';

// A square grid of (n+1)² vertices. Omit each triangle rejected by keep.
function grid(f, domain, n, keep = () => true) {
    const [[a, b], [c, d]] = domain,
        vertices = [],
        triangles = [];
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const x = a + ((b - a) * i) / n,
                y = c + ((d - c) * j) / n;
            vertices.push([x, y, f(x, y)]);
        }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * (n + 1) + i;
            for (const t of [
                [p, p + 1, p + n + 1],
                [p + 1, p + n + 2, p + n + 1]
            ])
                if (t.every((k) => Number.isFinite(vertices[k][2])) && keep(t)) triangles.push(t);
        }
    const zs = vertices.map((v) => v[2]).filter(Number.isFinite);
    return { domain, vertices, triangles, n, lo: Math.min(...zs), hi: Math.max(...zs) };
}

const hills = (x, y) => (7 * x * y) / Math.exp(x * x + y * y);

test('fromGrid: indices are grid.triangles, params normalised, unused vertices NaN', () => {
    const g = grid((x, y) => (x * x + y * y > 3.5 ? NaN : hills(x, y)), [[-2, 2], [-1, 3]], 24, (t) => t[0] % 7 !== 3);
    g.lo = -1.1; // a clipped colour range
    g.hi = 1.2;
    const m = fromGrid(g);
    assert.equal(m.kind, 'graph');
    assert.equal(m.nu, 24);
    assert.equal(m.nv, 24);
    assert.ok(m.positions instanceof Float32Array && m.positions.length === 3 * 25 * 25);
    assert.ok(m.params instanceof Float32Array && m.params.length === 2 * 25 * 25);
    assert.ok(m.indices instanceof Uint16Array);
    assert.deepEqual(Array.from(m.indices), g.triangles.flat());
    assert.deepEqual(m.uRange, [-2, 2]);
    assert.deepEqual(m.vRange, [-1, 3]);
    assert.deepEqual(m.zRange, [-1.1, 1.2]); // the grid's (clipped) range
    const used = new Set(g.triangles.flat());
    g.vertices.forEach((v, k) => {
        assert.equal(m.params[2 * k], Math.fround((v[0] + 2) / 4));
        assert.equal(m.params[2 * k + 1], Math.fround((v[1] + 1) / 4));
        for (let c = 0; c < 3; c++) {
            if (used.has(k)) assert.equal(m.positions[3 * k + c], Math.fround(v[c]));
            else assert.ok(Number.isNaN(m.positions[3 * k + c]));
        }
    });
});

test('fromGrid accepts the full Uint16 lattice and rejects mismatched dimensions', () => {
    const domain = [[-1, 1], [-1, 1]],
        vertices = Array(65536).fill([0, 0, 0]),
        g = { domain, vertices, n: 255, triangles: [[65535, 65534, 65279]] };
    assert.equal(fromGrid(g).indices[0], 65535);
    assert.throws(() => fromGrid({ ...g, n: 256 }), /65536/);
    for (const n of [-1, 0, 1.5, NaN]) assert.throws(() => fromGrid({ ...g, n }), RangeError);
    assert.throws(() => fromGrid({ ...g, n: 254 }), /vertices/);
});

test('fromGrid round trip with sampled data', () => {
    const g = grid(hills, [[-2, 2], [-2, 2]], 96);
    const m = fromGrid(g);
    assert.deepEqual(Array.from(m.indices), g.triangles.flat());
    assert.deepEqual(m.zRange, [g.lo, g.hi]);
    for (const k of new Set(g.triangles.flat()))
        for (let c = 0; c < 3; c++) assert.equal(m.positions[3 * k + c], Math.fround(g.vertices[k][c]));
});

test('midpoint refinement keeps smooth graphs intact and cuts steps and poles', () => {
    const r = [-5, 5], n = 96;
    for (const f of [(x, y) => Math.sin(x * x + y * y), (x) => Math.sin(20 * x)]) {
        assert.equal(sampleGraph(f, r, r, { nu: n }).indices.length, 6 * n * n);
    }
    for (const f of [Math.sign, (x) => 1 / x, (x) => 1 / (x * x)]) {
        const m = sampleGraph((x) => f(x - 0.013), r, r, { nu: n });
        assert.equal(m.indices.length, 6 * (n - 1) * n);
        for (let t = 0; t < m.indices.length; t += 3) {
            const sides = [0, 1, 2].map((k) => m.positions[3 * m.indices[t + k]] < 0.013);
            assert.ok(sides.every((side) => side === sides[0]));
        }
    }
});

test('a large height change can conceal a step or pole at an apparently linear midpoint', () => {
    const r = [-2, 2];
    for (const f of [(x) => Math.sign(x - 0.5), (x) => 1 / (x - 0.2) ** 2]) {
        assert.equal(sampleGraph(f, r, r, { nu: 4 }).indices.length, 6 * 3 * 4);
    }
    assert.equal(sampleGraph((x) => x, r, r, { nu: 1 }).indices.length, 6);
});

test('sampleGraph matches the grid layout and drops jumps', () => {
    const bowl = sampleGraph((x, y) => x * x + y * y, [-2, 2], [-2, 2]);
    assert.equal(bowl.kind, 'graph');
    assert.equal(bowl.nu, 96);
    assert.equal(bowl.indices.length, 3 * 2 * 96 * 96); // smooth: every triangle kept
    const ref = grid((x, y) => x * x + y * y, [[-2, 2], [-2, 2]], 96);
    assert.deepEqual(Array.from(bowl.indices), ref.triangles.flat());
    assert.equal(bowl.lo, 0);
    assert.equal(bowl.hi, 8);
    assert.deepEqual(bowl.zRange, [0, 8]);
    for (let k = 0; k < bowl.params.length / 2; k++) {
        const x = bowl.positions[3 * k],
            y = bowl.positions[3 * k + 1];
        assert.ok(Math.abs(bowl.params[2 * k] - (x + 2) / 4) < 1e-6);
        assert.ok(Math.abs(bowl.params[2 * k + 1] - (y + 2) / 4) < 1e-6);
    }
    // A step at x = 0.01: no kept triangle spans it; with jumps:false they are kept.
    const step = (x) => (x < 0.01 ? 0 : 1);
    const jumpy = sampleGraph(step, [-1, 1], [-1, 1], { nu: 20, nv: 10 });
    assert.equal(jumpy.nu, 20);
    assert.equal(jumpy.nv, 10);
    for (let t = 0; t < jumpy.indices.length; t += 3) {
        const zs = [0, 1, 2].map((e) => jumpy.positions[3 * jumpy.indices[t + e] + 2]);
        assert.ok(Math.max(...zs) === Math.min(...zs));
    }
    assert.ok(jumpy.indices.length < 3 * 2 * 20 * 10);
    const kept = sampleGraph(step, [-1, 1], [-1, 1], { nu: 20, nv: 10, jumps: false });
    assert.equal(kept.indices.length, 3 * 2 * 20 * 10);
    // Non-finite values: their triangles are dropped and the vertices become NaN.
    const holey = sampleGraph((x, y) => (x * x + y * y < 0.25 ? NaN : x), [-1, 1], [-1, 1], { nu: 16 });
    const used = new Set(holey.indices);
    for (let k = 0; k < holey.positions.length / 3; k++)
        if (!used.has(k)) assert.ok(Number.isNaN(holey.positions[3 * k]));
        else assert.ok(Number.isFinite(holey.positions[3 * k + 2]));
    // A constant function keeps every triangle (zero range).
    const flat = sampleGraph(() => 2, [0, 1], [0, 1], { nu: 4 });
    assert.equal(flat.indices.length, 3 * 2 * 16);
    assert.deepEqual([flat.lo, flat.hi], [2, 2]);
    // Nothing finite: an empty mesh with NaN range.
    const none = sampleGraph(() => NaN, [0, 1], [0, 1], { nu: 4 });
    assert.equal(none.indices.length, 0);
    assert.ok(Number.isNaN(none.lo) && Number.isNaN(none.hi));
});

test('sampleParametric: Uint16 index bound at 250, params, cap', () => {
    const R = 2,
        r = 0.7;
    const torus = sampleParametric(
        (u, v) => (R + r * Math.cos(v)) * Math.cos(u),
        (u, v) => (R + r * Math.cos(v)) * Math.sin(u),
        (u, v) => r * Math.sin(v),
        [0, 2 * Math.PI],
        [0, 2 * Math.PI],
        { nu: 250 }
    );
    assert.equal(MAX_STEPS, 250);
    assert.equal(torus.kind, 'parametric');
    assert.equal(torus.nu, 250);
    assert.equal(torus.nv, 250);
    assert.ok(torus.indices instanceof Uint16Array);
    assert.equal(torus.positions.length / 3, 251 * 251);
    assert.ok(torus.positions.length / 3 <= 65536);
    assert.ok(torus.indices.reduce((m, k) => Math.max(m, k), 0) < 65536);
    assert.equal(torus.indices.length, 3 * 2 * 250 * 250);
    assert.ok(Math.abs(torus.lo + r) < 1e-4 && Math.abs(torus.hi - r) < 1e-4);
    assert.deepEqual(torus.uRange, [0, 2 * Math.PI]);
    assert.equal(torus.params[2 * 251 * 3 + 2 * 5], Math.fround(5 / 250));
    assert.equal(torus.params[2 * 251 * 3 + 2 * 5 + 1], Math.fround(3 / 250));
    // Requests above the cap are clamped; below 1 becomes 1.
    const capped = sampleParametric((u) => u, (u, v) => v, () => 0, [0, 1], [0, 1], { nu: 1000, nv: 0 });
    assert.equal(capped.nu, 250);
    assert.equal(capped.nv, 1);
    // A flat parametric disc (zero z range) keeps its triangles.
    const disc = sampleParametric(
        (u, v) => u * Math.cos(v),
        (u, v) => u * Math.sin(v),
        () => 0,
        [0, 1],
        [0, 2 * Math.PI],
        { nu: 8, nv: 32 }
    );
    assert.equal(disc.indices.length, 3 * 2 * 8 * 32);
    // A jump in X drops the triangles across it.
    const cut = sampleParametric((u) => (u < 0.5 ? u : u + 5), (u, v) => v, () => 0, [0, 1], [0, 1], { nu: 9 });
    assert.ok(cut.indices.length < 3 * 2 * 81);
});

test('autoSteps clamps to [32, 160]', () => {
    assert.equal(autoSteps(600, 480), 80);
    assert.equal(autoSteps(600, 480, 4), 40);
    assert.equal(autoSteps(100, 100), 32);
    assert.equal(autoSteps(4000, 3000), 160);
    assert.equal(autoSteps(4000, 3000, 9), 160);
    assert.equal(autoSteps(4000, 3000, 100), 50);
    assert.equal(autoSteps(0, 0), 32);
    assert.equal(autoSteps(960, 960, 0), 160);
    assert.equal(autoSteps(NaN, 300), 96);
    for (let w = 0; w < 3000; w += 37) {
        const n = autoSteps(w, w * 0.8, 1 + (w % 5));
        assert.ok(Number.isInteger(n) && n >= 32 && n <= 160);
    }
});

test('vertexNormals: unit length, upward for graphs, display scale', () => {
    const m = sampleGraph(hills, [-2, 2], [-2, 2], { nu: 40 });
    const n = vertexNormals(m);
    assert.ok(n instanceof Float32Array && n.length === m.positions.length);
    for (let k = 0; k < n.length / 3; k++) {
        assert.ok(Math.abs(Math.hypot(n[3 * k], n[3 * k + 1], n[3 * k + 2]) - 1) < 1e-6);
        assert.ok(n[3 * k + 2] > 0);
    }
    // The analytic normal of the plane z = 0.5x − 0.25y.
    const plane = sampleGraph((x, y) => 0.5 * x - 0.25 * y, [0, 1], [0, 1], { nu: 3 });
    const pn = vertexNormals(plane),
        len = Math.hypot(0.5, 0.25, 1);
    for (let k = 0; k < pn.length / 3; k++) {
        assert.ok(Math.abs(pn[3 * k] + 0.5 / len) < 1e-6);
        assert.ok(Math.abs(pn[3 * k + 1] - 0.25 / len) < 1e-6);
    }
    // Displayed with z stretched by 4: n ∝ (−0.5·4, 0.25·4, 1).
    const sn = vertexNormals(plane, { scale: [1, 1, 4] }),
        slen = Math.hypot(2, 1, 1);
    assert.ok(Math.abs(sn[0] + 2 / slen) < 1e-6 && Math.abs(sn[2] - 1 / slen) < 1e-6);
    // Vertices no triangle uses get [0, 0, 1].
    const holey = sampleGraph((x) => (x > 0.6 ? NaN : x), [0, 1], [0, 1], { nu: 4 });
    const hn = vertexNormals(holey);
    assert.deepEqual(Array.from(hn.slice(3 * 4, 3 * 5)), [0, 0, 1]);
});

const area2D = (m) => {
    let s = 0;
    const P = m.positions,
        I = m.indices;
    for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((k) => [P[3 * k], P[3 * k + 1]]);
        s += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    return s;
};

test('clipZ keeps exactly the part with z ∈ [lo, hi]', () => {
    // The plane z = x over [−1, 1]²: the slab z ∈ [−0.5, 0.3] covers x ∈ [−0.5, 0.3], area 1.6.
    const plane = sampleGraph((x) => x, [-1, 1], [-1, 1], { nu: 7 });
    const c = clipZ(plane, -0.5, 0.3);
    assert.ok(Math.abs(area2D(c) - 1.6) < 1e-6);
    for (let k = 0; k < c.positions.length / 3; k++) {
        const z = c.positions[3 * k + 2];
        assert.ok(z >= -0.5 && z <= Math.fround(0.3), String(z));
        assert.ok(Math.abs(c.params[2 * k] - (c.positions[3 * k] + 1) / 2) < 1e-6);
    }
    assert.ok(c.positions instanceof Float32Array && c.indices instanceof Uint16Array);
    assert.deepEqual(c.zRange, [-0.5, 0.3]);
    // Watertight: every interior edge is shared by exactly two triangles.
    const edges = new Map();
    for (let t = 0; t < c.indices.length; t += 3)
        for (let e = 0; e < 3; e++) {
            const a = c.indices[t + e],
                b = c.indices[t + ((e + 1) % 3)],
                key = Math.min(a, b) + ',' + Math.max(a, b);
            edges.set(key, (edges.get(key) || 0) + 1);
        }
    let boundary = 0;
    for (const n of edges.values()) {
        assert.ok(n <= 2);
        if (n === 1) boundary++;
    }
    // Boundary = 2·7 cut edges along x = −0.5, 0.3 (one per row) + the y = ±1 sides.
    assert.ok(boundary > 0);
    // Clipping a curved graph: every vertex in range, the cut level curves are on the border.
    const bowl = sampleGraph((x, y) => x * x + y * y, [-2, 2], [-2, 2], { nu: 32 });
    const cb = clipZ(bowl, 1, 3);
    for (let k = 2; k < cb.positions.length; k += 3) assert.ok(cb.positions[k] >= 1 && cb.positions[k] <= 3);
    assert.ok(cb.indices.length > 0);
    // The annulus 1 ≤ r² ≤ 3 has area 2π (the mesh area is a little smaller: chords).
    assert.ok(Math.abs(area2D(cb) - 2 * Math.PI) < 0.05);
    // Contours on the clipped mesh: the level 2 loop is unchanged.
    const a = contourLines(bowl, 2),
        b = contourLines(cb, 2);
    assert.equal(b.length, 1);
    assert.equal(b[0].points.length, a[0].points.length);
    // Empty and full ranges.
    assert.equal(clipZ(bowl, 10, 20).indices.length, 0);
    assert.equal(clipZ(bowl, 3, 1).indices.length, 0);
    assert.equal(clipZ(bowl, -1, 9).indices.length, bowl.indices.length);
    // Float64 input stays Float64.
    const f64 = { ...plane, positions: Float64Array.from(plane.positions) };
    assert.ok(clipZ(f64, 0, 1).positions instanceof Float64Array);
});

test('detectWrap: torus, Möbius strip, sphere, cylinder, graphs and broken samples', () => {
    const TAU = 2 * Math.PI,
        torus = (u, v) => [(2 + 0.6 * Math.cos(v)) * Math.cos(u), (2 + 0.6 * Math.cos(v)) * Math.sin(u), 0.6 * Math.sin(v)],
        mobius = (u, v) => [(2 + v * Math.cos(u / 2)) * Math.cos(u), (2 + v * Math.cos(u / 2)) * Math.sin(u), v * Math.sin(u / 2)],
        sphere = (u, v) => [Math.sin(v) * Math.cos(u), Math.sin(v) * Math.sin(u), Math.cos(v)],
        // Cylindrical (r, θ) with θ as the second parameter: periodic in v.
        dish = (r, t) => [r * Math.cos(t), r * Math.sin(t), 0.1 * r * r];
    assert.deepEqual(detectWrap(torus, [0, TAU], [0, TAU]), { u: 'periodic', v: 'periodic' });
    assert.deepEqual(detectWrap(mobius, [0, TAU], [-0.8, 0.8]), { u: 'flip', v: 'none' });
    // The same strip with the parameters swapped flips in v.
    assert.deepEqual(detectWrap((a, b) => mobius(b, a), [-0.8, 0.8], [0, TAU]), { u: 'none', v: 'flip' });
    assert.deepEqual(detectWrap(sphere, [0, TAU], [0, Math.PI]), { u: 'periodic', v: 'none' });
    assert.deepEqual(detectWrap(dish, [0.3, 2.2], [0, TAU]), { u: 'none', v: 'periodic' });
    // Half a turn is no seam; a graph never is one.
    assert.deepEqual(detectWrap(torus, [0, Math.PI], [0, TAU]), { u: 'none', v: 'periodic' });
    assert.deepEqual(detectWrap((x, y) => [x, y, x * y], [-1, 1], [-1, 1]), { u: 'none', v: 'none' });
    // Within 1e-6·diag: a tiny gap still counts, a visible one does not.
    const gap = (e) => (u, v) => [Math.cos(u) + e * u, Math.sin(u), v];
    assert.equal(detectWrap(gap(1e-9), [0, TAU], [0, 1]).u, 'periodic');
    assert.equal(detectWrap(gap(1e-3), [0, TAU], [0, 1]).u, 'none');
    // Non-finite or throwing samples: none; a constant map has no diagonal.
    assert.deepEqual(detectWrap(() => [NaN, 0, 0], [0, 1], [0, 1]), { u: 'none', v: 'none' });
    assert.deepEqual(
        detectWrap(
            () => {
                throw Error('x');
            },
            [0, 1],
            [0, 1]
        ),
        { u: 'none', v: 'none' }
    );
    assert.deepEqual(detectWrap(() => [1, 2, 3], [0, 1], [0, 1]), { u: 'none', v: 'none' });
});
test('partial lattices contain only used indices, in winding order', () => {
    const domain = [0, 1],
        z = (x) => x < 0.5 ? x : NaN,
        opts = { nu: 4, nv: 2 },
        graph = sampleGraph(z, domain, domain, opts),
        parametric = sampleParametric((u) => u, (u, v) => v, z, domain, domain, opts);
    for (const mesh of [graph, parametric]) {
        assert.deepEqual(mesh.indices, new Uint16Array([0, 1, 5, 1, 6, 5, 5, 6, 10, 6, 11, 10]));
        assert.equal(mesh.indices.buffer.byteLength, mesh.indices.byteLength);
        assert.ok(Number.isNaN(mesh.positions[3 * 2]));
        assert.equal(mesh.positions[3 * 11 + 2], 0.25);
    }
});
