/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page } from './helpers.js';

async function withView(t, check) {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="width:320px;height:320px"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    }
    await p.evaluate(() => {
        JXG.GL3D.GLBudget.max = 0;
        const board = JXG.JSXGraph.initBoard('board', {
            renderer: 'canvas', boundingbox: [-1.6, 1.6, 1.6, -1.6],
            showNavigation: false, showCopyright: false
        });
        window.view = JXG.GL3D.createSurfaceView(board, {
            webglLayer: 1, camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        window.box = view.create('glbox3d', [], { fillColor: 'none' });
    });
    await p.waitForFunction(() => view.glLayer().mode === 'cpu');
    await check(p);
    await p.evaluate(() => JXG.JSXGraph.freeBoard(view.board));
    assert.deepEqual(p.errors, []);
}

test('canvas fallback follows the view layer unless a layer was specified', (t) => withView(t, async (p) => {
    const result = await p.evaluate(() => {
        const plane = (attrs) => view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], {
            resolution: 8, wireframe: { strokeColor: '#ff0000', strokeWidth: 4 }, ...attrs
        });
        const surface = plane({}), fixed = plane({ layer: 0 });
        const board = view.board;
        board.create('circle', [[0, 0], 0.8], {
            layer: 2, fillColor: '#0000ff', fillOpacity: 1, center: { visible: false }
        });
        const ctx = board.renderer.context;
        const sample = () => {
            const pixels = ctx.getImageData(ctx.canvas.width / 2 - 32, ctx.canvas.height / 2 - 32, 64, 64).data;
            const red = pixels.some((v, i) => i % 4 === 0 && v > 200 && pixels[i + 2] < 50);
            return [surface.element2D.visProp.layer, box.element2D.visProp.layer, fixed.element2D.visProp.layer, red];
        };
        const initial = sample();
        view.setAttribute({ webglLayer: 3 });
        const raised = sample();
        view.setAttribute({ webglLayer: 1 });
        return [initial, raised, sample()];
    });
    assert.deepEqual(result, [[1, 1, 0, false], [3, 3, 0, true], [1, 1, 0, false]]);
}));

test('each surface warns once about its first sampling exception and accepts deliberate holes', (t) => withView(t, async (p) => {
    const warnings = await p.evaluate(() => {
        const messages = [], original = JXG.warn;
        JXG.warn = (message) => messages.push(message);
        try {
            const ranges = [[-1, 1], [-1, 1]];
            const create = (f, options) => view.create('glsurface3d', [f, ...ranges], { resolution: 8, ...options });
            const fail = (message) => () => { throw new TypeError(message); };
            create(() => NaN);
            const graph = create(fail('Mat.sin is not a function'));
            graph.setData([fail('second error'), ...ranges]);
            create(fail('bad vector'), { parametric: true });
            view.create('glsurface3d', [fail('bad X'), fail('bad Y'), fail('bad Z'), ...ranges], { resolution: 8 });
            view.board.fullUpdate();
        } finally {
            JXG.warn = original;
        }
        return messages;
    });
    assert.equal(warnings.length, 3);
    assert.match(warnings[0], /glsurface3d.*Mat\.sin is not a function/);
    assert.match(warnings[1], /bad vector/);
    assert.match(warnings[2], /bad X/);
}));

test('wire accepts false at creation and after a style change', (t) => withView(t, async (p) => {
    const visibility = await p.evaluate(() => {
        const surface = view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], { resolution: 8, wire: false });
        const visible = () => surface.style().wire.visible;
        return [visible(), ...[true, { visible: false }, { visible: true }, false].map((wire) => {
            surface.setAttribute({ wire });
            return visible();
        })];
    });
    assert.deepEqual(visibility, [false, true, false, true, false]);
}));
