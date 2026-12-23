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

    for (const [renderer, cpu] of [['svg', true], ['svg', false], ['canvas', true]]) {
        const result = await p.evaluate(async ({ renderer, cpu }) => {
            const { install } = await import('/extensions/surface/gl3d/index.js');
            const gl = install(JXG);
            gl.GLBudget.max = cpu ? 0 : 1;
            const board = JXG.JSXGraph.initBoard('board', {
                renderer, boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false, showNavigation: false, showCopyright: false
            });
            const slider = board.create('slider', [[-1, -1.4], [1, -1.4], [-0.5, -0.25, 0.5]], { snapWidth: 0.25 });
            const view = gl.createSurfaceView(board, { camera: { azimuth: 0, elevation: 0.8 } });
            const parents = [(x) => x / 2 + slider.Value(), [-1, 1], [-1, 1]];
            const native = view.create('functiongraph3d', parents, { type: 'wireframe', stepsU: 2, stepsV: 2 });
            // The board updates in creation order. Both lines need the new depth on the same frame.
            const line = (v) => v.create('line3d', [[-0.3, 0, 0], [0.3, 0, 0]], { occlusion: { dash: [4, 3] } });
            const early = line(view);
            let reads = 0;
            // On a canvas board the renderer option selects a native graph. Request
            // glsurface3d directly to exercise its CPU dataKey and contour path here.
            const canvas = renderer === 'canvas';
            const surface = view.create(canvas ? 'glsurface3d' : 'functiongraph3d', parents, {
                ...(canvas ? {} : { renderer: 'webgl' }), resolution: 8, wireframe: { lines: 3 },
                dataKey: () => { reads++; return slider.Value(); }
            });
            const late = line(view);
            const contours = view.create('contour3d', [surface], { levels: [0], occlusion: false });
            const ready = async (layer) => {
                const start = performance.now();
                while (layer.mode === 'pending') {
                    if (performance.now() - start > 10000) throw Error('Timed out waiting for GL3D');
                    await new Promise(requestAnimationFrame);
                }
            };
            await ready(view.glLayer());
            // The other view shares the board and slider, but its plane moves the opposite way.
            const other = gl.createSurfaceView(board, { camera: { azimuth: 0, elevation: 0.8 } });
            const opposite = line(other);
            let otherReads = 0;
            other.create('glsurface3d', [() => -slider.Value(), [-1, 1], [-1, 1]], {
                resolution: 4, wireframe: { lines: 3 },
                dataKey: () => { otherReads++; return slider.Value(); }
            });
            await ready(other.glLayer());
            board.update();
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
                    lines: [early, late, opposite].map((l) => l.occlusionStats),
                    pickError: hit && Math.hypot(hit.xyz[0], hit.xyz[1], hit.xyz[2] - z)
                };
            };
            const before = snapshot(), version = surface.version;
            reads = otherReads = 0;
            slider.setValue(0.25);
            board.update();
            const after = snapshot(), keyReads = [reads, otherReads];
            const mesh = surface.mesh();
            view.setView(3.5, 0.8);
            board.update();
            const reused = mesh === surface.mesh(), builds = surface.version - version;

            // The single-function parametric overload shares one evaluation across
            // XYZ during sampling. Its last point might be the next mesh's first.
            let calls = 0;
            const vector = (u, v) => { calls++; return [u, v, slider.Value()]; };
            const parametric = canvas
                ? view.create('glsurface3d', [
                    (u) => u, (u, v) => v, (u, v) => vector(u, v)[2], [-1, 1], [-1, 1]
                ], { visible: false, resolution: 4 })
                : view.create('parametricsurface3d', [vector, [-1, 1], [-1, 1]], {
                    renderer: 'webgl', visible: false, resolution: 4
                });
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
            const modes = [view.glLayer().mode, other.glLayer().mode];
            JXG.JSXGraph.freeBoard(board);
            return { modes, before, after, keyReads, reused, builds, staticCalls, first, live, resampled, sampleCalls, replacement };
        }, { renderer, cpu });
        assert.deepEqual(p.errors, []);
        assert.match(result.modes[0], cpu ? /^cpu$/ : /^webgl[12]$/);
        assert.equal(result.modes[1], 'cpu');
        for (const [frame, z] of [[result.before, -0.25], [result.after, 0.25]]) {
            assert.equal(frame.native, z);
            assert.equal(frame.analytic, z);
            assert.equal(frame.sampled, z, JSON.stringify(frame));
            assert.equal(frame.contourX, -2 * z);
            assert.equal(frame.occluded, z > 0);
            const [early, late, opposite] = frame.lines;
            assert.deepEqual(early, late, 'lines created before and after the surface agree on the first frame');
            assert.ok((z > 0 ? early.hidden : early.visible) > 50);
            assert.ok((z > 0 ? opposite.visible : opposite.hidden) > 50, 'independent depth in a second view');
            assert.ok(frame.pickError !== null && frame.pickError < 0.02, JSON.stringify(frame));
        }
        assert.deepEqual(result.keyReads, [1, 1], 'evaluate each key once per board update');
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
