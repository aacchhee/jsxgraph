// From the directory containing the two built checkouts, pass one checkout path.
// The original gate and both renderer bundles stay unchanged.
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve(process.argv[2]);
const tests = join(root, 'extensions/surface/test');
const { launch, nextFrame, page, ROOT } = await import(pathToFileURL(join(tests, 'browser/helpers.js')));
const cameras = [[0.72, 0.83], [1.21, 0.67]];
async function picture(browser, kind, mode, axes, trial) {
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
            const info = await p.evaluate(([az, el, trial]) => {
                const { view, board, area } = window.scene;
                view.setView(az, el);
                board.update();
                const layer = view.glLayer(false);
                const axis = view.defaultAxes.xAxis;
                if (layer && trial !== 'stock') {
                    for (const d of layer.drawables) {
                        if (d.kind === 'surface') d.occluder = 'auto';
                    }
                    if (trial === 'flag-and-line') JXG.GL3D.occlude(axis, { hide: true });
                    board.update();
                }
                const walls = ['x', 'y', 'z'].map(axis => view.defaultAxes[axis + 'PlaneRear'].polyhedron);
                return {
                    axis: axis.elType,
                    lineOptIn: !!axis.__gl3dOccluded,
                    occluders: layer?.occluders().length,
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
            }, [...camera, trial]);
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

const browser = await launch();
try {
    const svg = await picture(browser, 'graph', 'native', true, 'stock');
    for (const trial of ['stock', 'flag', 'flag-and-line']) {
        const result = await picture(browser, 'graph', 'webgl', true, trial);
        for (const [i, info] of result.entries()) {
            assert.deepEqual(info.samples, svg[i].samples);
            assert.equal(info.mode, 'webgl2');
            const differences = svg[i].colors.map((rgb, j) =>
                Math.max(...rgb.map((v, k) => Math.abs(v - info.colors[j][k]))));
            const { axis, lineOptIn, occluders } = info;
            console.log(JSON.stringify({ trial, camera: cameras[i], axis, lineOptIn, occluders, differences,
                reference: svg[i].colors, observed: info.colors }));
        }
    }
} finally {
    await browser.close();
}
