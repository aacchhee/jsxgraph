// Review round fixes in the pure explorer state (state.js) and analysis texts.
// Run: node --test extensions/surface/test/review-g0-state.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveOptions,
    formatter,
    translator,
    createState,
    applyFormula,
    derive,
    selectPoint,
    setAnalysis,
    toggleOverlay,
    setParameter,
    shareStateOf,
    checkShare
} from '../state.js';
import { criticalPoints, constrainedExtrema } from '../analysis.js';
import scenesJson from '../scenes.json' with { type: 'json' };

const LAGRANGE = {
    expression: 'x^2+y^2',
    domain: [
        [-1.6, 1.6],
        [-1.6, 1.6]
    ],
    point: [1, 0],
    constraint: { g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c' },
    controls: ['constraint', 'levelf', 'gradients', 'extrema'],
    overlays: ['extrema'],
    editable: true,
    movable: true
};
function plotted(options) {
    const opts = resolveOptions(options);
    const r = applyFormula(createState(opts), opts, opts.expression, { resolution: 48 });
    assert.equal(r.ok, true, r.error);
    const f = formatter(opts);
    const scene = (state) => derive(state, opts, { ...f, tr: translator(opts.labels) });
    return { opts, state: r.state, scene };
}

// EXPL-2: the Bowl on the circle used to read 'Constrained extrema: none.'; only inconclusive
// points had no heading; an incomplete list spoke of critical points.
test('extrema readout: f constant on g = c, the heading, the incompleteness note', () => {
    const { opts, state, scene } = plotted(LAGRANGE);
    const ex = setAnalysis(state, { extrema: constrainedExtrema(state.f, state.g, state.c, opts.domain, { budget: Infinity }) });
    assert.equal(scene(ex).readout, 'Constrained extrema: f is constant on the constraint: every point of it is a constrained extremum.');
    const deg = { points: [{ x: 0.5, y: 0.5, z: 0.5, lambda: 0.5, type: 'degenerate' }], complete: false };
    assert.equal(
        scene(setAnalysis(state, { extrema: deg })).readout,
        'Constrained extrema: inconclusive (0.5, 0.5), λ = 0.5. Not all constrained extrema are shown.'
    );
    // nb has the new strings.
    const nb = plotted({ ...LAGRANGE, lang: undefined, locale: 'nb', labels: translatorLabels() });
    const nbEx = setAnalysis(nb.state, { extrema: constrainedExtrema(nb.state.f, nb.state.g, nb.state.c, nb.opts.domain, { budget: Infinity }) });
    assert.match(nb.scene(nbEx).readout, /^Betingede ekstremalpunkter: f er konstant/);
});

// EXPL-3: Newton round-off at exact zeros used to print in scientific notation.
test('critical point and λ readouts show 0, not 1.51E-12', () => {
    const fold = plotted({ ...LAGRANGE, expression: 'x^3-3*0.45x+y^2', constraint: undefined, controls: ['critical'], overlays: ['critical'] });
    const sc = fold.scene(setAnalysis(fold.state, { critical: criticalPoints(fold.state.f, fold.opts.domain, { budget: Infinity }) }));
    assert.equal(sc.readout, 'Critical points: min (0.671, 0); saddle (-0.671, 0).');
    assert.ok(!/E-/.test(sc.map.marks.map((m) => m.title).join(' ')));
    const hills = plotted({ ...LAGRANGE, expression: 'sin(x)cos(y)', overlays: ['extrema'] });
    const at = selectPoint(toggleOverlay(hills.state, 'extrema', true), hills.opts, [0.6, 0.8]).state;
    const ex = setAnalysis(at, { extrema: constrainedExtrema(at.f, at.g, at.c, hills.opts.domain, { budget: Infinity }) });
    assert.ok(!/E-/.test(hills.scene(ex).readout), hills.scene(ex).readout);
});

function translatorLabels() {
    return scenesJson.labels.nb;
}

test('share state of a slider lesson: s carries the slider, checkShare clamps it (EXPL-5)', () => {
    const opts = resolveOptions({ expression: 'x^2+y^2', slider: { label: 'c', min: 0, max: 2, step: 0.05, value: 1 } });
    let state = applyFormula(createState(opts), opts, opts.expression, { resolution: 24 }).state;
    assert.equal(shareStateOf(state, opts).s, 1);
    state = setParameter(state, opts, 1.5).state;
    assert.equal(shareStateOf(state, opts).s, 1.5);
    assert.deepEqual(checkShare(opts, { s: 1.25 }), { s: 1.25 });
    assert.deepEqual(checkShare(opts, { s: 9 }), { s: 2 });
    assert.deepEqual(checkShare(opts, { s: 'x' }), { s: undefined });
    const plain = resolveOptions({ expression: 'xy' });
    assert.equal('s' in shareStateOf(createState(plain), plain), false, 'no slider, no s');
    assert.deepEqual(checkShare(plain, { s: 1 }), { s: undefined });
});
