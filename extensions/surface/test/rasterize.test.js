/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// CPU depth during a camera drag. Check work per vertex independently of host speed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterize } from '../gl3d/depth.js';
import { sampleGraph } from '../gl3d/mesh.js';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

test('an in-bounds indexed surface snaps each shared vertex to subpixels only once', (t) => {
    const mesh = sampleGraph((x, y) => x * y, [-1, 1], [-1, 1], { nu: 32 }),
        round = t.mock.method(Math, 'round'),
        buf = rasterize([{ id: 1, ...mesh }], identity, 980, 736, 0.25, 'drag'),
        calls = round.mock.callCount();
    round.mock.restore();
    assert.equal(buf.id.length, 245 * 184);
    assert.ok(buf.id.every((id) => id === 1));
    // Two dimensions for the backing store, then x and y per projected vertex.
    const limit = 2 + 2 * mesh.positions.length / 3;
    assert.ok(calls <= limit, `${calls} coordinate roundings, expected at most ${limit}`);
});

test('shared vertices keep exact depth and UV across a clipped and an intact triangle', () => {
    // w = 1 + z/4. Only the first corner crosses the near plane. A second item
    // with no parameters covers the middle of the two bottom rows.
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0.25, 0, 0, 0, 1],
        quad = {
            id: 1,
            positions: [-1, 1, -1.5, 1, 1, 0.2, -1, -1, 0.3, 1, -1, 0.4],
            params: [0, 0, 1, 0, 0, 1, 1, 1],
            indices: [0, 1, 2, 2, 3, 1]
        },
        front = { id: 2, positions: [-0.75, 0, -0.45, 0.75, 0, -0.45, 0, -1, -0.45], indices: [0, 1, 2] },
        buf = rasterize([quad, front], matrix, 4, 4, 1, 'clip');

    // Original 24-bit depth and 16-bit UV codes, decoded exactly as in a DepthBuffer.
    const decode = (codes, max) => Float32Array.from(codes, (code) => code / max);
    assert.deepEqual([...buf.id], [0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 2, 2, 1]);
    assert.deepEqual(buf.depth, decode([
        Infinity, 3356044, 6711329, 10066614,
        3552305, 6908687, 10263972, 10461581,
        7105823, 4135229, 4135229, 10856548,
        10658688, 4135229, 4135229, 11251515
    ], 16777215));
    assert.deepEqual(buf.u, decode([
        NaN, 25641, 40556, 58612,
        11284, 24910, 41421, 58952,
        9086, NaN, NaN, 59300,
        6389, NaN, NaN, 59658
    ], 65535));
    assert.deepEqual(buf.v, decode([
        NaN, 11403, 9376, 6923,
        25609, 24934, 24114, 24063,
        40668, NaN, NaN, 41638,
        59146, NaN, NaN, 59666
    ], 65535));
});

test('reusing clipping records preserves consecutive cuts at the near and far planes', () => {
    const mesh = { id: 3, ...sampleGraph((x, y) => 4 * x * y, [-1, 1], [-1, 1], { nu: 6 }) },
        triangles = [];
    for (let i = 0; i < mesh.indices.length; i += 3) {
        triangles.push({ ...mesh, indices: mesh.indices.subarray(i, i + 3) });
    }
    const draw = (items) => rasterize(items, identity, 53, 47, 1, 'cuts'),
        together = draw([mesh]);
    assert.equal(together.id[0], 0);
    assert.equal(together.id[23 * 53 + 26], 3);
    assert.deepEqual(together, draw(triangles));
});
