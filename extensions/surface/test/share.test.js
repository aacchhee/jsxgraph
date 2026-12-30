// U10 shareable links (FEATURES §4.1, §4.3; share.js). Pure, with a fake location/history/handle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    SHARE_VERSION,
    MAX_PAYLOAD,
    MAX_HASH,
    encodeState,
    decodeState,
    readShare,
    writeShare,
    attachShare
} from '../share.js';

const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');

test('encode/decode round trip, 6 significant digits, non-finite numbers dropped', () => {
    assert.equal(SHARE_VERSION, 1);
    assert.deepEqual([MAX_PAYLOAD, MAX_HASH], [4000, 8000]);
    const state = {
        v: 1,
        k: 'scene',
        cam: { azimuth: -0.5500000001, elevation: 0.523598775598, zoom: 1, projection: 'parallel' },
        par: { a: 1.2345678 },
        pts: { P: [0.1234564, -2e-7] },
        vis: { L: false },
        ctl: { resolution: 'auto', zClip: false, bad: NaN, inf: Infinity },
        text: 'Ünïcødé ∇f λ'
    };
    const payload = encodeState(state);
    assert.match(payload, /^[A-Za-z0-9_-]+$/, 'base64url without padding');
    const back = decodeState(payload);
    assert.deepEqual(back, {
        v: 1,
        k: 'scene',
        cam: { azimuth: -0.55, elevation: 0.523599, zoom: 1, projection: 'parallel' },
        par: { a: 1.23457 },
        pts: { P: [0.123456, -2e-7] },
        vis: { L: false },
        ctl: { resolution: 'auto', zClip: false },
        text: 'Ünïcødé ∇f λ'
    });
    assert.equal(decodeState(encodeState(back)) !== null, true);
    assert.throws(() => encodeState({ v: 1, k: 'scene', s: 'x'.repeat(3000) }), { message: 'share: state too large' });
});

test('decodeState returns null for every bad payload (never throws)', () => {
    const ok = (o) => b64(JSON.stringify(o));
    const deep = (n) => (n ? { a: deep(n - 1) } : 1);
    const cases = {
        'not a string': 42,
        empty: '',
        'too long': 'A'.repeat(MAX_PAYLOAD + 1),
        'bad character': ok({ v: 1 }) + '=',
        'plus sign': 'eyJ2Ijox+Q',
        'bad base64 length': 'A',
        'bad UTF-8': Buffer.concat([Buffer.from('{"v":1,"k":"'), Buffer.from([0xff]), Buffer.from('"}')]).toString('base64url'),
        'nested spec': ok({ v: 1, par: { spec: 'x'.repeat(513) } }),
        'JSON error': b64('{"v":1,'),
        array: ok([1, 2]),
        number: ok(1),
        null: ok(null),
        'wrong version': ok({ v: 2 }),
        'no version': ok({ k: 'scene' }),
        'nesting > 6': ok({ v: 1, x: deep(6) }),
        'more than 256 keys': ok({ v: 1, ...Object.fromEntries(Array.from({ length: 256 }, (_, i) => ['k' + i, i])) }),
        'long string': ok({ v: 1, k: 'x'.repeat(513) })
    };
    for (const [name, payload] of Object.entries(cases)) assert.equal(decodeState(payload), null, name);
    // Limits that are still fine.
    assert.notEqual(decodeState(ok({ v: 1, x: deep(5) })), null, 'depth 6');
    assert.notEqual(decodeState(ok({ v: 1, k: 'x'.repeat(512) })), null, '512 characters');
    assert.notEqual(decodeState(ok({ v: 1, spec: { note: 'x'.repeat(900) } })), null, 'long strings inside spec');
});

test('__proto__, constructor and prototype keys are dropped', () => {
    const payload = b64('{"v":1,"__proto__":{"polluted":1},"a":{"constructor":{"x":1},"prototype":2,"b":3}}');
    const s = decodeState(payload);
    assert.deepEqual(s, { v: 1, a: { b: 3 } });
    assert.equal(Object.getPrototypeOf(s), Object.prototype);
    assert.equal({}.polluted, undefined);
    assert.equal(Object.hasOwn(s, '__proto__'), false);
});

