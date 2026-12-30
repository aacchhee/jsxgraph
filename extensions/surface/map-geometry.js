// Pure contour-map and profile geometry (EM §4.7). Owner WP5.
// No DOM, no JSXGraph: every function maps numbers to numbers and is tested in
// Node (test/map-geometry.test.js). map.js draws what these functions return.
import { levelsFor, niceStep } from './gl3d/contour.js';

/** The step between contour levels on [lo, hi] (EM §4.7, 12 parts). */
export function contourStep(lo, hi) {
    return niceStep(lo, hi, 12);
}

/** Contour levels for the map: one EM §4.7 rule, shared with gl3d (A5.4). */
export function contourLevels(lo, hi) {
    if (!(hi > lo)) return [];
    return levelsFor(lo, hi, 12);
}

/** Fraction digits of a contour label: max(2, 1 − ⌊log10 step⌋). */
export function labelDigits(step) {
    return Math.max(2, 1 - Math.floor(Math.log10(step)));
}

/** Splits a null-separated path into runs of points. */
export function runsOf(path) {
    const runs = [];
    let run = [];
    for (const p of path) {
        if (p) run.push(p);
        else if (run.length) {
            runs.push(run);
            run = [];
        }
    }
    if (run.length) runs.push(run);
    return runs;
}

/**
 * Places at most one label per level (EM invariant 21).
 * lines: [{level, path: Array<[x,y,…]|null>} | {level, runs: [[[x,y,…]…]…]}]
 * insetBox: [[x0,x1],[y0,y1]], the open box a label must lie in (the domain inset by 8 %).
 * minDist: normalised distance a label keeps from every earlier label.
 * scale: [w, h] used to normalise distances (the domain size); defaults to insetBox / 0.84.
 * Runs are tried longest first and each run from its middle outwards, so a
 * label sits on the longest piece of its level curve.
 * avoid: {points: [[x,y]…], curves: [polyline with null gaps…], radius = .045};
 * a label keeps `radius` (normalised) from every avoided point and curve (P, the
 * handle, the road and rim). A level with no free spot there is tried again without it.
 * Returns [{level, point:[x,y]}] in the order of `lines`.
 */
export function placeLabels(lines, insetBox, minDist = 0.16, scale = null, avoid = null) {
    const [[x0, x1], [y0, y1]] = insetBox;
    const [w, h] = scale ?? [(x1 - x0) / 0.84, (y1 - y0) / 0.84];
    const inside = (q) => q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1;
    const placed = [],
        out = [];
    const far = (q) =>
        placed.every((r) => Math.hypot((r[0] - q[0]) / w, (r[1] - q[1]) / h) > minDist);
    const radius = avoid?.radius ?? 0.045;
    const dist = (q, a, b) => {
        // Normalised distance from q to the segment ab.
        const ax = (a[0] - q[0]) / w,
            ay = (a[1] - q[1]) / h,
            dx = (b[0] - a[0]) / w,
            dy = (b[1] - a[1]) / h,
            l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        return Math.hypot(ax + t * dx, ay + t * dy);
    };
    const clear = (q) =>
        !avoid ||
        ((avoid.points ?? []).every((a) => !a || dist(q, a, a) > radius) &&
            (avoid.curves ?? []).every((c) =>
                (c ?? []).every((a, i, arr) => {
                    if (!a) return true;
                    const b = arr[i + 1];
                    return dist(q, a, b ?? a) > radius;
                })
            ));
    for (const line of lines) {
        const runs = (line.runs ?? runsOf(line.path ?? [])).slice();
        const length = (run) =>
            run.reduce(
                (s, q, i) =>
                    i ? s + Math.hypot((q[0] - run[i - 1][0]) / w, (q[1] - run[i - 1][1]) / h) : 0,
                0
            );
        const sorted = runs.map((run) => [length(run), run]).sort((a, b) => b[0] - a[0]);
        let found = null;
        for (const strict of avoid ? [true, false] : [false]) {
            for (const [, run] of sorted) {
                const mid = (run.length - 1) / 2;
                const order = run
                    .map((_, i) => i)
                    .sort((i, j) => Math.abs(i - mid) - Math.abs(j - mid) || i - j);
                for (const i of order)
                    if (inside(run[i]) && far(run[i]) && (!strict || clear(run[i]))) {
                        found = run[i];
                        break;
                    }
                if (found) break;
            }
            if (found) break;
        }
        if (found) {
            placed.push(found);
            out.push({ level: line.level, point: [found[0], found[1]] });
        }
    }
    return out;
}

