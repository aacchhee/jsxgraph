/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Visible and hidden runs along projected paths, dashes and section arrowheads.
// Pure: no window, document, JXG or WebGL.
//
// Sample = { p: [x, y, z], uv?: [u, v] (normalised), t?: number } | null   (null = break)
// Screen coordinates are CSS px (y down). A straight 3D segment projects to a straight screen
// segment in both projections, so a run only needs the projected path vertices plus the
// transition points.

const defaultLerp = (a, b, t) => {
    const s = { p: [0, 1, 2].map((k) => a.p[k] + t * (b.p[k] - a.p[k])) };
    if (a.uv && b.uv) s.uv = [a.uv[0] + t * (b.uv[0] - a.uv[0]), a.uv[1] + t * (b.uv[1] - a.uv[1])];
    if (typeof a.t === 'number' && typeof b.t === 'number') s.t = a.t + t * (b.t - a.t);
    return s;
};

/** Clip a path to a closed z slab, keeping null breaks and interpolating UV or t at each crossing. */
export function clipSamples(samples, [lo, hi]) {
    if (lo > hi) return [];
    const out = [],
        ascending = lo === hi ? [lo] : [lo, hi],
        descending = ascending.slice().reverse();
    let prev = null;
    for (const s of samples) {
        if (prev && s) {
            // Insert only interior crossings, in traversal order. A vertex on a face belongs
            // to the path already, and an outside vertex separates the two adjacent pieces.
            const a = prev.p[2], b = s.p[2];
            for (const z of a < b ? ascending : descending) {
                if (z <= Math.min(a, b) || z >= Math.max(a, b)) continue;
                const hit = defaultLerp(prev, s, (z - a) / (b - a));
                hit.p[2] = z;
                out.push(hit);
            }
        }
        out.push(s && s.p[2] >= lo && s.p[2] <= hi ? s : null);
        prev = s;
    }
    return out;
}

/** Undo perspective division for a screen fraction t along a segment with endpoint clip w values. */
export function worldFraction(t, wa, wb) {
    return wa === wb ? t : (t * wa) / ((1 - t) * wb + t * wa);
}

/**
 * Splits a sampled 3D path into visible and hidden screen runs.
 * For central projection provide clipW(p), the clip-space w before perspective division.
 * Each segment is sub-sampled every `step` CSS px (at most `maxSteps` sub-samples, default
 * 4·(W+H)) and the midpoint of every sub-step is classified with `hidden(sample)`. For a
 * motion preview, `uniform` applies this spacing and cap per unbroken path, so dense vertices
 * do not force a probe per edge. Samples still interpolate on the original segments. Where the
 * class flips, the transition is bisected `refine` times along the arc length (2 → within
 * 1/8 of a step), so it lies within ¼ px. `start` is the arc length (px) from the beginning
 * of the unbroken piece to the start of the run; a null sample (or a sample that cannot be
 * projected) breaks the path and resets it to 0.
 * @returns {{runs: {hidden: boolean, points: number[][], start: number}[], anyHidden: boolean,
 *            lengths: {visible: number, hidden: number}}}
 */
