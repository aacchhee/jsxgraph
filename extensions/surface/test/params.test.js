// U1 parameter model (FEATURES §3.2, params.js). Pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeParams, createParams, advance, MAX_PARAMS, PARAM_NAMES } from '../params.js';
import { parse } from '../math.js';

const norm = (list) => normalizeParams(list, { parse });
const messages = (r) => Object.fromEntries(r.errors.map((e) => [e.path, e.message]));
const close = (x, y, eps = 1e-12) => assert.ok(Math.abs(x - y) <= eps, x + ' ≠ ' + y);

test('defaults: value = min, step = (max − min)/100, label = name, no animation', () => {
    assert.equal(MAX_PARAMS, 6);
    assert.equal(PARAM_NAMES.length, 18);
    assert.deepEqual(norm(undefined), { ok: true, params: [], errors: [] });
    const r = norm([{ name: 'a', min: 0, max: 2 }]);
    assert.equal(r.ok, true);
    assert.deepEqual({ ...r.params[0] }, { name: 'a', min: 0, max: 2, step: 0.02, label: 'a', animate: null, value: 0 });
    assert.ok(Object.isFrozen(r.params[0]));
});

test('constant expressions, value clamped and snapped to the step grid from min', () => {
    const r = norm([
        { name: 's', min: 0, max: '4pi', value: 1, step: 0.01, label: 't' },
        { name: 'b', min: -1, max: 1, value: 0.333, step: 0.05 },
        { name: 'c', min: 0, max: 1, value: 7 },
        { name: 'd', min: 0, max: 1, value: '-1' },
        { name: 'k', min: 0.1, max: 1, value: 0.97, step: 0.2 }
    ]);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    const [s, b, c, d, k] = r.params;
    close(s.max, 4 * Math.PI);
    assert.equal(s.value, 1);
    assert.equal(s.label, 't');
    assert.equal(b.value, 0.35);
    assert.equal(c.value, 1);
    assert.equal(d.value, 0);
    assert.equal(k.value, 0.9, 'the grid from min: 0.1, 0.3, 0.5, 0.7, 0.9 (1 is not on it)');
});

test('animate: true, objects, modes and periods', () => {
    const r = norm([
        { name: 'a', min: 0, max: 2, animate: true },
        { name: 'b', min: 0, max: 2, animate: { mode: 'loop', period: 16 } },
        { name: 'c', min: 0, max: 2, animate: { mode: 'once', autoplay: true } },
        { name: 'd', min: 0, max: 2, animate: false }
    ]);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.deepEqual(r.params.map((p) => p.animate && { ...p.animate }), [
        { mode: 'bounce', period: 6, autoplay: false },
        { mode: 'loop', period: 16, autoplay: false },
        { mode: 'once', period: 6, autoplay: true },
        null
    ]);
});

test('every error message with its path', () => {
    assert.deepEqual(messages(norm({})), { params: 'Use a list of parameters.' });
    assert.deepEqual(messages(norm(Array.from({ length: 7 }, (_, i) => ({ name: PARAM_NAMES[i], min: 0, max: 1 })))), {
        params: 'Use at most 6 parameters.'
    });
    const r = norm([
        { name: 'e', min: 0, max: 1 },
        { name: 'a', min: 0, max: 1 },
        { name: 'a', min: 0, max: 1 },
        { name: 'b', min: 2, max: 1 },
        { name: 'c', min: 'x', max: 1 },
        { name: 'd', min: 0, max: 1, step: 0 }
    ]);
    assert.equal(r.ok, false);
    assert.deepEqual(r.params, []);
    assert.deepEqual(messages(r), {
        'params[0].name': 'Use one of the letters a–d, f–q, s or w, each once.',
        'params[2].name': 'Use one of the letters a–d, f–q, s or w, each once.',
        'params[3]': 'Use min < max.',
        'params[4].min': 'Unknown symbol “x”. Use a number, pi or e.',
        'params[5].step': 'Use a step > 0.'
    });
    const more = norm([
        { name: 'f', min: 0, max: 1, label: 'x'.repeat(33) },
        { name: 'g', min: 0, max: 1, animate: { mode: 'spin', period: 0.1, autoplay: 1, speed: 2 } },
        { name: 'h', min: 0, max: 1, colour: 'red' },
        'k',
        { name: 'i', min: 0, max: 'a' },
        { name: 'j', min: 0, max: 1, animate: 'yes' }
    ]);
    assert.deepEqual(messages(more), {
        'params[0].label': 'Use a label of at most 32 characters.',
        'params[1].animate.speed': 'Unknown property “speed”.',
        'params[1].animate.mode': "Use 'bounce', 'loop' or 'once'.",
        'params[1].animate.period': 'Use a period between 0.5 and 120 seconds.',
        'params[1].animate.autoplay': 'Use true or false.',
        'params[2].colour': 'Unknown property “colour”.',
        'params[3]': 'Use an object {name, min, max}.',
        'params[4].max': 'Unknown symbol “a”. Use a number, pi or e.',
        'params[5].animate': 'Use true, false or {mode, period, autoplay}.'
    });
    assert.deepEqual(messages(norm([{ name: 'a', min: 0 }])), { 'params[0].max': 'Use a number or a constant expression such as 2pi.' });
    assert.deepEqual(messages(normalizeParams([{ name: 'a', min: 0, max: 1, step: -1 }], { path: 'opts.params' })), {
        'opts.params[0].step': 'Use a step > 0.'
    });
});

