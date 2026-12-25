/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// gl3d/runs.js: visible/hidden runs, dashes and the section arrowhead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipSamples, splitRuns, dashify, toNaN, arrowHead } from '../gl3d/runs.js';

const flat = (p) => [p[0], p[1]]; // "projection": world x, y are screen px
const S = (x, y = 0, extra = {}) => ({ p: [x, y, 0], ...extra });
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// a pseudo-random but fixed sequence
function rng(seed) {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test('transitions lie within ¼ px of the true boundary after refine = 2', () => {
    const r = rng(7);
    for (let n = 0; n < 200; n++) {
        const a = 5 + 40 * r(),
            b = a + 1 + 50 * r(),
            len = b + 5 + 30 * r();
        // a path of several segments, including segments shorter than a pixel
        const xs = [0];
        while (xs[xs.length - 1] < len) xs.push(Math.min(len, xs[xs.length - 1] + (r() < 0.3 ? 0.3 * r() : 9 * r())));
        const samples = xs.map((x) => S(x, 0.5 * x));
        const scale = Math.hypot(1, 0.5);
        const res = splitRuns(samples, { project: flat, hidden: (s) => s.p[0] >= a && s.p[0] < b, W: 400, H: 300 });
        assert.equal(res.runs.length, 3, `case ${n}`);
        const [v1, h, v2] = res.runs;
        assert.deepEqual([v1.hidden, h.hidden, v2.hidden], [false, true, false]);
        const end1 = v1.points[v1.points.length - 1],
            end2 = h.points[h.points.length - 1];
        assert.ok(near(end1[0] * scale, a * scale, 0.25), `case ${n}: ${end1[0]} vs ${a}`);
        assert.ok(near(end2[0] * scale, b * scale, 0.25), `case ${n}: ${end2[0]} vs ${b}`);
        assert.deepEqual(h.points[0], end1); // runs are contiguous
        assert.deepEqual(v2.points[0], end2);
        assert.equal(v1.start, 0);
        assert.ok(near(h.start, a * scale, 0.25) && near(v2.start, b * scale, 0.25));
        assert.ok(near(res.lengths.hidden, (b - a) * scale, 0.5));
        assert.ok(near(res.lengths.visible + res.lengths.hidden, xs[xs.length - 1] * scale, 1e-9));
        assert.equal(res.anyHidden, true);
        // every original vertex is in exactly one run (transitions are added)
        const count = res.runs.reduce((s, run) => s + run.points.length, 0);
        assert.equal(count, xs.length + 2 * 2);
    }
    // Without refinement the error is up to half a step.
    let worst = 0;
    for (let k = 0; k < 50; k++) {
        const a = 10.03 + k * 0.019;
        const res = splitRuns([S(0), S(40)], { project: flat, hidden: (s) => s.p[0] >= a, refine: 0 });
        worst = Math.max(worst, Math.abs(res.runs[0].points[1][0] - a));
    }
    assert.ok(worst > 0.25 && worst <= 0.5);
});

test('hidden(sample) sees interpolated p, uv and t; custom lerp and step', () => {
    const seen = [];
    splitRuns([S(0, 0, { uv: [0, 0], t: -1 }), S(10, 0, { uv: [1, 0.5], t: 1 })], {
        project: flat,
        hidden: (s) => {
            seen.push(s);
            return false;
        }
    });
    assert.equal(seen.length, 10);
    for (const s of seen) {
        assert.ok(near(s.uv[0], s.p[0] / 10, 1e-12));
        assert.ok(near(s.uv[1], s.p[0] / 20, 1e-12));
        assert.ok(near(s.t, s.p[0] / 5 - 1, 1e-12));
    }
    let calls = 0;
    splitRuns([S(0), S(10)], { project: flat, hidden: () => (calls++, false), step: 2.5 });
    assert.equal(calls, 4);
    const lerped = [];
    splitRuns([S(0), S(4)], {
        project: flat,
        hidden: (s) => (lerped.push(s.tag), false),
        lerp: (a, b, t) => ({ p: [a.p[0] + t * (b.p[0] - a.p[0]), 0, 0], tag: 'mine' })
    });
    assert.deepEqual(lerped, ['mine', 'mine', 'mine', 'mine']);
});

test('sub-samples are capped at 4·(W+H) per segment (or maxSteps)', () => {
    let calls = 0;
    const counting = () => (calls++, false);
    splitRuns([S(0), S(1e6)], { project: flat, hidden: counting, W: 100, H: 50 });
    assert.equal(calls, 600);
    calls = 0;
    splitRuns([S(0), S(1e6), S(2e6)], { project: flat, hidden: counting, W: 100, H: 50 });
    assert.equal(calls, 1200);
    calls = 0;
    splitRuns([S(0), S(1e6)], { project: flat, hidden: counting, maxSteps: 77 });
    assert.equal(calls, 77);
    calls = 0;
    splitRuns([S(0), S(7.2)], { project: flat, hidden: counting, W: 100, H: 50 });
    assert.equal(calls, 8); // ⌈7.2 px⌉
});

test('slab crossings interpolate position and parameters in path order', () => {
    const path = [
        { p: [0, 1, -2], uv: [0, 1] },
        { p: [8, 5, 2], uv: [1, 0] },
        null,
        { p: [8, 5, 2], t: 10 },
        { p: [0, 1, -2], t: 2 }
    ];
    assert.deepEqual(clipSamples(path, [-1, 1]).filter(Boolean), [
        { p: [2, 2, -1], uv: [0.25, 0.75] },
        { p: [6, 4, 1], uv: [0.75, 0.25] },
        { p: [6, 4, 1], t: 8 },
        { p: [2, 2, -1], t: 4 }
    ]);
    const clipped = clipSamples(path, [-0.1, 0.1]);
    assert.deepEqual(clipped.filter(Boolean).map((s) => s.p[2]), [-0.1, 0.1, 0.1, -0.1]);
});

test('slab clipping preserves breaks and separates excursions outside the slab', () => {
    const path = [
        S(0), { p: [2, 0, 2] }, S(4), null,
        { p: [6, 0, -1] }, { p: [8, 0, -1] }, { p: [9, 0, -2] }
    ];
    const clipped = clipSamples(path, [-1, 1]);
    const res = splitRuns(clipped, { project: flat, hidden: () => false });
    assert.deepEqual(res.runs.map((r) => r.points), [
        [[0, 0], [1, 0]],
        [[3, 0], [4, 0]],
        [[6, 0], [8, 0]]
    ]);
});

test('null breaks the path and resets the arc length', () => {
    const res = splitRuns([S(0), S(10), null, S(20), S(30), S(50), null, S(60)], {
        project: flat,
        hidden: (s) => s.p[0] > 40
    });
    assert.equal(res.runs.length, 3); // [0,10] visible, [20,40] visible, [40,50] hidden; S(60) alone draws nothing
    assert.deepEqual(res.runs[0], { hidden: false, points: [[0, 0], [10, 0]], start: 0 });
    assert.equal(res.runs[1].start, 0);
    assert.equal(res.runs[1].hidden, false);
    assert.ok(near(res.runs[2].start, 20, 0.25));
    assert.deepEqual(res.runs[2].points[res.runs[2].points.length - 1], [50, 0]);
    // A sample that cannot be projected is a break too.
    const r2 = splitRuns([S(0), S(10), S(99), S(30), S(40)], {
        project: (p) => (p[0] === 99 ? [NaN, NaN] : flat(p)),
        hidden: () => false
    });
    assert.equal(r2.runs.length, 2);
    assert.equal(r2.runs[1].start, 0);
    assert.deepEqual(splitRuns([], { project: flat, hidden: () => true }), {
        runs: [],
        anyHidden: false,
        lengths: { visible: 0, hidden: 0 }
    });
});

test('dashify keeps the phase continuous across a hidden span', () => {
    const runs = splitRuns([S(0), S(100)], { project: flat, hidden: (s) => s.p[0] >= 23 && s.p[0] < 61 }).runs;
    const pattern = [6, 4];
    const dashes = dashify(runs, pattern);
    // Each piece covers exactly the "on" part of the global pattern: position (s mod 10) < 6.
    let total = 0;
    for (const d of dashes) {
        const a = d.points[0][0],
            b = d.points[d.points.length - 1][0];
        total += b - a;
        assert.ok(near(d.start, a, 1e-9));
        const mid = (a + b) / 2;
        assert.ok(mid % 10 < 6, `${a}–${b}`);
        assert.ok(b - a <= 6 + 1e-9);
        // a piece starts on a dash boundary unless it starts at a transition
        const atTransition = runs.some((r) => near(r.points[0][0], a, 1e-9) && r.start > 0);
        if (!atTransition) assert.ok(near(a % 10, 0, 1e-9) || near(a % 10, 10, 1e-9), String(a));
        // hidden flag preserved
        assert.equal(d.hidden, mid >= runs[1].points[0][0] && mid < runs[2].points[0][0]);
    }
    assert.ok(near(total, 60, 1e-6)); // 10 periods of 6 on
    // The transition at ≈ 23 falls inside the dash [20, 26]: it is split, not restarted.
    const around = dashes.filter((d) => d.points[0][0] < 26 && d.points[d.points.length - 1][0] > 20);
    assert.equal(around.length, 2);
    assert.ok(near(around[0].points[0][0], 20, 1e-9) && near(around[1].points[1][0], 26, 1e-9));
    // phase shifts the pattern
    const shifted = dashify(runs, pattern, 3);
    assert.ok(near(shifted[0].points[1][0], 3, 1e-9));
    // multi-segment runs: dashes run through the vertices
    const bent = splitRuns([S(0), S(3, 4), S(3, 10)], { project: flat, hidden: () => false }).runs;
    const bd = dashify(bent, [7, 1]);
    assert.deepEqual(bd[0].points, [[0, 0], [3, 4], [3, 6]]);
    assert.deepEqual(bd[1].points, [[3, 7], [3, 10]]);
    // no pattern: copies
    const same = dashify(runs, 0);
    assert.deepEqual(same, runs);
    assert.notEqual(same[0], runs[0]);
    assert.deepEqual(dashify(runs, [5, 0]), runs);
});

test('toNaN separates the runs of one kind with NaN', () => {
    const runs = splitRuns([S(0), S(10), S(20), null, S(30), S(40)], {
        project: flat,
        hidden: (s) => s.p[0] > 10 && s.p[0] < 35
    }).runs;
    const vis = toNaN(runs, 'visible'),
        hid = toNaN(runs, 'hidden');
    assert.equal(vis.X.filter(Number.isNaN).length, runs.filter((r) => !r.hidden).length - 1);
    assert.equal(hid.X.filter(Number.isNaN).length, runs.filter((r) => r.hidden).length - 1);
    assert.equal(vis.X.length, vis.Y.length);
    assert.ok(!Number.isNaN(vis.X[0]) && !Number.isNaN(vis.X[vis.X.length - 1]));
    assert.deepEqual(toNaN([], 'visible'), { X: [], Y: [] });
});

// Reference construction from the projected marker and path.
function referenceArrow(path, project, marker, behind, width) {
    let origin = -1;
    for (let i = 0; i < path.length; i++)
        if (path[i] && (origin < 0 || Math.abs(path[i][3]) < Math.abs(path[origin][3]))) origin = i;
    if (origin < 0) return null;
    const target = Math.max(30, Math.min(44, width * 0.08));
    for (const side of [1, -1]) {
        let a = project(path[origin]),
            head;
        for (let i = origin + side; path[i]; i += side) {
            const b = project(path[i]);
            const dx = b[0] - a[0],
                dy = b[1] - a[1];
            const distance = Math.hypot(b[0] - marker[0], b[1] - marker[1]);
            if (distance >= 15 && Math.hypot(dx, dy) > 1e-6) {
                const faint = behind(i);
                if (!head || !faint || head.faint) head = { at: b, angle: Math.atan2(side * dy, side * dx), faint };
                if (distance >= target) break;
            }
            a = b;
        }
        if (head) return head;
    }
    return null;
}

test('arrowHead: nearest-to-P origin, ≥ 15 px, tip toward +t', () => {
    // section along +x through P = (100, 50), t from −2 to 2 in 0.02 steps, 30 px per unit t
    const path = [],
        t = [];
    for (let i = 0; i <= 200; i++) {
        t.push(-2 + i * 0.02);
        path.push([100 + 30 * t[i], 50 - 10 * t[i]]);
    }
    const marker = [100, 50];
    const head = arrowHead(path, t, marker, () => false, { W: 500 });
    assert.ok(head && !head.faint);
    const d = Math.hypot(head.tip[0] - 100, head.tip[1] - 50);
    assert.ok(d >= 15 && d <= 40 + 1, String(d)); // target clamp(0.08·500, 30, 44) = 40
    assert.ok(head.tip[0] > 100); // +t side
    assert.ok(Math.abs(head.angle - Math.atan2(-10, 30)) < 1e-12); // pointing toward +t
    // Reversed storage order (t decreasing with the index): the tip still points toward +t.
    const rev = arrowHead(path.slice().reverse(), t.slice().reverse(), marker, () => false, { W: 500 });
    assert.ok(Math.abs(rev.angle - Math.atan2(-10, 30)) < 1e-12);
    // origin = smallest |t| even when P is not the first sample
    const skew = arrowHead(path, t.map((x) => x - 0.5), [115, 45], () => false, { W: 500 });
    assert.ok(skew.tip[0] > 115);
    // minPx / maxPx options
    const close = arrowHead(path, t, marker, () => false, { minPx: 3, maxPx: 3 });
    assert.ok(Math.hypot(close.tip[0] - 100, close.tip[1] - 50) < 4);
});

test('arrowHead: −t fallback at a boundary or gap', () => {
    const path = [],
        t = [];
    for (let i = 0; i <= 100; i++) {
        t.push(-2 + i * 0.02);
        path.push([100 + 30 * t[i], 50]);
    }
    // P at the end of the piece (t = 0 is the last sample before a gap)
    const cut = path.slice(0, 101).map((p, i) => (t[i] > 0.001 ? null : p));
    const head = arrowHead(cut, t, [100, 50], () => false, { W: 500 });
    assert.ok(head.tip[0] < 100); // drawn on the −t side ...
    assert.ok(Math.abs(head.angle) < 1e-12); // ... but pointing toward +t (to the right)
    // nothing far enough on either side: null
    const tiny = [[100, 50], [101, 50], [102, 50]];
    assert.equal(arrowHead(tiny, [0, 0.01, 0.02], [100, 50], () => false), null);
    assert.equal(arrowHead([null, null], [0, 1], [0, 0], () => false), null);
});

test('arrowHead: a hidden sample never replaces a visible head; faint when only hidden', () => {
    const path = [],
        t = [];
    for (let i = 0; i <= 100; i++) {
        t.push(i);
        path.push([i, 0]);
    }
    // visible up to 20 px, hidden beyond: the head stays at the last visible candidate
    const head = arrowHead(path, t, [0, 0], (i) => i > 20, { maxPx: 44 });
    assert.deepEqual(head.tip, [20, 0]);
    assert.equal(head.faint, false);
    // hidden first, visible later: the visible one replaces it
    const h2 = arrowHead(path, t, [0, 0], (i) => i < 30, { maxPx: 44 });
    assert.deepEqual(h2.tip, [44, 0]);
    assert.equal(h2.faint, false);
    // all hidden: the farthest within the target, faint
    const h3 = arrowHead(path, t, [0, 0], () => true, { maxPx: 44 });
    assert.deepEqual(h3.tip, [44, 0]);
    assert.equal(h3.faint, true);
});

test('arrowHead agrees with the projected construction on random sections', () => {
    const r = rng(11);
    for (let n = 0; n < 300; n++) {
        const count = 20 + Math.floor(r() * 180),
            path = [],
            t0 = -r() * 3,
            dt = 0.01 + r() * 0.05,
            ang = r() * 7,
            speed = 5 + r() * 60;
        for (let i = 0; i < count; i++) {
            const tt = t0 + i * dt;
            path.push(r() < 0.03 ? null : [200 + speed * tt * Math.cos(ang) + 3 * Math.sin(5 * tt), 150 + speed * tt * Math.sin(ang), 0, tt]);
        }
        const hidden = new Set();
        for (let i = 0; i < count; i++) if (r() < 0.3) hidden.add(i);
        const W = 200 + r() * 600;
        const marker = [200, 150];
        const ref = referenceArrow(path, (p) => [p[0], p[1]], marker, (i) => hidden.has(i), W);
        const got = arrowHead(
            path.map((p) => (p ? [p[0], p[1]] : null)),
            path.map((p) => (p ? p[3] : NaN)),
            marker,
            (i) => hidden.has(i),
            { W }
        );
        if (!ref) assert.equal(got, null);
        else {
            assert.deepEqual(got.tip, ref.at);
            assert.equal(got.angle, ref.angle);
            assert.equal(got.faint, ref.faint);
        }
    }
});

// The "on" intervals of [on, off] over [0, T] of a run whose pattern position at 0 is p0.
function onIntervals(T, on, off, p0) {
    const period = on + off,
        list = [];
    for (let j = 0; j * period - p0 < T; j++) {
        const a = Math.max(0, j * period - p0),
            b = Math.min(T, j * period - p0 + on);
        if (b > a) list.push([a, b]);
    }
    return list;
}

test('dashify: non-dyadic patterns dash every segment to its end (no early stop)', () => {
    // Rounding at a pattern boundary must not join dashes with a chord.
    const patterns = [[1, 0.2], [3, 1.2], [2, 0.6], [4, 1.4], [1.2, 0.8], [3, 0.6], [6, 1.2], [0.7, 0.1], [6, 4]];
    for (const [on, off] of patterns) {
        const dashes = dashify([{ hidden: false, points: [[0, 0], [100, 0]], start: 0 }], [on, off]);
        const got = dashes
            .map((d) => [d.points[0][0], d.points[d.points.length - 1][0]])
            .filter(([a, b]) => b - a > 1e-9);
        const want = onIntervals(100, on, off, 0).filter(([a, b]) => b - a > 1e-9);
        assert.equal(got.length, want.length, `[${on}, ${off}]: ${got.length} dashes, want ${want.length}`);
        got.forEach(([a, b], n) =>
            assert.ok(near(a, want[n][0], 1e-9) && near(b, want[n][1], 1e-9), `[${on}, ${off}] dash ${n}: ${a}–${b}`)
        );
        for (const d of dashes) for (const p of d.points) assert.equal(p[1], 0);
    }
});

test('dashify: non-dyadic patterns follow random polylines (no chords, full dashed length)', () => {
    const r = rng(23);
    const patterns = [[2, 0.6], [3, 1.2], [1.2, 0.8], [3, 0.6], [6, 1.2], [1, 0.2], [0.7, 0.3], [6, 4]];
    for (let n = 0; n < 400; n++) {
        const [on, off] = patterns[n % patterns.length],
            phase = r() < 0.5 ? 0 : 20 * r(),
            runs = [];
        for (let m = 0; m < 2; m++) {
            const points = [[400 * r(), 300 * r()]];
            const count = 2 + Math.floor(8 * r());
            for (let k = 0; k < count; k++) {
                const q = points[points.length - 1],
                    len = r() < 0.2 ? 0.5 * r() : 40 * r(),
                    ang = 7 * r();
                points.push([q[0] + len * Math.cos(ang), q[1] + len * Math.sin(ang)]);
            }
            runs.push({ hidden: m === 1, points, start: m === 0 ? 0 : 100 * r() });
        }
        const dashes = dashify(runs, [on, off], phase);
        for (const run of runs) {
            const P = run.points,
                S = [0];
            for (let k = 1; k < P.length; k++)
                S.push(S[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
            const T = S[S.length - 1];
            const pointAtArc = (t) => {
                let k = 0;
                while (k < P.length - 2 && S[k + 1] < t) k++;
                const L = S[k + 1] - S[k],
                    u = L > 0 ? Math.min(1, Math.max(0, (t - S[k]) / L)) : 0;
                return [P[k][0] + u * (P[k + 1][0] - P[k][0]), P[k][1] + u * (P[k + 1][1] - P[k][1])];
            };
            const own = dashes.filter((d) => d.hidden === run.hidden);
            let total = 0,
                last = -Infinity;
            for (const d of own) {
                const local = d.start - run.start;
                assert.ok(local >= last - 1e-9 && local >= -1e-9 && local <= T + 1e-9, `case ${n}: start ${local}`);
                // Every point of the dash lies on the polyline at its arc length from the dash start.
                let arc = local;
                d.points.forEach((p, k) => {
                    if (k) arc += Math.hypot(p[0] - d.points[k - 1][0], p[1] - d.points[k - 1][1]);
                    const q = pointAtArc(arc);
                    const miss = Math.hypot(p[0] - q[0], p[1] - q[1]);
                    assert.ok(miss < 1e-6, `case ${n} [${on}, ${off}]: chord at ${arc}`);
                });
                assert.ok(arc - local <= on + 1e-9, `case ${n}: dash ${arc - local} > ${on}`);
                total += arc - local;
                last = arc;
            }
            const p0 = (((run.start + phase) % (on + off)) + on + off) % (on + off);
            const want = onIntervals(T, on, off, p0).reduce((s, [a, b]) => s + b - a, 0);
            assert.ok(near(total, want, 1e-6), `case ${n} [${on}, ${off}]: dashed ${total}, want ${want}`);
        }
    }
});

test('central projection samples equal screen distances and keeps dash phase', () => {
    // Clip x = 580x, w = 1 + x. The world midpoint is 193⅓ px along a 290 px line.
    const project = ([x]) => [580 * x / (1 + x), 0], probes = [];
    const { runs, lengths } = splitRuns([S(0), S(1)], {
        project,
        clipW: ([x]) => 1 + x,
        hidden: (s) => {
            probes.push(project(s.p)[0]);
            return s.p[0] > 0.5;
        }
    });
    assert.equal(runs.length, 2);
    assert.ok(near(probes[0], 0.5, 1e-9));
    assert.ok(near(runs[1].start, 580 / 3, 0.25));
    assert.ok(near(runs[1].points[0][0], runs[1].start, 1e-9));
    assert.ok(near(lengths.hidden, 290 - runs[1].start, 1e-9));
    const hidden = dashify(runs, [6, 4]).filter((d) => d.hidden);
    assert.ok(near(hidden[0].points.at(-1)[0], 196, 1e-9));
    assert.ok(near(hidden[1].points[0][0], 200, 1e-9));
});
