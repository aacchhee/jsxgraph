// Critical points (U4) and Lagrange multipliers (U5) of f(x, y): numerical derivatives,
// Newton solvers and the second-derivative tests (FEATURES §6.1). Owner EXPLORER. Pure: no DOM,
// no JXG; every function takes plain closures f(x, y) and g(x, y), such as math.js parse().f.
//
// Tolerances (all relative to the problem's own scale):
// - gradient: central differences, h = 1e-5·max(1, |x|, |y|);
// - hessian: central differences, h = 1e-4·max(1, |x|, |y|);
// - classify: degenerate when |D| ≤ 1e-6·s² or below the numerical uncertainty,
//   with s = max(|fxx|, |fyy|, |fxy|);
// - criticalPoints: accept |∇f| ≤ 1e-8·(1 + |f|) inside the closed domain (1e-9·diag slack),
//   then polish with Newton steps while |∇f| drops, and keep the root only when the Newton
//   step predicts it within 1e-4·diag (flat tails, where ∇f is merely tiny, are dropped);
// - reported coordinates: |v| ≤ 1e-9·diag is 0; a degenerate root's coordinate within
//   1e-2·diag of 0 is 0 when the point with that coordinate set to 0 passes the acceptance test;
// - constrainedExtrema: accept |F|∞ ≤ 1e-10·(1 + |∇f| + |∇g|).
import { contourLines } from './gl3d/contour.js';

const MAX_POINTS = 32;
// Newton steps after a root is accepted (criticalPoints polish).
const POLISH = 30;
const finite = (...v) => v.every(Number.isFinite);
const hyp = (v) => Math.hypot(v[0], v[1]);

// The preset work limit is deterministic: at most 625 seeds × 100 Newton steps
// (+ 30 polish steps and two 6-step probes per accepted seed) or 48 seeds × 60 constrained steps.
// Callers can also opt into an elapsed-time limit in milliseconds.
function timeLimit(budget) {
    if (budget === Infinity) return () => false;
    const now = () => globalThis.performance?.now?.() ?? Date.now();
    const start = now();
    return () => now() - start > budget;
}

/** [fx, fy] by central differences, or null when a value is not finite. */
export function gradient(f, [x, y], { h } = {}) {
    h ??= 1e-5 * Math.max(1, Math.abs(x), Math.abs(y));
    const fx = (f(x + h, y) - f(x - h, y)) / (2 * h),
        fy = (f(x, y + h) - f(x, y - h)) / (2 * h);
    return finite(fx, fy) ? [fx, fy] : null;
}

const hessianStep = (x, y) => 1e-4 * Math.max(1, Math.abs(x), Math.abs(y));

/** [[fxx, fxy], [fxy, fyy]] by central differences, or null when a value is not finite. */
export function hessian(f, [x, y], { h } = {}) {
    return hessianAt(f, x, y, f(x, y), h ?? undefined);
}

function hessianAt(f, x, y, z, h = hessianStep(x, y)) {
    const h2 = h * h,
        fxx = (f(x + h, y) - 2 * z + f(x - h, y)) / h2,
        fyy = (f(x, y + h) - 2 * z + f(x, y - h)) / h2,
        fxy = (f(x + h, y + h) - f(x + h, y - h) - f(x - h, y + h) + f(x - h, y - h)) / (4 * h2);
    return finite(fxx, fyy, fxy) ? [[fxx, fxy], [fxy, fyy]] : null;
}

/** The second-derivative test: D = fxx·fyy − fxy². Uncertainty is in Hessian units. */
export function classify(H, uncertainty = 0) {
    const [[fxx, fxy], [, fyy]] = H,
        D = fxx * fyy - fxy * fxy,
        s = Math.max(Math.abs(fxx), Math.abs(fyy), Math.abs(fxy)),
        relative = s ? (fxx / s) * (fyy / s) - (fxy / s) ** 2 : 0;
    if (!s || !(Math.abs(relative) > Math.max(1e-6, uncertainty / s))) return { type: 'degenerate', D };
    if (relative < 0) return { type: 'saddle', D };
    return { type: fxx < 0 ? 'max' : 'min', D };
}

