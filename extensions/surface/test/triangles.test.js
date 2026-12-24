import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTriangles } from '../gl3d/triangles.js';
import { GLMESH_DEFAULTS } from '../gl3d/glmesh3d.js';

function build(
    p,
    f,
    opts = {},
    box = [
        [-1, 1],
        [-1, 1],
        [-1, 1]
    ]
) {
    return buildTriangles(p, f, box, { ...GLMESH_DEFAULTS, ...opts });
}

test('typed triangles retain source numbering across clipping and degeneracy', () => {
    const p = new Float64Array([-2, 0, 0, 0, 1, 0, 0, -1, 0]);
    const m = build(p, new Uint32Array([0, 0, 1, 0, 1, 2]));
    assert.deepEqual([...m.triangle], [1, 1]);
    assert.deepEqual([...m.face], [1, 1]);
    assert.deepEqual(m.bounds, [
        [-1, 0],
        [-1, 1],
        [0, 0]
    ]);
    assert.equal(Math.round(m.params[6] * 65535), 1);
    assert.throws(() => build(p, [[2, 2, 2]]), /area/);
    assert.throws(() => build(p, [[0, 1, 3]]), /index/);
    assert.throws(() => build(p, [[0, 1, NaN]]), /index/);
    assert.throws(() => build([NaN, 0, 0], [[0, 0, 0]]), /vertex/);
    assert.throws(() => build(p, []), /faces/);
});

test('skip point and edge faces without changing polygon face numbers', () => {
    const p = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
    const m = build(p, [[0], [1, 2], [0, 1, 2], [2]], { edges: true, shading: 'smooth' });
    assert.equal(m.count, 4);
    assert.deepEqual([...m.face], [2]);
    assert.deepEqual([...m.triangle], [0]);
    assert.equal(m.edges.length, 18);
    assert.equal(build(p, [[0, 1], [2]]).bounds, null);
    assert.equal(build([p[0]], [[0]], { fit: true }).triangle.length, 0);
    assert.throws(() => build(p, [[3]]), /index/);
});

test('clipping at a corner produces no extra faces and a touch has no area', () => {
    const m = build(
        [
            [1, 0, 0],
            [0, 0.5, 0],
            [2, 0.5, 0]
        ],
        [[0, 1, 2]],
        { edges: true }
    );
    assert.equal(m.triangle.length, 1);
    assert.equal(m.edges.length, 12);
    assert.equal(
        build(
            [
                [1, -0.5, 0],
                [1, 0.5, 0],
                [2, 0.5, 0]
            ],
            [[0, 1, 2]]
        ).triangle.length,
        0
    );
    const q = 1e18,
        p = [
            [-q, -q, 0],
            [q, -q, 0],
            [q, q, 0]
        ];
    assert.throws(() => build(p, [[0, 1, 2]]), /fit/);
    assert.equal(build(p, [[0, 1, 2]], { fit: true }).triangle.length, 1);
});

test('concave polygon keeps its notch and only outlines its boundary', () => {
    const p = [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
        [0.5, 0.25, 0],
        [0, 1, 0]
    ];
    const m = build(p, [[0, 1, 2, 3, 4]], { edges: true });
    assert.deepEqual([...m.face], [0, 0, 0]);
    assert.equal(m.edges.length, 30);
    let area = 0;
    const v = m.positions;
    for (let i = 0; i < v.length; i += 9)
        area += Math.abs((v[i + 3] - v[i]) * (v[i + 7] - v[i + 1]) - (v[i + 4] - v[i + 1]) * (v[i + 6] - v[i])) / 2;
    assert.equal(area, 0.625);
});

test('crease and normal groups account for a reversed triangle', () => {
    const p = [
            [0, 0, 0],
            [0, 1, 0],
            [1, 0, 0],
            [-1, 0, 1]
        ],
        f = [
            [0, 1, 2],
            [0, 1, 3]
        ];
    const m = build(p, f, { edges: true, shading: 'smooth', angle: 50 });
    assert.equal(m.edges.length, 24);
    assert.ok(Math.abs(m.normals[0]) > 0.3);
    assert.equal(m.normals[0], -m.normals[9]);
    const sharp = build(p, f, { edges: true, shading: 'smooth', angle: 30 });
    assert.equal(sharp.edges.length, 30);
    assert.equal(sharp.normals[0], 0);
});

test('uniform fit rotates y up to z then scales and shifts in world space', () => {
    const m = build(
        [
            [0, 0, 0],
            [4, 0, 0],
            [0, 2, 0]
        ],
        [[0, 1, 2]],
        { up: 'y', fit: true, scale: 0.5, shift: [0, 0.25, 0.25] }
    );
    assert.deepEqual(m.bounds, [
        [-0.5, 0.5],
        [0.25, 0.25],
        [0, 0.5]
    ]);
});

for (const radius of [1, 5]) {
    test('fit keeps all sides of a decimal box at radius ' + radius, () => {
        const low = [-1.3, 2.7, 0.6], high = [1.5, 3.1, 1.4];
        const p = Array.from({ length: 8 }, (_, i) => low.map((x, k) => (i & (1 << k) ? high[k] : x)));
        const sides = [
            [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]
        ];
        const faces = sides.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
        const m = build(p, faces, { fit: true }, Array(3).fill([-radius, radius]));
        assert.deepEqual([...m.triangle], faces.map((_, i) => i));
        assert.deepEqual(m.bounds[0], [-radius, radius]);
    });
}

test('roundoff at a wall keeps a face but a real displacement clips it', () => {
    const p = [[0, 0, 0.1 + 0.2], [1, 0, 0.1 + 0.2], [0, 1, 0.1 + 0.2]];
    const box = [[0, 1], [0, 1], [0, 0.3]];
    assert.deepEqual(build(p, [[0, 1, 2]], {}, box).bounds?.[2], [0.3, 0.3]);
    assert.equal(build(p, [[0, 1, 2]], { shift: [0, 0, 1e-9] }, box).triangle.length, 0);
});

test('polygons join adjacent coincident corners and omit collapsed faces', () => {
    const p = [[0, 0, 0], [0, 0, 0], [1, 0, 0], [0, 1, 0], [0.5, 0, 0], [0.25, 0, 0]];
    const m = build(p, [[0, 1, 2, 3], [0, 2, 3, 1], [0, 1, 1, 2], [0, 5, 4, 2], [0, 2, 3]]);
    assert.deepEqual([...m.face], [0, 1, 4]);
    assert.equal(m.count, 5);
});

for (const h of [0, 1e-6]) {
    test('a flat square has only four edges with an interior sliver of height ' + h, () => {
        const p = [[-0.8, -0.8, 0], [0.8, -0.8, 0], [0.8, 0.8, 0], [-0.8, 0.8, 0], [0, h, h]];
        const f = [[0, 1, 2], [0, 2, 4], [0, 4, 3], [4, 2, 3]];
        for (const shading of ['flat', 'smooth']) {
            for (const faces of [f, [f[1].slice().reverse(), f[2], f[3], f[0]]]) {
                const m = build(p, faces, { edges: true, shading });
                assert.equal(m.edges.length / 6, 4);
                assert.equal(m.triangle.length, h ? 4 : 3);
                for (let i = 2; i < m.normals.length; i += 3) assert.ok(Math.abs(m.normals[i]) > 0.999);
            }
        }
    });
}
