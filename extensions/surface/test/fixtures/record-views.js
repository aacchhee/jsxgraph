/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Rebuild views.json from native View3D points and the camera on this checkout.
// After make core: node extensions/surface/test/fixtures/record-views.js
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, page, serve } from '../browser/helpers.js';

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const OUT =
    outIndex >= 0 ? args[outIndex + 1] : fileURLToPath(new URL('./views.json', import.meta.url));

const HTML = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0">
<div id="box" style="width:520px;height:410px;margin:13px 7px"></div>
<div id="ex" style="width:560px;height:480px;margin:5px 3px"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script type="module">
import { viewState } from '/extensions/surface/gl3d/projection.js';
window.viewState = viewState;
window.ready = true;
</script></body></html>`;

// Runs in the page.
function record() {
    const out = [];
    const boardAttrs = (bbox) => ({
        boundingbox: bbox,
        axis: false,
        showNavigation: false,
        showCopyright: false,
        pan: { enabled: false },
        zoom: { enabled: false }
    });
    const hidePlanes = {
        axesPosition: 'none',
        xPlaneRear: { visible: false },
        yPlaneRear: { visible: false },
        zPlaneRear: { visible: false }
    };

    function capture(name, board, view, P3, pts, params) {
        board.update();
        out.push({
            name,
            params,
            state: viewState(view),
            points: pts,
            scr: P3.map((p) => [p.element2D.coords.scrCoords[1], p.element2D.coords.scrCoords[2]]),
            zIndex: P3.map((p) => p.zIndex)
        });
    }

    // Seven camera settings each for parallel and central projection.
    const pts = [
        [-2, -3, -1], [2, -3, -1], [2, 3, -1], [-2, 3, -1],
        [-2, -3, 5], [2, -3, 5], [2, 3, 5], [-2, 3, 5],
        [0, 0, 2], [1.3, -0.7, 3.9], [-1.1, 2.2, 0.4], [0.5, 1.5, 4.5]
    ];
    const views = [
        ['default', null],
        ['az=0.3 el=0.2', [0.3, 0.2]],
        ['az=2.5 el=0.9', [2.5, 0.9]],
        ['az=4.0 el=1.4', [4.0, 1.4]],
        ['az=5.7 el=-0.4', [5.7, -0.4]],
        ['az=1.0 el=0.5 bank=0.6', [1.0, 0.5, 0.6]]
    ];
    const box = [[-2, 2], [-3, 3], [-1, 5]];
    for (const projection of ['parallel', 'central']) {
        const board = JXG.JSXGraph.initBoard('box', boardAttrs([-8, 8, 8, -8]));
        const view = board.create('view3d', [[-6, -3], [8, 8], box], { projection, ...hidePlanes });
        const P3 = pts.map((p) => view.create('point3d', p, { size: 3, withLabel: false }));
        const base = { projection, box, llft: [-6, -3], size: [8, 8], boundingbox: [-8, 8, 8, -8] };
        for (const [label, v] of views) {
            if (v) {
                view.bank_slide.setValue(v.length === 3 ? v[2] : 0);
                view.setView(v[0], v[1]);
            }
            const a = view.angles;
            capture(projection + ' ' + label, board, view, P3, pts, {
                ...base,
                az: a.az,
                el: a.el,
                bank: a.bank
            });
        }
        view.setAttribute({ trackball: { enabled: true } });
        view._trackball = { dx: 30, dy: -12, x: 40, y: 25 };
        view._hasMoveTrackball = true;
        board._change3DView = true;
        board.update();
        board._change3DView = false;
        view._hasMoveTrackball = false;
        capture(projection + ' trackball step', board, view, P3, pts, {
            ...base,
            trackball: { dx: 30, dy: -12, x: 40, y: 25 }
        });
        JXG.JSXGraph.freeBoard(board);
    }

    // Non-cubic display proportions in both projections.
    const exBox = [[-2, 2], [-2, 2], [-1.3, 1.3]];
    const exPts = [];
    for (const z of exBox[2]) for (const y of exBox[1]) for (const x of exBox[0]) exPts.push([x, y, z]);
    exPts.push([0, 0, 0], [1, 0.5, 0.9], [-1.5, 1.2, -1.1], [0.7, -1.7, 1.25]);
    const aspect = [1, 1, 0.74];
    for (const projection of ['parallel', 'central']) {
        const el = document.getElementById('ex'),
            W = el.clientWidth,
            H = el.clientHeight,
            s = Math.min(W / 3.31, H / 3.05),
            bbox = [-W / 2 / s, H / 2 / s, W / 2 / s, -H / 2 / s];
        const board = JXG.JSXGraph.initBoard('ex', boardAttrs(bbox));
        const view = board.create('view3d', [[-1, -1], [2, 2], exBox], {
            projection,
            ...hidePlanes,
            boxAspect: aspect
        });
        const S = view.getDisplayScale();
        const P3 = exPts.map((p) => view.create('point3d', p, { size: 3, withLabel: false }));
        view.setView(Math.PI + 0.55, 0.52);
        capture('scaled ' + projection, board, view, P3, exPts, {
            projection,
            box: exBox,
            llft: [-1, -1],
            size: [2, 2],
            boundingbox: bbox,
            az: view.angles.az,
            el: view.angles.el,
            bank: view.angles.bank,
            boxAspect: aspect,
            displayScale: S
        });
        JXG.JSXGraph.freeBoard(board);
    }
    return out;
}

const browser = await launch();
const server = await serve();
try {
    const p = await page(browser, server.url + '/__fixture__');
    await p.setContent(HTML);
    await p.waitForFunction(() => window.ready === true);
    const data = await p.evaluate(record);
    if (p.errors.length) throw Error(p.errors.join('\n'));
    writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n');
    console.log('wrote ' + data.length + ' states to ' + OUT);
} finally {
    await browser.close();
    await server.close();
}
