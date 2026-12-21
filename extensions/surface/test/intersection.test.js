import { test } from 'node:test';
import assert from 'node:assert/strict';
import graph from '../scene-objects/graph.js';
import plane from '../scene-objects/plane.js';
import { intersect } from '../scene-objects/intersection.js';

const unit = [-1, 1], box = [unit, unit, unit];
function surface(f) {
    const spec = { type: 'graph', axis: 'z', x: unit, y: unit, z: { f } };
    return { spec, def: graph, el: { F: graph.map(spec), paramRange: () => graph.domain(spec) } };
}

function cuts(a, b, resolution) {
    return [[a, b], [b, a]].map(([first, second]) =>
        intersect(first, second, { box, resolution }).path);
}

const zero = surface(() => 0);
const flat = (normal, point = [0, 0, 0], size = 'box') => ({ spec: { type: 'plane', normal, point, size }, def: plane });
const near = (x, expected, tol = 1e-6) => assert.ok(Math.abs(x - expected) <= tol, x + ' vs ' + expected);

test('a sign change across a jump or pole gives no intersection in either order', () => {
    for (const g of [
        (x) => (x - 0.123) / Math.abs(x - 0.123),
        (x) => 1 / (x - 0.123),
        (x) => x < 0.123 ? 1e-12 : -1
    ]) {
        for (const path of cuts(zero, surface(g), 32)) assert.equal(path.length, 0);
    }
});

test('a jump along the cut breaks the path even when its implicit residual is zero', () => {
    const step = (y) => (y - 0.123) / Math.abs(y - 0.123),
        graph = surface((x, y) => step(y)),
        parametric = {
            spec: { type: 'parametric' }, def: {},
            el: { F: (u, v) => [step(v), v, u], paramRange: () => [unit, unit] }
        };
    for (const [a, b, axis] of [
        [graph, flat([1, 0, 0]), 2],
        [graph, surface((x, y) => x + step(y)), 2],
        [parametric, flat([0, 0, 1]), 0]
    ]) {
        for (const path of cuts(a, b, 16)) {
            assert.equal(path.filter((p) => !p).length, 1);
            near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
            for (const [i, p] of path.entries()) {
                if (p && path[i - 1]) near(p[axis], path[i - 1][axis]);
            }
        }
    }
    const smooth = surface((x, y) => Math.tanh(6 * (y - 0.123)));
    for (const path of cuts(smooth, flat([1, 0, 0]), 16)) {
        assert.ok(path.length > 1 && path.every(Boolean));
        near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
    }
});

test('coarse smooth cuts retain a connected parabola and closed circle', () => {
    for (const path of cuts(surface((x, y) => y * y), flat([1, 0, 0]), 2)) {
        assert.ok(path.length > 1 && path.every(Boolean));
        near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
    }
    for (const path of cuts(surface((x, y) => x * x + y * y - 1), zero, 2)) {
        assert.ok(path.length > 1 && path.every(Boolean));
        assert.deepEqual(path[0], path.at(-1));
    }
});

test('a flat cubic crossing still converges, and an invalid midpoint breaks a grid edge', () => {
    for (const path of cuts(zero, surface((x) => (x - 0.127) ** 3), 16)) {
        assert.ok(path.length > 1 && path.every(Boolean));
        near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
        for (const [x, , z] of path) {
            near(z, 0);
            near(z, (x - 0.127) ** 3);
        }
    }
    for (const path of cuts(zero, surface((x, y) => y === 0.125 ? NaN : x), 8)) {
        assert.equal(path.filter((q) => !q).length, 1);
        assert.ok(path[0] && path.at(-1));
    }
});

test('two crossing zero axes have no diagonal shortcuts through the central cells', () => {
    for (const path of cuts(surface((x, y) => x * y), zero, 8)) {
        let length = 0;
        for (const [i, p] of path.entries()) {
            const q = path[i - 1];
            if (p && q) length += Math.hypot(p[0] - q[0], p[1] - q[1]);
        }
        near(length, 4);
    }
    assert.deepEqual(cuts(zero, zero, 8), [[], []]);
});

test('a failed crossing breaks a curve without erasing its valid ends', () => {
    const partial = surface((x, y) => Math.abs(y) < 0.25 ? Math.sign(x - 0.123) : x - 0.123);
    for (const path of cuts(zero, partial, 32)) {
        assert.equal(path.filter((q) => !q).length, 1);
        assert.ok(path[0] && path.at(-1));
        for (const [x, y, z] of path.filter(Boolean)) {
            near(x, 0.123);
            near(z, 0);
            assert.ok(Math.abs(y) >= 0.25);
        }
    }
});

for (const [name, f, line] of [
    ['smooth crossing', (x) => x - 0.123, 0.123],
    ['interior tangency', (x) => x * x, 0],
    ['boundary cut', (x) => x + 1, -1]
]) {
    test(name + ' traverses the whole zero line once in either order', () => {
        for (const path of cuts(surface(f), zero, 32)) {
            assert.ok(path.length > 1 && path.every(Boolean));
            let length = 0;
            for (const [i, [x, y, z]] of path.entries()) {
                near(x, line);
                near(z, 0);
                if (i) length += Math.abs(y - path[i - 1][1]);
            }
            near(length, 2);
            near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
        }
    });
}

