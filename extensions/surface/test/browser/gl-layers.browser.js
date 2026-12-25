// Run with JXG_BROWSER=firefox or webkit to exercise another Playwright browser.
/* global JXG */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, launch, nextFrame, page, skipUnlessPlaywright } from './helpers.js';

const engine = process.env.JXG_BROWSER || 'chromium';

async function launchEngine() {
    if (engine === 'chromium') return launch();
    const pw = process.env.JXG_TEST_PLAYWRIGHT
        ? await import(process.env.JXG_TEST_PLAYWRIGHT)
        : createRequire(import.meta.url)('playwright');
    return (pw[engine] ?? pw.default[engine]).launch({
        executablePath: process.env[engine.toUpperCase()],
        headless: engine !== 'firefox' || !process.env.DISPLAY
    });
}

function mount({ forceWebGL1, renderer = 'svg' }) {
    if (forceWebGL1) {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (name, ...args) {
            return name === 'webgl2' ? null : getContext.call(this, name, ...args);
        };
    }
    const board = JXG.JSXGraph.initBoard('board', {
        renderer, boundingbox: [0, 160, 320, 0], axis: false,
        showNavigation: false, showCopyright: false, screenshot: { scale: 1 }
    });
    const plane = { visible: false, type: 'wireframe' };
    function surface(left, color, options) {
        const view = board.create('view3d', [
            [left, 20], [280 - left, 120], [[-1, 1], [-1, 1], [-1, 1]]
        ], { axesPosition: 'none', xPlaneRear: plane, yPlaneRear: plane, zPlaneRear: plane, ...options });
        view.setView(0, Math.PI / 2);
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], {
            resolution: 8, lighting: false, wire: { visible: false }, colorMap: () => color
        });
        return view;
    }
    function stripe(left, right, fillColor, layer) {
        return board.create('polygon', [[left, 30], [right, 30], [right, 130], [left, 130]], {
            layer, fillColor, fillOpacity: 1, vertices: { visible: false }, borders: { visible: false }
        });
    }
    // Deliberately create the two views in reverse paint order.
    const blue = surface(120, [0, 0, 255], { webglLayer: 4 });
    const red = surface(40, [255, 0, 0]);
    const green = stripe(80, 200, '#00ff00', 2);
    const magenta = stripe(200, 280, '#ff00ff', 6);
    window.scene = { board, blue, red, green, magenta, layers: [red.glLayer(), blue.glLayer()] };
    board.update();
}

// Decode screenshots in the browser, avoiding engine-specific PNG formats.
async function checkPixels(p, png, expected, label) {
    const pixels = await p.evaluate(async (src) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 320, 160);
        return [60, 100, 160, 240].map((x) => [...ctx.getImageData(x, 80, 1, 1).data]);
    }, png.toString('base64'));
    assert.deepEqual(pixels, expected, label);
}

async function checkOrder(t, p, moved) {
    const red = [255, 0, 0, 255], green = [0, 255, 0, 255];
    const blue = [0, 0, 255, 255], magenta = [255, 0, 255, 255];
    const expected = moved ? [red, red, red, magenta] : [red, green, blue, magenta];
    await nextFrame(p);
    const screen = () => p.locator('#board').screenshot();
    await checkPixels(p, await screen(), expected, 'screen');
    const result = await p.evaluate(() => {
        const { board, layers, green, magenta } = window.scene;
        const renderer = board.renderer;
        const uri = renderer.dumpToDataURI();
        const xml = new DOMParser().parseFromString(atob(uri.split(',')[1]), 'image/svg+xml');
        const names = new Map([
            [green.rendNode.id, 'green'], [magenta.rendNode.id, 'magenta'],
            [layers[0].snapshotURL, 'red'], [layers[1].snapshotURL, 'blue']
        ]);
        const order = Array.from(xml.querySelectorAll('image, polygon'), (node) =>
            names.get(node.localName === 'image' ? node.getAttribute('href') : node.id)
        ).filter(Boolean);
        return {
            order,
            exported: xml.querySelectorAll('image').length,
            stray: !!xml.querySelector('canvas, img.jxg-gl-snapshot'),
            live: renderer.svgRoot.querySelectorAll('image').length,
            hosts: layers.map((l) => renderer.layer.indexOf(l.canvas.closest('foreignObject')?.parentNode))
        };
    });
    assert.deepEqual(result, {
        order: moved ? ['green', 'blue', 'red', 'magenta'] : ['red', 'green', 'blue', 'magenta'],
        exported: 2, stray: false, live: 0, hosts: [moved ? 5 : 0, 4]
    });
    await p.evaluate(() => window.scene.board.renderer.dumpToCanvas('out', 320, 160));
    await checkPixels(p, await p.locator('#out').screenshot(), expected, 'dumpToCanvas');
    await p.evaluate(() => {
        const { board } = window.scene;
        document.getElementById('shot').removeAttribute('src');
        board.renderer.screenshot(board, 'shot', true);
    });
    await p.waitForFunction(() => document.getElementById('shot').naturalWidth > 0);
    await checkPixels(p, await p.locator('#shot').screenshot(), expected, 'screenshot');

    // Printing both a live canvas and its snapshot doubles the opacity of translucent surfaces.
    await p.emulateMedia({ media: 'print' });
    const snapshotsOnly = await p.evaluate(async () => {
        window.dispatchEvent(new Event('beforeprint'));
        const { layers } = window.scene;
        await Promise.all(layers.map((layer) => layer.img.decode()));
        return layers.every(({ canvas, img }) =>
            [...canvas.parentNode.querySelectorAll('canvas')].every((c) => getComputedStyle(c).display === 'none') &&
            !img.hidden);
    });
    assert.ok(snapshotsOnly, 'only the print snapshots are visible');
    await checkPixels(p, await screen(), expected, 'beforeprint');
    await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await p.emulateMedia({ media: 'screen' });

    if (engine === 'chromium') {
        const pdf = await p.pdf({ width: '320px', height: '160px', printBackground: true });
        const raster = spawnSync('pdftoppm', ['-singlefile', '-png', '-r', '96', '-'], { input: pdf });
        if (raster.error?.code === 'ENOENT') t.diagnostic('Install pdftoppm to compare printed pixels');
        else {
            assert.equal(raster.status, 0, String(raster.stderr));
            await checkPixels(p, raster.stdout, expected, 'printed PDF');
        }
    }
    await checkPixels(p, await screen(), expected, 'afterprint');
    assert.deepEqual(p.errors, []);
}