export function splitRuns(
    samples,
    { project, clipW, hidden, step = 1, refine = 2, uniform = false, maxSteps, W, H, lerp = defaultLerp } = {}
) {
    const cap = maxSteps ?? (Number.isFinite(W + H) && W + H > 0 ? 4 * (W + H) : 10000),
        runs = [],
        lengths = { visible: 0, hidden: 0 };
    let piece = [];
    const flush = () => {
        if (piece.length > 1) splitPiece(piece);
        piece = [];
    };
    for (const s of samples) {
        const scr = s && s.p ? project(s.p) : null;
        if (!scr || !Number.isFinite(scr[0]) || !Number.isFinite(scr[1])) {
            flush();
            continue;
        }
        piece.push({ s, scr: [scr[0], scr[1]], w: clipW ? clipW(s.p) : 1 });
    }
    flush();
    return { runs, anyHidden: lengths.hidden > 0, lengths };

    function splitPiece(pts) {
        const n = pts.length,
            S = new Float64Array(n); // arc length at each vertex
        for (let k = 1; k < n; k++)
            S[k] = S[k - 1] + Math.hypot(pts[k].scr[0] - pts[k - 1].scr[0], pts[k].scr[1] - pts[k - 1].scr[1]);
        const total = S[n - 1];
        if (!(total > 0)) return;
        // Screen fraction t is linear in pixel distance. Interpolate the world points and
        // their attributes with the corresponding 3D fraction (perspective division undone).
        const sampleAt = (k, t) => {
            const a = pts[k], b = pts[k + 1];
            return lerp(a.s, b.s, worldFraction(t, a.w, b.w));
        };
        // The sample at arc length s (segment index found from the left).
        const at = (s, from = 0) => {
            let k = from;
            while (k < n - 2 && S[k + 1] < s) k++;
            while (k > 0 && S[k] > s) k--;
            const L = S[k + 1] - S[k],
                t = L > 0 ? Math.min(1, Math.max(0, (s - S[k]) / L)) : 0;
            return { k, sample: sampleAt(k, t) };
        };
        const cls = (sample) => !!hidden(sample);
        const transitions = []; // {s, hidden after}
        let current = null,
            prevS = 0;
        const probe = (s, k, sample) => {
            const c = cls(sample);
            if (current === null) current = c;
            else if (c !== current) {
                let lo = prevS,
                    hi = s;
                for (let r = 0; r < refine; r++) {
                    const mid = (lo + hi) / 2;
                    if (cls(at(mid, k).sample) === current) lo = mid;
                    else hi = mid;
                }
                transitions.push({ s: (lo + hi) / 2, hidden: c });
                current = c;
            }
            prevS = s;
        };
        const count = (len) => Math.max(1, Math.min(Math.ceil(len / step), cap));
        if (uniform) {
            const steps = count(total);
            let k = 0;
            for (let i = 0; i < steps; i++) {
                const s = ((i + 0.5) / steps) * total, hit = at(s, k);
                k = hit.k;
                probe(s, k, hit.sample);
            }
        } else {
            for (let k = 0; k + 1 < n; k++) {
                const L = S[k + 1] - S[k];
                if (!(L > 0)) continue;
                const steps = count(L);
                for (let i = 0; i < steps; i++) {
                    const t = (i + 0.5) / steps;
                    probe(S[k] + t * L, k, sampleAt(k, t));
                }
            }
        }
        // Build the runs: vertices and transitions merged by arc length.
        const first = transitions.length ? !transitions[0].hidden : current;
        let run = { hidden: first, points: [pts[0].scr.slice()], start: 0 },
            v = 1;
        const close = (endS) => {
            const len = endS - run.start;
            if (run.points.length > 1 && len >= 0) {
                runs.push(run);
                lengths[run.hidden ? 'hidden' : 'visible'] += len;
            }
        };
        for (const tr of transitions) {
            while (v < n && S[v] <= tr.s) run.points.push(pts[v++].scr.slice());
            const { k, sample } = at(tr.s),
                scr = project(sample.p),
                point = scr && Number.isFinite(scr[0] + scr[1]) ? [scr[0], scr[1]] : pointAt(pts, S, tr.s, k);
            // Keep the phase tied to the drawn point even for a custom projector without clipW.
            const start = S[k] + Math.hypot(point[0] - pts[k].scr[0], point[1] - pts[k].scr[1]);
            run.points.push(point);
            close(start);
            run = { hidden: tr.hidden, points: [point.slice()], start };
        }
        while (v < n) run.points.push(pts[v++].scr.slice());
        close(total);
    }
}

