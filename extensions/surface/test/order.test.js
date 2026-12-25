/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// The painting order of translucent surfaces (gl3d/renderer.js): whatever a line of sight meets in the views of the
// recorded View3D cameras (test/fixtures/views.json) must be painted from far to near.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glMatrix } from '../gl3d/projection.js';
import { motionMesh, sampleGraph, sampleParametric } from '../gl3d/mesh.js';
import { before, depthOrder, eyeOf, facesFor, paintOrder, patchOf, shapeOf } from '../gl3d/renderer.js';

const VIEWS = JSON.parse(readFileSync(new URL('./fixtures/views.json', import.meta.url), 'utf8')).map((v) => glMatrix(v.state));

// The record of a surface, as the renderer keeps it
let changes = 0;
const record = (mesh) => ({ mesh, positions: mesh.positions, changed: ++changes, shape: shapeOf(mesh, mesh.positions) }),
    graph = (f, from = -2) => record(sampleGraph(f, [from, from + 4], [-2, 2], { nu: 9, nv: 7, jumps: false })),
    // A graph with folds, so that lines of sight meet it several times
    folded = (k, c = 0) => graph((x, y) => c + 1.2 * Math.sin(k * x + 2 * y) * Math.cos(3 * y - k)),
    grids = (recs) => recs.map((r) => r.shape.grid),
    all = (rec) => ({ list: rec.mesh.indices, count: rec.mesh.indices.length }),
    // The points of a surface on the canvas: [x, y, depth, w]
    project = ({ positions: p }, m) =>
        Array.from({ length: p.length / 3 }, (_, i) => {
            const [a, b, c, w] = [0, 1, 2, 3].map((r) => m[r] * p[3 * i] + m[4 + r] * p[3 * i + 1] + m[8 + r] * p[3 * i + 2] + m[12 + r]);
            return [a / w, b / w, c / w, w];
        });

// What the line of sight through (x, y) meets of the listed triangles, in the order of the list: {z: depth; v: the numbers
// of the corners; share: how much of each corner}. The numbers go on from mesh to mesh, and from copy to copy (see
// paintOrder). `points`: the projected points of each mesh.
function meets({ list, count }, points, x, y) {
    const size = points[0].length,
        corner = (n) => points[Math.floor(n / size) % points.length][n % size],
        side = (p, q) => (p[0] - x) * (q[1] - y) - (p[1] - y) * (q[0] - x),
        out = [];
    for (let i = 0; i < count; i += 3) {
        const a = corner(list[i]),
            b = corner(list[i + 1]),
            c = corner(list[i + 2]),
            s = [side(b, c), side(c, a), side(a, b)];
        if (a[3] <= 0 || b[3] <= 0 || c[3] <= 0 || !(s.every((t) => t > 0) || s.every((t) => t < 0))) continue;
        const share = [s[0] / a[3], s[1] / b[3], s[2] / c[3]],
            sum = share[0] + share[1] + share[2];
        out.push({ z: (s[0] * a[2] + s[1] * b[2] + s[2] * c[2]) / (s[0] + s[1] + s[2]), v: [...list.subarray(i, i + 3)], share: share.map((t) => t / sum) });
    }
    return out;
}

// Lines of sight all over the canvas
const LINES = Array.from({ length: 81 }, (_, i) => [((i % 9) + 0.37) / 4.5 - 1, (Math.floor(i / 9) + 0.41) / 4.5 - 1]);

const assertFarToNear = (hits) => hits.forEach((h, i) => assert.ok(!i || h.z <= hits[i - 1].z + 1e-6, 'far to near'));

test('a graph is painted in the order of its grid, whatever its heights are', () => {
    let most = 0;
    for (const m of VIEWS) {
        const rec = folded(2),
            points = [project(rec, m)],
            order = paintOrder(grids([rec]), eyeOf(m));
        assert.equal(order.count, rec.mesh.indices.length);
        for (const line of LINES) {
            const hits = meets(order, points, ...line);
            assertFarToNear(hits);
            most = Math.max(most, hits.length);
        }
        assert.equal(paintOrder(grids([folded(3)]), eyeOf(m), [], order).changed, false, 'other heights, the same list');
    }
    assert.ok(most > 3, 'a line of sight meets several sheets');
});