// At a stationary quadratic, doubling h preserves H and the central gradient vanishes.
// A flat quartic instead produces an O(h²) Hessian, and a cubic (monkey saddle)
// can displace the numerical root by O(h). Compare both errors in Hessian units.
function curvatureUncertainty(f, p, z, H) {
    const [x, y] = p,
        h = hessianStep(x, y),
        wider = hessianAt(f, x, y, z, 2 * h),
        g = gradient(f, p, { h });
    if (!wider || !g) return Infinity;
    return Math.max(
        8 * Number.EPSILON * Math.abs(z) / (h * h),
        hyp(g) / h,
        Math.abs(wider[0][0] - H[0][0]),
        Math.abs(wider[1][1] - H[1][1]),
        Math.abs(wider[0][1] - H[0][1])
    );
}

// Solves the 2×2 system [[a, b], [c, d]]·δ = r; null when singular.
function solve2(a, b, c, d, r0, r1) {
    const det = a * d - b * c;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-300) return null;
    return [(r0 * d - b * r1) / det, (a * r1 - c * r0) / det];
}

// Solves the 3×3 system A·δ = r by Gaussian elimination with partial pivoting; null when singular.
function solve3(A, r) {
    const M = A.map((row, i) => [...row, r[i]]);
    for (let k = 0; k < 3; k++) {
        let p = k;
        for (let i = k + 1; i < 3; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
        if (!(Math.abs(M[p][k]) > 1e-300)) return null;
        [M[k], M[p]] = [M[p], M[k]];
        for (let i = k + 1; i < 3; i++) {
            const m = M[i][k] / M[k][k];
            for (let j = k; j < 4; j++) M[i][j] -= m * M[k][j];
        }
    }
    const x = [0, 0, 0];
    for (let i = 2; i >= 0; i--) {
        let s = M[i][3];
        for (let j = i + 1; j < 3; j++) s -= M[i][j] * x[j];
        x[i] = s / M[i][i];
    }
    return finite(...x) ? x : null;
}

function box(domain) {
    const [[a, b], [c, d]] = domain,
        diag = Math.hypot(b - a, d - c);
    const inside = ([x, y], slack = 1e-9 * diag) => x >= a - slack && x <= b + slack && y >= c - slack && y <= d + slack;
    return { a, b, c, d, diag, inside };
}

// Newton leaves round-off (about 1e-12) in coordinates that are exactly 0; such values would
// print as 1.51E-12. Coordinates within 1e-9·diag of 0 are reported as 0.
function snapper(B) {
    return (v) => (Math.abs(v) <= 1e-9 * B.diag ? 0 : v);
}

// Sort by x, then y; x values within `tol` count as equal (−1 + 1e-12 and −1 are one column).
function byPosition(tol) {
    return (p, q) => (Math.abs(p.x - q.x) > tol ? p.x - q.x : p.y - q.y);
}

/**
 * The critical points of f in `domain` ([[a, b], [c, d]]): damped Newton on ∇f = 0,
 * (H + μI)δ = −∇f, from the (seeds + 1)² grid nodes. μ starts at 1e-3·(1 + s) (s the largest
 * Hessian entry), ×10 on a step that does not reduce |∇f|, ÷10 on one that does. A seed is
 * dropped when |∇f| does not halve in 10 iterations (flat tails would use up maxIter).
 * `complete` is false when more than 32 roots were found, an optional time budget (ms) ran out, or a
 * degenerate root is not isolated. Show one sample per critical value of non-isolated
 * roots, prioritizing isolated non-degenerate points when the list reaches 32.
 * @returns {{points: {x, y, z, type, D}[], complete: boolean}}
 */
export function criticalPoints(f, domain, options) {
    // The steps and tolerances suit lengths near 1 and an origin near the domain.
    const L = domain.map(([a, b]) => (b - a) / 4),
        m = domain.map(([a, b]) => (a + b) / 2);
    const r = search((u, v) => f(m[0] + u * L[0], m[1] + v * L[1]), [[-2, 2], [-2, 2]], options);
    for (const p of r.points) {
        p.x = m[0] + p.x * L[0];
        p.y = m[1] + p.y * L[1];
        p.D /= (L[0] * L[1]) ** 2;
    }
    return r;
}
function search(f, domain, { seeds = 24, maxIter = 100, budget = Infinity } = {}) {
    const B = box(domain),
        roots = [],
        expired = timeLimit(budget);
    let complete = true;
    const accept = (norm, z) => norm <= 1e-8 * (1 + Math.abs(z));
    // Newton from one seed; returns {x, y, g} or null.
    function newton(p, limit = maxIter) {
        let g = gradient(f, p),
            z = f(p[0], p[1]);
        if (!g || !Number.isFinite(z)) return null;
        let mu = null,
            H = null,
            norm = hyp(g),
            mark = norm;
        for (let it = 0; it < limit; it++) {
            if (accept(norm, z)) return { p, g, z };
            // Stalled (a flat tail, a slow walk off the domain): |∇f| did not halve in 10 steps.
            // Newton converges at least linearly near an isolated root (x⁴: ×0.42 per step).
            if (it && it % 10 === 0) {
                if (norm > 0.5 * mark) return null;
                mark = norm;
            }
            // Rejected trials change the damping but leave p and its Hessian in place.
            H ??= hessianAt(f, p[0], p[1], z);
            if (!H) return null;
            const s = Math.max(Math.abs(H[0][0]), Math.abs(H[1][1]), Math.abs(H[0][1]));
            mu ??= 1e-3 * (1 + s);
            const delta = solve2(H[0][0] + mu, H[0][1], H[1][0], H[1][1] + mu, -g[0], -g[1]);
            // A step far outside the domain is not followed (flat tails run off to infinity).
            const q = delta && [p[0] + delta[0], p[1] + delta[1]],
                gq = q && B.inside(q, 0.25 * B.diag) && gradient(f, q),
                zq = gq && f(q[0], q[1]),
                nextNorm = gq && hyp(gq);
            if (gq && Number.isFinite(zq) && nextNorm < norm) {
                p = q;
                g = gq;
                z = zq;
                H = null;
                norm = nextNorm;
                mu /= 10;
            } else {
                mu *= 10;
                if (mu > 1e12 * (1 + s)) return null;
            }
        }
        return accept(norm, z) ? { p, g, z } : null;
    }
    // A few more Newton steps after acceptance, while |∇f| still drops: the acceptance test is
    // loose where |f| is large (an offset such as 10⁶ + x² + y²), and degenerate roots
    // converge only linearly.
    function polish({ p, g, z }) {
        for (let k = 0; k < POLISH; k++) {
            const H = hessianAt(f, p[0], p[1], z);
            if (!H) break;
            const mu = 1e-12 * (1 + Math.max(Math.abs(H[0][0]), Math.abs(H[1][1]), Math.abs(H[0][1])));
            const delta = solve2(H[0][0] + mu, H[0][1], H[1][0], H[1][1] + mu, -g[0], -g[1]);
            if (!delta) break;
            const q = [p[0] + delta[0], p[1] + delta[1]],
                gq = gradient(f, q),
                zq = f(q[0], q[1]);
            if (!gq || !Number.isFinite(zq) || !B.inside(q, 0.25 * B.diag) || !(hyp(gq) < hyp(g))) break;
            p = q;
            g = gq;
            z = zq;
        }
        return { p, g, z };
    }
    // The distance to the nearest root that a Newton step predicts, |H⁺∇f|, over the Hessian's
    // non-null directions (|eigenvalue| > 1e-6 of the largest; null directions belong to a
    // curve of roots, see continuum). On a flat tail (e^(−4(x²+y²)) far out) |∇f| is below any
    // tolerance but the predicted root is far away: such a point is not a root.
    function predictedDistance(g, H) {
        const [[A, C], [, D]] = H,
            tr = (A + D) / 2,
            disc = Math.sqrt(Math.max(0, ((A - D) / 2) ** 2 + C * C)),
            l1 = tr + disc,
            l2 = tr - disc,
            top = Math.max(Math.abs(l1), Math.abs(l2));
        let v = Math.abs(C) > 1e-300 ? [l1 - D, C] : A >= D ? [1, 0] : [0, 1];
        const len = hyp(v);
        v = len > 0 ? [v[0] / len, v[1] / len] : [1, 0];
        let d2 = 0;
        for (const [l, w] of [
            [l1, v],
            [l2, [-v[1], v[0]]]
        ]) {
            const gw = g[0] * w[0] + g[1] * w[1];
            if (!(Math.abs(l) > 1e-6 * top)) continue;
            d2 += (gw / l) ** 2;
        }
        return Math.sqrt(d2);
    }
    // Predict along the Hessian's null direction, then correct back to a possibly
    // curved critical set. Returning to the original root fails the distance test.
    function continuum(p, H) {
        const [[A, C], [, D]] = H,
            tr = (A + D) / 2,
            disc = Math.sqrt(Math.max(0, ((A - D) / 2) ** 2 + C * C)),
            small = Math.abs(tr - disc) < Math.abs(tr + disc) ? tr - disc : tr + disc;
        let n = Math.abs(A - small) > Math.abs(D - small) ? [C, small - A] : [small - D, C];
        const len = hyp(n);
        n = len > 0 ? [n[0] / len, n[1] / len] : [1, 0];
        const step = 1e-2 * B.diag;
        let tested = 0;
        for (const s of [step, -step]) {
            const q = [p[0] + s * n[0], p[1] + s * n[1]];
            if (!B.inside(q)) continue;
            const nearby = newton(q, Math.min(6, maxIter));
            if (!nearby || !B.inside(nearby.p) || Math.hypot(nearby.p[0] - q[0], nearby.p[1] - q[1]) > step / 2) return false;
            tested++;
        }
        return tested > 0;
    }
    const n = Math.max(1, Math.round(seeds));
    outer: for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            if (expired()) {
                complete = false;
                break outer;
            }
            const seed = [B.a + ((B.b - B.a) * i) / n, B.c + ((B.d - B.c) * j) / n];
            const found = newton(seed);
            if (!found || !B.inside(found.p)) continue;
            // Already found (and polished) from an earlier seed.
            const near = (q) => Math.hypot(q.x - found.p[0], q.y - found.p[1]) <= (q.type === 'degenerate' ? 1e-2 : 1e-4) * B.diag;
            if (roots.some(near)) continue;
            const r = polish(found);
            if (!B.inside(r.p)) continue;
            const H = hessianAt(f, r.p[0], r.p[1], r.z);
            if (!H) continue;
            // Not a root, only a flat stretch (see predictedDistance).
            if (!(predictedDistance(r.g, H) <= 1e-4 * B.diag)) continue;
            const { type, D } = classify(H, curvatureUncertainty(f, r.p, r.z, H));
            const root = { x: r.p[0], y: r.p[1], z: r.z, type, D, size: hyp(r.g) };
            // Deduplicate; degenerate roots converge slowly and spread, so they merge wider.
            const twin = roots.find((q) => {
                const tol = (q.type === 'degenerate' || type === 'degenerate' ? 1e-2 : 1e-4) * B.diag;
                return Math.hypot(q.x - root.x, q.y - root.y) <= tol;
            });
            if (twin) {
                if (root.size < twin.size) Object.assign(twin, root);
                continue;
            }
            if (type === 'degenerate' && continuum(r.p, H)) {
                complete = false;
                if (roots.some((q) => q.continuum && Math.abs(q.z - r.z) <= 1e-8 * (1 + Math.abs(r.z)))) continue;
                root.continuum = true;
            }
            if (roots.length === MAX_POINTS) {
                complete = false;
                if (type === 'degenerate') continue;
                const replace = roots.findIndex((q) => q.type === 'degenerate');
                if (replace < 0) break outer;
                roots[replace] = root;
            } else roots.push(root);
        }
    const snap = snapper(B);
    // A degenerate root is located only up to the region where ∇f passes the acceptance test
    // (|∇f| = 3r² for the monkey saddle), and the finite-difference gradient even moves it
    // (to y ≈ ±0.58·h there). A coordinate within 1e-2·diag of 0 (the degenerate merge radius)
    // is reported as 0 when the point with that coordinate set to 0 passes the test as well.
    function settle({ x, y, z, type }) {
        let p = [x, y];
        if (type === 'degenerate')
            for (const k of [0, 1]) {
                if (p[k] === 0 || Math.abs(p[k]) > 1e-2 * B.diag) continue;
                const q = k ? [p[0], 0] : [0, p[1]],
                    g = gradient(f, q),
                    zq = f(q[0], q[1]);
                if (g && Number.isFinite(zq) && B.inside(q) && accept(hyp(g), zq)) {
                    p = q;
                    z = zq;
                }
            }
        return { x: snap(p[0]), y: snap(p[1]), z };
    }
    const points = roots
        .map((r) => ({ ...settle(r), type: r.type, D: r.D }))
        .sort(byPosition(1e-6 * B.diag));
    return { points, complete };
}

