// Pure 3D geometry for SurfaceScene objects (FEATURES §5.9). Owner SCENE_OBJECTS.
//
// Vectors are plain [x, y, z] arrays; boxes are [[x0, x1], [y0, y1], [z0, z1]]. Nothing here
// touches the DOM or JXG.

/** a × b */
export function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** a · b */
export function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** |a| */
export function norm3(a) {
    return Math.hypot(a[0], a[1], a[2]);
}

/** a / |a|, or null when |a| < 1e-300 (or not finite). */
export function normalize3(a) {
    const n = norm3(a);
    if (!(n >= 1e-300) || !Number.isFinite(n)) return null;
    return [a[0] / n, a[1] / n, a[2] / n];
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

/**
 * An orthonormal basis [e1, e2] of the plane with normal n, deterministic:
 * e1 = normalize(n × the coordinate axis least parallel to n), e2 = n̂ × e1, so (e1, e2, n̂) is
 * right-handed. null for a zero normal.
 */
export function planeBasis(n) {
    const m = normalize3(n);
    if (!m) return null;
    const a = m.map(Math.abs);
    let k = 0;
    if (a[1] < a[k]) k = 1;
    if (a[2] < a[k]) k = 2;
    const axis = [0, 0, 0];
    axis[k] = 1;
    const e1 = normalize3(cross(m, axis));
    return [e1, cross(m, e1)];
}

/**
 * The parameter interval [t0, t1] of the line p + t·d inside the box (slab method), or null
 * when the line misses the box, only touches it, or d = 0.
 */
export function clipLineToBox(p, d, box) {
    if (!normalize3(d)) return null;
    let t0 = -Infinity,
        t1 = Infinity;
    for (let k = 0; k < 3; k++) {
        const [lo, hi] = box[k];
        if (d[k] === 0) {
            if (p[k] < lo || p[k] > hi) return null;
            continue;
        }
        let a = (lo - p[k]) / d[k],
            b = (hi - p[k]) / d[k];
        if (a > b) [a, b] = [b, a];
        if (a > t0) t0 = a;
        if (b < t1) t1 = b;
    }
    return t0 < t1 ? [t0, t1] : null;
}

const diagonal = (box) => Math.hypot(box[0][1] - box[0][0], box[1][1] - box[1][0], box[2][1] - box[2][0]);

// Unique points (within eps), sorted counter-clockwise around n̂ seen from the tip of n̂.
function orderAround(points, n, eps) {
    const unique = [];
    for (const p of points) if (!unique.some((q) => norm3(sub(p, q)) <= eps)) unique.push(p);
    if (unique.length < 3) return null;
    const c = scale(unique.reduce(add, [0, 0, 0]), 1 / unique.length),
        [e1, e2] = planeBasis(n);
    const angle = (p) => {
        const r = sub(p, c);
        return Math.atan2(dot3(r, e2), dot3(r, e1));
    };
    return unique.map((p) => [angle(p), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

/**
 * The convex polygon where the plane through p with normal n cuts the box: ≤ 6 vertices,
 * counter-clockwise around n̂, duplicates within 1e-12·diag removed. null when the plane misses
 * the box (or only touches an edge or a corner) or n = 0.
 */
export function clipPlaneToBox(p, n, box) {
    const m = normalize3(n);
    if (!m) return null;
    const eps = 1e-12 * diagonal(box),
        corner = (i) => [box[0][i & 1], box[1][(i >> 1) & 1], box[2][(i >> 2) & 1]],
        s = (q) => dot3(m, sub(q, p)),
        points = [];
    // The 12 edges join corners that differ in one bit.
    for (let i = 0; i < 8; i++)
        for (const bit of [1, 2, 4]) {
            const j = i | bit;
            if (j === i) continue;
            const a = corner(i),
                b = corner(j),
                sa = s(a),
                sb = s(b);
            if (Math.abs(sa) <= eps) points.push(a);
            if (Math.abs(sb) <= eps) points.push(b);
            if ((sa < -eps && sb > eps) || (sa > eps && sb < -eps)) points.push(add(a, scale(sub(b, a), sa / (sa - sb))));
        }
    return orderAround(points, m, eps);
}

/**
 * Sutherland–Hodgman clip of a planar convex polygon to the box; the result keeps the
 * orientation. null when fewer than 3 vertices remain.
 */
export function clipPolygonToBox(polygon, box) {
    let poly = polygon.slice();
    for (let k = 0; k < 3; k++)
        for (const [bound, sign] of [
            [box[k][0], 1],
            [box[k][1], -1]
        ]) {
            const out = [],
                d = (q) => sign * (q[k] - bound);
            for (let i = 0; i < poly.length; i++) {
                const a = poly[i],
                    b = poly[(i + 1) % poly.length],
                    da = d(a),
                    db = d(b);
                if (da >= 0) out.push(a);
                if (da >= 0 !== db >= 0) out.push(add(a, scale(sub(b, a), da / (da - db))));
            }
            poly = out;
            if (poly.length < 3) return null;
        }
    const eps = 1e-12 * diagonal(box),
        unique = [];
    for (const q of poly) if (!unique.length || norm3(sub(q, unique.at(-1))) > eps) unique.push(q);
    while (unique.length > 1 && norm3(sub(unique[0], unique.at(-1))) <= eps) unique.pop();
    return unique.length >= 3 ? unique : null;
}

/**
 * The square of half-side `half` centred at p in the plane basis of n, clipped to the box (a
 * plane with `size: half`), counter-clockwise around n̂; null when nothing is left.
 */
export function planeSquare(p, n, half, box) {
    const basis = planeBasis(n);
    if (!basis) return null;
    const [e1, e2] = basis,
        at = (a, b) => add(p, add(scale(e1, a * half), scale(e2, b * half)));
    return clipPolygonToBox([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], box);
}

/**
 * A fan parametrisation of a convex polygon: u ∈ [0, 1] runs from the centroid (vertex mean)
 * to the boundary, v ∈ [0, n] runs along the edges (edge k for v ∈ [k, k + 1]); periodic in v.
 */
export function fanMap(polygon) {
    const n = polygon.length,
        c = scale(polygon.reduce(add, [0, 0, 0]), 1 / n);
    return (u, v) => {
        let k = Math.floor(v);
        if (k >= n) k = n - 1;
        if (k < 0) k = 0;
        const s = v - k,
            a = polygon[k],
            b = polygon[(k + 1) % n],
            q = add(a, scale(sub(b, a), s));
        return add(c, scale(sub(q, c), u));
    };
}

/** The area of a planar polygon (any orientation). */
export function polygonArea(polygon) {
    let s = [0, 0, 0];
    for (let i = 0; i < polygon.length; i++) s = add(s, cross(polygon[i], polygon[(i + 1) % polygon.length]));
    return norm3(s) / 2;
}

/** Cylindrical coordinates → [x, y, z]. */
export function cylindrical(r, theta, z) {
    return [r * Math.cos(theta), r * Math.sin(theta), z];
}

/** Spherical coordinates (φ from +z) → [x, y, z]. */
export function spherical(rho, theta, phi) {
    const s = Math.sin(phi);
    return [rho * s * Math.cos(theta), rho * s * Math.sin(theta), rho * Math.cos(phi)];
}