test('createParams: get, set (clamp, snap, snap: false), values, getters, one notification per setValues', () => {
    const { params } = norm([
        { name: 'a', min: 0, max: 2, value: 1, step: 0.05 },
        { name: 'b', min: -1, max: 1 }
    ]);
    const p = createParams(params);
    assert.deepEqual(p.names, ['a', 'b']);
    assert.ok(Object.isFrozen(p.names) && Object.isFrozen(p.defs));
    const calls = [];
    const off = p.subscribe((names, source) => calls.push([names, source]));
    assert.equal(p.get('a'), 1);
    assert.ok(Number.isNaN(p.get('z')));
    const ga = p.getters.a;
    assert.equal(p.set('a', 1.23), 1.25, 'snapped');
    assert.equal(ga(), 1.25, 'getters are live and stable');
    assert.equal(p.getters.a, ga);
    assert.equal(p.set('a', 9, { source: 'input' }), 2, 'clamped');
    assert.equal(p.set('a', 2), 2, 'no change, no notification');
    assert.equal(p.set('a', NaN), 2);
    assert.equal(p.set('a', 0.123, { snap: false, source: 'play' }), 0.123);
    assert.deepEqual(calls, [
        [['a'], 'api'],
        [['a'], 'input'],
        [['a'], 'play']
    ]);
    calls.length = 0;
    assert.equal(p.setValues({ a: 0.5, b: 0.5, z: 3 }), true);
    assert.deepEqual(calls, [[['a', 'b'], 'api']]);
    assert.deepEqual(p.values(), { a: 0.5, b: 0.5 });
    assert.equal(p.setValues({ a: 0.5 }), false);
    assert.equal(p.setValues(null), false);
    assert.equal(calls.length, 1);
    off();
    p.set('a', 1);
    assert.equal(calls.length, 1, 'unsubscribed');
});

test('advance: bounce, loop and once (exact values after dt steps)', () => {
    const def = (mode, period) => ({ name: 'a', min: 0, max: 2, step: 0.01, value: 0, animate: { mode, period, autoplay: false } });
    // bounce: speed (2 − 0)/4 = 0.5 per second.
    const bounce = def('bounce', 4);
    let s = { value: 1, direction: 1 };
    const steps = [];
    for (let i = 0; i < 6; i++) {
        s = advance(bounce, s.value, s.direction, 1);
        steps.push([s.value, s.direction, s.done]);
    }
    assert.deepEqual(steps, [
        [1.5, 1, false],
        [2, -1, false],
        [1.5, -1, false],
        [1, -1, false],
        [0.5, -1, false],
        [0, 1, false]
    ]);
    assert.deepEqual(advance(bounce, 1.75, 1, 1), { value: 1.75, direction: -1, done: false }, 'reflects at max');
    assert.deepEqual(advance(bounce, 0.25, -1, 1), { value: 0.25, direction: 1, done: false }, 'reflects at min');
    assert.deepEqual(advance(bounce, 0, 1, 8), { value: 0, direction: 1, done: false }, 'a whole period');
    // loop: speed 2/2 = 1 per second, wraps from max to min.
    const loop = def('loop', 2);
    assert.deepEqual(advance(loop, 1.5, 1, 1), { value: 0.5, direction: 1, done: false });
    assert.deepEqual(advance(loop, 0, 1, 2), { value: 0, direction: 1, done: false });
    assert.deepEqual(advance(loop, 0.25, 1, 0.5), { value: 0.75, direction: 1, done: false });
    // once: stops at max.
    const once = def('once', 1);
    assert.deepEqual(advance(once, 0, 1, 0.25), { value: 0.5, direction: 1, done: false });
    assert.deepEqual(advance(once, 1.5, 1, 0.5), { value: 2, direction: 1, done: true });
    // Not snapped; defaults (bounce, period 6) without animate.
    const plain = { name: 'b', min: 0, max: 3, step: 1, value: 0, animate: null };
    close(advance(plain, 0, 1, 0.1).value, 0.05);
});
