// U1 browser tests (FEATURES §3.3, §3.4): scene parameters, sliders and play. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/params.browser.js'
/* global SurfaceScene, scene */ // page globals, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    if (skipUnlessPlaywright({ skip() {} })) return;
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

const HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #scene{width:640px}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>`;

// The `wave` window (FEATURES §8.2) plus a glider, mounted directly.
const WAVE = {
    box: [[-3, 3], [-3, 3], [-2, 2]],
    boxAspect: 'box',
    zClip: false,
    controls: ['resolution', 'projection'],
    params: [{ name: 'a', min: 0, max: 2, value: 1, step: 0.05, label: 'a', animate: { mode: 'bounce', period: 4 } }],
    objects: [
        { id: 'S', type: 'graph', z: 'a*sin(x)*cos(y)', x: [-3, 3], y: [-3, 3] },
        { id: 'L', type: 'levels', of: 'S', levels: 9, on: 'floor' },
        { id: 'P', type: 'point', at: { on: 'S', uv: [1, 0.5] }, name: 'P' }
    ]
};

let pages = 0;
async function open(t, spec = WAVE, { reducedMotion = 'reduce' } = {}) {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    await p.emulateMedia({ reducedMotion });
    const name = '/__params_' + ++pages + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + name);
    await p.evaluate((s) => {
        window.changes = 0;
        window.scene = SurfaceScene.mount(document.querySelector('#scene'), s);
        scene.onChange(() => window.changes++);
    }, spec);
    await p.waitForFunction(() => scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    await settle(p);
    return p;
}
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
const state = (p) =>
    p.evaluate(() => {
        const i = scene.inspect(),
            S = scene.object('S');
        return {
            params: i.params,
            playing: i.playing,
            z: S.F(Math.PI / 2, 0)[2],
            P: i.objects.P.xyz,
            vertices: i.objects.S.vertices,
            changes: window.changes,
            slider: document.querySelector('[name=param-a]').value,
            output: document.querySelector('.sx-param output').textContent,
            valuetext: document.querySelector('[name=param-a]').getAttribute('aria-valuetext'),
            pressed: document.querySelector('.sx-play')?.getAttribute('aria-pressed') ?? null,
            button: document.querySelector('.sx-play')?.textContent ?? null,
            error: document.querySelector('.sx-error').textContent
        };
    });

test('sliders: DOM, a slider moves z and inspect().params, gliders follow, no onChange', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const dom = await p.evaluate(() => {
        const g = document.querySelector('.sx-controls > .sx-params');
        const input = g.querySelector('input');
        return {
            first: g === document.querySelector('.sx-controls').firstElementChild,
            role: g.getAttribute('role'),
            label: g.getAttribute('aria-label'),
            labels: [...g.querySelectorAll('label.sx-param > span')].map((s) => s.textContent),
            input: ['type', 'name', 'min', 'max', 'step'].map((k) => input.getAttribute(k)),
            button: !!g.querySelector('button.sx-play[type=button]')
        };
    });
    assert.deepEqual(dom, {
        first: true,
        role: 'group',
        label: 'Parameters',
        labels: ['a'],
        input: ['range', 'param-a', '0', '2', '0.05'],
        button: true
    });
    assert.equal(await p.locator('.sx-param output').getAttribute('aria-live'), 'off');
    const before = await state(p);
    assert.deepEqual(before.params, { a: 1 });
    assert.ok(Math.abs(before.z - 1) < 1e-12);
    assert.deepEqual([before.output, before.valuetext, before.pressed, before.button], ['1', 'a = 1', 'false', 'Play']);
    await p.locator('[name=param-a]').fill('1.5');
    await settle(p);
    const after = await state(p);
    assert.deepEqual(after.params, { a: 1.5 });
    assert.ok(Math.abs(after.z - 1.5) < 1e-12, 'the surface follows a');
    assert.ok(Math.abs(after.P[2] - 1.5 * Math.sin(after.P[0]) * Math.cos(after.P[1])) < 1e-9, 'the glider stays on the surface');
    assert.deepEqual([after.output, after.valuetext], ['1.5', 'a = 1.5']);
    // The API: params().set moves the slider too.
    await p.evaluate(() => scene.params().set('a', 0.25));
    await settle(p);
    const api = await state(p);
    assert.deepEqual([api.params.a, api.slider, api.output], [0.25, '0.25', '0.25']);
    assert.equal(api.changes, 0, 'parameters are not part of the answer');
    assert.deepEqual(p.errors, []);
});

