/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Compare the visible pixel, picked element and surface-bound overlays using the built scripts.
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page } from './helpers.js';

async function overlap(redFirst) {
    const board = JXG.JSXGraph.initBoard('board', {
        renderer: 'svg', boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false,
        showNavigation: false, showCopyright: false
    });
    try {
        const view = JXG.GL3D.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        const layer = view.glLayer();
        const plane = (z, r, slope) => [(x) => z + slope * x, [-r, r], [-r, r]];
        const surfaces = {};
        for (const name of redFirst ? ['red', 'green'] : ['green', 'red']) {
            surfaces[name] = view.create('glsurface3d', plane(0, 1, 0), {
                resolution: 8, lighting: false, wire: { visible: false },
                colorMap: name === 'red' ? '#ff0000' : '#00ff00'
            });
        }
        for (let i = 0; i < 120 && layer.mode === 'pending'; i++) await new Promise(requestAnimationFrame);
        const { red, green } = surfaces, { gl } = layer;
        if (!gl) throw Error('Expected WebGL, got ' + layer.mode);
        const results = [];
        // Each sloping plane changes height by 0.005 per CSS pixel. An offset of -1
        // should bridge the smaller gap only, even at the preview's reduced resolutions.
        for (const [name, redZ, greenZ, r, offset, slope, expected] of [
            ['central', 0, 0.01, 3, 0, 0, 'green'],
            ['parallel', 0.1, 0.10001, 1, 0, 0, 'green'],
            ['tie', 0, 0, 1, 0, 0, redFirst ? 'red' : 'green'],
            ['pull forward', 0, 0, 1, -1, 0, 'green'],
            ['push back', 0, 0, 1, 1, 0, 'red'],
            ['slope', 0, -0.002, 1, -1, 0.5, 'green'],
            ['separated', 0, -0.008, 1, -1, 0.5, 'red']
        ]) {
            view.setAttribute({ projection: name === 'central' ? 'central' : 'parallel' });
            red.setData(plane(redZ, r, slope));
            green.setData(plane(greenZ, r, slope));
            green.setAttribute({ polygonOffset: offset });
            for (const phase of ['rest', 'motion', 'settled']) {
                layer.setMotion(phase === 'motion');
                // Exercise reduced GPU readback separately from the CPU motion pass.
                if (phase === 'rest' && slope) layer.pickScale = 0.5;
                board.update();
                layer.render();
                const rgba = new Uint8Array(4);
                gl.readPixels(layer.canvas.width / 2, layer.canvas.height / 2 - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                const hit = view.pick([160, 160])?.element;
                results.push({
                    name, phase, expected, rgba: [...rgba], source: layer.depth().source,
                    picked: hit === red ? 'red' : hit === green ? 'green' : null,
                    redHidden: view.isOccluded(red.F(0, 0), { on: red }),
                    greenHidden: view.isOccluded(green.F(0, 0), { on: green })
                });
            }
        }
        return { mode: layer.mode, results };
    } finally {
        JXG.JSXGraph.freeBoard(board);
    }
}

for (const mode of ['webgl2', 'webgl1']) {
    test(mode + ' colour, picks and overlays agree in both draw orders through motion', async (t) => {
        const browser = await launch();
        t.after(() => browser.close());
        const p = await page(browser);
        if (mode === 'webgl1') await p.evaluate(() => {
            const get = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                return type === 'webgl2' ? null : get.call(this, type, ...args);
            };
        });
        await p.setContent('<!doctype html><div id="board" style="width:320px;height:320px"></div>');
        for (const script of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
            await p.addScriptTag({ path: join(ROOT, 'distrib', script) });
        }
        for (const redFirst of [true, false]) {
            const frame = await p.evaluate(overlap, redFirst);
            assert.equal(frame.mode, mode);
            assert.deepEqual(p.errors, []);
            for (const row of frame.results) {
                const { expected, phase } = row;
                const detail = (redFirst ? 'red first ' : 'green first ') + JSON.stringify(row);
                assert.equal(row.source, phase === 'motion' ? 'cpu' : 'gpu', detail);
                assert.deepEqual(row.rgba, expected === 'red' ? [255, 0, 0, 255] : [0, 255, 0, 255], detail);
                assert.equal(row.picked, expected, detail);
                assert.equal(row.redHidden, expected !== 'red', detail);
                assert.equal(row.greenHidden, expected !== 'green', detail);
            }
        }
    });
}