test('graphs over one grid that cross are painted in parts, each part once', () => {
    for (const m of VIEWS)
        for (const n of [2, 3, 4]) {
            const recs = [2, 3, 2.5, 1].slice(0, n).map((k) => folded(k)),
                points = recs.map((r) => project(r, m)),
                size = points[0].length,
                height = (rec, { v, share }) => share.reduce((sum, s, k) => sum + s * rec.positions[3 * (v[k] % size) + 2], 0),
                eye = eyeOf(m),
                order = paintOrder(grids(recs), eye, recs.slice(1).map((r) => facesFor(r, eye).below));
            assert.equal(order.count, (2 ** n - 1) * recs[0].mesh.indices.length);
            for (const line of LINES) {
                // Each copy of a mesh is cut to one side of each later one, as the vertex program does it.
                const parts = meets(order, points, ...line).filter((h) => {
                    const number = Math.floor(h.v[0] / size),
                        mesh = number % n,
                        copy = Math.floor(number / n);
                    return recs.slice(mesh + 1).every((later, i) => height(recs[mesh], h) > height(later, h) === !!((copy >> i) & 1));
                });
                assertFarToNear(parts);
                assert.equal(parts.length, recs.reduce((sum, r, i) => sum + meets(all(r), [points[i]], ...line).length, 0));
            }
        }
});

test('graphs over one grid that do not cross are painted with one triangle each for a place', () => {
    for (const m of VIEWS) {
        const recs = [-1, -0.5, 0, 0.5, 1].map((c) => folded(2, c)),
            points = recs.map((r) => project(r, m)),
            eye = eyeOf(m),
            order = paintOrder(grids(recs), eye, recs.map((r) => facesFor(r, eye).below));
        assert.equal(order.count, 5 * recs[0].mesh.indices.length);
        for (const line of LINES) assertFarToNear(meets(order, points, ...line));
    }
});

const triangles = (list) => Array.from({ length: list.length / 3 }, (_, t) => [...list.subarray(3 * t, 3 * t + 3)]);

test('the side from which a triangle of a graph is seen is the side that is on the canvas', () => {
    for (const m of VIEWS) {
        const rec = folded(3),
            points = project(rec, m),
            { below } = facesFor(rec, eyeOf(m)),
            turns = triangles(rec.mesh.indices).map(([a, b, c], t) => {
                const [p, q, r] = [points[a], points[b], points[c]],
                    area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
                return Math.abs(area) < 1e-9 ? 0 : Math.sign(area) * (below[t] ? -1 : 1);
            });
        assert.equal(new Set(turns.filter((t) => t)).size, 1, 'one sense of rotation for all that are seen from above');
    }
});

test('the triangles of other surfaces are sorted by their mean depth', () => {
    const TURN = [0, 2 * Math.PI],
        ring = sampleParametric((u, v) => (2 + Math.cos(v)) * Math.cos(u), (u, v) => (2 + Math.cos(v)) * Math.sin(u), (u, v) => Math.sin(v), TURN, TURN, { nu: 24, nv: 12 });
    for (const m of VIEWS) {
        const order = depthOrder(ring, ring.positions, m),
            points = project(ring, m),
            mean = triangles(order.list).map(([a, b, c]) => (points[a][2] + points[b][2] + points[c][2]) / 3),
            step = (Math.max(...mean) - Math.min(...mean)) / 1000;
        mean.forEach((z, i) => assert.ok(!i || z <= mean[i - 1] + step, 'far to near'));
        assert.deepEqual(triangles(order.list).map(String).sort(), triangles(ring.indices).map(String).sort(), 'each triangle once');
        assert.equal(depthOrder(ring, ring.positions, m, order).changed, false);
    }
});

test('a surface is painted whole before another one only where that is right for every line of sight', () => {
    const bowl = (c) => graph((x, y) => 0.3 * (x * x + y * y) + c);
    for (const [name, S, T] of [
        ['one over the other', bowl(0), bowl(5)],
        ['side by side', folded(2), graph((x, y) => Math.sin(3 * x + y), 2)],
        ['side by side at other heights', folded(2), graph((x, y) => Math.sin(3 * x + y) + 4, 3)],
        ['one bowl in the other', bowl(0), bowl(0.5)],
        ['crossing', folded(2), folded(3)]
    ]) {
        const orders = VIEWS.map((m) => before(S, T, eyeOf(m)));
        VIEWS.forEach((m, i) => {
            if (orders[i] === null) return;
            const points = [S, T].map((r) => [project(r, m)]);
            for (const line of LINES) {
                const [s, t] = [S, T].map((r, k) => meets(all(r), points[k], ...line).map((h) => h.z)),
                    [far, near] = orders[i] < 0 ? [s, t] : [t, s];
                // 0: no line of sight meets both.
                if (!orders[i]) assert.ok(!s.length || !t.length, name + ', any order');
                assert.ok(Math.min(...far) >= Math.max(...near) - 1e-6, name);
            }
        });
        assert.equal(orders.some((r) => r !== null), name !== 'crossing', name + ': ' + orders);
        // Seen from the side of the lower one and from above, no line of sight meets both.
        if (name === 'side by side at other heights') assert.ok(orders.filter((r) => r === 0).length > 3, name + ': ' + orders);
    }
});

