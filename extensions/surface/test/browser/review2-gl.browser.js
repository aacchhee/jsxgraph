/* global T, JXG */ // T: the in-page test library, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

const LIB = String.raw`
import { install } from '/extensions/surface/gl3d/index.js';
const G = install(JXG);
const T = (window.T = { G });
T.mount = function () {
    const div = document.createElement('div');
    div.style.cssText = 'width:420px;height:360px;position:relative';
    document.body.appendChild(div);
    const board = JXG.JSXGraph.initBoard(div, { boundingbox: [-1.3, 1.2, 1.3, -1.2], axis: false,
        showNavigation: false, showCopyright: false, pan: { enabled: false }, zoom: { enabled: false } });
    const view = G.createSurfaceView(board, { box3D: [[-2, 2], [-2, 2], [-1, 1]], boxAspect: [1, 1, 0.74] });
    const box = view.create('glbox3d', [], {});
    const surface = view.create('glsurface3d', [(x, y) => 0.4 * Math.sin(x) * Math.cos(y), [-2, 2], [-2, 2]], { resolution: 24 });
    board.update();
    return { div, board, view, box, surface, layer: view.glLayer(false) };
};
T.until = (pred, ms = 8000) =>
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
T.frames = (n = 2) => new Promise((done) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); });
T.ready = true;
`;

const html = () =>
    '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<script src="/distrib/jsxgraphcore.js"></script>' +
    '<script type="module">' + LIB + '</script></head><body></body></html>';

let server, browser;
before(async () => {
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

async function open(t, { init } = {}) {
    const p = await page(browser, null, { init });
    p.warnings = [];
    p.on('console', (m) => {
        if (/does not accept/.test(m.text())) p.warnings.push(m.text());
    });
    await p.route('**/__review2-gl.html', (r) => r.fulfill({ contentType: 'text/html', body: html() }));
    await p.goto(server.url + '/__review2-gl.html');
    await p.waitForFunction(() => window.T && window.T.ready);
    t.after(() => p.context().close());
    return p;
}

test('GLRT-4: a second jsxgraphcore.js loaded after the mount leaves the GL layer alive', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const s = T.mount();
        window.__s = s;
        await T.until(() => s.layer.live);
        const first = JXG;
        await new Promise((done, fail) => {
            const script = document.createElement('script');
            script.src = '/distrib/jsxgraphcore.js';
            script.onload = done;
            script.onerror = fail;
            document.head.appendChild(script);
        });
        const replaced = window.JXG !== first && !window.JXG.GL3D && !window.JXG.boards[s.board.id];
        // A container mutation (the MutationObserver) ...
        s.board.create('text', [0, 0, 'html text'], { display: 'html' });
        await T.frames(3);
        await new Promise((done) => setTimeout(done, 100));
        const afterMutation = { destroyed: s.layer.destroyed, mode: s.layer.mode, canvas: s.div.querySelectorAll('canvas.jxg-gl').length };
        // ... and an IntersectionObserver callback (scroll out of view and back).
        const spacer = document.createElement('div');
        spacer.style.height = '3000px';
        document.body.appendChild(spacer);
        window.scrollTo(0, 2500);
        await T.until(() => s.layer.destroyed || !s.layer._visible);
        window.scrollTo(0, 0);
        await T.until(() => s.layer.destroyed || s.layer._visible);
        const afterScroll = { destroyed: s.layer.destroyed, mode: s.layer.mode, canvas: s.div.querySelectorAll('canvas.jxg-gl').length };
        // freeBoard (of the namespace that made the board) still releases the layer.
        first.JSXGraph.freeBoard(s.board);
        await T.until(() => s.layer.destroyed);
        return { replaced, afterMutation, afterScroll, freed: { destroyed: s.layer.destroyed, canvas: s.div.querySelectorAll('canvas').length } };
    });
    assert.equal(r.replaced, true, 'the second core replaced window.JXG');
    assert.deepEqual(r.afterMutation, { destroyed: false, mode: 'webgl2', canvas: 1 });
    assert.deepEqual(r.afterScroll, { destroyed: false, mode: 'webgl2', canvas: 1 });
    assert.deepEqual(r.freed, { destroyed: true, canvas: 0 });
    assert.deepEqual(p.errors, []);
});

