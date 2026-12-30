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
// Exercise the explicit opt-out from wall-clock limits as well as the preset defaults below.
const NO_BUDGET = { budget: Infinity };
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
    assert.equal(classify([[1e-4, 0], [0, 1e-3]]).type, 'min');
    assert.equal(classify([[2, 2], [2, 2]]).type, 'degenerate', 'D = 0');
    // The relative threshold is 1e-6·s² = 1.
    assert.equal(classify([[1000, 999.9995], [999.9995, 1000]]).type, 'degenerate');
    assert.equal(classify([[1000, 999], [999, 1000]]).type, 'min');
});

test('changing height units preserves the second-derivative test', () => {
    for (const [expression, radius, type] of [
        ['(x^2+y^2)/5000', 100, 'min'],
        ['x*y/10000', 200, 'saddle'],
        ['-(x^2+y^2)/2000', 2, 'max'],
        ['(x^2+y^2)/2000', 2, 'min'],
        ['(x^4+y^4)/5000', 2, 'degenerate']
    ]) {
        const domain = [[-radius, radius], [-radius, radius]];
        const result = criticalPoints(fn(expression), domain);
        assert.equal(result.complete, true, expression);
        expectPoints(result, [[0, 0, type]], 1e-6);
    }
});

test('x^3-3x-y^3+3y on [−2, 2]²: two saddles, a max and a min within 1e-6', () => {
    const r = criticalPoints(fn('x^3-3x-y^3+3y'), D2, NO_BUDGET);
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
    const r = criticalPoints(fn('7xy/e^(x^2+y^2)'), D2, NO_BUDGET);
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
    const r = criticalPoints(
        fn('sin(x)cos(y)'),
        [
            [-3, 3],
            [-3, 3]
        ],
        NO_BUDGET
    );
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
        const r = criticalPoints(fn(source), D2, NO_BUDGET);
        assert.equal(r.complete, true, source);
        expectPoints(r, [[0, 0, 'degenerate']], 1e-2);
    }
});

test('x^2-y^2: one saddle; x^2: a line of critical points is not complete', () => {
    const saddle = criticalPoints(fn('x^2-y^2'), D2, NO_BUDGET);
    assert.equal(saddle.complete, true);
    expectPoints(saddle, [[0, 0, 'saddle']], 1e-9);
    const line = criticalPoints(fn('x^2'), D2, NO_BUDGET);
    assert.equal(line.complete, false);
    assert.deepEqual(line.points.map((p) => p.type), ['degenerate']);
});

test('a critical circle leaves room for the isolated maximum at its centre', () => {
    for (const source of ['(x^2+y^2-1)^2', '100+(x^2+y^2)^2-2(x^2+y^2)']) {
        const result = criticalPoints(fn(source), D2);
        assert.equal(result.complete, false, source);
        assert.equal(result.points.length, 2, source);
        const max = result.points.find((p) => p.type === 'max');
        assert.deepEqual([max?.x, max?.y], [0, 0], source);
        const ring = result.points.find((p) => p.type === 'degenerate');
        near(Math.hypot(ring.x, ring.y), 1, 1e-6, source);
    }
});

test('criticalPoints: no points for a plane, at most 32, and the time budget', () => {
    assert.deepEqual(criticalPoints(fn('x+2y'), D2, NO_BUDGET), { points: [], complete: true });
    const many = criticalPoints(fn('sin(5x)sin(5y)'), D2, NO_BUDGET);
    assert.equal(many.complete, false, 'more than 32 roots');
    assert.equal(many.points.length, 32);
    const late = criticalPoints(fn('x^3-3x-y^3+3y'), D2, { budget: -1 });
    assert.deepEqual(late, { points: [], complete: false });
    // Points outside the domain are not reported.
    const shifted = criticalPoints(
        fn('x^3-3x-y^3+3y'),
        [
            [0, 2],
            [0, 2]
        ],
        NO_BUDGET
    );
    expectPoints(shifted, [[1, 1, 'saddle']], 1e-6);
});

