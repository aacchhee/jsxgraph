import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    contourLevels,
    contourStep,
    labelDigits,
    placeLabels,
    runsOf,
    handlePlacement,
    gradientGlyph,
    profileTransform,
    profileTangentEnds
} from '../map-geometry.js';

const square = [
    [-2, 2],
    [-2, 2]
];
const close = (x, y, eps = 1e-9) => assert.ok(Math.abs(x - y) <= eps, x + ' ≠ ' + y);
const closeAll = (xs, ys, eps) => {
    assert.equal(xs.length, ys.length);
    xs.forEach((x, i) => close(x, ys[i], eps));
};
// EM §4.7, written out independently of the implementation.
function emLevels(lo, hi) {
    const raw = (hi - lo) / 12,
        base = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
    const out = [];
    for (let i = 0; i <= 15; i++) {
        const z = (Math.ceil(lo / step) + i) * step;
        if (z >= hi) break;
        out.push(z);
    }
    return { step, out };
}

test('contour levels and steps follow EM §4.7', () => {
    // x² + y² on [−2, 2]²: raw 2/3 → step 1, levels 0 … 7 (8 excluded).
    assert.equal(contourStep(0, 8), 1);
    closeAll(contourLevels(0, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
    // 7xy/e^(x²+y²): about ±1.29 → raw .215 → step .25.
    assert.equal(contourStep(-1.29, 1.29), 0.25);
    closeAll(
        contourLevels(-1.29, 1.29),
        [-1.25, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.25]
    );
    for (const [lo, hi] of [
        [-1, 1],
        [0.3, 0.31],
        [-2e-9, 2e-9],
        [3, 1000],
        [-7.5, 2.2]
    ]) {
        const { step, out } = emLevels(lo, hi);
        close(contourStep(lo, hi), step, 1e-12 * Math.abs(step));
        closeAll(contourLevels(lo, hi), out, 1e-9 * (Math.abs(hi) + Math.abs(lo)));
        assert.ok(contourLevels(lo, hi).length <= 16);
    }
    assert.deepEqual(contourLevels(1, 1), []);
});

test('label digits: max(2, 1 − ⌊log10 step⌋)', () => {
    assert.equal(labelDigits(1), 2);
    assert.equal(labelDigits(0.25), 2);
    assert.equal(labelDigits(0.025), 3);
    assert.equal(labelDigits(5), 2);
    assert.equal(labelDigits(1e-10), 11);
});

test('labels stay in the inset box, ≥ .16 apart, on the longest run', () => {
    const inset = [
        [-1.68, 1.68],
        [-1.68, 1.68]
    ];
    const line = (level, y) => ({
        level,
        path: [[-2, y], [-1, y], [0, y], [1, y], [2, y], null]
    });
    // Level 1 is a short piece next to the first label (normalised < .16): no label.
    // Level 3 lies outside the inset box.
    const short = { level: 1, path: [[-0.1, -0.05], [0, -0.05], [0.1, -0.05], null] };
    const labels = placeLabels([line(0, 0), short, line(2, 1), line(3, 1.9)], inset, 0.16, [4, 4]);
    assert.deepEqual(
        labels.map((l) => l.level),
        [0, 2]
    );
    // The middle of the run is preferred.
    assert.deepEqual(labels[0].point, [0, 0]);
    // A short run is used only if the long one has no free point.
    const two = placeLabels(
        [
            {
                level: 5,
                path: [
                    [-1.5, -1.5],
                    [-1.4, -1.5],
                    null,
                    [-1, 1],
                    [-0.5, 1],
                    [0, 1],
                    [0.5, 1],
                    [1, 1],
                    null
                ]
            }
        ],
        inset,
        0.16,
        [4, 4]
    );
    assert.deepEqual(two, [{ level: 5, point: [0, 1] }]);
    assert.deepEqual(runsOf([null, [0, 0], [1, 1], null, null, [2, 2]]), [
        [
            [0, 0],
            [1, 1]
        ],
        [[2, 2]]
    ]);
});

test('handle placement: (1.622, 1.622) for P = (1, 1), θ = 45°', () => {
    const u = [Math.SQRT1_2, Math.SQRT1_2];
    const h = handlePlacement([1, 1], u, square, 1);
    assert.equal(h.side, 1);
    close(h.radius, 0.88);
    closeAll(h.handle, [1.622, 1.622], 5e-4);
    close(h.handle[0], 1 + 0.88 * Math.SQRT1_2);
});

test('handle flips to −u at the boundary', () => {
    const h = handlePlacement([1.9, 0], [1, 0], square, 1);
    assert.equal(h.side, -1);
    close(h.radius, 0.88);
    closeAll(h.handle, [1.9 - 0.88, 0]);
});

test('handle shrinks ×.85 while outside and above .075·length', () => {
    // A point beyond the domain (a level singleton can sit there): both sides leave it.
    const h = handlePlacement([3.2, 0], [1, 0], square, 1);
    assert.equal(h.side, -1);
    close(h.radius, 0.88 * 0.85 ** 7);
    assert.ok(h.radius <= 0.3 && h.radius > 0.3 * 0.85);
    closeAll(h.handle, [3.2 - h.radius, 0]);
});

test('no handle without a point or direction keeps the previous side', () => {
    assert.deepEqual(handlePlacement(null, [1, 0], square, -1), {
        side: -1,
        radius: 0.88,
        handle: null
    });
    assert.equal(handlePlacement([0, 0], undefined, square, 1).handle, null);
});

test('gradient glyph: segment, right angle, arrow length', () => {
    const g = gradientGlyph([1, 1], [2, 0], null, square);
    closeAll(g.v, [1, 0]);
    closeAll(g.normal, [0, -1]);
    close(g.r, 0.18);
    closeAll(g.segment.flat(), [1, 1 + 0.54, 1, 1 - 0.54]);
    closeAll(g.corner.flat(), [1.18, 1, 1.18, 0.82, 1, 0.82]);
    // Without a handle the arrow is .19·length long.
    close(g.k, 0.76);
    closeAll(g.tip, [1.76, 1]);
    closeAll(g.labelPos, [1.94, 1]);
    // With a handle and room ahead, .3·length.
    close(gradientGlyph([0, 0], [1, 0], [0, 0.88], square).k, 1.2);
    assert.equal(gradientGlyph([0, 0], [0, 0], null, square), null);
    assert.equal(gradientGlyph([0, 0], [1e-13, 0], null, square), null);
    assert.equal(gradientGlyph(null, [1, 0], null, square), null);
});

test('gradient label moves off the handle along the normal', () => {
    const u = [Math.SQRT1_2, Math.SQRT1_2];
    const p = [1.2, 1.2];
    const { handle } = handlePlacement(p, u, square, 1);
    const g = gradientGlyph(p, [1, 1], handle, square);
    // P + .345·4·v leaves the domain, so k = .19·length and the label lands on the handle …
    close(g.k, 0.76);
    const unshifted = [1.2 + 0.94 * Math.SQRT1_2, 1.2 + 0.94 * Math.SQRT1_2];
    assert.ok(Math.hypot(unshifted[0] - handle[0], unshifted[1] - handle[1]) < 0.4);
    // … so it moves .11·length along +normal (the dot product is 0, not negative).
    closeAll(g.labelPos, [unshifted[0] + 0.44 * Math.SQRT1_2, unshifted[1] - 0.44 * Math.SQRT1_2]);
    // Far from the handle it stays put.
    const far = gradientGlyph([1, 1], [1, 1], [1.622, 1.622], square);
    closeAll(far.labelPos, [1 + 1.38 * Math.SQRT1_2, 1 + 1.38 * Math.SQRT1_2]);
});

test('profile transform maps the range and heights onto [−1, 1]', () => {
    const { t, v } = profileTransform([-2, 2], -1, 3);
    close(t(-2), -1);
    close(t(2), 1);
    close(t(0), 0);
    close(v(-1), -1);
    close(v(3), 1);
    close(v(0), -0.5);
});

test('profile tangent is clipped to the labelled heights', () => {
    assert.deepEqual(profileTangentEnds([-2, 2], -1, 1, 0.5, 0), [
        [-2, 0.5],
        [2, 0.5]
    ]);
    const ends = profileTangentEnds([-2, 2], -1, 1, 0, 2);
    closeAll(ends.flat(), [-0.5, -1, 0.5, 1]);
    const neg = profileTangentEnds([-2, 2], -1, 1, 0, -0.25);
    closeAll(neg.flat(), [-2, 0.5, 2, -0.5]);
    assert.equal(profileTangentEnds([-2, 2], -1, 1, 0, null), null);
    assert.equal(profileTangentEnds([-2, 2], -1, 1, NaN, 1), null);
});

test('placeLabels keeps clear of P, the handle and the road and rim curves', () => {
    const inset = [
        [-1.68, 1.68],
        [-1.68, 1.68]
    ];
    const level = {
        level: 1,
        path: [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((x) => [x, 0.2])
    };
    const plain = placeLabels([level], inset, 0.16, [4, 4]);
    assert.deepEqual(plain[0].point, [0, 0.2]);
    const near = (q, a) => Math.hypot((q[0] - a[0]) / 4, (q[1] - a[1]) / 4);
    const avoided = placeLabels([level], inset, 0.16, [4, 4], { points: [[0, 0.2]] });
    assert.ok(near(avoided[0].point, [0, 0.2]) > 0.045);
    // A curve through the middle excludes the nearby vertices too.
    const road = [
        [-0.55, 0.2],
        [0.55, 0.2]
    ];
    const away = placeLabels([level], inset, 0.16, [4, 4], { curves: [road] });
    assert.ok(Math.abs(away[0].point[0]) >= 1);
    // Nowhere free: the label falls back to the unconstrained spot.
    const all = placeLabels([level], inset, 0.16, [4, 4], {
        curves: [[[-2, 0.2], [2, 0.2]]]
    });
    assert.deepEqual(all[0].point, [0, 0.2]);
});

test('wide and tall maps preserve vector directions and a usable handle length', () => {
    for (const domain of [[[0, 100], [0, 1]], [[0, 1], [0, 100]]]) {
        const p = domain.map(([, max]) => max / 2);
        const u = domain[0][1] > 1 ? [1, 0] : [0, 1];
        const { handle } = handlePlacement(p, u, domain);
        const tip = gradientGlyph(p, u, null, domain);
        const i = u[0] ? 0 : 1;
        close((handle[i] - p[i]) * 3 / 100, 0.22);
        close((tip.tip[i] - p[i]) * 3 / 100, 0.19);
        assert.equal(tip.corner, null);
        const diagonal = gradientGlyph(p, [1, 1], null, domain);
        close(diagonal.tip[0] - p[0], diagonal.tip[1] - p[1]);
    }
});
