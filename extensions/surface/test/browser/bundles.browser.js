/* global JXG, view, board, surface, height */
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
        height.setValue(0.25);
        board.update();
        return {
            change: surface.mesh().positions[2] - first,
            canvases: document.querySelectorAll('canvas.jxg-gl').length,
            mode: view.glLayer().mode,
            installed: !!JXG.GL3D,
            leaked: 'SurfaceScene' in JXG || 'SurfaceExplorer' in window || 'SurfaceScene' in window
        };
    });
    assert.deepEqual(result, { change: 0.25, canvases: 1, mode: 'webgl2', installed: true, leaked: false });
    assert.deepEqual(p.errors, []);
});
