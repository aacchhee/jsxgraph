// curves.js (FEATURES §5.8): stencils, Frenet frame, curvature, torsion and the osculating circle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivatives, frenetFrame, osculatingCircle } from '../curves.js';
import { dot3, norm3 } from '../geom3d.js';

const helix = (t) => [1.5 * Math.cos(t), 1.5 * Math.sin(t), 0.5 * t];

test('derivatives of a cubic are exact up to rounding', () => {
    const r = (t) => [t ** 3, 2 * t * t, 5 - t];
    const { p, d1, d2, d3 } = derivatives(r, 0.7, { h: 1e-2 });
    assert.deepEqual(p, r(0.7));
    const near = (a, b, tol) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, `${x} vs ${b[i]}`));
    near(d1, [3 * 0.49, 2.8, -1], 1e-10);
    near(d2, [4.2, 4, 0], 1e-8);
    near(d3, [6, 0, 0], 1e-6);
});

test('helix: κ = 0.6 within 1e-6 and τ = 0.2 within 1e-4 at t ∈ {0, 1, 5, 20}', () => {
    for (const t of [0, 1, 5, 20]) {
        const f = frenetFrame(helix, t);
        assert.equal(f.degenerate, false);
        assert.ok(Math.abs(f.kappa - 0.6) <= 1e-6, `κ(${t}) = ${f.kappa}`);
        assert.ok(Math.abs(f.tau - 0.2) <= 1e-4, `τ(${t}) = ${f.tau}`);
        assert.ok(Math.abs(f.speed - Math.hypot(1.5, 0.5)) <= 1e-6);
    }
});

test('the frame is orthonormal within 1e-9 and right-handed', () => {
    for (const r of [helix, (t) => [1 + Math.cos(t), Math.sin(t), 2 * Math.sin(t / 2)], (t) => [t, t * t, t ** 3]])
        for (const t of [0.3, 1, 2.5, 4]) {
            const { T, N, B } = frenetFrame(r, t);
            for (const v of [T, N, B]) assert.ok(Math.abs(norm3(v) - 1) <= 1e-9);
            assert.ok(Math.abs(dot3(T, N)) <= 1e-9);
            assert.ok(Math.abs(dot3(T, B)) <= 1e-9);
            assert.ok(Math.abs(dot3(N, B)) <= 1e-9);
            // B = T × N
            const c = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
            c.forEach((x, i) => assert.ok(Math.abs(x - B[i]) <= 1e-9));
        }
});

test('N points to the centre of curvature (helix: towards the axis)', () => {
    const { p, N } = frenetFrame(helix, 1);
    assert.ok(Math.abs(N[2]) < 1e-9);
    assert.ok(dot3(N, [-p[0], -p[1], 0]) > 0);
});

test('degenerate frames: straight line and constant curve', () => {
    const line = frenetFrame((t) => [1 + 2 * t, -t, 3 * t], 0.4);
    assert.equal(line.degenerate, 'straight');
    assert.equal(line.kappa, 0);
    assert.equal(line.tau, null);
    assert.equal(line.N, null);
    assert.ok(Math.abs(norm3(line.T) - 1) < 1e-12);
    const still = frenetFrame(() => [1, 2, 3], 2);
    assert.equal(still.degenerate, 'speed');
    assert.equal(still.T, null);
    assert.equal(still.kappa, null);
    assert.equal(osculatingCircle(line), null);
    assert.equal(osculatingCircle(still), null);
});

test('osculating circle of the helix: radius 1/κ, starts at p, lies in the T–N plane', () => {
    const f = frenetFrame(helix, 2),
        c = osculatingCircle(f, { segments: 96 });
    assert.ok(Math.abs(c.radius - 1 / 0.6) < 1e-5);
    assert.equal(c.points.length, 97);
    c.points[0].forEach((x, i) => assert.ok(Math.abs(x - f.p[i]) < 1e-12));
    assert.deepEqual(c.points[96], c.points[0]);
    for (const q of c.points) {
        const d = [0, 1, 2].map((i) => q[i] - c.center[i]);
        assert.ok(Math.abs(norm3(d) - c.radius) < 1e-9);
        assert.ok(Math.abs(dot3(d, f.B)) < 1e-9);
    }
});

test('a circle of radius 2 has κ = 0.5 and τ = 0; its osculating circle is itself', () => {
    const r = (t) => [2 * Math.cos(t), 2 * Math.sin(t), 1];
    const f = frenetFrame(r, 0.8);
    assert.ok(Math.abs(f.kappa - 0.5) < 1e-7);
    assert.ok(Math.abs(f.tau) < 1e-4);
    const c = osculatingCircle(f);
    c.center.forEach((x, i) => assert.ok(Math.abs(x - [0, 0, 1][i]) < 1e-6));
});
