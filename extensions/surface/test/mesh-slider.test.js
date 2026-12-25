/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleGraph, sampleParametric } from '../gl3d/mesh.js';

test('A slider keeps the index buffer of a surface with fixed holes and replaces it when they move', () => {
    const range = [-1, 1],
        grid = (height, hole, last) =>
            sampleGraph((x, y) => (x === hole && y === 0 ? NaN : x + y + height), range, range, { nu: 8, nv: 6, last });
    const a = grid(0, -0.5),
        b = grid(1, -0.5, a),
        c = grid(2, 0.5, b),
        d = grid(3, null, c);
    assert.ok(a.indices.length < 6 * a.nu * a.nv);
    assert.ok(a.indices === b.indices, 'unchanged triangles must not require another upload');
    assert.equal(c.indices.length, b.indices.length);
    assert.notEqual(c.indices, b.indices);
    assert.notEqual(d.indices, c.indices);
    for (const [mesh, fresh] of [[a, grid(0, -0.5)], [b, grid(1, -0.5)], [c, grid(2, 0.5)], [d, grid(3, null)]]) {
        assert.deepEqual(mesh.indices, fresh.indices);
        assert.deepEqual(mesh.positions, fresh.positions);
    }
});

test('A changed lattice still samples X, Y and Z on each edge in the original order', () => {
    const calls = [];
    const sample = (last) =>
        sampleParametric(
            (u, v) => { calls.push(['x', u, v]); return u; },
            (u, v) => { calls.push(['y', u, v]); return v; },
            (u, v) => { calls.push(['z', u, v]); return u + v; },
            [1, 0], [0, 2], { nu: 1, nv: 1, last }
        );
    const a = sample();
    calls.length = 0;
    const b = sample(a);
    assert.equal(a.indices, b.indices);
    const points = [[1, 0], [0, 0], [1, 2], [0, 2], [0.5, 0], [1, 1], [0.5, 1], [0, 1], [0.5, 2]];
    assert.deepEqual(calls, points.flatMap(([u, v]) => ['x', 'y', 'z'].map((k) => [k, u, v])));
});
