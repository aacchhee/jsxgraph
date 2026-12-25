/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global JXG */
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page } from './helpers.js';

test('decimal z clipping agrees in colour, GPU picking and motion depth', async (t) => {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="width:320px;height:320px"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    }
    const cases = await p.evaluate(async () => {
        const board = JXG.JSXGraph.initBoard('board', {
            renderer: 'svg', boundingbox: [-1.6, 1.6, 1.6, -1.6],
            axis: false, showNavigation: false, showCopyright: false
        });
        try {
            const view = JXG.GL3D.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } }),
                plane = (z) => [() => z, [-1, 1], [-1, 1]],
                surface = view.create('glsurface3d', plane(0), {
                    resolution: 8, colorMap: '#ff0000', lighting: false, wire: { visible: false }
                }),
                layer = view.glLayer();
            if (layer.mode === 'pending') await new Promise((resolve) => board.on('glmode', resolve));
            const gl = layer.gl;
            function measure(zClip) {
                surface.setAttribute({ zClip });
                board.update();
                layer.render();
                const pixels = new Uint8Array(320 * 320 * 4),
                    center = (160 * 320 + 160) * 4;
                gl.readPixels(0, 0, 320, 320, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                let painted = 0;
                for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) painted++;
                const frames = [false, true, false].map((moving) => {
                    layer.setMotion(moving);
                    board.update();
                    const { source, id } = layer.depth();
                    return {
                        source,
                        coverage: id.reduce((n, value) => n + (value > 0), 0),
                        picked: view.pick([160, 160])?.element === surface,
                        occluded: view.isOccluded([0, 0, -0.3])
                    };
                });
                return { rgba: [...pixels.slice(center, center + 4)], painted, frames, bounds: surface.dataBounds() };
            }
            const results = [];
            for (const projection of ['parallel', 'central']) {
                view.setAttribute({ projection });
                if (projection === 'central') view.setView(0.9, 1);
                for (const z of [0.1, -0.1]) {
                    surface.setData(plane(z));
                    const clip = [-0.1, 0.1],
                        full = measure(false),
                        explicit = measure(clip),
                        auto = measure('auto');
                    const outside = new Float32Array([z]);
                    new Uint32Array(outside.buffer)[0]++;
                    surface.setData(plane(outside[0]));
                    results.push({ projection, z, full, explicit, auto, outside: measure(clip) });
                }
            }
            return results;
        } finally {
            JXG.JSXGraph.freeBoard(board);
        }
    });
    assert.deepEqual(p.errors, []);
    for (const { projection, z, full, explicit, auto, outside } of cases) {
        const label = projection + ' at ' + z;
        assert.deepEqual(full.rgba, [255, 0, 0, 255], label);
        assert.deepEqual(full.frames.map((f) => f.source), ['gpu', 'cpu', 'gpu'], label);
        assert.ok(full.frames.every((f) => f.picked && f.occluded && f.coverage > 0), label);
        assert.deepEqual(explicit, full, label + ' (explicit)');
        assert.deepEqual(auto, full, label + ' (auto)');
        assert.equal(outside.bounds, null, label);
        assert.equal(outside.painted, 0, label);
        assert.ok(outside.frames.every((f) => !f.picked && !f.occluded && !f.coverage), label);
    }
});