test('readShare / writeShare keep foreign parts in order; null removes; limits', () => {
    assert.equal(readShare('#top&sx.wave=abc&x=1', 'wave'), 'abc');
    assert.equal(readShare('top&sx.wave=abc', 'wave'), 'abc', 'with or without #');
    assert.equal(readShare('#sx.waves=abc', 'wave'), null);
    assert.equal(readShare('#sx.wave=abc', 'Wave'), null, 'bad key');
    assert.equal(readShare('', 'wave'), null);
    assert.equal(writeShare('#top&sx.a=1&end', 'a', 'XY'), '#top&sx.a=XY&end', 'replaced in place');
    assert.equal(writeShare('#top', 'b-2', 'Z'), '#top&sx.b-2=Z', 'appended');
    assert.equal(writeShare('', 'a', 'Z'), '#sx.a=Z');
    assert.equal(writeShare('#top&sx.a=1&end', 'a', null), '#top&end');
    assert.equal(writeShare('#sx.a=1', 'a', null), '');
    assert.throws(() => writeShare('', 'A', 'x'), /bad key/);
    assert.throws(() => writeShare('', 'a', 'x+y'), /bad payload/);
    assert.throws(() => writeShare('', 'a', 'x'.repeat(MAX_PAYLOAD + 1)), /bad payload/);
    const big = 'x'.repeat(3900);
    const h = writeShare(writeShare('', 'a', big), 'b', big);
    assert.equal(h.length, 1 + 2 * (5 + 3900) + 1);
    assert.throws(() => writeShare(h, 'c', 'x'.repeat(200)), /hash too long/);
    assert.equal(writeShare(h, 'c', 'x'.repeat(100)).length, h.length + 106);
    const long = '#' + 'y'.repeat(MAX_HASH + 1) + '&sx.a=Q';
    assert.equal(readShare(long, 'a'), null, 'longer hashes are ignored on read');
    assert.throws(() => writeShare(long, 'a', 'Z'), /hash too long/, 'and refused on write');
});