test('what is known about surfaces does not depend on the units of the axes', () => {
    const factor = [0.01, 75, 1e5],
        shift = [0.03, 350, 2e5],
        other = ({ mesh }) => {
            const positions = mesh.positions.map((v, i) => factor[i % 3] * v + shift[i % 3]);
            return record({ ...mesh, positions });
        },
        bowl = (c) => graph((x, y) => 0.3 * (x * x + y * y) + c);
    for (const rec of [graph((x, y) => 0.3 * x - 0.2 * y), graph((x) => 1e-3 * x)]) {
        const normal = other(rec).shape.plane.slice(0, 3).map((v, c) => v * factor[c]),
            along = normal.reduce((sum, v, c) => sum + v * rec.shape.plane[c], 0);
        assert.ok(Math.abs(along) > (1 - 1e-9) * Math.hypot(...normal), 'the same plane');
    }
    assert.equal(other(graph((x) => 1e-3 * x * x)).shape.plane, null, 'a low bowl is not a plane');
    for (const [S, T] of [
        [bowl(0), bowl(0.5)],
        [bowl(0), bowl(5)],
        [folded(2), folded(3)],
        [folded(2), graph((x, y) => Math.sin(3 * x + y), 2)]
    ]) {
        const [P, Q] = [other(S), other(T)];
        for (const m of VIEWS) {
            const eye = eyeOf(m);
            assert.equal(before(P, Q, eye.map((v, c) => (c < 3 ? factor[c] * v + shift[c] * eye[3] : v))), before(S, T, eye));
        }
    }
});

test('two meshes of one surface are known as such, whatever their grids and parameters are', () => {
    const TURN = [0, 2 * Math.PI],
        f = (x, y) => Math.sin(2 * x) * Math.cos(y),
        dome = (x, y) => 1.2 - 0.35 * (x * x + y * y),
        over = (f, x, y, nu) => record(sampleGraph(f, x, y, { nu, jumps: false })),
        body = (X, Y, Z, u, v, nu) => record(sampleParametric(X, Y, Z, u, v, { nu, jumps: false })),
        ball = (r, nu) => body((u, v) => r * Math.sin(v) * Math.cos(u), (u, v) => r * Math.sin(v) * Math.sin(u), (u, v) => r * Math.cos(v), TURN, [0, Math.PI], nu),
        cos = (u, v) => u * Math.cos(v),
        sin = (u, v) => u * Math.sin(v),
        S = over(f, [-2, 2], [-2, 2], 40);
    // All of it lies on the surface: painted whole after the surface where that is seen from one side only
    for (const [name, T] of [
        ['a coarse patch', over(f, [-1, 0.5], [0, 1.2], 7)],
        ['the same with other steps', over(f, [-2, 2], [-2, 2], 33)],
        ['a patch in polar coordinates', body(cos, sin, (u, v) => f(cos(u, v), sin(u, v)), [0, 1.5], TURN, 24)]
    ])
        assert.equal(patchOf(T, S)?.all, true, name);
    for (const [name, T, on] of [
        ['a patch over the border', over(f, [1, 3], [-1, 1], 15), S],
        ['the positive part', over((x, y) => Math.max(0, f(x, y)), [-2, 2], [-2, 2], 33), S],
        ['the half of a ball as a graph', over((x, y) => Math.sqrt(1 - x * x - y * y), [-1, 1], [-1, 1], 30), ball(1, 40)]
    ])
        assert.equal(patchOf(T, on)?.all, false, name);
    for (const [name, T, off] of [
        ['a surface that crosses it', over((x, y) => 0.4 * x * y, [-2, 2], [-2, 2], 33), S],
        ['a surface next to it', over((x, y) => f(x, y) + 0.1, [-1, 0.5], [0, 1.2], 15), S],
        ['a ball in a ball', ball(0.5, 24), ball(0.9, 24)],
        ['an approximation of a dome by a few triangles', over(dome, [-2, 2], [-2, 2], 8), over(dome, [-2, 2], [-2, 2], 40)],
        ['an approximation of a wave by a few triangles', over(f, [-2, 2], [-2, 2], 6), S],
        ['two coarse domes', over(dome, [-2, 2], [-2, 2], 8), over((x, y) => dome(x, y) + 0.1, [-2, 2], [-2, 2], 9)],
        ['a Taylor polynomial', over((x, y) => 1 - (x * x + y * y) / 2, [-1, 1], [-1, 1], 40), over((x, y) => Math.cos(x) * Math.cos(y), [-2, 2], [-2, 2], 40)]
    ])
        assert.equal(patchOf(T, off), null, name);
    // While the view is dragged the meshes have fewer points, not all at the same distance. The answer stays the same.
    const dragged = ({ mesh }) => record(motionMesh(mesh));
    for (const [T, on] of [
        [over(f, [-1, 0.5], [0, 1.2], 40), S],
        [over((x, y) => Math.max(0, f(x, y)), [-2, 2], [-2, 2], 48), S],
        [over((x, y) => 1 - (x * x + y * y) / 2, [-1, 1], [-1, 1], 40), over((x, y) => Math.cos(x) * Math.cos(y), [-2, 2], [-2, 2], 40)],
        [over(dome, [-2, 2], [-2, 2], 12), over(dome, [-2, 2], [-2, 2], 96)]
    ])
        assert.equal(patchOf(dragged(T), dragged(on))?.all, patchOf(T, on)?.all);
});

