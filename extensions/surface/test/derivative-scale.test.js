import { test } from 'node:test';
import assert from 'node:assert/strict';
import { at } from '../math.js';

test('finite differences use each domain span independently', () => {
    const domain = [[2000, 2006], [0.5, 2]];
    const { gradient } = at((t, v) => 8.314 * t / v, [2003, 1], domain);
    assert.ok(gradient && Math.abs(gradient[1] + 8.314 * 2003) < 0.001);
    assert.ok(Math.abs(at(Math.sin, [2003, 1], domain).gradient[0] - Math.cos(2003)) < 1e-6);
});

test('the critical lesson has an exactly horizontal plane at (1, 1)', () => {
    const value = at((x, y) => x ** 3 - 3 * x - y ** 3 + 3 * y, [1, 1], [[-2, 2], [-2, 2]]);
    assert.deepEqual(value.plane, [0, 0, 0]);
});
