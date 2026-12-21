// Count completed board updates during real animation frames in the development checkout.
// Usage after make core surface: node extensions/surface/bench/review-explorer.mjs [--check]
/* global figure */
import assert from 'node:assert/strict';
import process from 'node:process';
import { launch, page, serve } from '../test/browser/helpers.js';

const server = await serve();
let browser;
try {
    browser = await launch();
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await p.waitForFunction(() => figure.inspect().mode === 'webgl2');
    await p.evaluate(() => figure.destroy());
    const results = {};
    for (const scenario of ['unused', 'plain', 'gradient']) {
        await p.evaluate((scenario) => {
            window.probe = window.SurfaceExplorer.mount('#figure', {
                resolution: 80, expression: scenario === 'unused' ? 'x*y' : 'a*x*y',
                overlays: scenario === 'gradient' ? ['gradient'] : [],
                params: [{ name: 'a', min: 1, max: 2, value: 1.2, step: 0.01,
                    animate: { mode: 'bounce', period: 4, autoplay: true } }]
            });
        }, scenario);
        await p.waitForFunction(() => window.probe.inspect().mode === 'webgl2');
        results[scenario] = await p.evaluate(async () => {
            const h = window.probe, map = h.mapBoard;
            const s = h.view3d.glLayer().drawables.find((d) => d.kind === 'surface').element;
            const frame = () => new Promise(requestAnimationFrame);
            for (let i = 0; i < 4; i++) await frame();
            const hidden = ['.sx-play', '.sx-params'].every((k) => document.querySelector('#figure ' + k).hidden);
            const v = s.version, z = h.inspect().point.xyz[2];
            let views = 0;
            const updates = [];
            map.on('update', () => updates.push(map.needsFullUpdate ? 'full' : 'regular'));
            h.board3d.on('update', () => views++);
            const counts = [];
            for (let i = 0; i < 6; i++) {
                await frame();
                counts.push(updates.splice(0));
            }
            const summary = { hidden, steps: s.mesh().nu, versions: s.version - v, views,
                sameHeight: z === h.inspect().point.xyz[2], counts };
            h.destroy();
            return summary;
        });
        console.log(scenario, JSON.stringify(results[scenario]));
    }
    assert.deepEqual(p.errors, []);
    const { unused, plain, gradient } = results;
    assert.ok(unused.hidden && unused.sameHeight);
    for (const r of [plain, gradient]) assert.ok(!r.hidden && r.views && r.versions && !r.sameHeight);
    const failures = [];
    if (unused.versions || unused.views || unused.steps !== 80 || unused.counts.flat().length) {
        failures.push('unused parameter redraws or lowers resolution');
    }
    for (const scenario of ['plain', 'gradient']) {
        if (results[scenario].counts.some((c) => c.length !== 1)) {
            failures.push(scenario + ' expected one map update per active frame');
        }
    }
    console.log('Findings', failures);
    if (process.argv.includes('--check') && failures.length) process.exitCode = 1;
} finally {
    await browser?.close();
    await server.close();
}