test('play advances a, lowers the resolution to 64 and restores it; a slider input pauses', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const full = (await state(p)).vertices;
    assert.ok(full > 65 * 65, 'auto resolution above 64 steps: ' + full);
    await p.click('.sx-play');
    await p.waitForTimeout(500);
    const playing = await state(p);
    assert.equal(playing.playing, true);
    assert.deepEqual([playing.pressed, playing.button], ['true', 'Play']);
    assert.notEqual(playing.params.a, 1, 'a moved');
    assert.ok(playing.vertices <= 65 * 65, 'resolution ≤ 64 while playing: ' + playing.vertices);
    assert.ok(Math.abs(playing.z - playing.params.a) < 1e-12, 'z follows a');
    // A slider input stops the animation and sets the value.
    await p.locator('[name=param-a]').fill('0.5');
    // Queue this check behind the scene's 150 ms idle timer, even on a busy browser thread.
    await p.evaluate(() => new Promise((done) => setTimeout(done, 300)));
    const paused = await state(p);
    assert.equal(paused.playing, false);
    assert.deepEqual([paused.pressed, paused.button], ['false', 'Play']);
    assert.equal(paused.params.a, 0.5);
    assert.equal(paused.vertices, full, 'full resolution after 150 ms without frames');
    // play() / pause() on the handle.
    await p.evaluate(() => scene.play());
    await p.waitForTimeout(300);
    assert.equal((await state(p)).playing, true);
    await p.evaluate(() => scene.pause());
    await p.waitForTimeout(300);
    const end = await state(p);
    assert.equal(end.playing, false);
    assert.equal(end.vertices, full);
    assert.equal(end.changes, 0);
    assert.deepEqual(p.errors, []);
});

test('a slider edit during playback restores full resolution at exactly 150 ms idle', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const full = (await state(p)).vertices;
    // Advance the browser clock explicitly so rendering load cannot move these observations.
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await p.click('.sx-play');
    await p.clock.runFor(500);
    assert.equal((await state(p)).playing, true);
    await p.locator('[name=param-a]').fill('0.5');
    await p.clock.runFor(149);
    const preview = await state(p);
    assert.equal(preview.playing, false);
    assert.equal(preview.params.a, 0.5);
    assert.ok(preview.vertices < full, 'still using preview resolution at 149 ms');
    await p.clock.runFor(1);
    assert.equal((await state(p)).vertices, full, 'full resolution at 150 ms');
    assert.deepEqual(p.errors, []);
});

test('autoplay runs without reduced motion and is blocked by prefers-reduced-motion', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = { ...WAVE, params: [{ ...WAVE.params[0], animate: { mode: 'loop', period: 2, autoplay: true } }] };
    const reduced = await open(t, spec, { reducedMotion: 'reduce' });
    await reduced.waitForTimeout(300);
    const r = await state(reduced);
    assert.equal(r.playing, false);
    assert.equal(r.params.a, 1);
    const moving = await open(t, spec, { reducedMotion: 'no-preference' });
    await moving.waitForTimeout(300);
    const m = await state(moving);
    assert.equal(m.playing, true);
    assert.notEqual(m.params.a, 1);
    // The Play button always works, also with reduced motion.
    await reduced.click('.sx-play');
    await reduced.waitForTimeout(200);
    assert.equal((await state(reduced)).playing, true);
});

test("a 'once' animation stops at max; a parameter error is non-fatal and clears on the next success", async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = {
        params: [{ name: 'a', min: 0, max: 1 }, { name: 'b', min: 0, max: 2, value: 0.5, step: 0.25, animate: { mode: 'once', period: 0.5 } }],
        objects: [
            { id: 'S', type: 'graph', z: 'x^2+y^2', x: [-1, 1], y: [-1, 1] },
            { id: 'V', type: 'vector', at: [0, 0, 0], v: ['sqrt(1-b)', 0, 1] }
        ]
    };
    const p = await open(t, spec);
    const vec = () => p.evaluate(() => ({ b: scene.inspect().params.b, error: document.querySelector('.sx-error').textContent, mode: scene.inspect().mode }));
    await p.evaluate(() => scene.params().set('b', 1.5));
    await settle(p);
    const bad = await vec();
    assert.equal(bad.b, 1.5);
    assert.equal(bad.error, 'objects[1].v[0]: The expression has no finite real value for b = 1.5.');
    assert.equal(bad.mode, 'webgl2', 'the scene keeps running');
    await p.evaluate(() => scene.params().set('a', 0.5));
    assert.equal((await vec()).error, bad.error, 'an unrelated parameter cannot clear the error');
    await p.evaluate(() => scene.params().set('b', 0.75));
    await settle(p);
    assert.equal((await vec()).error, '');
    // once: plays to max and stops by itself.
    await p.click('.sx-play');
    await p.waitForTimeout(1500);
    const end = await p.evaluate(() => ({ playing: scene.inspect().playing, b: scene.inspect().params.b }));
    assert.deepEqual(end, { playing: false, b: 2 });
    assert.deepEqual(p.errors, []);
});

