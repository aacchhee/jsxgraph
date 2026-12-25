import { test } from 'node:test';
import assert from 'node:assert/strict';
import { at } from '../math.js';
import { criticalPoints } from '../analysis.js';

test('the derivative in y does not depend on the size of x', () => {
    for (const x of [0, 2000, 4000]) {
        const g = at((u, v) => u / 1000 + v ** 3, [x, 0.5]).gradient;
        assert.ok(g, 'no derivative at x = ' + x);
        assert.ok(Math.abs(g[1] - 0.75) < 5e-4, 'f_y = ' + g[1] + ' at x = ' + x);
    }
});
for (const L of [1e-6, 1e-5, 1e-3, 1, 1e3])
    test('critical points are the same at every length scale: ' + L, () => {
        const r = criticalPoints((x, y) => (x / L) ** 3 - (3 * x) / L + (y / L) ** 2, [[-2 * L, 2 * L], [-2 * L, 2 * L]]);
        assert.deepEqual(r.points.map((p) => [Math.round((p.x / L) * 1000) / 1000, p.type]).sort(), [[-1, 'saddle'], [1, 'min']]);
    });