test('of two surfaces that touch, it is known which one should divide the other one, and on which side of it each lies', () => {
    const TURN = [0, 2 * Math.PI],
        body = (X, Y, Z, u, v, nu) => record(sampleParametric(X, Y, Z, u, v, { nu, jumps: false })),
        over = (f, r, nu) => record(sampleGraph(f, [-r, r], [-r, r], { nu, jumps: false })),
        // A surface of revolution
        round = (r, z, to, nu = 48) => body((u, v) => r(v) * Math.cos(u), (u, v) => r(v) * Math.sin(u), (u, v) => z(v), TURN, [0, to], nu),
        touch = (T, S) => {
            const found = {};
            assert.equal(patchOf(T, S, [1, 1, 1], found), null);
            return found;
        },
        better = (T, S) => touch(T, S).better,
        // Seen along its own normals, does each lie before the other one (1) or behind it (-1)?
        sides = (T, S) => touch(T, S).sides.map((v) => v || 0),
        ball = round(Math.sin, Math.cos, Math.PI),
        // The same with its normals to the outside
        turned = body((v, u) => Math.sin(v) * Math.cos(u), (v, u) => Math.sin(v) * Math.sin(u), (v) => Math.cos(v), [0, Math.PI], TURN, 48),
        half = round(Math.sin, Math.cos, Math.PI / 2),
        cap = round((v) => v, (v) => 1 - v ** 2 / 2, 0.9),
        bowl = (nu) => over((x, y) => (x * x + y * y) / 2 - 1, 1.5, nu),
        dome = (nu) => over((x, y) => 1 - (x * x + y * y) / 2, 1.2, nu),
        tube = (nu) => body((u) => Math.cos(u), (u) => Math.sin(u), (u, v) => v, TURN, [-1.5, 1.5], nu),
        wave = over((x, y) => Math.sin(2 * x) * Math.cos(2 * y), 2, 40),
        higher = over((x, y) => Math.sin(2 * x) * Math.cos(2 * y) + 0.05, 2, 48),
        slope = over((x) => 0.4 * x, 1.4, 40),
        dragged = ({ mesh }) => record(motionMesh(mesh));
    assert.equal(better(half, cap), 1, 'the lower one of two domes');
    assert.equal(better(cap, half), -1, 'the lower one of two domes');
    for (const b of [ball, turned])
        for (const [name, S] of Object.entries({ bowl, dome, tube })) {
            assert.equal(better(b, S(96)), 1, 'a ball in a ' + name);
            assert.equal(better(S(96), b), -1, name);
            assert.equal(better(dragged(b), dragged(S(96))), 1, name + ', dragged');
            assert.equal(better(b, S(24)), -1, 'the triangles of the other one are too large: ' + name);
        }
    assert.deepEqual(sides(wave, higher), [-1, 1]);
    assert.deepEqual(sides(ball, tube(40)), [1, 1]);
    assert.deepEqual(sides(turned, tube(40)), [-1, 1]);
    assert.deepEqual(sides(slope, ball), [0, 0], 'a surface that crosses the ball');
    assert.equal(better(slope, ball), 0, 'a surface that crosses the ball');
});