// A handle with the §4.2 contract over a plain object.
function fakeHandle(initial = { a: 1 }) {
    const listeners = new Set(),
        applied = [];
    const handle = {
        value: { ...initial },
        applied,
        shareState: (opts = {}) => ({ v: 1, k: 'scene', par: { ...handle.value }, ...(opts.spec ? { spec: { objects: [] } } : {}) }),
        applyShareState(state) {
            applied.push(state);
            handle.value = { ...state.par };
            return { ok: true, applied: ['par.a'], rejected: [] };
        },
        onShareChange(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        shareSlot: () => null,
        change(par) {
            handle.value = par;
            for (const fn of listeners) fn();
        },
        listeners
    };
    return handle;
}
function fakePage(hash = '') {
    const calls = [];
    const location = { href: 'https://example.org/p.html?q=1' + hash, hash };
    const history = {
        state: { keep: true },
        pushState() {
            throw Error('pushState is never used');
        },
        replaceState(state, title, url) {
            calls.push([state, title, url]);
            location.href = url;
            location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
        }
    };
    return { location, history, calls };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('attachShare reads the hash, applies it, and writes debounced changes with replaceState only', async () => {
    const start = encodeState({ v: 1, k: 'scene', par: { a: 1.5 } });
    const page = fakePage('#intro&sx.wave=' + start);
    const h = fakeHandle();
    const share = attachShare(h, { key: 'wave', location: page.location, history: page.history, debounce: 30 });
    assert.deepEqual(h.applied, [{ v: 1, k: 'scene', par: { a: 1.5 } }]);
    h.change({ a: 1.75 });
    h.change({ a: 2 });
    assert.equal(page.calls.length, 0, 'debounced');
    await wait(60);
    assert.equal(page.calls.length, 1, 'one write for both changes');
    const [state, title, url] = page.calls[0];
    assert.deepEqual(state, { keep: true }, 'history.state is kept');
    assert.equal(title, '');
    assert.ok(url.startsWith('https://example.org/p.html?q=1#intro&sx.wave='), url);
    assert.deepEqual(decodeState(readShare(page.location.hash, 'wave')), { v: 1, k: 'scene', par: { a: 2 } });
    assert.equal(share.link(), page.location.href);
    share.detach();
    h.change({ a: 0 });
    await wait(60);
    assert.equal(page.calls.length, 1, 'detached');
    assert.equal(h.listeners.size, 0);
});

test('attachShare: initial null/object, bad hash ignored, spec option, post for frames', async () => {
    const page = fakePage('#sx.wave=%%%');
    const h = fakeHandle();
    attachShare(h, { key: 'wave', location: page.location, history: page.history }).detach();
    assert.equal(h.applied.length, 0, 'an undecodable entry applies nothing');
    attachShare(h, { key: 'wave', initial: null, location: page.location, history: page.history }).detach();
    assert.equal(h.applied.length, 0);
    attachShare(h, { key: 'wave', initial: { v: 1, k: 'scene', par: { a: 0.5 } }, location: page.location, history: page.history }).detach();
    assert.deepEqual(h.value, { a: 0.5 });

    const custom = fakePage('');
    const c = attachShare(h, { key: 'custom', spec: true, location: custom.location, history: custom.history, debounce: 5 });
    h.change({ a: 1 });
    await wait(30);
    assert.deepEqual(decodeState(readShare(custom.location.hash, 'custom')).spec, { objects: [] });
    c.detach();

    const posted = [];
    const framed = fakePage('');
    const f = attachShare(h, { key: 'wave', post: (p) => posted.push(p), location: framed.location, history: framed.history, debounce: 5 });
    h.change({ a: 1.25 });
    await wait(30);
    assert.equal(framed.calls.length, 0, 'frames never touch their own history');
    assert.equal(posted.length, 1);
    assert.deepEqual(decodeState(posted[0]).par, { a: 1.25 });
    assert.equal(f.link(), '', 'until the parent reports its URL');
    f.detach();
    assert.throws(() => attachShare(h, { key: 'Bad key' }), /bad key/);
});

test('attachShare: an encode error removes the entry and warns once', async (t) => {
    const page = fakePage('#a&sx.big=' + encodeState({ v: 1, k: 'scene' }));
    const h = fakeHandle();
    h.shareState = () => ({ v: 1, k: 'scene', s: 'x'.repeat(5000) });
    const warn = t.mock.method(console, 'warn', () => {});
    const s = attachShare(h, { key: 'big', initial: null, location: page.location, history: page.history, debounce: 5 });
    h.change({});
    await wait(20);
    h.change({});
    await wait(20);
    assert.equal(page.location.hash, '#a');
    assert.equal(warn.mock.callCount(), 1);
    s.detach();
});

// SEC-4: encodeState checked only the payload length while decodeState also counts keys (≤ 256, spec
// included), depth and string lengths. A custom spec of 28 curves was written to the link and
// copied, but the link opened the default scene.
test('every payload encodeState returns decodes; past the reader limits it throws', () => {
    const curve = (k) => ({ id: 'c' + k, type: 'curve', x: 't', y: '0', z: '0', t: [0, 1], color: 'red', width: 2, dash: false });
    const custom = { v: 1, k: 'scene', cam: { azimuth: 1 }, spec: { objects: Array.from({ length: 28 }, (_, k) => curve(k)) } };
    const json = JSON.stringify(custom);
    assert.ok(b64(json).length <= MAX_PAYLOAD, 'short enough for the payload limit');
    assert.equal(decodeState(b64(json)), null, 'more than 256 keys');
    assert.throws(() => encodeState(custom), { message: 'share: state too large' });
    const deep = (n) => (n ? { a: deep(n - 1) } : 1);
    for (const state of [
        { v: 1, x: deep(6) },
        { v: 1, ...Object.fromEntries(Array.from({ length: 256 }, (_, i) => ['k' + i, i])) },
        { v: 1, k: 'x'.repeat(513) }
    ])
        assert.throws(() => encodeState(state), { message: 'share: state too large' });
    // Round trip at the limits and below them.
    for (const state of [
        { v: 1, x: deep(5) },
        { v: 1, ...Object.fromEntries(Array.from({ length: 255 }, (_, i) => ['k' + i, i])) },
        { v: 1, k: 'x'.repeat(512), spec: { note: 'y'.repeat(900) } },
        { ...custom, spec: { objects: custom.spec.objects.slice(0, 20) } }
    ])
        assert.notEqual(decodeState(encodeState(state)), null, JSON.stringify(state).slice(0, 60));
    // A dropped key (decodeState removes __proto__, constructor and prototype) still round-trips.
    assert.deepEqual(decodeState(encodeState({ v: 1, pts: { constructor: [1, 2], P: [3, 4] } })), { v: 1, pts: { P: [3, 4] } });
});

test('attachShare: a state past the key limit is not shared: link() is empty and onError is told', (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    const page = fakePage('#a');
    const h = fakeHandle(),
        errors = [];
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['k' + i, 1]));
    h.shareState = () => ({ v: 1, k: 'scene', spec: { labels: many } });
    const s = attachShare(h, { key: 'custom', initial: null, location: page.location, history: page.history, onError: (e) => errors.push(e) });
    assert.equal(s.link(), '');
    assert.equal(s.error()?.message, 'share: state too large');
    assert.deepEqual(errors.map((e) => e.message), ['share: state too large']);
    assert.equal(warn.mock.callCount(), 1);
    s.detach();
});

