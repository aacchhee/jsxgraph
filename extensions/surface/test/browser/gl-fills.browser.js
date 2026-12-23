import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { ROOT, launch, page, skipUnlessPlaywright } from './helpers.js';

async function setup(t) {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="width:200px;height:200px"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js'])
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    await p.evaluate(() => {
        window.board = JXG.JSXGraph.initBoard('board', { axis: false, showNavigation: false, showCopyright: false });
        window.view = JXG.GL3D.createSurfaceView(window.board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
    });
    return p;
}

test('each filled element follows a parent point, rejects crossings and leaves the view on removal', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await setup(t);
    const state = await p.evaluate(() => {
        const view = window.view, board = window.board;
        const a = view.create('point3d', [0, 0, 0]), b = view.create('point3d', [1, 0, 0]);
        const c = view.create('point3d', [0, 1, 0]);
        const shapes = [
            view.create('glsphere3d', [a, b]),
            view.create('glcircle3d', [a, () => [0, 0, 1], () => 0.8]),
            view.create('glplane3d', [a, b, c]),
            view.create('glpolygon3d', [[a, b, c]])
        ];
        const layer = view.glLayer(), before = shapes.map((s) => s.mesh());
        a.setPosition([0.2, 0, 0.3]);
        board.fullUpdate();
        const moved = shapes.map((s, i) => {
            const m = s.mesh();
            return m.positions.some((x, k) => Number.isFinite(x) && x !== before[i].positions[k]);
        });
        const saved = board.objectsList.length;
        let error;
        try {
            view.create('glpolygon3d', [[0, 0, 0], [1, 1, 0], [1, 0, 0], [0, 1, 0]]);
        } catch (e) {
            error = e.message;
        }
        const added = board.objectsList.length - saved;
        const result = { moved, types: shapes.map((s) => s.elType), count: layer.count, error, added };
        view.removeObject(a);
        result.removed = layer.destroyed;
        JXG.JSXGraph.freeBoard(board);
        return result;
    });
    assert.deepEqual(state.types, ['glsphere3d', 'glcircle3d', 'glplane3d', 'glpolygon3d']);
    assert.deepEqual(state.moved, [true, true, true, true]);
    assert.equal(state.count, 4);
    assert.match(state.error, /self-intersecting/);
    assert.equal(state.added, 0);
    assert.equal(state.removed, true);
    assert.deepEqual(p.errors, []);
});

test('peeled layers survive resize, export and context restoration, including a translucent wall', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await setup(t);
    await p.evaluate(() => {
        const view = window.view;
        view.create('glbox3d', [], { fillOpacity: 0.25 });
        window.disc = view.create('glcircle3d', [[0, 0, 0], [0, 0, 1], 1], {
            fillColor: '#ff0000', fillOpacity: 0.5
        });
        window.layer = view.glLayer();
        window.sample = () => {
            const layer = window.layer, gl = layer.gl, px = new Uint8Array(4);
            layer.render();
            gl.readPixels(layer.canvas.width >> 1, layer.canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return { px: [...px], passes: layer.renderer.peelInfo.passes, err: gl.getError() };
        };
    });
    await p.waitForFunction(() => window.layer.mode === 'webgl2');
    const result = await p.evaluate(() => {
        const { board, disc, sample } = window;
        disc.setAttribute({ visible: false });
        const hidden = sample();
        disc.setAttribute({ visible: true });
        const initial = sample();
        board.resizeContainer(240, 240);
        const resized = sample();
        const svg = atob(board.renderer.dumpToDataURI().split(',')[1]);
        const images = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('image').length;
        window.loss = window.layer.gl.getExtension('WEBGL_lose_context');
        window.loss.loseContext();
        return { initial, hidden, resized, images };
    });
    await p.waitForFunction(() => window.layer.mode === 'lost');
    await p.evaluate(() => window.loss.restoreContext());
    await p.waitForFunction(() => window.layer.mode === 'webgl2');
    const restored = await p.evaluate(() => window.sample());
    assert.equal(result.images, 1);
    assert.equal(result.hidden.passes, 0);
    assert.equal(result.initial.passes, 8);
    assert.equal(result.initial.err, 0);
    assert.ok(result.initial.px[0] > result.initial.px[1] && result.initial.px[3] >= 128);
    assert.deepEqual(result.resized, result.initial);
    assert.deepEqual(restored, result.initial);
    await p.evaluate(() => JXG.JSXGraph.freeBoard(window.board));
    assert.deepEqual(p.errors, []);
});