test('Fold family x^3-3a·x+y^2: min and saddle for a > 0, degenerate at a = 0, none for a < 0', () => {
    const at = (a) => criticalPoints((x, y) => x ** 3 - 3 * a * x + y * y, D2, NO_BUDGET);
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
    const r = constrainedExtrema(fn('xy'), fn('x^2+y^2'), 1, D2, NO_BUDGET);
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
    const r = constrainedExtrema(fn('x+y'), fn('x^2+y^2'), 1, D2, NO_BUDGET);
    assert.equal(r.points.length, 2, JSON.stringify(r.points));
    near(r.points[0].x, -S, 1e-8, 'min x');
    near(r.points[0].y, -S, 1e-8, 'min y');
    near(r.points[0].lambda, -S, 1e-8, 'min λ');
    assert.equal(r.points[0].type, 'min');
    near(r.points[1].x, S, 1e-8, 'max x');
    near(r.points[1].lambda, S, 1e-8, 'max λ');
    assert.equal(r.points[1].type, 'max');
    const line = constrainedExtrema(fn('x^2+y^2'), fn('x+y'), 1, D2, NO_BUDGET);
    assert.equal(line.points.length, 1, JSON.stringify(line.points));
    near(line.points[0].x, 0.5, 1e-8, 'x');
    near(line.points[0].y, 0.5, 1e-8, 'y');
    near(line.points[0].lambda, 1, 1e-8, 'λ');
    assert.equal(line.points[0].type, 'min');
    // No level set in the domain: nothing to report.
    assert.deepEqual(constrainedExtrema(fn('xy'), fn('x^2+y^2'), 100, D2, NO_BUDGET), { points: [], complete: true });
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

test('a singular constraint on the sampling grid prevents a complete Lagrange answer', () => {
    for (const source of ['x^2+y^2', 'x^2', 'x*y']) {
        const result = constrainedExtrema(fn('x^2+y^2'), fn(source), 0, D2, NO_BUDGET);
        assert.equal(result.complete, false, source);
        assert.deepEqual(result.points, [], 'no multiplier at the origin for ' + source);
    }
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

test('preset searches finish on slow devices and still respect an explicit time budget', (t) => {
    let clock = 0;
    t.mock.method(performance, 'now', () => (clock += 4));
    const f = fn('7xy/e^(x^2+y^2)');
    const r = criticalPoints(f, D2);
    assert.equal(r.complete, true);
    assert.equal(r.points.length, 5);
    assert.equal(criticalPoints(f, D2, { budget: 150 }).complete, false);
    const g = fn('x^2+y^2');
    const constrained = constrainedExtrema(fn('xy'), g, 1, D2);
    assert.equal(constrained.complete, true);
    assert.equal(constrained.points.length, 4);
    assert.equal(constrainedExtrema(fn('xy'), g, 1, D2, { budget: 150 }).complete, false);
});

// EXPL-1: on flat tails |∇f| is below the tolerance although no root is near; those seeds used
// to be accepted as 32 'inconclusive' points and push out the real extrema. With a large offset
// the loose tolerance accepted unconverged points that did not merge.
test('criticalPoints: flat tails are not critical points; a large offset gives one root', () => {
    const cases = [
        ['e^(-4(x^2+y^2))', 2, [[0, 0, 'max']]],
        ['x*e^(-3(x^2+y^2))', 2, [[-1 / Math.sqrt(6), 0, 'min'], [1 / Math.sqrt(6), 0, 'max']]],
        ['e^(-(x^2+y^2))', 4, [[0, 0, 'max']]],
        ['7xy/e^(x^2+y^2)', 4, [[-S, -S, 'max'], [-S, S, 'min'], [0, 0, 'saddle'], [S, -S, 'min'], [S, S, 'max']]],
        ['1000000+x^2+y^2', 2, [[0, 0, 'min']]]
    ];
    for (const [source, R, expected] of cases) {
        const r = criticalPoints(fn(source), [[-R, R], [-R, R]], NO_BUDGET);
        assert.equal(r.complete, true, source);
        expectPoints(r, expected, 1e-5);
    }
    // Genuine degenerate roots and curves of roots are still found.
    expectPoints(criticalPoints(fn('x^4+y^4'), D2, NO_BUDGET), [[0, 0, 'degenerate']], 1e-2);
    assert.equal(criticalPoints(fn('(x^2+y^2-1)^2'), D2, NO_BUDGET).complete, false);
});

// EXPL-3: coordinates and λ that are exactly 0 come back as 0, not as Newton round-off
// (1.51E-12 in the readout).
test('analysis results: round-off at exact zeros is reported as 0', () => {
    for (const a of [0.25, 0.45, 0.5, 0.55, 0.65, 0.7, 0.9, 0.95]) {
        const r = criticalPoints((x, y) => x ** 3 - 3 * a * x + y * y, D2, NO_BUDGET);
        assert.equal(r.points.length, 2, String(a));
        for (const p of r.points) assert.ok(Object.is(p.y, 0), `a = ${a}: y = ${p.y}`);
    }
    const sc = criticalPoints(fn('1000+sin(x)*cos(y)'), [[-3, 3], [-3, 3]], NO_BUDGET);
    for (const p of sc.points) assert.ok(p.x === 0 || p.y === 0, JSON.stringify(p));
    // Hills on the unit circle: λ = 0 where ∇f = 0.
    const hills = constrainedExtrema(fn('sin(x)cos(y)'), fn('x^2+y^2'), 1, [[-1.6, 1.6], [-1.6, 1.6]], NO_BUDGET);
    assert.ok(hills.points.length > 0);
    for (const p of hills.points) assert.ok(p.lambda === 0 || Math.abs(p.lambda) > 1e-6, JSON.stringify(p));
    const xy = constrainedExtrema(fn('xy'), fn('x+y'), 0, D2, NO_BUDGET);
    assert.deepEqual(xy.points.map((p) => [p.x, p.y]), [[0, 0]]);
    // Degenerate roots are located only up to the acceptance test, and the finite-difference
    // gradient moves the monkey saddle's root to y ≈ ±5.8e-6: still reported at exactly 0.
    for (const source of ['x^3-3x*y^2', 'x^3+y^2', 'x^4+y^4', 'x^4-y^4', 'x^3+y^3']) {
        const [p, ...rest] = criticalPoints(fn(source), D2, NO_BUDGET).points;
        assert.equal(rest.length, 0, source);
        assert.deepEqual([p.type, p.x, p.y], ['degenerate', 0, 0], source);
    }
    // A degenerate root away from 0 keeps its coordinate.
    const off = criticalPoints(fn('(x-0.01)^3+y^2'), D2, NO_BUDGET).points;
    assert.equal(off.length, 1, JSON.stringify(off));
    assert.ok(Math.abs(off[0].x - 0.01) < 1e-5 && off[0].y === 0, JSON.stringify(off));
});

// EXPL-2: f constant on g = c (Bowl, Cone, Hemisphere on circles): every point is a constrained
// extremum. Reported as such, never as 'none' or a random partial list marked complete.
test('constrainedExtrema: f constant on the constraint is reported, not guessed', () => {
    const D = [[-1.6, 1.6], [-1.6, 1.6]];
    for (const [source, c] of [
        ['x^2+y^2', 1],
        ['x^2+y^2', 0.25],
        ['x^2+y^2', 2],
        ['sqrt(x^2+y^2)', 1],
        ['sqrt(x^2+y^2)', 2],
        ['sqrt(1-x^2-y^2)', 0.25]
    ]) {
        const r = constrainedExtrema(fn(source), fn('x^2+y^2'), c, D, NO_BUDGET);
        assert.deepEqual(r, { points: [], complete: false, constant: true }, source + ' at c = ' + c);
    }
    // Non-constant f on the same circle is unaffected.
    assert.equal(constrainedExtrema(fn('xy'), fn('x^2+y^2'), 1, D, NO_BUDGET).points.length, 4);
});

test('unmatched turns on a constraint make the extrema list incomplete', () => {
    for (const [f, g, c] of [
        ['x+2y', 'abs(x)+abs(y)', 1],
        ['x', '(y-0.3)^2-(x-0.1)^3', 0],
        ['abs(x)', 'x^2+y^2', 1],
        ['abs(x)+abs(y)', 'x^2+y^2', 1]
    ]) {
        assert.equal(constrainedExtrema(fn(f), fn(g), c, D2, NO_BUDGET).complete, false, f);
    }
    assert.equal(constrainedExtrema(fn('x'), fn('y'), 0, D2, NO_BUDGET).complete, true);
});
