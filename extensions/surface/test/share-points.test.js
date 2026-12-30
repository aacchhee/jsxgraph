import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeState, encodeState, readShare, writeShare } from '../share.js';
import { applyFormula, checkShare, createState, resolveOptions, selectPoint, setParameter } from '../state.js';

function roundTrip(opts, p, s) {
    const hash = writeShare('#lesson', 'point', encodeState({ v: 1, k: 'explorer', p, s }));
    return checkShare(opts, decodeState(readShare(hash, 'point')));
}

test('the road restores the exact path point at all 41 shared positions', () => {
    const opts = resolveOptions({
        expression: 'x^2+y^2', domain: [[-2.2, 2.2], [-2.2, 2.2]],
        slider: { min: 0, max: 2, step: 0.05, value: 0.8 }, path: (x) => [x, 2 - x]
    });
    const { state } = applyFormula(createState(opts), opts, opts.expression);
    for (let i = 0; i <= 40; i++) {
        const s = i / 20, p = opts.path(s), link = roundTrip(opts, p, s);
        const slider = setParameter(state, opts, link.s).state;
        assert.deepEqual(selectPoint(slider, opts, link.p).state.point, p);
        assert.equal(selectPoint(slider, opts, [s, 2.01 - s]).ok, false);
    }
});

test('rounding a shared domain endpoint outwards restores the endpoint', () => {
    for (const range of [[0, 2 * Math.PI], [-Math.PI / 2, Math.PI / 2]]) {
        const opts = resolveOptions({ domain: [range, range] });
        assert.deepEqual(roundTrip(opts, range).p, range);
        assert.deepEqual(roundTrip(opts, [1, 1]).p, [1, 1]);
        assert.equal(roundTrip(opts, [1, 7]).p[1], 7); // Still rejected by validPoint.
    }
});
