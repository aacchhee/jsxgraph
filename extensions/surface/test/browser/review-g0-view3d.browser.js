// Review fixes (group 0) for the View3D element layer: occlusion styling survives setAttribute
// (V3D-5). Run `make surface` first; the page loads distrib/jsxgraphcore.js and
// distrib/jsxgraph-gl3d.js.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/review-g0-view3d.browser.js'
/* global T, JXG */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

const LIB = String.raw`
const T = (window.T = {});
T.mount = function ({ width = 560, height = 480 } = {}) {
    const div = document.createElement('div');
    div.style.cssText = 'width:' + width + 'px;height:' + height + 'px;margin:11px 5px;position:relative';
    document.body.appendChild(div);
    const s = Math.min(width / 3.31, height / 3.05);
    const board = JXG.JSXGraph.initBoard(div, { boundingbox: [-width / 2 / s, height / 2 / s, width / 2 / s, -height / 2 / s],
        axis: false, showNavigation: false, showCopyright: false, pan: { enabled: false }, zoom: { enabled: false } });
    const view = JXG.GL3D.createSurfaceView(board, { box3D: [[-2, 2], [-2, 2], [-1.3, 1.3]], boxAspect: [1, 1, 0.74],
        projection: 'parallel', navigation: 'own' });
    return { board, view };
};
T.until = (pred, ms = 10000) =>
    new Promise((done, fail) => {
        const t0 = performance.now();
        (function poll() {
            let v;
            try { v = pred(); } catch (e) { return fail(e); }
            if (v) return done(v);
            if (performance.now() - t0 > ms) return fail(Error('timeout: ' + pred));
            setTimeout(poll, 15);
        })();
    });
T.live = (view) => T.until(() => view.glLayer(false) && view.glLayer(false).mode !== 'pending');
T.settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
T.attr = (el, name) => el.rendNode.getAttribute(name);
T.num = (el, name) => Number(el.rendNode.getAttribute(name));
T.shown = (el) => el.rendNode.getAttribute('display') !== 'none' && el.rendNode.style.display !== 'none';
T.ready = true;
`;

const html = () =>
    '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<script src="/distrib/jsxgraphcore.js"></script><script src="/distrib/jsxgraph-gl3d.js"></script>' +
    '<script>' + LIB + '</script></head><body></body></html>';

let server, browser;
before(async () => {
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

let pageCount = 0;
async function open(t) {
    const p = await page(browser, null, {});
    const name = '/__review_g0_view3d_' + ++pageCount + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: html() }));
    await p.goto(server.url + name);
    await p.waitForFunction(() => window.T && window.T.ready);
    t.after(() => p.context().close());
    return p;
}

const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

