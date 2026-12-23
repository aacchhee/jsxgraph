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