/**
 * ∇f, ∇g and the least-squares multiplier λ = ∇f·∇g / |∇g|² at p. residual = |∇f − λ∇g| /
 * (|∇f| + 1e-12); parallel iff residual ≤ 1e-3. With |∇g| < 1e-12 (or no derivative) λ is null.
 */
export function lagrangeAt(f, g, p, known = null) {
    const gradF = known ?? gradient(f, p),
        gradG = gradient(g, p);
    if (!gradF || !gradG || hyp(gradG) < 1e-12)
        return { gradF, gradG, lambda: null, residual: null, parallel: false };
    const lambda = (gradF[0] * gradG[0] + gradF[1] * gradG[1]) / (gradG[0] ** 2 + gradG[1] ** 2),
        residual = Math.hypot(gradF[0] - lambda * gradG[0], gradF[1] - lambda * gradG[1]) / (hyp(gradF) + 1e-12);
    return { gradF, gradG, lambda, residual, parallel: residual <= 1e-3 };
}

/**
 * The nearest point of g = c along ∇g (Newton: p ← p − (g(p) − c)∇g/|∇g|²), or null when it
 * does not converge to |g − c| ≤ 1e-12·(1 + |c|) within maxIter steps.
 */
export function projectToConstraint(g, c, p, { maxIter = 20 } = {}) {
    let [x, y] = p;
    const tol = 1e-12 * (1 + Math.abs(c));
    for (let it = 0; it <= maxIter; it++) {
        const r = g(x, y) - c;
        if (!Number.isFinite(r)) return null;
        if (Math.abs(r) <= tol) return [x, y];
        if (it === maxIter) break;
        const G = gradient(g, [x, y]);
        const n2 = G ? G[0] ** 2 + G[1] ** 2 : 0;
        if (!(n2 > 1e-24)) return null;
        x -= (r * G[0]) / n2;
        y -= (r * G[1]) / n2;
    }
    // Round-off can stall just above the tolerance: accept a converged step.
    const r = g(x, y) - c;
    return Number.isFinite(r) && Math.abs(r) <= 1e-9 * (1 + Math.abs(c)) ? [x, y] : null;
}