test('hash navigation restores valid entries and preserves state across anchor jumps', async () => {
    const h = fakeHandle(), win = new EventTarget(), page = fakePage();
    const s = attachShare(h, { key: 'wave', win, ...page, debounce: 5 });
    function navigate(hash) {
        page.location.hash = hash;
        win.dispatchEvent(new Event('hashchange'));
    }
    navigate('#intro');
    assert.equal(page.calls.length, 0, 'untouched figure stays out of the URL');
    h.change({ a: 2 });
    navigate('#next');
    assert.match(page.location.hash, /^#next&sx.wave=/);
    const first = page.location.hash;
    h.change({ a: 3 });
    await wait(20);
    h.change({ a: 4 });
    navigate(first);
    assert.equal(h.value.a, 2);
    navigate('#sx.wave=invalid');
    assert.equal(h.value.a, 2);
    s.detach();
    navigate('#sx.wave=' + encodeState({ v: 1, par: { a: 5 } }));
    assert.equal(h.value.a, 2);
});

test('only a matching parent can supply a frame URL or restore frame state, until detach', () => {
    const h = fakeHandle(), win = new EventTarget();
    win.parent = {};
    const s = attachShare(h, { key: 'wave', win, post() {} });
    function send(data, source = win.parent) {
        win.dispatchEvent(Object.assign(new Event('message'), { source, data }));
    }
    const url = 'https://example.org/#intro';
    const valid = { type: 'jsxgraph-share-url', key: 'wave', url };
    send(valid, {});
    send({ ...valid, key: 'else' });
    send({ ...valid, url: 'javascript:alert(1)' });
    assert.equal(s.link(), '');
    send(valid);
    assert.ok(s.link().startsWith(url + '&sx.wave='));
    h.change({ a: 2 });
    assert.equal(decodeState(readShare(new URL(s.link()).hash, 'wave')).par.a, 2);
    const restore = { type: 'jsxgraph-share-restore', key: 'wave', entry: encodeState({ v: 1, k: 'scene', par: { a: 4 } }) };
    send(restore, {});
    send({ ...restore, key: 'else' });
    assert.equal(h.value.a, 2);
    send(restore);
    assert.equal(h.value.a, 4);
    const before = s.link();
    s.detach();
    send({ ...valid, url: 'https://other.test/' });
    send(restore);
    assert.equal(s.link(), before);
    assert.equal(h.applied.length, 1);
});

test('the authored scene keeps its exact numbers when shared', () => {
    const spec = { box: [[1000000, 1000001], [-Math.PI, Math.PI], [-1, 1]] };
    const saved = decodeState(encodeState({ v: 1, k: 'scene', spec, par: { a: Math.PI } }));
    assert.deepEqual(saved.spec, spec);
    assert.equal(saved.par.a, 3.14159);
});

test('decodeState rejects oversized payloads even when the encoded JSON is valid', () => {
    const payload = (n) => Buffer.from(JSON.stringify({ v: 1, k: 'scene', spec: { note: 'x'.repeat(n) } })).toString('base64url');
    assert.ok(payload(2900).length <= MAX_PAYLOAD);
    assert.ok(decodeState(payload(2900)));
    assert.ok(payload(3000).length > MAX_PAYLOAD);
    assert.equal(decodeState(payload(3000)), null);
});
