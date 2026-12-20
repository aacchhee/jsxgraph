// geom3d.js (FEATURES §5.9): plane bases, line and plane clipping, fan maps, coordinates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    cross,
    dot3,
    norm3,
    normalize3,
    planeBasis,
    clipLineToBox,
    clipPlaneToBox,
    clipPolygonToBox,
    planeSquare,
    fanMap,
    polygonArea,
    cylindrical,
    spherical
} from '../geom3d.js';

const BOX = [
    [-2, 2],
    [-2, 2],
    [-1, 4]
];
const near = (a, b, tol = 1e-12) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, `${a} vs ${b}`));
const inside = (p, box, eps = 1e-9) => p.every((x, k) => x >= box[k][0] - eps && x <= box[k][1] + eps);

test('vector helpers', () => {
    assert.deepEqual(cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
    assert.equal(dot3([1, 2, 3], [4, 5, 6]), 32);
    assert.equal(norm3([3, 4, 12]), 13);
    near(normalize3([0, 3, 4]), [0, 0.6, 0.8]);
    assert.equal(normalize3([0, 0, 0]), null);
    assert.equal(normalize3([1e-301, 0, 0]), null);
});

test('planeBasis is orthonormal, right-handed and deterministic', () => {
    for (const n of [
        [0, 0, 1],
        [1, 1, 2],
        [-3, 0.2, 0.1],
        [0, -1, 0],
        [1e-8, 2, -5]
    ]) {
        const [e1, e2] = planeBasis(n),
            m = normalize3(n);
        assert.ok(Math.abs(norm3(e1) - 1) < 1e-12 && Math.abs(norm3(e2) - 1) < 1e-12);
        assert.ok(Math.abs(dot3(e1, e2)) < 1e-12 && Math.abs(dot3(e1, m)) < 1e-12 && Math.abs(dot3(e2, m)) < 1e-12);
        near(cross(e1, e2), m, 1e-12);
        assert.deepEqual(planeBasis(n), [e1, e2]);
        planeBasis(n.map((x) => 3 * x)).forEach((e, i) => near(e, [e1, e2][i], 1e-15));
    }
    assert.equal(planeBasis([0, 0, 0]), null);
});

test('clipLineToBox: through, along an axis, through a corner region, and misses', () => {
    const r = clipLineToBox([0, 0, 0], [1, 0, 0], BOX);
    assert.deepEqual(r, [-2, 2]);
    const s = clipLineToBox([0.5, 0.5, 1.5], [1, 1, 2], BOX);
    near(s, [-1.25, 1.25]);
    // Both ends on the box surface.
    for (const t of s) assert.ok(inside([0.5 + t, 0.5 + t, 1.5 + 2 * t], BOX));
    // Parallel to a face, outside → null.
    assert.equal(clipLineToBox([0, 3, 0], [1, 0, 0], BOX), null);
    // Misses diagonally.
    assert.equal(clipLineToBox([5, 0, 0], [0, 1, 1], BOX), null);
    // Touches only an edge (degenerate interval) → null.
    assert.equal(clipLineToBox([2, 2, 0], [1, -1, 0], BOX), null);
    assert.equal(clipLineToBox([0, 0, 0], [0, 0, 0], BOX), null);
});

test('clipPlaneToBox: horizontal, oblique, through a corner, edge-touching and missing planes', () => {
    const h = clipPlaneToBox([0, 0, 1], [0, 0, 1], BOX);
    assert.equal(h.length, 4);
    assert.ok(Math.abs(polygonArea(h) - 16) < 1e-12);
    for (const p of h) assert.ok(Math.abs(p[2] - 1) < 1e-12);
    // Counter-clockwise around +z.
    let s = 0;
    for (let i = 0; i < h.length; i++) s += cross(h[i], h[(i + 1) % h.length])[2];
    assert.ok(s > 0);
    // The hexagon: the cube's centre plane with normal (1, 1, 1).
    const cube = [
            [-1, 1],
            [-1, 1],
            [-1, 1]
        ],
        hex = clipPlaneToBox([0, 0, 0], [1, 1, 1], cube);
    assert.equal(hex.length, 6);
    assert.ok(Math.abs(polygonArea(hex) - 3 * Math.sqrt(3)) < 1e-12);
    for (const p of hex) {
        assert.ok(Math.abs(p[0] + p[1] + p[2]) < 1e-12);
        assert.ok(inside(p, cube));
    }
    // A plane through three corners: a triangle whose vertices are corners (deduplicated).
    const tri = clipPlaneToBox([1, -1, -1], [1, 1, 1], cube);
    assert.equal(tri.length, 3);
    assert.ok(Math.abs(polygonArea(tri) - 2 * Math.sqrt(3)) < 1e-12);
    // A plane that contains a face: 4 corners.
    assert.equal(clipPlaneToBox([1, 0, 0], [1, 0, 0], cube).length, 4);
    // Touching a single corner or an edge only, or missing: null.
    assert.equal(clipPlaneToBox([1, 1, 1], [1, 1, 1], cube), null);
    assert.equal(clipPlaneToBox([1, 1, 0], [1, 1, 0], cube), null);
    assert.equal(clipPlaneToBox([0, 0, 9], [0, 0, 1], BOX), null);
    assert.equal(clipPlaneToBox([0, 0, 0], [0, 0, 0], BOX), null);
    // The U3 preset plane x + y + 2z = 4.
    const u3 = clipPlaneToBox([0, 0, 2], [1, 1, 2], BOX);
    assert.ok(u3.length >= 3 && u3.length <= 6);
    for (const p of u3) {
        assert.ok(Math.abs(p[0] + p[1] + 2 * p[2] - 4) < 1e-12);
        assert.ok(inside(p, BOX));
    }
});

test('clipPolygonToBox and planeSquare', () => {
    const sq = planeSquare([0, 0, 0], [0, 0, 1], 1, BOX);
    assert.equal(sq.length, 4);
    assert.ok(Math.abs(polygonArea(sq) - 4) < 1e-12);
    // Half outside in x: area halves.
    const half = planeSquare([2, 0, 0], [0, 0, 1], 1, BOX);
    assert.ok(Math.abs(polygonArea(half) - 2) < 1e-12);
    assert.equal(planeSquare([9, 9, 0], [0, 0, 1], 1, BOX), null);
    const cut = clipPolygonToBox(
        [
            [-3, -3, 0],
            [3, -3, 0],
            [3, 3, 0],
            [-3, 3, 0]
        ],
        BOX
    );
    assert.ok(Math.abs(polygonArea(cut) - 16) < 1e-12);
});

test('fanMap covers the polygon: centroid at u = 0, the boundary at u = 1, area by sampling', () => {
    const poly = clipPlaneToBox([0, 0, 0], [1, 1, 1], [
        [-1, 1],
        [-1, 1],
        [-1, 1]
    ]);
    const F = fanMap(poly),
        n = poly.length;
    near(F(0, 0.3), [0, 0, 0], 1e-12);
    for (let k = 0; k < n; k++) near(F(1, k), poly[k], 1e-12);
    near(F(1, n), poly[0], 1e-12);
    // Periodic in v: F(u, 0) = F(u, n).
    near(F(0.6, 0), F(0.6, n), 1e-12);
    // The fan triangles (k, k+1, centre) tile the polygon: sum of sampled cell areas = area.
    let area = 0;
    const nu = 8,
        nv = 8 * n;
    for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
            const a = F(i / nu, (j * n) / nv),
                b = F((i + 1) / nu, (j * n) / nv),
                c = F((i + 1) / nu, ((j + 1) * n) / nv),
                d = F(i / nu, ((j + 1) * n) / nv);
            area += polygonArea([a, b, c]) + polygonArea([a, c, d]);
        }
    assert.ok(Math.abs(area - polygonArea(poly)) < 1e-9);
    // Every sample lies in the plane.
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
        const p = F(i / 10, (j * n) / 10);
        assert.ok(Math.abs(p[0] + p[1] + p[2]) < 1e-12);
    }
});

test('cylindrical and spherical coordinates', () => {
    near(cylindrical(2, Math.PI / 2, 3), [0, 2, 3], 1e-12);
    near(spherical(2, 0, 0), [0, 0, 2], 1e-12);
    near(spherical(1, Math.PI / 2, Math.PI / 2), [0, 1, 0], 1e-12);
    near(spherical(3, Math.PI, Math.PI), [0, 0, -3], 1e-12);
    for (const [r, t, p] of [
        [1, 0.3, 0.7],
        [2.5, 4, 2]
    ])
        assert.ok(Math.abs(norm3(spherical(r, t, p)) - r) < 1e-12);
});
