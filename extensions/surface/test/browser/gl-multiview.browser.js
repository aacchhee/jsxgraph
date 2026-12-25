/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// The SVG renderer belongs to the board, while each View3D owns a GL canvas.
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page } from './helpers.js';

test('SVG export follows two GL views on one board through either removal order', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, null);
    await p.route('**/multiview.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script src="/distrib/jsxgraphcore.js"></script>' +
            '<div id="board" style="width:320px;height:160px;position:relative"></div>'
    }));
    await p.goto(server.url + '/multiview.html');

    for (const first of [0, 1]) {
        const result = await p.evaluate(async (first) => {
            const { install } = await import('/extensions/surface/gl3d/index.js');
            const gl3d = install(JXG);
            const board = JXG.JSXGraph.initBoard('board', {
                boundingbox: [-3, 1.5, 3, -1.5], axis: false, showNavigation: false, showCopyright: false
            });
            const { renderer } = board;
            const original = renderer.dumpToDataURI;
            const plane = { visible: false, type: 'wireframe' };
            const views = ['red', 'blue'].map((colorMap, i) => {
                const view = board.create('view3d', [
                    [3 * i - 2.5, -1], [2, 2], [[-1, 1], [-1, 1], [-1, 1]]
                ], { axesPosition: 'none', xPlaneRear: plane, yPlaneRear: plane, zPlaneRear: plane });
                view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], { colorMap, resolution: 8 });
                return view;
            });
            const layers = views.map((view) => view.glLayer());
            const start = performance.now();
            while (layers.some((layer) => layer.mode === 'pending')) {
                if (performance.now() - start > 10000) throw Error('Timed out waiting for the GL views');
                await new Promise(requestAnimationFrame);
            }

            const capture = () => {
                const svg = atob(renderer.dumpToDataURI().split(',')[1]);
                const urls = Array.from(svg.matchAll(/<image[^>]*href="([^"]+)"/g), (match) => match[1]);
                return {
                    images: urls.map((url) => layers.findIndex((layer) => layer.snapshotURL === url)),
                    temporary: renderer.svgRoot.querySelectorAll('image').length,
                    canvases: board.containerObj.querySelectorAll('canvas.jxg-gl').length,
                    live: gl3d.GLBudget.live()
                };
            };
            const both = capture();
            board.removeObject(views[first]);
            const single = capture();
            board.removeObject(views[1 - first]);
            const empty = capture();
            const restored = renderer.dumpToDataURI === original;
            JXG.JSXGraph.freeBoard(board);
            return { both, single, empty, restored };
        }, first);
        assert.deepEqual(p.errors, []);
        assert.deepEqual(result.both, { images: [0, 1], temporary: 0, canvases: 2, live: 2 });
        assert.deepEqual(result.single, { images: [1 - first], temporary: 0, canvases: 1, live: 1 });
        assert.deepEqual(result.empty, { images: [], temporary: 0, canvases: 0, live: 0 });
        assert.equal(result.restored, true, 'original export function restored after removing view ' + first + ' first');
    }
});
