// Run with a list of built checkouts. Append :webgl for a view that requests WebGL fills.
const { chromium } = require('playwright');
const { resolve } = require('node:path');

async function compare(browser, name, renderer) {
    const [dir, fills] = name.split(':');
    const page = await browser.newPage();
    try {
        await page.route('**/*', route => route.abort());
        await page.setContent('<!doctype html><div id="box" style="width:500px;height:500px"></div>');
        for (const bundle of fills ? ['jsxgraphcore', 'jsxgraph-gl3d'] : ['jsxgraphcore']) {
            await page.addScriptTag({ path: resolve(dir, 'distrib', bundle + '.js') });
        }
        const result = await page.evaluate(async ({ renderer, fills }) => {
            const board = JXG.JSXGraph.initBoard('box', {
                renderer, boundingbox: [-5, 5, 5, -5], showCopyright: false, showNavigation: false
            });
            const view = board.create('view3d', [[-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]],
                fills ? { fills } : {});
            let counts = {}, z = 0;
            const result = {};
            if (fills) {
                const layer = view.glLayer(false);
                for (let i = 0; i < 120 && !layer.live; i++) {
                    await new Promise(requestAnimationFrame);
                }
                if (!layer.live) throw new Error('No live context');
                result.mode = layer.mode;
            }
            function count(k, value) {
                counts[k] = (counts[k] || 0) + 1;
                return value;
            }
            function step(label, act) {
                counts = { height: 0, vertex: 0, color: 0, opacity: 0 };
                act();
                result[label] = counts;
            }
            step('create', () => {
                board.suspendUpdate();
                view.create('functiongraph3d', [
                    (x, y) => count('height', x * y + z), [-1, 1], [-1, 1]
                ], { type: 'shader', tiling: 'rectangle', stepsU: 2, stepsV: 2 });
                view.create('polyhedron3d', [
                    [[-1, -1, 0], [1, -1, 0], () => count('vertex', [1, 1, z]), [-1, 1, 0]],
                    [[0, 1, 2], [0, 2, 3]]
                ], {
                    fillColorArray: [], fillColor: () => count('color', '#123456'),
                    fillOpacity: () => count('opacity', 1)
                });
                board.unsuspendUpdate();
            });
            step('update', () => { z = 0.25; board.update(); });
            step('readTwice', () => { if (view.faceSets) { view.faceSets(); view.faceSets(); } });
            step('camera', () => view.setView(0.93, 0.56));
            step('readAfterCamera', () => { if (view.faceSets) view.faceSets(); });
            step('fullUpdate', () => board.fullUpdate());
            if (fills) {
                const layer = view.glLayer(false);
                result.groups = layer.drawables.length;
                if (!result.groups) throw new Error('No batches submitted');
            }
            JXG.JSXGraph.freeBoard(board);
            return result;
        }, { renderer, fills });
        console.log(JSON.stringify({ name, renderer, result }));
    } finally {
        await page.close();
    }
}

(async () => {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM,
        args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    });
    try {
        for (const name of process.argv.slice(2)) {
            for (const renderer of ['svg', 'canvas']) await compare(browser, name, renderer);
        }
    } finally {
        await browser.close();
    }
})().catch(e => {
    console.error(e);
    process.exitCode = 1;
});
