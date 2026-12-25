import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constrainedExtrema } from '../analysis.js';

const D = [[-1.6, 1.6], [-1.6, 1.6]], circle = (x, y) => x * x + y * y;
for (const [name, f, g, c, p] of [
    ['x³ on the unit circle at (0, 1)', (x) => x ** 3, circle, 1, [0, 1]],
    ['x³ on the unit circle at (0, −1)', (x) => x ** 3, circle, 1, [0, -1]],
    ['xy + x on the unit circle at (0, −1)', (x, y) => x * y + x, circle, 1, [0, -1]],
    ['x³ on y = 0 at (0, 0)', (x) => x ** 3, (x, y) => y, 0, [0, 0]]
])
    test('an inflection along the constraint is no extremum: ' + name, () => {
        for (const q of constrainedExtrema(f, g, c, D).points)
            if (Math.hypot(q.x - p[0], q.y - p[1]) < 0.01) assert.equal(q.type, 'degenerate');
    });
test('control: the extrema of x³ on the unit circle are (±1, 0)', () => {
    const r = constrainedExtrema((x) => x ** 3, circle, 1, D);
    for (const [x, type] of [[1, 'max'], [-1, 'min']]) assert.equal(r.points.find((q) => Math.hypot(q.x - x, q.y) < 1e-6)?.type, type);
});
