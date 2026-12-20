// Diagnostic timings only. Use interaction.mjs --check for uninstrumented budgets.
/* global JXG, current, figure */
import process from 'node:process';
import assert from 'node:assert/strict';
import { serve, launch, page } from '../test/browser/helpers.js';

const browser = await launch(), server = await serve(process.argv[2]);
try {
    console.log('Chromium', browser.version(), '1280 x 940, DPR 1. Inclusive main-thread ms (calls). Motion is per frame.');
    for (const name of ['map', 'orbit', 'heat', 'plot3d', 'intersect', 'planes', 'vectors', 'wave', 'fallback']) {
        const explorer = ['map', 'orbit', 'heat'].includes(name);
        const p = await page(browser, null, { viewport: { width: 1280, height: 940 } });
        await p.addInitScript((cpu) => {
            const now = () => performance.now();
            let stats = {};
            window.measure = (obj, method) => {
                const fn = obj[method];
                obj[method] = function (...args) {
                    const t = now();
                    try {
                        return fn.apply(this, args);
                    } finally {
                        const entry = stats[method] ??= { calls: 0, ms: 0 };
                        entry.calls++;
                        entry.ms += now() - t;
                    }
                };
            };
            window.take = (frames = 1) => {
                const results = {};
                for (const [k, v] of Object.entries(stats)) {
                    results[k] = +(v.ms / frames).toFixed(2) + ' (' + +(v.calls / frames).toFixed(1) + ')';
                }
                stats = {};
                return results;
            };
            if (cpu) {
                const get = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                    return /webgl/i.test(type) ? null : get.call(this, type, ...args);
                };
            }
            window.measure(WebGL2RenderingContext.prototype, 'readPixels');
            window.measure(WebGL2RenderingContext.prototype, 'clientWaitSync');
            window.measure(HTMLCanvasElement.prototype, 'toDataURL');
        }, name === 'fallback');
        // Install probes after the bundle loads and before the inline mount.
        await p.route('**/jsxgraph-surface.js', async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: await response.text() + '\n;' + '(' + function () {
                const proto = JXG.GL3D.GLLayer.prototype;
                for (const key of ['depth', 'render', '_acquire']) window.measure(proto, key);
                for (const key of ['updateElements', 'updateRenderer']) window.measure(JXG.Board.prototype, key);
            }.toString() + ')();' });
        });
        await p.goto(server.url + '/extensions/surface/' + (explorer ? 'index' : 'scene') + '.html');
        if (!explorer && name !== 'fallback' && name !== 'plot3d') await p.selectOption('#preset', name);
        if (name === 'heat') await p.evaluate(() => {
            figure.destroy();
            window.animation = window.SurfaceExplorer.mount('#figure', {
                expression: 'a*x*y', point: [0.5, 0.5],
                params: [{ name: 'a', min: 1, max: 1.1, step: 0.01, animate: { period: 4 } }]
            });
        });
        await p.waitForFunction((exp) => (exp ? window.animation || figure : current.handle).inspect().mode !== 'pending', explorer);
        const stats = await p.evaluate(async ({ name, explorer }) => {
            const h = explorer ? window.animation || figure : current.handle;
            const el = document.querySelector(name === 'map' ? '.sx-map' : '.sx-view');
            const r = el.getBoundingClientRect();
            const frame = () => new Promise(requestAnimationFrame);
            const send = (type, i) => el.dispatchEvent(new PointerEvent(type, {
                bubbles: true, isPrimary: true, pointerType: 'mouse', pointerId: 1,
                clientX: r.left + r.width * (0.35 + i / 125), clientY: r.top + r.height * 0.46,
                screenX: 60 + 4 * i, screenY: 60, buttons: type === 'pointerup' ? 0 : 1
            }));
            el.setPointerCapture = () => {};
            await frame();
            const startup = window.take();
            const play = name === 'wave' || name === 'heat';
            const sample = () => play ? h.params().get('a') : name === 'map' ? h.answer().point[0] : h.camera().azimuth;
            const before = sample();
            if (play) h.play();
            else send('pointerdown', 0);
            for (let i = 1; i <= 20; i++) {
                if (i === 6) window.take();
                if (!play) send('pointermove', i);
                await frame();
            }
            const motion = window.take(15);
            const moved = sample() !== before;
            if (play) h.pause();
            else send('pointerup', 20);
            // Include playback's 150 ms deferred restoration on earlier revisions.
            await new Promise((done) => setTimeout(done, 250));
            await frame();
            return { startup, motion, restore: window.take(), moved, mode: h.inspect().mode };
        }, { name, explorer });
        assert.equal(stats.mode, name === 'fallback' ? 'cpu' : 'webgl2');
        assert.ok(stats.moved, name + ' did not move');
        console.log(name, JSON.stringify(stats));
        assert.deepEqual(p.errors, []);
        await p.context().close();
    }
} finally {
    await browser.close();
    await server.close();
}
