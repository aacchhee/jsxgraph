/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page } from './helpers.js';

test('hidden edits leave the GL frame alone, then reveal current data and respect occluder changes', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="position:relative;width:320px;height:320px"></div>');
    for (const suffix of ['core', '-gl3d']) {
        await p.addScriptTag({ url: server.url + '/distrib/jsxgraph' + suffix + '.js' });
    }
    const stats = await p.evaluate(async () => {
        const board = JXG.JSXGraph.initBoard('board', { axis: false, showNavigation: false, showCopyright: false });
        const view = JXG.GL3D.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        const domain = [-1, 1];
        const base = view.create('glsurface3d', [() => 0, domain, domain], { resolution: 8 });
        let z = -0.5;
        const other = view.create('glsurface3d', [() => z, domain, domain], {
            dataKey: () => z, visible: false, resolution: 96
        });
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        if (layer.mode !== 'webgl2') throw Error('WebGL2 required');
        board.update();
        const first = layer.depth(), version = other.version;
        let reads = 0, draws = 0, bytes = 0;
        const gl = layer.gl, renderer = layer.renderer;
        const read = gl.readPixels.bind(gl), upload = gl.bufferData.bind(gl), draw = renderer.drawColor.bind(renderer);
        gl.readPixels = (...args) => { reads++; return read(...args); };
        gl.bufferData = (...args) => { bytes += args[1].byteLength; return upload(...args); };
        renderer.drawColor = (...args) => { draws++; return draw(...args); };
        const pick = () => view.pick([160, 160], { refine: false })?.element?.id ?? null;
        z = 0.5;
        board.update();
        const hidden = { same: layer.depth() === first, pick: pick(), fresh: other.version > version, reads, draws, bytes };
        other.setAttribute({ visible: true });
        const revealed = { pick: pick(), uploaded: bytes > 0, changed: layer.depth() !== first };
        other.setAttribute({ fillOpacity: 0.74 });
        const translucent = pick();
        other.setAttribute({ fillOpacity: 0.75 });
        const opaque = pick();
        other.setAttribute({ visible: false });
        const hiddenAgain = pick();
        reads = 0;
        base.setAttribute({ occluder: false });
        base.setData([() => 0.125, domain, domain]);
        board.update();
        const empty = { pick: pick(), covered: layer.depth().id.some(Boolean), reads };
        base.setAttribute({ occluder: true });
        const restored = pick(), before = layer.depth();
        other.setAttribute({ visible: true, occluder: false });
        z = 4;
        board.update();
        const expanded = { key: layer.depth().key !== before.key, pick: pick() };
        const result = { ids: [base.id, other.id], hidden, revealed, translucent, opaque,
            hiddenAgain, empty, restored, expanded };
        JXG.JSXGraph.freeBoard(board);
        return result;
    });
    const [base, other] = stats.ids;
    assert.deepEqual(stats.hidden, { same: true, pick: base, fresh: true, reads: 0, draws: 0, bytes: 0 });
    assert.deepEqual(stats.revealed, { pick: other, uploaded: true, changed: true });
    assert.equal(stats.translucent, base);
    assert.equal(stats.opaque, other);
    assert.equal(stats.hiddenAgain, base);
    assert.deepEqual(stats.empty, { pick: null, covered: false, reads: 0 });
    assert.equal(stats.restored, base);
    assert.deepEqual(stats.expanded, { key: true, pick: base });
    assert.deepEqual(p.errors, []);
});
