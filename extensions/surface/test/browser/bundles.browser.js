/* global JXG, view, board, surface, height, line, probe */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve, skipUnlessPlaywright } from './helpers.js';

test('the standalone example uses stock core, one renderer and a live slider', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    assert.deepEqual(p.errors, []);
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    const result = await p.evaluate(() => {
        const first = surface.mesh().positions[2];
        const split = line.occlusionStats.hidden > 0 && line.occlusionStats.visible > 0;
        height.setValue(0.125);
        board.update();
        return {
            split, change: surface.mesh().positions[2] - first,
            canvases: document.querySelectorAll('canvas.jxg-gl').length,
            mode: view.glLayer().mode,
            installed: !!JXG.GL3D,
            leaked: 'SurfaceScene' in JXG || 'SurfaceExplorer' in window || 'SurfaceScene' in window
        };
    });
    assert.deepEqual(result, { split: true, change: 0.25, canvases: 1, mode: 'webgl2', installed: true, leaked: false });
    assert.deepEqual(p.errors, []);
});

test('the saddle example gives keyboard access to the slider, point and camera', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    const controls = [];
    for (let i = 0; i < 2; i++) {
        await p.keyboard.press('Tab');
        const before = await p.evaluate(() => ({
            label: document.activeElement.getAttribute('aria-label'),
            value: height.Value(), position: probe.coords.slice()
        }));
        controls.push(before.label);
        await p.keyboard.press('ArrowRight');
        const after = await p.evaluate(() => [height.Value(), probe.coords.slice()]);
        if (before.label === 'Saddle height') assert.ok(after[0] > before.value);
        else assert.notDeepEqual(after[1], before.position);
    }
    assert.deepEqual(controls.sort(), ['Point P', 'Saddle height']);
    const azimuth = () => p.evaluate(() => view.az_slide.Value());
    const before = await azimuth();
    await p.keyboard.press('Control+ArrowRight');
    assert.notEqual(await azimuth(), before);
    assert.deepEqual(p.errors, []);
});
