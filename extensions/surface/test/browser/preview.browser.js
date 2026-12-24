// Explorer preview transitions. Exercise the bundled controls and both boards without
// depending on the refresh rate or the availability of a GPU.
/* global explorer, tick */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, nextFrame, skipUnlessPlaywright } from './helpers.js';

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

async function open(t, options = {}) {
    const p = await page(browser);
    t.after(async () => {
        await p.context().close();
        assert.deepEqual(p.errors, []);
    });
    const url = server.url + '/preview.html';
    await p.route(url, (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
            <link rel="stylesheet" href="/distrib/jsxgraph.css">
            <link rel="stylesheet" href="/extensions/surface/explorer.css">
            <div id="figure" style="width:720px"></div>
            <script src="/distrib/jsxgraphcore.js"></script>
            <script src="/distrib/jsxgraph-surface.js"></script>`
    }));
    await p.goto(url);
    await p.evaluate((opts) => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return /webgl/i.test(type) ? null : get.call(this, type, ...args);
        };
        window.explorer = window.SurfaceExplorer.mount('#figure', {
            expression: 'a*x*y', resolution: 40, point: [0.5, 0.5],
            params: [{ name: 'a', min: 0, max: 2, value: 0.5, step: 0.01, animate: { period: 4 } }],
            ...opts
        });
    }, options);
    await nextFrame(p);
    // Control the ordering of the animation, replot and gesture callbacks. The
    // actual idle timer can expire between frames, as on a stalled renderer.
    await p.evaluate(() => {
        let id = 0, now = 0;
        const frames = new Map();
        window.requestAnimationFrame = (fn) => {
            frames.set(++id, fn);
            return id;
        };
        window.cancelAnimationFrame = (key) => frames.delete(key);
        window.tick = () => {
            now += 50;
            for (const [key, fn] of [...frames]) if (frames.delete(key)) fn(now);
        };
    });
    return p;
}

const FULL = { renderScale: 1, pickScale: 1 };
const PREVIEW = { renderScale: 0.5, pickScale: 0.25 };

test('Pause restores the explorer when its idle timer already fired during playback', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        explorer.play();
        tick();
        tick();
        tick();
        const during = explorer.inspect().gl;
        await new Promise((resolve) => setTimeout(resolve, 180));
        explorer.pause();
        tick();
        return { during, after: explorer.inspect().gl };
    });
    assert.deepEqual(result.during, PREVIEW);
    assert.deepEqual(result.after, FULL);
});

test('an invalid last parameter keeps the last surface and exits preview on Pause', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { expression: 'x*y+sqrt(1-a)' });
    const result = await p.evaluate(async () => {
        explorer.play();
        tick();
        tick();
        tick();
        const before = explorer.inspect().point.xyz;
        explorer.params().set('a', 1.5);
        tick();
        explorer.pause();
        tick();
        await new Promise((resolve) => setTimeout(resolve, 180));
        return {
            before, after: explorer.inspect().point.xyz, gl: explorer.inspect().gl,
            error: document.querySelector('.sx-error').textContent
        };
    });
    assert.match(result.error, /No finite heights/);
    assert.deepEqual(result.after, result.before);
    assert.deepEqual(result.gl, FULL);
});

test('a pending replot cannot swallow a keyboard turn of the direction handle', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { overlays: ['direction', 'gradient'] });
    const { before, after } = await p.evaluate(() => {
        const handle = document.querySelector('.sx-map [data-sx=handle]');
        handle.focus();
        const before = explorer.shareState().a;
        explorer.params().set('a', 0.8);
        handle.dispatchEvent(new KeyboardEvent('keydown', {
            bubbles: true, cancelable: true, key: 'ArrowLeft', keyCode: 37
        }));
        tick();
        return { before, after: explorer.shareState().a };
    });
    assert.ok(after > before + 1, 'moving the first-quadrant handle left increases its angle');
});

test('a second primary pointer cannot take over an orbit or strand its preview', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const el = document.querySelector('.sx-view');
        el.setPointerCapture = () => {};
        const send = (type, id, x) => el.dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerId: id, pointerType: id === 1 ? 'mouse' : 'pen',
            isPrimary: true, clientX: x, clientY: 50
        }));
        send('pointerdown', 1, 60);
        send('pointermove', 1, 90);
        tick();
        send('pointerdown', 2, 100);
        send('pointerup', 2, 100);
        const during = explorer.inspect().gl;
        send('pointerup', 1, 90);
        return { during, after: explorer.inspect().gl };
    });
    assert.deepEqual(result.during, PREVIEW);
    assert.deepEqual(result.after, FULL);
});

test('one parameter edit displays its grid and tangent plane in the same update', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { overlays: ['plane'] });
    const result = await p.evaluate(() => {
        let updates = 0;
        explorer.board3d.on('update', () => updates++);
        explorer.params().set('a', 0.8);
        tick();
        return { updates, xyz: explorer.inspect().point.xyz, gl: explorer.inspect().gl };
    });
    assert.deepEqual(result.xyz, [0.5, 0.5, 0.2]);
    assert.deepEqual(result.gl, FULL);
    assert.equal(result.updates, 1);
});

test('playback with a visible tangent plane updates the 3D board once per grid', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { overlays: ['plane'] });
    const result = await p.evaluate(() => {
        let updates = 0;
        explorer.board3d.on('update', () => updates++);
        const before = explorer.inspect().point.xyz[2];
        explorer.play();
        tick();
        tick();
        tick();
        return { updates, before, after: explorer.inspect().point.xyz[2] };
    });
    assert.notEqual(result.after, result.before);
    assert.equal(result.updates, 1);
});

test('a slider taking over playback keeps preview until its value settles', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        explorer.play();
        tick();
        tick();
        tick();
        const slider = document.querySelector('[name=param-a]');
        const scales = [];
        explorer.board3d.on('update', () => scales.push(explorer.inspect().gl));
        slider.value = '0.75';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        tick();
        const during = scales.slice();
        await new Promise((resolve) => setTimeout(resolve, 180));
        return { during, after: explorer.inspect().gl, playing: explorer.inspect().playing };
    });
    assert.equal(result.playing, false);
    assert.deepEqual(result.during, [PREVIEW]);
    assert.deepEqual(result.after, FULL);
});

test('an empty preview retries the chosen value on the full grid at rest', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    // x = 0.6 belongs to the 40-step grid but its nearest preview vertex is 0.625.
    const p = await open(t, { expression: 'sqrt(0.0001-(x-a)^2)+y' });
    const result = await p.evaluate(async () => {
        const slider = document.querySelector('[name=param-a]');
        const error = document.querySelector('.sx-error');
        slider.value = '0.6';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        tick();
        const during = error.textContent;
        await new Promise((resolve) => setTimeout(resolve, 180));
        return { during, after: error.textContent };
    });
    assert.match(result.during, /No finite heights/);
    assert.equal(result.after, '');
});
