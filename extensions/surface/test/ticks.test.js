// Fix a (FEATURES §7a): nice box ranges and ticks (gl3d/ticks.js). Pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceRange, niceTicks, niceGrid } from '../gl3d/ticks.js';

test('the FEATURES §7a table', () => {
    const rows = [
        // input, range, ticks (null: not in the table)
        [[-3, 3], [-3, 3], [-2, 0, 2]], // plot3d x, y
        [[-1, 2.1416], [-1, 2.5], [-1, 0, 1, 2]], // plot3d z
        [[-3, 4], [-4, 4], [-4, -2, 0, 2, 4]], // parametric x, y
        [[-1, 1.5708], [-1, 2], [-1, 0, 1, 2]], // parametric z
        [[-1, 2.137], [-1, 2.5], [-1, 0, 1, 2]],
        [[-2, 2], [-2, 2], [-2, -1, 0, 1, 2]],
        [[-1, 1.2], [-1.5, 1.5], [-1, 0, 1]],
        [[0, 6.283], [0, 7], [0, 2, 4, 6]],
        [[-0.3, 0.05], [-0.3, 0.05], [-0.3, -0.2, -0.1, 0]],
        [[0, 8], [0, 8], [0, 2, 4, 6, 8]]
    ];
    for (const [input, range, ticks] of rows) {
        assert.deepEqual(niceRange(input), range, JSON.stringify(input));
        assert.deepEqual(niceTicks(range), ticks, JSON.stringify(range));
    }
});

test('degenerate and non-finite ranges', () => {
    assert.deepEqual(niceRange([NaN, 1]), [-1, 1]);
    assert.deepEqual(niceRange([Infinity, -Infinity]), [-1, 1]);
    assert.deepEqual(niceRange([2, 2]), [1, 3]);
    assert.deepEqual(niceRange([3, -3]), [-3, 3], 'reversed input');
    assert.deepEqual(niceTicks([1, 1]), [1, 1]);
    assert.deepEqual(niceTicks([NaN, 1]), []);
    // No binary noise in the values.
    for (const t of niceTicks([0, 0.7])) assert.equal(String(t).length <= 4, true, String(t));
});

test('grid lines: half tick steps, ends always, none hugging an end', () => {
    assert.deepEqual(niceGrid([-3, 3]), [-3, -2, -1, 0, 1, 2, 3]);
    assert.deepEqual(niceGrid([-1, 2.5]), [-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5]);
    assert.deepEqual(niceGrid([-1.6, 1.6]), [-1.6, -1, -0.5, 0, 0.5, 1, 1.6]);
    assert.deepEqual(niceGrid([1, 1]), []);
});
