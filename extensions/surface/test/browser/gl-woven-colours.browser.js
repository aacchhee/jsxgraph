/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page } from './helpers.js';

test('a recoloured graph can grow and cross a vertex-coloured graph without a WebGL error', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.route('**/colours.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script src="/distrib/jsxgraphcore.js"></script>' +
            '<div id="board" style="position:relative;width:320px;height:320px"></div>'
    }));
    await p.goto(server.url + '/colours.html');
    const frames = await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        const board = JXG.JSXGraph.initBoard('board', { axis: false, showNavigation: false, showCopyright: false });
        const view = install(JXG).createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        const domain = [-1, 1], style = { fillOpacity: 0.5, lighting: false, wire: { visible: false } };
        const a = view.create('glsurface3d', [(x) => x, domain, domain], {
            ...style, resolution: 2, colorMap: () => [0, 255, 0]
        });
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        if (layer.mode !== 'webgl2') throw Error('WebGL2 required');
        const gl = layer.gl;
        const frame = () => {
            board.update();
            layer.render();
            const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, pixel = new Uint8Array(4);
            gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return { error: gl.getError(), pixel: [...pixel] };
        };
        const first = frame();
        a.setAttribute({ colorMap: '#ff0000' });
        const solid = frame();
        const bowl = (x, y) => x * x + y * y - 0.5;
        a.setData([bowl, domain, domain]);
        a.setAttribute({ resolution: 4 });
        view.create('glsurface3d', [(x, y) => -bowl(x, y), domain, domain], {
            ...style, resolution: 4, colorMap: () => [0, 0, 255]
        });
        const crossing = frame();
        JXG.JSXGraph.freeBoard(board);
        return [first, solid, crossing];
    });
    assert.deepEqual(p.errors, []);
    assert.deepEqual(frames.map((f) => f.error), [0, 0, 0], JSON.stringify(frames));
    // At the centre the blue dome is above the red bowl.
    const expected = [[0, 128, 0, 128], [128, 0, 0, 128], [64, 0, 128, 192]];
    for (const [i, { pixel }] of frames.entries()) {
        assert.ok(pixel.every((c, k) => Math.abs(c - expected[i][k]) <= 2), JSON.stringify(frames));
    }
});
