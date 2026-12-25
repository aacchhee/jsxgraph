import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, sample } from '../explorer-math.js';
import { sampleGraph, sampleParametric } from '../gl3d/mesh.js';

test('a smooth grid samples each lattice point and each edge midpoint just once', () => {
    const n = 16,
        seen = new Set(),
        f = (x, y) => {
            const key = x + ',' + y;
            assert.ok(!seen.has(key), 'repeated evaluation at ' + key);
            seen.add(key);
            return x * y;
        },
        grid = sample(f, [[0, 1], [0, 1]], n);
    assert.equal(grid.triangles.length, 2 * n * n);
    assert.equal(seen.size, (2 * n + 1) ** 2);
});

test('shared edge decisions retain triangle order around a pole and a missing region', () => {
    const f = parse('1/(x^2+y^2-1) + sqrt(x+1)').f,
        n = 21,
        grid = sample(f, [[-2, 2], [-2, 2]], n),
        expected = [];
    function add(a, b, c) {
        const p = grid.vertices[a], q = grid.vertices[b], r = grid.vertices[c];
        if (grid.connected(p, q) && grid.connected(q, r) && grid.connected(r, p)) expected.push([a, b, c]);
    }
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const p = j * (n + 1) + i;
            add(p, p + 1, p + n + 1);
            add(p + 1, p + n + 2, p + n + 1);
        }
    }
    assert.ok(expected.length > 0 && expected.length < 2 * n * n);
    assert.deepEqual(grid.triangles, expected);
});

test('finite height quantiles retain the original order of signed zero ties', () => {
    const domain = [[0, 1], [0, 1]],
        withZeros = (height) => sample((x, y) => x ? height : y ? -0 : 0, domain, 8);
    assert.equal(withZeros(1).lo, 0);
    assert.equal(withZeros(-1).hi, -0);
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

test('compiled operators evaluate live parameters left to right on every call', () => {
    const calls = [],
        f = parse('a*(0.7+b)^2 - a*cos(x)', {
            parameters: {
                a: () => calls.push('a'),
                b: () => calls.push('b')
            }
        }).f;
    assert.equal(f(0.5), (0.7 + 2) ** 2 - 3 * Math.cos(0.5));
    assert.equal(f(0.5), 4 * (0.7 + 5) ** 2 - 6 * Math.cos(0.5));
    assert.deepEqual(calls, ['a', 'b', 'a', 'a', 'b', 'a']);
});
