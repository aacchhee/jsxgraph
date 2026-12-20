import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constrainedExtrema, criticalPoints } from '../analysis.js';

test('rejected critical-point steps reuse the Hessian at the current iterate', () => {
    let samples = 0;
    const f = (x, y) => {
        if (x === -1 + 1e-4 && y === -1) samples++;
        return x + 2 * y;
    };
    const domain = [[-1, 1], [-1, 1]];

    assert.deepEqual(criticalPoints(f, domain, { seeds: 1, maxIter: 4 }), { points: [], complete: true });
    // The first seed is (-1, -1); its steps stay rejected as damping increases.
    assert.equal(samples, 1);
});

test('constrained Newton seeds reuse the gradients that initialize the multiplier', () => {
    let samples = 0;
    const f = (x, y) => {
            samples++;
            return x * x + y * y;
        },
        g = (x, y) => x + y,
        domain = [[-2, 2], [-2, 2]];

    assert.deepEqual(constrainedExtrema(f, g, 1, domain, { seeds: 4, maxIter: 0 }), { points: [], complete: true });
    // Each seed evaluates f once for the constant-constraint check and four times for ∇f.
    assert.equal(samples, 4 * (1 + 4));
});
