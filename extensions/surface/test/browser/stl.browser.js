/* global view, plane, board, mesh */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve, skipUnlessPlaywright } from './helpers.js';

async function viewer(t) {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/stl.html');
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    return p;
}

test('the cutting sheet respects mesh depth and its four sides follow the height slider', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await viewer(t);
    const result = await p.evaluate(() => {
        const layer = view.glLayer(), gl = layer.gl;
        const outlines = Object.values(board.objects).filter((el) => el.elType === 'line3d' && el.occlusionStats);
        const hidden = outlines.filter((el) => el.occlusionStats.anyHidden).length;
        view.setView(0, Math.PI / 2);
        const slider = document.getElementById('height');
        function read(z) {
            slider.value = z;
            slider.dispatchEvent(new Event('input'));
            layer.render();
            const pixel = new Uint8Array(4);
            gl.readPixels(Math.floor(gl.drawingBufferWidth * 0.68), Math.floor(gl.drawingBufferHeight / 2),
                1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return [...pixel];
        }
        const below = read(-0.8), above = read(0.8);
        document.getElementById('plane').click();
        const off = read(0.8);
        return { type: plane.elType, count: outlines.length, hidden, below, above, off };
    });
    assert.equal(result.type, 'glsurface3d');
    assert.equal(result.count, 5);
    assert.ok(result.hidden >= 2);
    assert.deepEqual(result.below, result.off);
    assert.notDeepEqual(result.above, result.off);
    assert.deepEqual(p.errors, []);
});
