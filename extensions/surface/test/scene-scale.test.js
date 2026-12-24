import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intersect } from '../scene-objects/intersection.js';
import { surfaceNormal } from '../scene-objects/normal.js';

test('a horizontal cut of a translated or rescaled bowl stays closed', () => {
    for (const [x, y, r] of [[12, 12, 3], [43, 35, 1], [2026, 5, 1], [0, 0, 1e8]]) {
        const domain = [x, y].map((v) => [v - 4 * r, v + 4 * r]);
        const bowl = {
            spec: { type: 'graph' }, def: {},
            el: {
                paramRange: () => domain,
                F: (u, v) => [u, v, ((u - x) ** 2 + (v - y) ** 2) / r]
            }
        };
        const plane = { spec: { type: 'plane' }, def: { implicit: () => (u, v, z) => z - r } };
        const { path } = intersect(bowl, plane);
        assert.ok(path.length > 100 && path.every(Boolean), String([x, y, r]));
        assert.deepEqual(path[0], path.at(-1));
    }
});

test('shrinking a sphere does not remove its normal', () => {
    for (const r of [1, 1e-6, 1e-9]) {
        const sphere = {
            paramRange: () => [[0, 2 * Math.PI], [0, Math.PI]],
            F: (u, v) => [r * Math.sin(v) * Math.cos(u), r * Math.sin(v) * Math.sin(u), r * Math.cos(v)]
        };
        const uv = [0.7, 1.1], n = surfaceNormal(sphere, uv);
        assert.ok(n);
        sphere.F(...uv).forEach((x, i) => assert.ok(Math.abs(n[i] + x / r) < 1e-6));
    }
});