/**
 * The level set g = c in `domain` as chained polylines {points: [[x, y, c, x, y], …], closed}
 * (gl3d/contour.js), from an n² grid of g without height clipping.
 */
export function levelSet(g, c, domain, { n = 96 } = {}) {
    const N = Math.max(1, Math.round(n)),
        [[a, b], [cc, d]] = domain,
        positions = new Float64Array(3 * (N + 1) * (N + 1)),
        indices = new Uint32Array(6 * N * N);
    for (let j = 0, k = 0; j <= N; j++)
        for (let i = 0; i <= N; i++, k++) {
            const x = a + ((b - a) * i) / N,
                y = cc + ((d - cc) * j) / N;
            positions[3 * k] = x;
            positions[3 * k + 1] = y;
            positions[3 * k + 2] = g(x, y);
        }
    for (let j = 0, t = 0; j < N; j++)
        for (let i = 0; i < N; i++, t += 6) {
            const p = j * (N + 1) + i;
            indices.set([p, p + 1, p + N + 1, p + 1, p + N + 2, p + N + 1], t);
        }
    return Number.isFinite(c) ? contourLines({ kind: 'graph', positions, indices }, c) : [];
}

/** Points spaced evenly (by length) along the level set g = c, sampled on a 64² grid. */
function constraintSeeds(g, c, domain, count) {
    // A singular level can touch the grid without crossing an edge (x²+y² = 0).
    // Check for such points while sampling, before contouring discards them.
    const singular = [];
    const sample = (x, y) => {
        const z = g(x, y);
        if (z === c) {
            const gg = gradient(g, [x, y]);
            if (!gg || hyp(gg) < 1e-12) singular.push([x, y]);
        }
        return z;
    };
    const lines = levelSet(sample, c, domain, { n: 64 });
    const pieces = [];
    let total = 0;
    for (const { points } of lines)
        for (let i = 1; i < points.length; i++) {
            const p = points[i - 1],
                q = points[i],
                len = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (len > 0) pieces.push({ p, q, from: total, len });
            total += len;
        }
    if (!pieces.length) return { seeds: [], singular, lines };
    const seeds = [];
    let k = 0;
    for (let s = 0; s < count; s++) {
        const at = ((s + 0.5) * total) / count;
        while (k < pieces.length - 1 && pieces[k].from + pieces[k].len < at) k++;
        const { p, q, from, len } = pieces[k],
            t = Math.min(1, Math.max(0, (at - from) / len));
        seeds.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
    return { seeds, singular, lines };
}

/**
 * The extrema of f on g = c inside `domain`: Newton on F(x, y, λ) = (fx − λgx, fy − λgy, g − c),
 * seeded along the level set g = c, with λ₀ from lagrangeAt. Typed by the bordered Hessian
 * B = [[0, gx, gy], [gx, Lxx, Lxy], [gy, Lxy, Lyy]], L = f − λ(g − c): det B > 0 max, < 0 min,
 * |det B| ≤ 1e-6·(1 + |∇g|²)(1 + max|H_L|) degenerate. When f is constant on g = c (every
 * point is a constrained extremum) the result is {points: [], complete: false, constant: true}.
 * A sampled singular point on the constraint makes the regular multiplier search incomplete.
 * @returns {{points: {x, y, z, lambda, type}[], complete: boolean, constant?: boolean}}
 */
export function constrainedExtrema(f, g, c, domain, { seeds = 48, maxIter = 60, budget = Infinity } = {}) {
    const B = box(domain),
        expired = timeLimit(budget),
        found = [];
    let complete = true;
    function F(x, y, lambda, gf = gradient(f, [x, y]), gg = gradient(g, [x, y])) {
        const constraintValue = g(x, y),
            r = constraintValue - c;
        if (!gf || !gg || !Number.isFinite(r)) return null;
        return { v: [gf[0] - lambda * gg[0], gf[1] - lambda * gg[1], r], gf, gg, constraintValue };
    }
    const size = (v) => Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
    const accepted = (e) => size(e.v) <= 1e-10 * (1 + hyp(e.gf) + hyp(e.gg));
    function newton([x, y]) {
        const start = lagrangeAt(f, g, [x, y]);
        if (start.lambda === null) return null;
        let lambda = start.lambda,
            e = F(x, y, lambda, start.gradF, start.gradG);
        for (let it = 0; e && it < maxIter; it++) {
            if (accepted(e)) return { x, y, lambda, e };
            const Hf = hessian(f, [x, y]),
                Hg = hessianAt(g, x, y, e.constraintValue);
            if (!Hf || !Hg) return null;
            const J = [
                [Hf[0][0] - lambda * Hg[0][0], Hf[0][1] - lambda * Hg[0][1], -e.gg[0]],
                [Hf[1][0] - lambda * Hg[1][0], Hf[1][1] - lambda * Hg[1][1], -e.gg[1]],
                [e.gg[0], e.gg[1], 0]
            ];
            const d = solve3(J, e.v.map((v) => -v));
            if (!d) return null;
            // Halve a step that increases the residual (at most 8 times).
            let t = 1,
                next = null;
            for (let k = 0; k < 8; k++, t /= 2) {
                const cand = F(x + t * d[0], y + t * d[1], lambda + t * d[2]);
                if (cand && size(cand.v) < size(e.v)) {
                    next = { x: x + t * d[0], y: y + t * d[1], lambda: lambda + t * d[2], e: cand };
                    break;
                }
            }
            if (!next) return accepted(e) ? { x, y, lambda, e } : null;
            ({ x, y, lambda, e } = next);
            if (!B.inside([x, y], 0.25 * B.diag)) return null;
        }
        return e && accepted(e) ? { x, y, lambda, e } : null;
    }
    const { seeds: starts, singular, lines } = constraintSeeds(g, c, domain, Math.max(1, Math.round(seeds)));
    if (singular.length) complete = false;
    // f constant on g = c (a radial f on a circle): every point satisfies ∇f = λ∇g, the Newton
    // system is singular and the seeds fail at random. Report it instead of a partial list.
    {
        const values = [];
        for (const seed of starts) {
            const q = projectToConstraint(g, c, seed);
            const v = q && f(q[0], q[1]);
            if (Number.isFinite(v)) values.push(v);
        }
        if (values.length >= 3 && values.length >= starts.length / 2) {
            const lo = Math.min(...values),
                hi = Math.max(...values);
            if (hi - lo <= 1e-9 * (1 + Math.max(Math.abs(lo), Math.abs(hi)))) return { points: [], complete: false, constant: true };
        }
    }
    for (const seed of starts) {
        if (expired()) {
            complete = false;
            break;
        }
        const r = newton(seed);
        if (!r || !B.inside([r.x, r.y])) continue;
        // A step can satisfy the residual tolerance just short of a singular root.
        if (hyp(r.e.gg) < 1e-12 || singular.some(([x, y]) => Math.hypot(x - r.x, y - r.y) <= 1e-4 * B.diag)) {
            complete = false;
            continue;
        }
        if (found.some((q) => Math.hypot(q.x - r.x, q.y - r.y) <= 1e-4 * B.diag)) continue;
        const Hf = hessian(f, [r.x, r.y]),
            Hg = hessianAt(g, r.x, r.y, r.e.constraintValue);
        if (!Hf || !Hg) continue;
        const [gx, gy] = r.e.gg,
            Lxx = Hf[0][0] - r.lambda * Hg[0][0],
            Lxy = Hf[0][1] - r.lambda * Hg[0][1],
            Lyy = Hf[1][1] - r.lambda * Hg[1][1],
            det = -gx * (gx * Lyy - Lxy * gy) + gy * (gx * Lxy - Lxx * gy),
            scale = (1 + gx * gx + gy * gy) * (1 + Math.max(Math.abs(Lxx), Math.abs(Lxy), Math.abs(Lyy)));
        const type = Math.abs(det) <= 1e-6 * scale ? 'degenerate' : det > 0 ? 'max' : 'min';
        // A nearly singular Newton root can have a small but nonzero determinant.
        // Discard inflections only when the two sides clearly straddle the value.
        const z = f(r.x, r.y), step = 1e-3 * B.diag / hyp(r.e.gg);
        const sides = [-step, step].map((t) => {
            const p = projectToConstraint(g, c, [r.x - t * gy, r.y + t * gx]);
            return p ? f(...p) - z : NaN;
        });
        const noise = 32 * Number.EPSILON * (1 + Math.abs(z));
        if (Math.min(...sides) < -noise && Math.max(...sides) > noise) continue;
        // λ is 0 where ∇f vanishes (|λ∇g| at the acceptance level); round-off would print 8E-11.
        const lambda = Math.abs(r.lambda) * hyp(r.e.gg) <= 1e-8 * (1 + hyp(r.e.gg)) ? 0 : r.lambda;
        found.push({ x: r.x, y: r.y, z, lambda, type });
        if (found.length > MAX_POINTS) {
            complete = false;
            break;
        }
    }
    // Newton's equations can miss a turn at a cusp or a corner. Check the
    // sampled constraint independently, ignoring the ends of open curves.
    if (complete && maxIter > 0) {
        const cell = Math.max(B.b - B.a, B.d - B.c) / 64;
        for (const line of lines) {
            const samples = [];
            for (const point of line.points) {
                const p = projectToConstraint(g, c, point) ?? point;
                const z = f(p[0], p[1]);
                if (B.inside(p) && Number.isFinite(z)) samples.push({ p, z });
            }
            const heights = samples.map((q) => q.z);
            const eps = 1e-9 * (Math.max(...heights) - Math.min(...heights));
            const turns = samples.filter((q, i) => !i || Math.abs(q.z - samples[i - 1].z) > eps);
            if (line.closed && turns.length > 1 && Math.abs(turns[0].z - turns.at(-1).z) <= eps) turns.pop();
            const n = turns.length;
            for (let i = line.closed ? 0 : 1; i < (line.closed ? n : n - 1); i++) {
                const { p, z } = turns[i];
                if ((z - turns[(i + n - 1) % n].z) * (z - turns[(i + 1) % n].z) <= 0) continue;
                if (!found.some((q) => Math.hypot(q.x - p[0], q.y - p[1]) <= 3 * cell)) complete = false;
            }
        }
    }
    const snap = snapper(B);
    const points = found
        .sort(byPosition(1e-6 * B.diag))
        .slice(0, MAX_POINTS)
        .map((q) => ({ ...q, x: snap(q.x), y: snap(q.y) }));
    return { points, complete };
}