test('the auto box covers every parameter value (min, value, max), so it does not jump while playing', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        params: [
            { name: 'a', min: 0, max: 2, value: 0.5, animate: true },
            { name: 'b', min: -1, max: 1, value: 0 }
        ],
        objects: [
            { id: 'S', type: 'graph', z: 'a*x', x: [-1, 1], y: [-1, 1] },
            { id: 'C', type: 'curve', x: 'b+t', y: '0', z: '0', t: [0, 1] }
        ]
    });
    const i = await p.evaluate(() => scene.inspect());
    assert.deepEqual(i.box, [
        [-1, 2],
        [-1, 1],
        [-2, 2]
    ]);
    assert.deepEqual(i.params, { a: 0.5, b: 0 });
    assert.deepEqual(p.errors, []);
});

// Objects that refer to a parametrised surface follow it: deps(id) = uses(id) ∪ deps(refs) (TEST-3).
test('a parameter change recompiles the objects that refer to a parametrised surface (curve on S, normal, intersection)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = {
        box: [[-1, 1], [-1, 1], [-0.5, 4]],
        params: [{ name: 'a', min: 0.5, max: 2, value: 1, step: 0.05, label: 'a' }],
        objects: [
            { id: 'S', type: 'graph', z: 'a*(x^2+y^2)', x: [-1, 1], y: [-1, 1] },
            { id: 'C', type: 'curve', on: 'S', u: 't', v: '0.3', t: [-1, 1] },
            { id: 'N', type: 'normal', of: 'S', at: [0.5, 0.3] },
            { id: 'Pl', type: 'plane', point: [0, 0, 0.5], normal: [0, 0, 1] },
            { id: 'I', type: 'intersection', of: ['S', 'Pl'] }
        ]
    };
    const p = await open(t, spec);
    await p.evaluate(() => scene.params().set('a', 2));
    await settle(p);
    const r = await p.evaluate(() => {
        const curve = scene.object('C').samples().filter(Boolean).map((q) => q.p),
            i = scene.inspect().objects;
        return { curve, normal: i.N.normal, I: i.I.points };
    });
    const a = 2,
        f = (x, y) => a * (x * x + y * y);
    assert.ok(r.curve.length > 100);
    const curveErr = Math.max(...r.curve.map(([x, y, z]) => Math.abs(z - f(x, y))));
    assert.ok(curveErr < 1e-9, 'the curve lies on the new surface: ' + curveErr);
    const n = [-2 * a * 0.5, -2 * a * 0.3, 1],
        len = Math.hypot(...n);
    assert.ok(Math.max(...n.map((c, k) => Math.abs(c / len - r.normal[k]))) < 1e-4, 'normal of the new surface: ' + r.normal);
    assert.ok(r.I.length > 20);
    const meetErr = Math.max(...r.I.map(([x, y, z]) => Math.max(Math.abs(z - 0.5), Math.abs(f(x, y) - 0.5))));
    assert.ok(meetErr < 0.02, 'the intersection follows the new surface: ' + meetErr);
    assert.deepEqual(p.errors, []);
});

test('playing never increases auto resolution, even for four surfaces', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { ...WAVE, objects: Array.from({ length: 4 }, (_, k) => ({ ...WAVE.objects[0], id: 'S' + k })) });
    const [before, during] = await p.evaluate(() => {
        const sizes = () => Object.values(scene.inspect().objects).map((o) => o.vertices);
        const initial = sizes();
        scene.params().set('a', 1.2, { source: 'play' });
        const playing = sizes();
        scene.pause();
        return [initial, playing];
    });
    assert.ok(during.every((n, i) => n <= before[i] && n <= 65 ** 2), JSON.stringify({ before, during }));
    await p.waitForFunction(() => scene.object('S0').evalVisProp('resolution') === 'auto');
    const after = await p.evaluate(() => Object.values(scene.inspect().objects).map((o) => o.vertices));
    assert.deepEqual(after, before);
});

test('a paused value between steps keeps its extra digits when restored', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { ...WAVE, params: [{ name: 'a', min: 0, max: 1, step: 0.1, value: 0.2, animate: true }] });
    await p.evaluate(() => {
        scene.params().setValues({ a: 0.243 }, { snap: false, source: 'play' });
        const state = scene.shareState();
        scene.params().set('a', 0.9);
        scene.applyShareState(state);
    });
    assert.equal(await p.locator('.sx-param output').textContent(), '0.243');
    assert.equal(await p.locator('.sx-param input').getAttribute('aria-valuetext'), 'a = 0.243');
    await p.evaluate(() => scene.params().set('a', 0.243));
    assert.equal(await p.locator('.sx-param output').textContent(), '0.2');
});