// Preserve equal scales where possible. When one span is very long,
// measure glyph lengths in the displayed metric but keep data directions.
export function mapScale(w, h) {
    const x = Math.min(1, (3 * h) / w), y = Math.min(1, (3 * w) / h);
    return {
        ratio: (w * x) / (h * y),
        stretched: x !== 1 || y !== 1,
        distance: (dx, dy) => Math.hypot(x * dx, y * dy)
    };
}

function frame(domain) {
    const [[a, b], [c, d]] = domain,
        w = b - a,
        h = d - c;
    return {
        a,
        b,
        c,
        d,
        w,
        h,
        length: Math.min(w, h),
        // Beyond the domain by more than 3 % of its size.
        outside: ([x, y]) =>
            x < a - w * 0.03 || x > b + w * 0.03 || y < c - h * 0.03 || y > d + h * 0.03
    };
}
const offset = (p, v, k) => [p[0] + k * v[0], p[1] + k * v[1]];

/**
 * The direction handle (EM §4.7): radius .22·length, side −1 (handle on −u) when
 * P + radius·u leaves the domain, then shrunk ×.85 while outside and > .075·length.
 * Without p or u there is no handle and the previous side is kept.
 */
export function handlePlacement(p, u, domain, prevSide = 1) {
    const { length, outside, w, h } = frame(domain);
    let radius = 0.22 * length;
    if (!p || !u) return { side: prevSide, radius, handle: null };
    const { distance } = mapScale(w, h);
    const unit = length / distance(...u);
    radius = 0.22 * unit;
    const side = outside(offset(p, u, radius)) ? -1 : 1;
    while (outside(offset(p, u, side * radius)) && radius > 0.075 * unit) radius *= 0.85;
    return { side, radius, handle: offset(p, u, side * radius) };
}

/**
 * The gradient glyph (EM §4.7): unit direction v = g/|g|, normal [v1, −v0], r = .045·length,
 * the dashed level-tangent segment P ± 3r·normal, the right-angle mark, the arrow length k
 * and the ∇f label position, moved off the handle along the normal when within .1·length.
 * Returns null when |g| ≤ 1e-12 or there is no point.
 */
export function gradientGlyph(p, g, handle, domain) {
    if (!p || !g) return null;
    const norm = Math.hypot(g[0], g[1]);
    if (!(norm > 1e-12)) return null;
    const { w, h, length, outside } = frame(domain);
    const { distance, stretched } = mapScale(w, h);
    const v = [g[0] / norm, g[1] / norm],
        normal = [v[1], -v[0]];
    const unit = length / distance(...v);
    const r = unit * 0.045,
        shiftUnit = length / distance(...normal),
        corner = offset(p, v, r);
    const k = handle && !outside(offset(p, v, 0.345 * unit)) ? 0.3 * unit : 0.19 * unit;
    const labelPos = offset(p, v, k + r);
    if (handle && distance(labelPos[0] - handle[0], labelPos[1] - handle[1]) < 0.1 * length) {
        const shift =
            (labelPos[0] - handle[0]) * normal[0] + (labelPos[1] - handle[1]) * normal[1] < 0
                ? -1
                : 1;
        labelPos[0] += shift * normal[0] * 0.11 * shiftUnit;
        labelPos[1] += shift * normal[1] * 0.11 * shiftUnit;
    }
    return {
        v,
        normal,
        r,
        segment: [offset(p, normal, -0.135 * shiftUnit), offset(p, normal, 0.135 * shiftUnit)],
        corner: stretched ? null : [corner, offset(corner, normal, r), offset(p, normal, r)],
        k,
        tip: offset(p, v, k),
        labelPos
    };
}

/**
 * The profile board maps [a, b] × [lo, hi] onto [−1, 1]²:
 * t(x) = 2(x − a)/(b − a) − 1, v(z) = 2(z − lo)/(hi − lo) − 1.
 */
export function profileTransform(range, lo, hi) {
    const [a, b] = range;
    return {
        t: (x) => ((x - a) * 2) / (b - a) - 1,
        v: (z) => ((z - lo) * 2) / (hi - lo) - 1
    };
}

/**
 * The profile tangent z + x·slope, clipped to [a, b] and to the labelled height range
 * (EM invariant 12). Returns two world points [[x, z], [x, z]], or null without a slope.
 */
export function profileTangentEnds(range, lo, hi, z, slope) {
    if (slope == null || !Number.isFinite(slope) || !Number.isFinite(z)) return null;
    const [a, b] = range;
    const limits = slope === 0 ? [a, b] : [(lo - z) / slope, (hi - z) / slope];
    const ends = [Math.max(a, Math.min(...limits)), Math.min(b, Math.max(...limits))];
    return ends.map((x) => [x, z + x * slope]);
}
