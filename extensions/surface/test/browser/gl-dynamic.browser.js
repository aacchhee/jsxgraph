// Exercise GL3D against the core alone, with an ordinary JSXGraph slider.
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

test('glsurface3d dataKey keeps the mesh, contours and picks in sync with a slider', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, null);
    await p.route('**/dynamic.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script src="/distrib/jsxgraphcore.js"></script>' +
            '<div id="board" style="width:320px;height:320px;position:relative"></div>'
    }));
    await p.goto(server.url + '/dynamic.html');

    for (const cpu of [true, false]) {
        const result = await p.evaluate(async (cpu) => {
            const { install } = await import('/extensions/surface/gl3d/index.js');
            const gl = install(JXG);
            gl.GLBudget.max = cpu ? 0 : 1;
            const board = JXG.JSXGraph.initBoard('board', {
                boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false, showNavigation: false, showCopyright: false
            });
            const slider = board.create('slider', [[-1, -1.4], [1, -1.4], [-0.5, -0.25, 0.5]], { snapWidth: 0.25 });
            const view = gl.createSurfaceView(board, { camera: { azimuth: 0, elevation: 0.8 } });
            const parents = [(x) => x / 2 + slider.Value(), [-1, 1], [-1, 1]];
            const native = view.create('functiongraph3d', parents, { type: 'wireframe', stepsU: 2, stepsV: 2 });
            let reads = 0;
            const surface = view.create('functiongraph3d', parents, {
                renderer: 'webgl', resolution: 8, wireframe: { lines: 3 },
                dataKey: () => { reads++; return slider.Value(); }
            });
            const contours = view.create('contour3d', [surface], { levels: [0], occlusion: false });
            const layer = view.glLayer();
            const start = performance.now();
            while (layer.mode === 'pending') {
                if (performance.now() - start > 10000) throw Error('Timed out waiting for GL3D');
                await new Promise(requestAnimationFrame);
            }
            const snapshot = () => {
                const z = slider.Value(), q = view.project3DTo2D([0, 0, z]);
                const pixel = [board.origin.scrCoords[1] + board.unitX * q[1] / q[0],
                    board.origin.scrCoords[2] - board.unitY * q[2] / q[0]];
                // A refined pick can mask a stale depth buffer by re-evaluating F.
                const hit = view.pick(pixel, { refine: false }), mesh = surface.mesh();
                const middle = (mesh.nv / 2) * (mesh.nu + 1) + mesh.nu / 2;
                return {
                    native: native.points[1][1][3],
                    analytic: surface.F(0, 0)[2],
                    sampled: mesh.positions[3 * middle + 2],
                    contourX: contours.path('surface', 0).find(Boolean)[0],
                    occluded: view.isOccluded([0, 0, 0]),
                    pickError: hit && Math.hypot(hit.xyz[0], hit.xyz[1], hit.xyz[2] - z)
                };
            };
            const before = snapshot(), version = surface.version;
            reads = 0;
            slider.setValue(0.25);
            board.update();
            const after = snapshot(), keyReads = reads;
            const mesh = surface.mesh();
            view.setView(3.5, 0.8);
            board.update();
            const reused = mesh === surface.mesh(), builds = surface.version - version;

            // The single-function parametric overload shares one evaluation across
            // XYZ during sampling. Its last point might be the next mesh's first.
            let calls = 0;
            const parametric = view.create('parametricsurface3d', [
                (u, v) => { calls++; return [u, v, slider.Value()]; }, [-1, 1], [-1, 1]
            ], { renderer: 'webgl', visible: false, resolution: 4 });
            calls = 0;
            board.update();
            const staticCalls = calls;
            parametric.setAttribute({ dataKey: () => slider.Value() });
            const first = parametric.F(-1, -1)[2];
            slider.setValue(0);
            const live = parametric.F(-1, -1)[2];
            slider.setValue(-0.25);
            calls = 0;
            board.update();
            const resampled = parametric.mesh().positions[2];
            const sampleCalls = calls;

            // Explicit replacement already samples the current key.
            const oldVersion = surface.version;
            slider.setValue(0);
            surface.setData([() => 0.5, [-1, 1], [-1, 1]]);
            board.update();
            const replacement = { z: surface.mesh().positions[2], builds: surface.version - oldVersion };
            const mode = layer.mode;
            JXG.JSXGraph.freeBoard(board);
            return { mode, before, after, keyReads, reused, builds, staticCalls, first, live, resampled, sampleCalls, replacement };
        }, cpu);
        assert.deepEqual(p.errors, []);
        assert.match(result.mode, cpu ? /^cpu$/ : /^webgl[12]$/);
        for (const [frame, z] of [[result.before, -0.25], [result.after, 0.25]]) {
            assert.equal(frame.native, z);
            assert.equal(frame.analytic, z);
            assert.equal(frame.sampled, z, JSON.stringify(frame));
            assert.equal(frame.contourX, -2 * z);
            assert.equal(frame.occluded, z > 0);
            assert.ok(frame.pickError !== null && frame.pickError < 0.02, JSON.stringify(frame));
        }
        assert.equal(result.keyReads, 1, 'evaluate the key once per board update');
        assert.equal(result.builds, 1, 'rebuild once per slider change');
        assert.equal(result.reused, true, 'camera-only updates reuse the mesh');
        assert.equal(result.staticCalls, 0, 'no probes on a cached surface without a dataKey');
        assert.equal(result.first, 0.25);
        assert.equal(result.live, 0, 'a repeat query at the same (u, v) uses the current function');
        assert.equal(result.resampled, -0.25, 'the first re-sampled point uses the current function');
        assert.equal(result.sampleCalls, 25 + 20 + 20 + 16, 'one vector call per vertex and edge midpoint');
        assert.deepEqual(result.replacement, { z: 0.5, builds: 1 });
    }
});