function pointAt(pts, S, s, k) {
    const L = S[k + 1] - S[k],
        t = L > 0 ? (s - S[k]) / L : 0,
        a = pts[k].scr,
        b = pts[k + 1].scr;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/**
 * Cuts runs into solid dash pieces of the pattern [on, off] (px). The pattern position at a
 * point is (arc length from the start of its unbroken piece + phase) mod (on + off), so the
 * phase continues across visible/hidden transitions and restarts at breaks.
 * A pattern that is not two positive finite numbers returns copies of the runs unchanged.
 * @returns {{hidden: boolean, points: number[][], start: number}[]}
 */
export function dashify(runs, pattern, phase = 0) {
    const on = pattern && Number(pattern[0]),
        off = pattern && Number(pattern[1]),
        period = on + off;
    if (!(on > 0) || !(off > 0) || !Number.isFinite(period))
        return runs.map((r) => ({ hidden: r.hidden, points: r.points.map((p) => p.slice()), start: r.start }));
    const out = [];
    for (const run of runs) {
        // The pattern position is taken by a modulo once per run; from there the boundaries are
        // walked by interval index (i even = on), never re-derived by a modulo per step, which
        // can land a hair below a boundary of a non-dyadic period (0.2, 1.2, ...) and stall.
        // Interval i ends at endOf(i) px from the start of the run.
        const p0 = (((run.start + phase) % period) + period) % period || 0,
            endOf = (i) => (i % 2 ? ((i + 1) / 2) * period : (i / 2) * period + on) - p0;
        let c = 0, // px from the start of the run to the current segment
            i = 0,
            piece = null;
        for (let k = 0; k + 1 < run.points.length; k++) {
            const a = run.points[k],
                b = run.points[k + 1],
                L = Math.hypot(b[0] - a[0], b[1] - a[1]),
                at = (d) => [a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L];
            if (!(L > 0) || !Number.isFinite(L)) continue;
            let d = 0;
            while (d < L) {
                // Every pass either reaches the end of the segment or moves on to the next interval.
                const end = endOf(i) - c;
                if (end > d) {
                    const next = Math.min(L, end);
                    if (i % 2 === 0) {
                        if (!piece) piece = { hidden: run.hidden, points: [at(d)], start: run.start + c + d };
                        piece.points.push(at(next));
                    }
                    d = next;
                }
                if (end <= L) {
                    if (piece) out.push(piece);
                    piece = null;
                    i++;
                }
            }
            c += L;
        }
        if (piece) out.push(piece);
    }
    return out;
}

/**
 * The screen points of the visible or hidden runs as NaN-separated coordinate arrays (the
 * format of a JSXGraph curve's dataX/dataY after the caller converts px to user units).
 * @param {'visible'|'hidden'} which
 * @returns {{X: number[], Y: number[]}}
 */
export function toNaN(runs, which) {
    const want = which === 'hidden',
        X = [],
        Y = [];
    for (const run of runs) {
        if (run.hidden !== want) continue;
        if (X.length) {
            X.push(NaN);
            Y.push(NaN);
        }
        for (const p of run.points) {
            X.push(p[0]);
            Y.push(p[1]);
        }
    }
    return { X, Y };
}

/**
 * The direction arrowhead of a section. The origin is the non-null
 * sample with the smallest |t| (nearest to P). Walking from it to increasing index on the
 * connected piece (then, if that gives nothing, to decreasing index), the candidate head is
 * any sample at least `minPx` from `marker` after a non-degenerate step; a visible candidate
 * replaces the head, a hidden one only replaces a hidden head; the walk stops once the
 * distance reaches `maxPx` (default clamp(0.08·W, 30, 44), 44 without W). The tip points
 * toward increasing t.
 * @param {Array<number[]|null>} points screen positions of the section samples
 * @param {number[]} tValues t of each sample
 * @param {number[]} marker screen position of P
 * @param {(i: number) => boolean} hiddenAt
 * @returns {{tip: number[], angle: number, faint: boolean}|null} angle in screen space (y down)
 */
export function arrowHead(points, tValues, marker, hiddenAt, { minPx = 15, maxPx, W } = {}) {
    const target = maxPx ?? (Number.isFinite(W) ? Math.max(30, Math.min(44, 0.08 * W)) : 44),
        ok = (i) => i >= 0 && i < points.length && points[i] && Number.isFinite(points[i][0] + points[i][1]),
        tOf = (i) => (tValues ? tValues[i] : i);
    let origin = -1;
    for (let i = 0; i < points.length; i++)
        if (ok(i) && Number.isFinite(tOf(i)) && (origin < 0 || Math.abs(tOf(i)) < Math.abs(tOf(origin)))) origin = i;
    if (origin < 0) return null;
    for (const side of [1, -1]) {
        let a = points[origin],
            prev = origin,
            head = null;
        for (let i = origin + side; ok(i); i += side) {
            const b = points[i],
                dx = b[0] - a[0],
                dy = b[1] - a[1],
                distance = Math.hypot(b[0] - marker[0], b[1] - marker[1]);
            if (distance >= minPx && Math.hypot(dx, dy) > 1e-6) {
                const faint = !!hiddenAt(i),
                    dt = tOf(i) - tOf(prev),
                    sign = Number.isFinite(dt) && dt !== 0 ? Math.sign(dt) : side;
                if (!head || !faint || head.faint) head = { tip: [b[0], b[1]], angle: Math.atan2(sign * dy, sign * dx), faint };
                if (distance >= target) break;
            }
            a = b;
            prev = i;
        }
        if (head) return head;
    }
    return null;
}
