/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page } from './helpers.js';

test('GL3D applies style changes on the first board update', async (t) => {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="width:320px;height:320px"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    }
    const result = await p.evaluate(async () => {
        const board = JXG.JSXGraph.initBoard('board', {
            renderer: 'svg', boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false,
            showNavigation: false, showCopyright: false
        });
        const view = JXG.GL3D.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        const box = view.create('glbox3d', []);
        const plane = view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], {
            resolution: 8, lighting: false, wire: { visible: false }, colorMap: () => [255, 0, 0]
        });
        const layer = view.glLayer();
        if (layer.mode === 'pending') await new Promise((resolve) => board.on('glmode', resolve));
        if (!layer.live) throw Error('A WebGL context is required');
        const gl = layer.gl, depth = layer.depth(), mesh = plane.mesh();
        const pixel = () => {
            const rgba = new Uint8Array(4);
            gl.readPixels(160, 160, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
            return [...rgba];
        };
        const uploads = [], triangles = [];
        const bufferData = gl.bufferData.bind(gl), drawElements = gl.drawElements.bind(gl);
        gl.bufferData = (target, data, ...args) => {
            uploads.push(data.byteLength);
            bufferData(target, data, ...args);
        };
        gl.drawElements = (mode, count, ...args) => {
            if (mode === gl.TRIANGLES) triangles.push(count);
            drawElements(mode, count, ...args);
        };
        const sample = (edit) => {
            uploads.length = triangles.length = 0;
            edit();
            return { uploads: [...uploads], triangles: [...triangles] };
        };
        const initial = sample(() => layer.render()), before = pixel();
        const blue = () => [0, 0, 255];
        const changed = sample(() => plane.setAttribute({ colorMap: blue })), after = pixel();
        const repeated = sample(() => plane.setAttribute({ colorMap: blue }));
        const walls = [
            { fillColor: 'none' }, { fillColor: '#ff0000' }, { fillColor: '#00ff00' },
            { fillOpacity: 0 }, { fillOpacity: 1 }
        ].map((attrs) => sample(() => box.setAttribute(attrs)));
        const reused = plane.mesh() === mesh && layer.depth() === depth;
        JXG.JSXGraph.freeBoard(board);
        return { initial, before, changed, after, repeated, walls, reused };
    });
    assert.deepEqual(p.errors, []);
    await t.test('replacing a callback updates only the colour buffer', () => {
        assert.deepEqual(result.before, [255, 0, 0, 255]);
        assert.deepEqual(result.after, [0, 0, 255, 255]);
        assert.deepEqual(result.changed.uploads, [9 * 9 * 3 * Float32Array.BYTES_PER_ELEMENT]);
        assert.deepEqual(result.repeated, { uploads: [], triangles: [] });
    });
    await t.test('only filled walls draw triangles and only restoration uploads indices', () => {
        const walls = (sample) => sample.triangles.includes(18);
        assert.ok(walls(result.initial));
        assert.ok(result.walls.every((s) => s.triangles.includes(6 * 8 * 8)), 'redraw on every edit');
        assert.deepEqual(result.walls.map(walls), [false, true, true, false, true]);
        const indices = 18 * Uint16Array.BYTES_PER_ELEMENT;
        assert.deepEqual(result.walls.map((s) => s.uploads), [[], [indices], [], [], [indices]]);
    });
    assert.ok(result.reused, 'style edits preserve surface geometry and depth');
});