test('the saddle section stays on both graphs through its four boundary endpoints', () => {
    const saddle = surface((x, y) => x * x - y * y), slice = surface(() => 0.25);
    for (const path of cuts(saddle, slice)) {
        assert.equal(path.filter((p) => !p).length, 1);
        let endpoints = 0;
        for (const [x, y, z] of path.filter(Boolean)) {
            near(z, x * x - y * y);
            near(z, 0.25);
            if (Math.abs(x) === 1) endpoints++;
        }
        assert.equal(endpoints, 4);
    }
});

test('bracket a cut on a box face while accepting only points inside the plane patch', () => {
    for (const sign of [1, -1]) {
        const sloping = surface((x, y) => sign * (1.123 * x + y));
        for (const path of cuts(flat([0, 0, 1], [0, 0, sign]), sloping, 16)) {
            assert.ok(path.length > 1 && path.every(Boolean));
            near(Math.abs(path[0][0] - path.at(-1)[0]), 1);
            for (const [x, y, z] of path) {
                near(z, sign);
                near(z, sign * (1.123 * x + y));
            }
        }
        const patch = flat([0, 0, 1], [0.123, 0, sign], 0.25);
        for (const path of cuts(patch, surface((x) => sign + x - 0.123), 16)) {
            assert.ok(path.length > 1 && path.every(Boolean));
            near(Math.abs(path[0][1] - path.at(-1)[1]), 0.5);
            for (const [x, y, z] of path) {
                near(x, 0.123);
                assert.ok(Math.abs(y) <= 0.25);
                near(z, sign);
            }
        }
        const outside = flat([0, 0, 1], [0, 0, sign * 1.2]);
        assert.deepEqual(cuts(outside, sloping, 16), [[], []]);
    }
});

test('scaling or reversing the normal of a coincident plane never defines a line', () => {
    for (const scale of [3, -3]) {
        const same = flat([scale, scale, 3 * scale]);
        for (const path of cuts(flat([1, 1, 3]), same, 16)) assert.equal(path.length, 0);
    }
    // A small determinant without cancellation still defines a direction.
    for (const path of cuts(flat([1, 0, 0]), flat([1, 1e-16, 0]), 16)) assert.equal(path.length, 17);
});

test('clip the line to both finite plane squares before sampling it', () => {
    for (const [size, resolution] of [[0.25, 2], [0.01, 160]]) {
        const patch = flat([0, 0, 1], [0, 0, 0], size);
        for (const path of cuts(flat([1, 0, 0]), patch, resolution)) {
            assert.equal(path.length, resolution + 1);
            near(Math.abs(path[0][1] - path.at(-1)[1]), 2 * size);
        }
        const outside = flat([1, 0, 0], [0.4, 0, 0]);
        assert.deepEqual(cuts(outside, patch, resolution), [[], []]);
    }
    const a = flat([1, 0, 0], [0, 0.2, 0], 0.3), b = flat([0, 0, 1], [0, -0.1, 0], 0.25);
    for (const path of cuts(a, b, 3)) {
        assert.equal(path.length, 4);
        near(Math.min(...path.map((p) => p[1])), -0.1);
        near(Math.max(...path.map((p) => p[1])), 0.15);
    }
    for (const path of cuts(flat([2, 1, 3], [0, 0, 0], 0.1), flat([0, 0, 1]), 2)) {
        assert.equal(path.length, 3);
        for (const [x, y, z] of path) {
            near(2 * x + y, 0);
            near(z, 0);
        }
    }
});

test('nearly parallel planes intersect on the given line for every pivot axis', () => {
    for (const s of [-1, 1]) {
        const tilted = flat([s * (1 + 1e-8), s * 2, s * 3]);
        for (const path of cuts(flat([1, 2, 3]), tilted, 16)) {
            assert.equal(path.length, 17);
            near(Math.abs(path[0][1] - path.at(-1)[1]), 2);
            for (const [x, y, z] of path) {
                near(x, 0);
                near(2 * y + 3 * z, 0);
            }
        }
    }
    for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3, k = (i + 2) % 3;
        const n = [0, 0, 0], p = [0, 0, 0];
        n[i] = 1;
        p[i] = 0.5;
        const tilted = n.slice();
        tilted[j] = 1e-8;
        for (const offset of [0, 0.25]) {
            const second = p.slice();
            second[j] = offset;
            for (const path of cuts(flat(n, p), flat(tilted, second), 16)) {
                assert.equal(path.length, 17);
                near(Math.abs(path[0][k] - path.at(-1)[k]), 2);
                for (const q of path) {
                    near(q[i], 0.5, 1e-12);
                    near(q[j], offset, 1e-12);
                }
            }
        }
        assert.deepEqual(cuts(flat(n, p), flat(n, [0, 0, 0]), 16), [[], []]);
    }
});