// Exercise WebKit's extra presentation step in Chromium CI as well.
test('the canvas board interleaves two pictures with its own polygons', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const browser = await launchEngine();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<div id="board" style="width:320px;height:160px;position:relative"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    }
    await p.evaluate(mount, { renderer: 'canvas' });
    await p.waitForFunction(() => window.scene.layers.every((l) => l.live));
    const red = [255, 0, 0, 255], green = [0, 255, 0, 255],
        blue = [0, 0, 255, 255], magenta = [255, 0, 255, 255];
    const screen = () => p.locator('#board').screenshot();
    await checkPixels(p, await screen(), [red, green, blue, magenta], 'initial');
    await p.evaluate(() => window.scene.red.setAttribute({ webglLayer: 5 }) && true);
    await checkPixels(p, await screen(), [red, red, red, magenta], 'moved');
    await p.evaluate(() => window.scene.red.glLayer().picture.setAttribute({ visible: false }) && true);
    await checkPixels(p, await screen(), [[255, 255, 255, 255], green, blue, magenta], 'hidden');
});

const cases = [['webgl2', false], ['webgl1', false]];
if (engine === 'chromium') cases.push(['webgl2', true]);
for (const [mode, copy] of cases) {
    const name = engine + ' ' + mode + (copy ? ' via 2D canvas' : '') + ' paints View3D layers in SVG order on screen, export and print';
    test(name, { timeout: 60000 }, async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const browser = await launchEngine();
        t.after(() => browser.close());
        const p = await page(browser);
        await p.setContent(`<!doctype html><style>
            body { margin: 0 }
            #board { width: 320px; height: 160px; position: relative }
            @media print { #out, #shot { display: none } }
            </style><div id="board"></div><canvas id="out"></canvas><img id="shot">`);
        if (engine !== 'chromium') {
            const supported = await p.evaluate((type) =>
                !!document.createElement('canvas').getContext(type), mode === 'webgl1' ? 'webgl' : mode);
            if (!supported) return t.skip(engine + ' has no ' + mode + ' context');
        }
        for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
            await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
        }
        if (copy) await p.evaluate(() => { document.getCSSCanvasContext = () => {}; });
        await p.evaluate(mount, { forceWebGL1: mode === 'webgl1' });
        await p.waitForFunction(() => window.scene.layers.every((l) => l.mode !== 'pending'));
        assert.deepEqual(await p.evaluate(() => window.scene.layers.map((l) => l.mode)), [mode, mode]);
        if (copy) assert.equal(await p.locator('canvas.jxg-gl-frame').count(), 2);
        await checkOrder(t, p, false);
        await p.evaluate(() => { window.scene.red.setAttribute({ webglLayer: 5 }); });
        await checkOrder(t, p, true);
    });
}

async function openBoard(t) {
    const browser = await launchEngine();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="position:relative;width:500px;height:500px"></div>');
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    }
    return p;
}