const WEBGL1_NO_UINT = () => {
    const get = HTMLCanvasElement.prototype.getContext,
        ext = WebGLRenderingContext.prototype.getExtension;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgl2' ? null : get.call(this, type, ...rest);
    };
    WebGLRenderingContext.prototype.getExtension = function (name) {
        return name === 'OES_element_index_uint' ? null : ext.call(this, name);
    };
};

test('GLRT-6: WebGL 1 without OES_element_index_uint draws glbox3d and keeps GPU readback', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: WEBGL1_NO_UINT });
    const r = await p.evaluate(async () => {
        const s = T.mount();
        await T.until(() => s.layer.mode !== 'pending');
        await T.frames(2);
        s.board.update();
        const depth = s.layer.depth();
        // The box lines are drawn: some pixel of the colour canvas is not transparent.
        s.layer.render();
        const gl = s.layer.gl,
            w = s.layer.canvas.width,
            h = s.layer.canvas.height,
            px = new Uint8Array(4 * w * h);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let painted = 0;
        for (let i = 3; i < px.length; i += 4) if (px[i]) painted++;
        return {
            mode: s.layer.mode,
            uint: !!gl.getExtension('OES_element_index_uint'),
            error: s.layer.error ? String(s.layer.error) : null,
            readback: s.layer.caps.readback,
            source: depth.source,
            painted: painted > 1000
        };
    });
    assert.deepEqual(r, { mode: 'webgl1', uint: false, error: null, readback: true, source: 'gpu', painted: true });
    assert.deepEqual(p.errors, []);
});

test('V3D-4: setAttribute with glsurface3d and glbox3d keys warns nothing and applies them', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const s = T.mount();
        await T.until(() => s.layer.mode !== 'pending');
        const v0 = s.surface.version,
            b0 = s.box.version,
            strokeFn = typeof s.box.element2D.visProp.strokecolor;
        // As scene-objects/common.js updateSurface, then the zClip and resolution controls.
        s.surface.setAttribute({ colorMap: '#ff0000', colorRange: [-1, 1], backColor: '#00ff00', seam: 'none' });
        s.surface.setAttribute({ zClip: 'auto' });
        s.surface.setAttribute({ resolution: 32 });
        s.box.setAttribute({ grid: 4, walls: ['x'], strokeColor: '#ff0000' });
        // Curve keys still reach the hook curve.
        s.surface.setAttribute({ visible: false });
        const hidden = s.surface.element2D.evalVisProp('visible');
        s.surface.setAttribute({ visible: true });
        const st = s.surface.style();
        return {
            color: st.color,
            colorRange: st.colorRange,
            back: st.backColor,
            nu: s.surface.mesh().nu,
            // The setAttribute calls updated the board themselves: the mesh was rebuilt in it.
            rebuilt: s.surface.version > v0 && s.box.version > b0,
            clip: !!st.clip,
            box: { grid: s.box.evalVisProp('grid'), x: s.box.walls().x, y: s.box.walls().y, line: s.box.style().lineColor },
            strokeFn: [strokeFn, typeof s.box.element2D.visProp.strokecolor],
            hidden
        };
    });
    assert.deepEqual(p.warnings, []);
    assert.deepEqual(r.color, [1, 0, 0]);
    assert.deepEqual(r.colorRange, [-1, 1]);
    assert.deepEqual(r.back, [0, 1, 0]);
    assert.equal(r.nu, 32);
    assert.equal(r.rebuilt, true);
    assert.equal(r.clip, true);
    assert.equal(r.box.grid, 4);
    assert.notEqual(r.box.x, null);
    assert.equal(r.box.y, null);
    assert.deepEqual(r.box.line, [1, 0, 0]);
    assert.deepEqual(r.strokeFn, ['function', 'function'], 'the hook curve keeps reading its colour from glbox3d');
    assert.equal(r.hidden, false);
    assert.deepEqual(p.errors, []);
});
