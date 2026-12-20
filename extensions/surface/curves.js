// Pure differential geometry of space curves (FEATURES §5.8). Owner SCENE_OBJECTS.
//
// r is a function t → [x, y, z]. Derivatives use 5-point central stencils; frenetFrame gives
// the Frenet–Serret frame, curvature κ and torsion τ; osculatingCircle samples the circle of
// curvature. Nothing here touches the DOM or JXG.
import { cross, dot3, norm3 } from './geom3d.js';

const lin = (a, ka, b, kb, c, kc, d, kd, e = null, ke = 0) =>
    [0, 1, 2].map((i) => ka * a[i] + kb * b[i] + kc * c[i] + kd * d[i] + (e ? ke * e[i] : 0));

/**
 * r(t) and its first three derivatives:
 *   d1 = (−r(t+2h) + 8r(t+h) − 8r(t−h) + r(t−2h)) / 12h
 *   d2 = (−r(t+2h) + 16r(t+h) − 30r(t) + 16r(t−h) − r(t−2h)) / 12h²
 *   d3 = (r(t+2h) − 2r(t+h) + 2r(t−h) − r(t−2h)) / 2h³
 */
export function derivatives(r, t, { h = 1e-3 * Math.max(1, Math.abs(t)) } = {}) {
    const p = r(t),
        p1 = r(t + h),
        m1 = r(t - h),
        p2 = r(t + 2 * h),
        m2 = r(t - 2 * h);
    return {
        p: p.slice(),
        d1: lin(p2, -1 / (12 * h), p1, 8 / (12 * h), m1, -8 / (12 * h), m2, 1 / (12 * h)),
        d2: lin(p2, -1 / (12 * h * h), p1, 16 / (12 * h * h), p, -30 / (12 * h * h), m1, 16 / (12 * h * h), m2, -1 / (12 * h * h)),
        d3: lin(p2, 1 / (2 * h ** 3), p1, -2 / (2 * h ** 3), m1, 2 / (2 * h ** 3), m2, -1 / (2 * h ** 3))
    };
}

/**
 * The Frenet frame of r at t: {p, T, N, B, kappa, tau, speed, degenerate}.
 *   kappa = |d1 × d2| / |d1|³, tau = (d1 × d2) · d3 / |d1 × d2|², B = (d1 × d2)/|d1 × d2|, N = B × T.
 * degenerate: 'speed' when |d1| < 1e-12 (T, N, B, kappa, tau null), 'straight' when κ < 1e-9
 * (N, B, tau null, kappa 0), else false. Non-finite values count as 'speed'.
 */
export function frenetFrame(r, t, { h = 1e-3 * Math.max(1, Math.abs(t)) } = {}) {
    const { p, d1, d2, d3 } = derivatives(r, t, { h }),
        speed = norm3(d1);
    if (!(speed >= 1e-12) || !p.every(Number.isFinite) || !d2.every(Number.isFinite))
        return { p, T: null, N: null, B: null, kappa: null, tau: null, speed: Number.isFinite(speed) ? speed : 0, degenerate: 'speed' };
    const T = d1.map((x) => x / speed),
        c = cross(d1, d2),
        cn = norm3(c),
        kappa = cn / speed ** 3;
    if (!(kappa >= 1e-9)) return { p, T, N: null, B: null, kappa: 0, tau: null, speed, degenerate: 'straight' };
    const B = c.map((x) => x / cn),
        N = cross(B, T),
        tau = dot3(c, d3) / (cn * cn);
    return { p, T, N, B, kappa, tau: Number.isFinite(tau) ? tau : null, speed, degenerate: false };
}

/**
 * The osculating circle of a non-degenerate frame: centre p + N/κ, radius 1/κ, and
 * `segments + 1` points (closed: the last equals the first, the first is p).
 * null for a degenerate frame.
 */
export function osculatingCircle(frame, { segments = 96 } = {}) {
    if (!frame || frame.degenerate || !(frame.kappa > 0) || !frame.N) return null;
    const R = 1 / frame.kappa,
        { p, T, N } = frame,
        center = [0, 1, 2].map((i) => p[i] + R * N[i]),
        points = [];
    for (let k = 0; k <= segments; k++) {
        const a = (2 * Math.PI * (k % segments)) / segments,
            cs = Math.cos(a),
            sn = Math.sin(a);
        points.push([0, 1, 2].map((i) => center[i] + R * (-cs * N[i] + sn * T[i])));
    }
    return { center, radius: R, points };
}