test('default View3D walls and axes paint behind WebGL while foreground lines stay above', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await openBoard(t);
    await p.evaluate(() => {
        const board = JXG.JSXGraph.initBoard('board', {
            boundingbox: [-8, 8, 8, -8], showCopyright: false, showNavigation: false
        });
        const view = board.create('view3d', [[-5, -5], [10, 10], [[-3, 3], [-3, 3], [-3, 3]]], {});
        view.setView(1, 0.45);
        view.create('glsurface3d', [(x, y) => 1.5 * Math.sin(x) * Math.cos(y), [-3, 3], [-3, 3]], {
            colorMap: '#2060c0', lighting: false, wire: { visible: false }
        });
        const line = view.create('line3d', [[-3, -3, 2.8], [3, 3, 2.8]], {
            strokeColor: '#ff00ff', strokeWidth: 6, point1: { visible: false }, point2: { visible: false }
        });
        window.scene = { board, view, line };
        board.update();
    });
    await p.waitForFunction(() => window.scene.view.glLayer().live);
    await p.evaluate(() => window.scene.board.update());
    const screen = () => p.locator('#board').screenshot();
    const actual = await screen();
    await p.evaluate(() => {
        const { board, line } = window.scene;
        for (const el of board.objectsList) {
            // The reference image contains just the picture and the foreground line.
            if (el.rendNode && el !== line.element2D && el !== window.scene.view.glLayer().picture)
                el.rendNode.style.visibility = 'hidden';
        }
    });
    const clean = await screen();
    const counts = await p.evaluate(async (shots) => {
        const pixels = async (data) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + data;
            await img.decode();
            const ctx = new OffscreenCanvas(500, 500).getContext('2d');
            ctx.drawImage(img, 0, 0);
            return ctx.getImageData(0, 0, 500, 500).data;
        };
        const [a, b] = await Promise.all(shots.map(pixels));
        let blue = 0, changed = 0, line = 0;
        for (let i = 0; i < a.length; i += 4) {
            if (a[i] > 240 && a[i + 1] < 15 && a[i + 2] > 240) line++;
            if (b[i] !== 32 || b[i + 1] !== 96 || b[i + 2] !== 192) continue;
            blue++;
            if ([0, 1, 2].some((k) => Math.abs(a[i + k] - b[i + k]) > 8)) changed++;
        }
        return { blue, changed, line };
    }, [actual, clean].map((png) => png.toString('base64')));
    assert.ok(counts.blue > 40000 && counts.changed < counts.blue * 0.01, JSON.stringify(counts));
    assert.ok(counts.line > 950, JSON.stringify(counts));
    assert.deepEqual(p.errors, []);
});

test('only unassigned View3D decorations move, only while the view has a GL surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await openBoard(t);
    const states = await p.evaluate(async () => {
        const board = JXG.JSXGraph.initBoard('board', { showCopyright: false, showNavigation: false });
        const parents = [[-2, -2], [4, 4], [[-1, 1], [-1, 1], [-1, 1]]];
        const other = board.create('view3d', parents, {});
        const view = board.create('view3d', parents, {
            webglLayer: 3, xAxis: { layer: 8 }, yPlaneRear: { polyhedron: { layer: 7 } },
            zPlaneRear: { type: 'wireframe' }
        });
        const { xAxis, yAxis, xPlaneRear, yPlaneRear, zPlaneRear } = view.defaultAxes;
        const items = [xAxis, yAxis, xPlaneRear.polyhedron.faces[0], yPlaneRear.polyhedron.faces[0],
            zPlaneRear.mesh3d, other.defaultAxes.yAxis];
        const nodes = items.map((el) => (el.element2D || el).rendNode);
        const groups = board.renderer.layer;
        const layers = () => nodes.map((n) => groups.indexOf(n.parentNode));
        const before = layers();
        const s = view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        for (let i = 0; i < 120 && view.glLayer().mode === 'pending'; i++) await new Promise(requestAnimationFrame);
        if (!view.glLayer().live) throw Error('Expected WebGL, got ' + view.glLayer().mode);
        board.update();
        const host = view.glLayer().canvas.closest('foreignObject');
        const behind = nodes.map((n) => !!(n.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING));
        const index = groups.indexOf(host.parentNode);
        yAxis.setAttribute({ layer: 6 });
        board.removeObject(s);
        board.update();
        return { before, behind, index, after: layers() };
    });
    assert.deepEqual(states.before, [8, 12, 12, 7, 1, 12]);
    assert.equal(states.index, 3);
    assert.deepEqual(states.behind, [false, true, true, false, true, false]);
    assert.deepEqual(states.after, [8, 6, 12, 7, 1, 12]);
    assert.deepEqual(p.errors, []);
});
