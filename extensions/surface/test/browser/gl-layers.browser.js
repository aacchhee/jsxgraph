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

function mount(forceWebGL1) {
    if (forceWebGL1) {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (name, ...args) {
            return name === 'webgl2' ? null : getContext.call(this, name, ...args);
        };
    }
    const board = JXG.JSXGraph.initBoard('board', {
        renderer: 'svg', boundingbox: [0, 160, 320, 0], axis: false,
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
        await p.evaluate(mount, mode === 'webgl1');
        await p.waitForFunction(() => window.scene.layers.every((l) => l.mode !== 'pending'));
        assert.deepEqual(await p.evaluate(() => window.scene.layers.map((l) => l.mode)), [mode, mode]);
        if (copy) assert.equal(await p.locator('canvas.jxg-gl-frame').count(), 2);
        await checkOrder(t, p, false);
        await p.evaluate(() => { window.scene.red.setAttribute({ webglLayer: 5 }); });
        await checkOrder(t, p, true);
    });
}
