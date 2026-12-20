// Critical points and Lagrange multipliers (FEATURES §6.1): the exact fixtures of the spec.
// Run: node --test extensions/surface/test/analysis.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    gradient,
    hessian,
    classify,
    criticalPoints,
    constrainedExtrema,
    lagrangeAt,
    projectToConstraint
} from '../analysis.js';
import { parse } from '../math.js';

const fn = (source) => parse(source).f;
const D2 = [
    [-2, 2],
    [-2, 2]
];
const S = Math.SQRT1_2;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b} (±${eps})`);
// Compares found points with expected [x, y, type] triples in the returned order.
function expectPoints(found, expected, eps) {
    assert.equal(found.points.length, expected.length, JSON.stringify(found.points));
    expected.forEach(([x, y, type], i) => {
        const p = found.points[i];
        near(p.x, x, eps, `point ${i} x`);
        near(p.y, y, eps, `point ${i} y`);
        assert.equal(p.type, type, `point ${i} (${p.x}, ${p.y}) type`);
    });
}

test('gradient and hessian: central differences, null for non-finite values', () => {
    const f = fn('x^3-3x*y^2+2y');
    const g = gradient(f, [1, 2]);
    near(g[0], 3 - 12, 1e-8, 'fx');
    near(g[1], -12 + 2, 1e-8, 'fy');
    const H = hessian(f, [1, 2]);
    near(H[0][0], 6, 1e-5, 'fxx');
    near(H[1][1], -6, 1e-5, 'fyy');
    near(H[0][1], -12, 1e-5, 'fxy');
    assert.equal(H[0][1], H[1][0]);
    const root = fn('sqrt(x)');
    assert.equal(gradient(root, [0, 0]), null);
    assert.equal(hessian(root, [0, 1]), null);
});

test('classify: D, the degenerate threshold and the signs', () => {
    assert.deepEqual(classify([[2, 0], [0, 2]]), { type: 'min', D: 4 });
    assert.deepEqual(classify([[-2, 0], [0, -2]]), { type: 'max', D: 4 });
    assert.deepEqual(classify([[2, 0], [0, -2]]), { type: 'saddle', D: -4 });
    assert.equal(classify([[0, 0], [0, 0]]).type, 'degenerate');
    assert.equal(classify([[1e-4, 0], [0, 1e-3]]).type, 'degenerate', '|D| = 1e-7 ≤ 1e-6');
    assert.equal(classify([[2, 2], [2, 2]]).type, 'degenerate', 'D = 0');
    // The threshold scales with s²: 1e-6·(1 + 1e6) ≈ 1.000001.
    assert.equal(classify([[1000, 999.9995], [999.9995, 1000]]).type, 'degenerate');
    assert.equal(classify([[1000, 999], [999, 1000]]).type, 'min');
});

test('x^3-3x-y^3+3y on [−2, 2]²: two saddles, a max and a min within 1e-6', () => {
    const r = criticalPoints(fn('x^3-3x-y^3+3y'), D2);
    assert.equal(r.complete, true);
    expectPoints(
        r,
        [
            [-1, -1, 'saddle'],
            [-1, 1, 'max'],
            [1, -1, 'min'],
            [1, 1, 'saddle']
        ],
        1e-6
    );
    near(r.points[1].z, 4, 1e-9, 'f(−1, 1)');
    for (const p of r.points) assert.ok(Number.isFinite(p.D));
});

test('7xy/e^(x^2+y^2): a saddle at the origin, max where xy > 0, min where xy < 0', () => {
    const r = criticalPoints(fn('7xy/e^(x^2+y^2)'), D2);
    assert.equal(r.complete, true);
    expectPoints(
        r,
        [
            [-S, -S, 'max'],
            [-S, S, 'min'],
            [0, 0, 'saddle'],
            [S, -S, 'min'],
            [S, S, 'max']
        ],
        1e-6
    );
});

test('sin(x)cos(y) on [−3, 3]²: max, min and two saddles', () => {
    const r = criticalPoints(fn('sin(x)cos(y)'), [
        [-3, 3],
        [-3, 3]
    ]);
    assert.equal(r.complete, true);
    expectPoints(
        r,
        [
            [-Math.PI / 2, 0, 'min'],
            [0, -Math.PI / 2, 'saddle'],
            [0, Math.PI / 2, 'saddle'],
            [Math.PI / 2, 0, 'max']
        ],
        1e-6
    );
});

test('x^4+y^4 and the monkey saddle: one degenerate point at the origin (±1e-2)', () => {
    for (const source of ['x^4+y^4', 'x^3-3x*y^2']) {
        const r = criticalPoints(fn(source), D2);
        assert.equal(r.complete, true, source);
        expectPoints(r, [[0, 0, 'degenerate']], 1e-2);
    }
});

test('x^2-y^2: one saddle; x^2: a line of critical points is not complete', () => {
    const saddle = criticalPoints(fn('x^2-y^2'), D2);
    assert.equal(saddle.complete, true);
    expectPoints(saddle, [[0, 0, 'saddle']], 1e-9);
    const line = criticalPoints(fn('x^2'), D2);
    assert.equal(line.complete, false);
    assert.ok(line.points.length <= 32 && line.points.every((p) => p.type === 'degenerate'));
});

test('criticalPoints: no points for a plane, at most 32, and the time budget', () => {
    assert.deepEqual(criticalPoints(fn('x+2y'), D2), { points: [], complete: true });
    const many = criticalPoints(fn('sin(5x)sin(5y)'), D2);
    assert.equal(many.complete, false, 'more than 32 roots');
    assert.equal(many.points.length, 32);
    const late = criticalPoints(fn('x^3-3x-y^3+3y'), D2, { budget: -1 });
    assert.deepEqual(late, { points: [], complete: false });
    // Points outside the domain are not reported.
    const shifted = criticalPoints(fn('x^3-3x-y^3+3y'), [
        [0, 2],
        [0, 2]
    ]);
    expectPoints(shifted, [[1, 1, 'saddle']], 1e-6);
});

test('Fold family x^3-3a·x+y^2: min and saddle for a > 0, degenerate at a = 0, none for a < 0', () => {
    const at = (a) => criticalPoints((x, y) => x ** 3 - 3 * a * x + y * y, D2);
    expectPoints(
        at(0.25),
        [
            [-0.5, 0, 'saddle'],
            [0.5, 0, 'min']
        ],
        1e-6
    );
    expectPoints(at(0), [[0, 0, 'degenerate']], 1e-2);
    assert.equal(at(-0.5).points.length, 0);
});

test('Lagrange: xy on the circle x² + y² = 1, λ = ±½ (1e-8)', () => {
    const r = constrainedExtrema(fn('xy'), fn('x^2+y^2'), 1, D2);
    assert.equal(r.complete, true);
    assert.equal(r.points.length, 4, JSON.stringify(r.points));
    const expected = [
        [-S, -S, 0.5, 'max'],
        [-S, S, -0.5, 'min'],
        [S, -S, -0.5, 'min'],
        [S, S, 0.5, 'max']
    ];
    expected.forEach(([x, y, lambda, type], i) => {
        const p = r.points[i];
        near(p.x, x, 1e-8, `x ${i}`);
        near(p.y, y, 1e-8, `y ${i}`);
        near(p.lambda, lambda, 1e-8, `λ ${i}`);
        near(p.z, x * y, 1e-8, `z ${i}`);
        assert.equal(p.type, type, `type ${i}`);
    });
});

test('Lagrange: x + y on the unit circle; x² + y² on the line x + y = 1', () => {
    const r = constrainedExtrema(fn('x+y'), fn('x^2+y^2'), 1, D2);
    assert.equal(r.points.length, 2, JSON.stringify(r.points));
    near(r.points[0].x, -S, 1e-8, 'min x');
    near(r.points[0].y, -S, 1e-8, 'min y');
    near(r.points[0].lambda, -S, 1e-8, 'min λ');
    assert.equal(r.points[0].type, 'min');
    near(r.points[1].x, S, 1e-8, 'max x');
    near(r.points[1].lambda, S, 1e-8, 'max λ');
    assert.equal(r.points[1].type, 'max');
    const line = constrainedExtrema(fn('x^2+y^2'), fn('x+y'), 1, D2);
    assert.equal(line.points.length, 1, JSON.stringify(line.points));
    near(line.points[0].x, 0.5, 1e-8, 'x');
    near(line.points[0].y, 0.5, 1e-8, 'y');
    near(line.points[0].lambda, 1, 1e-8, 'λ');
    assert.equal(line.points[0].type, 'min');
    // No level set in the domain: nothing to report.
    assert.deepEqual(constrainedExtrema(fn('xy'), fn('x^2+y^2'), 100, D2), { points: [], complete: true });
});

test('lagrangeAt: λ, residual and parallel', () => {
    const f = fn('xy'),
        g = fn('x^2+y^2');
    const off = lagrangeAt(f, g, [1, 0]);
    near(off.lambda, 0, 1e-12, 'λ at (1, 0)');
    near(off.residual, 1, 1e-9, 'residual');
    assert.equal(off.parallel, false);
    near(off.gradF[1], 1, 1e-9, '∇f');
    near(off.gradG[0], 2, 1e-9, '∇g');
    const on = lagrangeAt(f, g, [S, S]);
    near(on.lambda, 0.5, 1e-9, 'λ at the max');
    assert.ok(on.residual < 1e-9 && on.parallel);
    const flat = lagrangeAt(f, fn('x^2+y^2'), [0, 0]);
    assert.equal(flat.lambda, null, '∇g = 0');
    assert.equal(flat.parallel, false);
});

test('projectToConstraint: onto the circle and the line; null without a gradient', () => {
    const g = fn('x^2+y^2');
    const p = projectToConstraint(g, 1, [1, 0.3]);
    near(Math.hypot(...p), 1, 1e-12, '|p|');
    assert.ok(p[0] > 0.9 && p[1] > 0.2, JSON.stringify(p));
    const q = projectToConstraint(fn('x+y'), 1, [2, 2]);
    near(q[0], 0.5, 1e-12, 'x');
    near(q[1], 0.5, 1e-12, 'y');
    assert.equal(projectToConstraint(g, 1, [0, 0]), null, '∇g = 0 at the start');
    assert.equal(projectToConstraint(g, -1, [1, 1]), null, 'no real solution');
    assert.deepEqual(projectToConstraint(g, 2, [1, 1]), [1, 1], 'already on the curve');
});
