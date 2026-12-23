import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discGrid, planeGrid, polygonGrid, sphereGrid } from '../gl3d/fill-grid.js';
import { fromGrid } from '../gl3d/mesh.js';

const box = [[-1, 1], [-1, 1], [-1, 1]], origin = [0, 0, 0];

test('triangle grids keep a closed sphere, a disc rim, the box cuts and a concave notch', () => {
    const sphere = sphereGrid(box, origin, 1), edges = new Map();
    for (const t of sphere.triangles) {
        for (let i = 0; i < 3; i++) {
            const a = t[i], b = t[(i + 1) % 3];
            const key = [Math.min(a, b), Math.max(a, b)].join(',');
            edges.set(key, (edges.get(key) || 0) + 1);
            assert.ok(Math.abs(Math.hypot(...sphere.vertices[a]) - 1) < 1e-12);
        }
    }
    assert.equal(sphere.triangles.length, 9024);
    assert.ok([...edges.values()].every((n) => n === 2));

    const disc = discGrid(box, origin, [0, 3, 0], 2);
    assert.equal(disc.triangles.length, 96);
    for (const t of disc.triangles) {
        assert.equal(t[0], 0);
        const [x, y, z] = disc.vertices[t[1]];
        assert.ok(y === 0 && Math.abs(Math.hypot(x, z) - 2) < 1e-12);
    }
    const plane = planeGrid(box, origin, [1, 0, -1], [0, 1, -1]);
    assert.equal(plane.triangles.length, 4);
    for (const i of new Set(plane.triangles.flat())) {
        const p = plane.vertices[i];
        assert.equal(p.filter((x) => Math.abs(x) === 1).length, 2);
        assert.equal(p[0] + p[1] + p[2], 0);
    }
    assert.equal(planeGrid(box, [0, 0, 2], [1, 0, 0], [0, 1, 0]).triangles.length, 0);

    const points = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [0, 0, -0.5], [-1, 0, 1]];
    for (const ring of [points, points.slice().reverse()]) {
        const polygon = polygonGrid(box, ring);
        assert.equal(fromGrid(polygon).indices.length, 9);
        let area = 0;
        for (const t of polygon.triangles) {
            const [a, b, c] = t.map((i) => polygon.vertices[i]);
            area += Math.abs((b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2])) / 2;
        }
        assert.equal(area, 2.5);
    }
    assert.throws(() => polygonGrid(box, [points[0], points[2], points[1], points[4]]), /self-intersecting/);
});
