// Pure differential geometry of space curves (FEATURES §5.8). Owner SCENE_OBJECTS.
//
// r is a function t → [x, y, z]. Derivatives use 7-point central stencils; frenetFrame gives
// the Frenet–Serret frame, curvature κ and torsion τ; osculatingCircle samples the circle of
// curvature. Nothing here touches the DOM or JXG.
import { cross, dot3, norm3 } from './geom3d.js';

// Keep the spacing local even for large offsets in t. A power of two makes the
// samples equidistant in floating point. Short parameter ranges limit the step,
// and the lower bound keeps adjacent samples distinct at large |t|.
function localStep(t, range) {
    const span = range ? range[1] - range[0] : Infinity,
        step = Math.max(Math.min(1 / 128, span / 512), 8 * Number.EPSILON * Math.abs(t));
    return 2 ** Math.floor(Math.log2(step));
}

/**
 * r(t) and its first three derivatives. Pair opposite samples before weighting
 * to cancel constant offsets. The errors are O(h⁶) for d1 and d2, O(h⁴) for d3.
 */
export function derivatives(r, t, { range, h = localStep(t, range) } = {}) {
    const p = r(t),
        p1 = r(t + h),
        m1 = r(t - h),
        p2 = r(t + 2 * h),
        m2 = r(t - 2 * h),
        p3 = r(t + 3 * h),
        m3 = r(t - 3 * h),
        d1 = [], d2 = [], d3 = [];
    for (let i = 0; i < 3; i++) {
        const a = p1[i] - m1[i], b = p2[i] - m2[i], c = p3[i] - m3[i],
            u = (p1[i] - p[i]) + (m1[i] - p[i]),
            v = (p2[i] - p[i]) + (m2[i] - p[i]),
            w = (p3[i] - p[i]) + (m3[i] - p[i]);
        d1.push((45 * a - 9 * b + c) / (60 * h));
        d2.push((270 * u - 27 * v + 2 * w) / (180 * h * h));
        d3.push((-13 * a + 8 * b - c) / (8 * h ** 3));
    }
    return { p: p.slice(), d1, d2, d3 };
}

/**
 * The Frenet frame of r at t: {p, T, N, B, kappa, tau, speed, degenerate}.
 *   kappa = |d1 × d2| / |d1|³, tau = (d1 × d2) · d3 / |d1 × d2|², B = (d1 × d2)/|d1 × d2|, N = B × T.
 * degenerate: 'speed' when |d1| < 1e-12 (T, N, B, kappa, tau null), 'straight' when the
 * normal acceleration is below the finite-difference noise
 * (N, B, tau null, kappa 0), else false. Non-finite values count as 'speed'.
 */
export function frenetFrame(r, t, { range, h = localStep(t, range) } = {}) {
    const { p, d1, d2, d3 } = derivatives(r, t, { h }),
        speed = norm3(d1);
    if (!(speed >= 1e-12) || !Number.isFinite(speed) || !p.every(Number.isFinite) || !d2.every(Number.isFinite))
        return { p, T: null, N: null, B: null, kappa: null, tau: null, speed: Number.isFinite(speed) ? speed : 0, degenerate: 'speed' };
    const T = d1.map((x) => x / speed),
        c = cross(d1, d2),
        cn = norm3(c),
        // The stencil amplifies position roundoff by 1/h². Include |t|·speed
        // for lines whose offset and linear term nearly cancel at the sample.
        scale = Math.max(norm3(p), speed * Math.abs(t), 3 * speed * Math.abs(h)),
        noise = 64 * Number.EPSILON * scale / (h * h);
    if (!(cn > speed * noise)) return { p, T, N: null, B: null, kappa: 0, tau: null, speed, degenerate: 'straight' };
    const kappa = cn / speed ** 3;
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
