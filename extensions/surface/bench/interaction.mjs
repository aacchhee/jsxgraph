// A5 / C2, C3 and C11. Run with Node after make core surface on an idle host.
// Use --check to enforce the roadmap budgets, including the 25 ms p95 target.
import process from 'node:process';
import assert from 'node:assert/strict';
import { sampleGraph } from '../gl3d/mesh.js';
import { serve, launch, page } from '../test/browser/helpers.js';

const failures = [];
function report(name, values, limit = 25) {
    assert.ok(values.length && values.every(Number.isFinite), name);
    values.sort((a, b) => a - b);
    const p95 = values[Math.ceil(0.95 * values.length) - 1];
    console.log(name, 'n', values.length, 'median', values[Math.floor(values.length / 2)].toFixed(1), 'p95 ms', p95.toFixed(1));
    if (limit && p95 > limit) failures.push(name);
}

const mesh = [];
for (let i = 0; i < 11; i++) {
    const start = performance.now();
    sampleGraph((x, y) => x * y, [-1, 1], [-1, 1], { nu: 250 });
    if (i) mesh.push(performance.now() - start);
}
report('mesh 250', mesh, 100);

const browser = await launch();
const server = await serve();
try {
    console.log('Chromium', browser.version(), '1280 x 940, DPR 1');
    for (const cpu of [false, true]) {
        const p = await page(browser, server.url + '/extensions/surface/scene.html', {
            viewport: { width: 1280, height: 940 },
            init: cpu ? () => {
                const get = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                    return /webgl/i.test(type) ? null : get.call(this, type, ...args);
                };
            } : undefined
        });
        for (const name of cpu ? ['plot3d'] : ['plot3d', 'intersect', 'planes', 'vectors', 'wave']) {
            await p.selectOption('#preset', name);
            await p.waitForFunction(() => window.current.handle.inspect().mode !== 'pending');
            const view = p.locator('#scene .sx-view');
            await view.scrollIntoViewIfNeeded();
            const stats = await view.evaluate(async (el, animate) => {
                const handle = window.current.handle;
                const mode = handle.inspect().mode;
                const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
                await frame();
                const r = el.getBoundingClientRect();
                const dispatch = (type, i) => el.dispatchEvent(new PointerEvent(type, {
                    bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
                    clientX: r.left + 60 + 4 * i, clientY: r.top + 60 + i,
                    screenX: 60 + 4 * i, screenY: 60 + i,
                    buttons: type === 'pointerup' ? 0 : 1
                }));
                const before = handle.camera().azimuth;
                const times = [];
                dispatch('pointerdown', 0);
                for (let i = 1; i <= 35; i++) {
                    const t = performance.now();
                    dispatch('pointermove', i);
                    await frame();
                    if (i > 5) times.push(performance.now() - t);
                }
                dispatch('pointerup', 35);
                await frame();
                const moved = Math.abs(handle.camera().azimuth - before) > 0.01;
                const play = [];
                if (animate) {
                    const a = handle.params().get('a');
                    handle.play();
                    for (let i = 0; i < 35; i++) {
                        const t = performance.now();
                        await frame();
                        if (i >= 5) play.push(performance.now() - t);
                    }
                    handle.pause();
                    if (a === handle.params().get('a')) throw Error('Parameter did not move');
                }
                return { mode, moved, times, play };
            }, name === 'wave');
            assert.equal(stats.mode, cpu ? 'cpu' : 'webgl2');
            assert.ok(stats.moved, name + ' trackball did not move');
            report(stats.mode + ' ' + name, stats.times, cpu ? null : 25);
            if (stats.play.length) report(name + ' play', stats.play);
        }
        assert.deepEqual(p.errors, []);
        await p.context().close();
    }
} finally {
    await browser.close();
    await server.close();
}
if (process.argv.includes('--check')) assert.deepEqual(failures, [], 'over budget: ' + failures.join(', '));
