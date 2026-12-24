/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, nextFrame, page, ROOT, skipUnlessPlaywright } from '../browser/helpers.js';
import { join } from 'node:path';

const cameras = [[0.72, 0.83], [1.21, 0.67]];

async function picture(browser, kind, mode, axes) {
    const p = await page(browser);
    try {
        await p.setContent('<!doctype html><style>body{margin:0}#box{position:relative;width:500px;height:500px}</style><div id="box"></div>');
        for (const bundle of ['jsxgraphcore', 'jsxgraph-gl3d']) {
            await p.addScriptTag({ path: join(ROOT, 'distrib', bundle + '.js') });
        }
        const setup = await p.evaluate(({ kind, mode, axes }) => {
            const board = JXG.JSXGraph.initBoard('box', {
                boundingbox: [-4, 4, 4, -4], showNavigation: false, showCopyright: false
            });
            const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]], { fills: mode, ...(axes ? {} : { axesPosition: 'none' }) });
            const r = [-1.5, 1.5];
            const polyhedron = { fillOpacity: 1, strokeWidth: 0 };
            const attr = { type: 'shader', tiling: 'rectangle', stepsU: 4, stepsV: 3, polyhedron };
            let area;
            if (kind === 'solid') {
                const vertices = [], faces = [], colors = [];
                for (let y = 0; y <= 3; y++) {
                    for (let x = 0; x <= 4; x++) {
                        const i = vertices.length;
                        vertices.push([0.75 * x - 1.5, y - 1.5, 0.12 * x - 0.2]);
                        if (x < 4 && y < 3) {
                            faces.push([i, i + 1, i + 6, i + 5]);
                            colors.push('rgb(' + [35 + 45 * x, 35 + 60 * y, 180 - 15 * x] + ')');
                        }
                    }
                }
                area = view.create('polyhedron3d', [vertices, faces], { ...polyhedron, fillColorArray: colors });
            } else if (kind === 'graph') {
                area = view.create('functiongraph3d', [(x, y) => x * y / 4, r, r], attr).polyhedron;
            } else {
                area = view.create('plane3d', [[0, 0, 0], [1, 0, 0.25], [0, 1, 0], r, r],
                    { ...attr, type: 'colormap' }).polyhedron;
            }
            window.scene = { board, view, area };
            return { count: area.faces.length, active: !!view.glLayer(false) };
        }, { kind, mode, axes });
        assert.equal(setup.count, 12);
        assert.equal(setup.active, mode === 'webgl');
        if (setup.active) await p.waitForFunction(() => window.scene.view.glLayer(false).live);
        const results = [];
        for (const camera of cameras) {
            const info = await p.evaluate(([az, el]) => {
                const { view, board, area } = window.scene;
                view.setView(az, el);
                board.update();
                const layer = view.glLayer(false);
                const walls = ['x', 'y', 'z'].map(axis => view.defaultAxes[axis + 'PlaneRear'].polyhedron);
                return {
                    mode: layer?.mode || 'svg',
                    external: [area, ...walls].every(a => a.faces.every(f =>
                        f.element2D.rendNode.getAttribute('opacity') === '0')),
                    samples: area.faceSet().faces.slice(0, 10).map(row => {
                        const c = [1, 0, 0, 0];
                        for (const xyz of row.corners) for (let j = 1; j <= 3; j++) c[j] += xyz[j] / row.corners.length;
                        const q = view.project3DTo2D(c);
                        return [Math.floor(board.origin.scrCoords[1] + board.unitX * q[1]),
                            Math.floor(board.origin.scrCoords[2] - board.unitY * q[2])];
                    })
                };
            }, camera);
            assert.equal(info.external, mode === 'webgl');
            assert.equal(info.samples.length, 10);
            await nextFrame(p);
            const png = await p.locator('#box').screenshot();
            const colors = await p.evaluate(async ({ data, samples }) => {
                const img = new Image();
                img.src = 'data:image/png;base64,' + data;
                await img.decode();
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 500;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0);
                return samples.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3));
            }, { data: png.toString('base64'), samples: info.samples });
            results.push({ ...info, colors });
        }
        assert.deepEqual(p.errors, []);
        return results;
    } finally {
        await p.context().close();
    }
}

async function compare(t, axes) {
    if (skipUnlessPlaywright(t)) return;
    const browser = await launch();
    try {
        const maxima = [];
        for (const kind of ['solid', 'graph', 'plane']) {
            const svg = await picture(browser, kind, 'native', axes);
            const gl = await picture(browser, kind, 'webgl', axes);
            for (const [i, camera] of cameras.entries()) {
                assert.deepEqual(gl[i].samples, svg[i].samples);
                const differences = svg[i].colors.map((rgb, j) =>
                    Math.max(...rgb.map((v, k) => Math.abs(v - gl[i].colors[j][k]))));
                maxima.push(...differences);
                t.diagnostic(JSON.stringify({ kind, axes, camera, svg: svg[i].colors, mode: gl[i].mode, gl: gl[i].colors, differences }));
            }
        }
        assert.equal(maxima.length, 60);
        assert.ok(Math.max(...maxima) <= 16, 'largest channel difference ' + Math.max(...maxima));
    } finally {
        await browser.close();
    }
}

test('WebGL matches the centres of opaque native faces at both cameras', t => compare(t, true));

// A separate measurement distinguishes an overlaid axis from a paint error.
// It never replaces the comparison with the default axes.
test('Diagnostic with only the axes removed at the same centres', t => compare(t, false));
