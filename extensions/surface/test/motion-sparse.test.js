/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGrid, motionMesh, sampleGraph, sampleParametric } from '../gl3d/mesh.js';
import { rasterize } from '../gl3d/depth.js';

function checkSources(full, preview) {
    assert.ok(preview.sourceIndices instanceof Uint16Array);
    assert.equal(preview.sourceIndices.length, preview.positions.length / 3);
    for (const [k, p] of preview.sourceIndices.entries()) {
        for (const [key, n] of [['positions', 3], ['params', 2]]) {
            for (let c = 0; c < n; c++) assert.equal(preview[key][n * k + c], full[key][n * p + c]);
        }
    }
}

test('all reduced meshes map positions and UVs back to the original vertex numbers', () => {
    const r = [-1, 1];
    for (const full of [
        sampleGraph((x, y) => x * y, r, r, { nu: 250 }),
        sampleParametric((u) => u, (u, v) => v, (u, v) => u + v, r, r, { nu: 83, nv: 48 })
    ]) checkSources(full, motionMesh(full));
});

test('an isolated missing vertex preserves the hole and the signed area at 250 steps', () => {
    const full = sampleGraph((x, y) => x === 0 && y === 0 ? NaN : x * y, [-1, 1], [-1, 1], { nu: 250 }),
        preview = motionMesh(full);
    assert.equal(full.indices.length / 3, 124994);
    assert.ok(preview.indices.length / 3 < 2500);
    assert.equal(motionMesh(full), preview);
    assert.equal(motionMesh(preview), preview);
    checkSources(full, preview);
    // Count area in original half-cells. Test each triangle's winding as well.
    const w = full.nu + 1, x = (p) => p % w, y = (p) => Math.floor(p / w);
    let area = 0;
    for (let t = 0; t < preview.indices.length; t += 3) {
        const [a, b, c] = preview.indices.slice(t, t + 3).map((k) => preview.sourceIndices[k]);
        const twice = (x(b) - x(a)) * (y(c) - y(a)) - (x(c) - x(a)) * (y(b) - y(a));
        assert.ok(twice > 0);
        area += twice;
    }
    assert.equal(area, full.indices.length / 3);
});

test('corner, horizontal edge and diagonal holes retain the exact missing half-cells', () => {
    const r = [0, 128],
        f = (x, y) => (x === 0 && y === 0) || (x === 37.5 && y === 31) || (x === 92.5 && y === 75.5) ? NaN : 0,
        full = sampleGraph(f, r, r, { nu: 128 }),
        preview = motionMesh(full);
    assert.equal(2 * full.nu * full.nv - full.indices.length / 3, 5);
    assert.ok(preview.indices.length < full.indices.length);
    // Four pixels per source cell expose both halves. Every original x/y and
    // UV is exactly representable, so the whole coverage mask must agree.
    const m = [1 / 64, 0, 0, 0, 0, 1 / 64, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1],
        draw = (mesh) => rasterize([{ ...mesh, id: 1 }], m, 512, 512, 1, 'holes');
    assert.deepEqual(draw(preview).id, draw(full).id);
});

test('sparse previews leave custom topology, grids and parametric holes untouched', () => {
    const r = [0, 48], f = (x, y) => x === 0 && y === 0 ? NaN : 0,
        full = sampleGraph(f, r, r, { nu: 48 }),
        grid = fromGrid({
            n: 48, domain: [r, r], lo: 0, hi: 0,
            vertices: Array.from({ length: 49 ** 2 }, (_, k) => full.positions.subarray(3 * k, 3 * k + 3)),
            triangles: Array.from({ length: full.indices.length / 3 }, (_, k) => full.indices.subarray(3 * k, 3 * k + 3))
        }),
        parametric = sampleParametric((u) => u, (u, v) => v, f, r, r, { nu: 48 });
    full.indices[1] = full.indices[0];
    let reads = 0;
    full.indices = new Proxy(full.indices, {
        get(indices, key) {
            if (key !== 'length') reads++;
            return indices[key];
        }
    });
    for (const mesh of [full, grid, parametric]) assert.ok(motionMesh(mesh) === mesh);
    assert.ok(reads <= 6, 'reject malformed topology at the first cell with too many omissions');
});

test('a supplied grid with custom winding keeps its front and back during motion', () => {
    const r = [0, 48], full = sampleGraph(() => 0, r, r, { nu: 48 }),
        grid = {
            n: 48, domain: [r, r], lo: 0, hi: 0,
            vertices: Array.from({ length: 49 ** 2 }, (_, k) => full.positions.subarray(3 * k, 3 * k + 3)),
            triangles: Array.from({ length: full.indices.length / 3 }, (_, k) => full.indices.slice(3 * k, 3 * k + 3))
        };
    assert.equal(motionMesh(fromGrid(grid)).nu, 32);
    for (const triangle of grid.triangles) triangle.reverse();
    const reversed = fromGrid(grid);
    assert.ok(motionMesh(reversed) === reversed, 'keep the supplied winding');
});

test('the motion preview is used up to 16 missing triangles and not beyond', () => {
    // Isolated missing interior vertices each remove six triangles.
    for (const count of [2, 3]) {
        const missing = new Set(Array.from({ length: count }, (_, i) => (5 + 8 * i) / 48 - 1));
        const m = sampleGraph((x, y) => y === 0 && missing.has(x) ? NaN : x + y, [-1, 1], [-1, 1], { nu: 96 });
        assert.equal(2 * m.nu * m.nv - m.indices.length / 3, count * 6);
        if (count === 2) assert.ok(motionMesh(m).nu < m.nu);
        else assert.ok(motionMesh(m) === m, 'the full mesh');
    }
});