test('V3D-5: setAttribute keeps the occlusion fade of points, the line3d runs and the arrow head', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const { board, view } = T.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
        await T.live(view);
        const P = JXG.GL3D.occlude(view.create('point3d', [0.3, -0.2, -0.5], { size: 5, gradient: null, fillOpacity: 0.9, withLabel: false }));
        const R = JXG.GL3D.occlude(view.create('point3d', [-0.3, 0.4, -0.4], { size: 5, gradient: null, fillColor: '#db285d', strokeColor: '#ffffff',
            withLabel: false }), { hiddenFill: 'none', hiddenStroke: '#db285d', opacity: 0.55 });
        const Tx = JXG.GL3D.occlude(view.create('text3d', [[0.3, -0.2, -0.5], 'hidden'], { display: 'internal' }));
        const L = JXG.GL3D.occlude(view.create('line3d', [[-1, -1, 0.6], [1, 1, -0.6]], { strokeWidth: 2 }));
        const A = view.create('arrow3d', [[-0.5, -0.5, 0.8], [-0.5, -0.5, -0.6]], { occlusion: true, strokeColor: '#a10e48' });
        board.update();
        await T.settle();
        const out = { start: [P.occluded, T.num(P.element2D, 'fill-opacity'), L.occlusionStats.anyHidden, A.tipOccluded()] };

        P.setAttribute({ strokeOpacity: 0.5, fillOpacity: 0.5 });
        R.setAttribute({ strokeColor: '#00ff00', fillColor: '#0000ff' });
        Tx.setAttribute({ strokeOpacity: 0.5 });
        L.setAttribute({ strokeOpacity: 0.8, strokeColor: '#0000ff' });
        A.setAttribute({ strokeOpacity: 0.8, strokeColor: '#00aa00' });
        board.update();
        await T.settle();
        out.after = {
            point: [P.occluded, T.num(P.element2D, 'fill-opacity'), T.num(P.element2D, 'stroke-opacity')],
            ring: [R.occluded, T.attr(R.element2D, 'stroke'), T.attr(R.element2D, 'fill-opacity')],
            text: [Tx.occluded, T.num(Tx.element2D, 'fill-opacity')],
            line: [T.attr(L.element2D, 'stroke-opacity'), T.num(L.runCurve, 'stroke-opacity'), T.attr(L.runCurve, 'stroke'),
                T.num(L.hiddenCurve, 'stroke-opacity'), T.attr(L.hiddenCurve, 'stroke')],
            arrow: [A.tipOccluded(), T.num(A.head, 'fill-opacity'), T.attr(A.head, 'fill')]
        };

        // Shortcuts and #rrggbbaa colours go to the base too.
        P.setAttribute({ opacity: 0.8 });
        L.setAttribute({ strokeColor: '#ff000080' });
        board.update();
        await T.settle();
        out.shortcuts = { point: [T.num(P.element2D, 'fill-opacity'), T.num(P.element2D, 'stroke-opacity')],
            line: [T.attr(L.element2D, 'stroke-opacity'), T.num(L.runCurve, 'stroke-opacity'), T.attr(L.runCurve, 'stroke'), T.num(L.hiddenCurve, 'stroke-opacity')] };

        // Visibility still reaches the runs and the segment.
        L.setAttribute({ visible: false });
        board.update();
        await T.settle();
        out.hiddenLine = [T.shown(L.runCurve), T.shown(L.hiddenCurve), T.shown(L.element2D)];
        L.setAttribute({ visible: true });
        board.update();
        await T.settle();
        out.shownLine = [T.shown(L.runCurve), T.shown(L.hiddenCurve), T.attr(L.element2D, 'stroke-opacity')];
        return out;
    });
    assert.ok(r.start[0] && r.start[2] && r.start[3], JSON.stringify(r.start));
    assert.ok(near(r.start[1], 0.342), 'hidden point starts faded ' + r.start[1]);
    assert.ok(r.after.point[0]);
    assert.ok(near(r.after.point[1], 0.5 * 0.38) && near(r.after.point[2], 0.5 * 0.38), 'point keeps its fade: ' + r.after.point);
    assert.deepEqual(r.after.ring, [true, '#db285d', '0'], 'hiddenStroke and hiddenFill stay while hidden');
    assert.ok(r.after.text[0] && near(r.after.text[1], 0.5 * 0.38), 'text keeps its fade: ' + r.after.text);
    assert.equal(r.after.line[0], '0', 'the line3d segment stays at strokeOpacity 0');
    assert.ok(near(r.after.line[1], 0.8), 'visible run takes the new opacity ' + r.after.line[1]);
    assert.equal(r.after.line[2], '#0000ff');
    assert.ok(near(r.after.line[3], 0.8 * 0.38), 'hidden run fades from the new opacity ' + r.after.line[3]);
    assert.equal(r.after.line[4], '#0000ff');
    assert.ok(r.after.arrow[0] && near(r.after.arrow[1], 0.8 * 0.38), 'arrow head keeps its fade: ' + r.after.arrow);
    assert.equal(r.after.arrow[2], '#00aa00');
    assert.ok(near(r.shortcuts.point[0], 0.8 * 0.38) && near(r.shortcuts.point[1], 0.8 * 0.38), 'opacity shortcut: ' + r.shortcuts.point);
    assert.equal(r.shortcuts.line[0], '0');
    assert.ok(near(r.shortcuts.line[1], 128 / 255), 'rgba alpha goes to the run: ' + r.shortcuts.line);
    assert.equal(r.shortcuts.line[2], '#ff0000');
    assert.ok(near(r.shortcuts.line[3], (128 / 255) * 0.38));
    assert.deepEqual(r.hiddenLine, [false, false, false]);
    assert.deepEqual(r.shownLine, [true, true, '0']);
    assert.deepEqual(p.errors, [], 'page errors');
});
