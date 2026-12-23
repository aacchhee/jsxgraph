/* global JXG */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    server = await serve();
});
after(async () => {
    await browser?.close();
    await server.close();
});

async function open(t, init) {
    browser ??= await launch();
    const p = await page(browser, null, { init });
    t.after(() => p.context().close());
    await p.route('**/surface.html', (r) => r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div id="box" style="position:relative;width:400px;height:400px"></div>' +
            '<script src="/distrib/jsxgraphcore.js"></script>'
    }));
    await p.goto(server.url + '/surface.html');
    await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        install(JXG);
        window.mount = (options = {}, attr = {}) => {
            const board = JXG.JSXGraph.initBoard('box', {
                boundingbox: [-4, 4, 4, -4], showCopyright: false, showNavigation: false, ...options
            });
            const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]], attr);
            return { board, view };
        };
    });
    return p;
}

test('turning a view brings each near wall back in front of the surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const states = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        return [1, 1 + Math.PI, 2.6, 1].map((az) => {
            view.setView(az, 0.45);
            board.update();
            return ['x', 'y', 'z'].map((dir) => {
                const face = view.defaultAxes[dir + 'PlaneRear'].polyhedron.faces[0].element2D;
                return !!(face.rendNode.compareDocumentPosition(layer.canvas) & Node.DOCUMENT_POSITION_FOLLOWING);
            });
        });
    });
    assert.deepEqual(states, [[true, true, true], [false, false, true], [true, false, true], [true, true, true]]);
    assert.deepEqual(p.errors, []);
});
