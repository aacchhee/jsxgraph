// WP2 browser tests: GLLayer fallbacks and lifecycle (WebGL1, NO_DERIVATIVES, no WebGL,
// context loss/restore, lazy creation, the context budget, offscreen release, print).
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/fallbacks.browser.js'
//
// The page imports the ES module sources directly (spec A1.6). Init scripts replace
// HTMLCanvasElement.prototype.getContext and friends before any page script runs.
/* global T */ // T: the in-page test library, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

const LIB = String.raw`
import { GLLayer, GLBudget } from '/extensions/surface/gl3d/layer.js';
import * as projection from '/extensions/surface/gl3d/projection.js';
import * as depth from '/extensions/surface/gl3d/depth.js';
const T = (window.T = { GLLayer, GLBudget, projection, depth });

T.hills = (x, y) => 7 * x * y * Math.exp(-(x * x + y * y));
T.gridMesh = function (F, [x0, x1], [y0, y1], n = 48) {
    const N = (n + 1) * (n + 1), positions = new Float32Array(3 * N), params = new Float32Array(2 * N),
        indices = new Uint16Array(6 * n * n);
    let lo = Infinity, hi = -Infinity, t = 0;
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const k = j * (n + 1) + i, x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * j) / n, z = F(x, y);
            positions.set([x, y, z], 3 * k);
            params.set([i / n, j / n], 2 * k);
            lo = Math.min(lo, z); hi = Math.max(hi, z);
        }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
            indices.set([a, b, d, a, d, c], t);
            t += 6;
        }
    return { kind: 'graph', nu: n, nv: n, positions, params, indices, uRange: [x0, x1], vRange: [y0, y1], zRange: [lo, hi] };
};
T.drawable = (mesh, extra = {}) => ({
    id: 0, version: 1, kind: 'surface', occluder: 'auto', opacity: 1, ...extra,
    mesh: () => mesh,
    style: () => ({ wire: { visible: true, lines: 24, strength: 0.29 }, lighting: true, clip: null, polygonOffset: 0 }),
    paramRange: () => [mesh.uRange, mesh.vRange],
    surfacePoint: (u, v) => [u, v, T.hills(u, v)]
});
// A board with one view and one Hills drawable; the container is appended to \`parent\`.
T.scene = function ({ parent = document.body, width = 480, height = 400, style = '' } = {}) {
    const div = document.createElement('div');
    div.style.cssText = 'width:' + width + 'px;height:' + height + 'px;' + style;
    parent.appendChild(div);
    const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2]);
    const board = JXG.JSXGraph.initBoard(div, { boundingbox: [-8, 8, 8, -8], axis: false, showNavigation: false,
        showCopyright: false, pan: { enabled: false }, zoom: { enabled: false } });
    const view = board.create('view3d', [[-6, -6], [12, 12], [[-2, 2], [-2, 2], mesh.zRange]], { axesPosition: 'none',
        xPlaneRear: { visible: false }, yPlaneRear: { visible: false }, zPlaneRear: { visible: false } });
    view.setView(0.6, 1.2);
    const layer = T.GLLayer.of(view), d = T.drawable(mesh);
    layer.add(d);
    const events = [];
    for (const name of ['glmode', 'glcontextlost', 'glcontextrestored'])
        board.on(name, (a) => events.push(name === 'glmode' ? a : name));
    return { div, board, view, layer, drawable: d, mesh, events };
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
T.centre = function (layer) {
    layer.render();
    const gl = layer.gl, px = new Uint8Array(4);
    gl.readPixels(layer.canvas.width >> 1, layer.canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
};
// Id at the centre from the raw GPU readback (format of programs.js, GL rows bottom first).
T.centreId = function (layer) {
    const W = layer.board.canvasWidth, H = layer.board.canvasHeight;
    for (const d of layer.drawables) layer.renderer.upload(d);
    const raw = layer.renderer.readDepth(layer, layer.matrix(), W, H);
    return raw.rgbaDepthId[4 * ((H - 1 - (H >> 1)) * W + (W >> 1)) + 3];
};
// depth() source ('gpu' or 'cpu').
T.depthSource = function (layer) {
    return layer.depth().source;
};
// GPU depth() against the CPU twin: share of pixels with the same id, worst |Δuv| where both hit.
T.agree = function (s) {
    const gpu = s.layer.depth(), m = s.layer.matrix(), mesh = s.mesh,
        cpu = T.depth.rasterize([{ id: s.drawable.id, positions: mesh.positions, params: mesh.params,
            indices: mesh.indices, clip: null }], m, s.board.canvasWidth, s.board.canvasHeight, 1, 'cpu');
    let same = 0, hit = 0, duv = 0;
    for (let i = 0; i < gpu.id.length; i++) {
        if (gpu.id[i] === cpu.id[i]) same++;
        if (!(gpu.id[i] && cpu.id[i])) continue;
        hit++;
        duv = Math.max(duv, Math.abs(gpu.u[i] - cpu.u[i]), Math.abs(gpu.v[i] - cpu.v[i]));
    }
    return { source: gpu.source, same: same / gpu.id.length, hit, duv };
};
T.ready = true;
`;

const html = (body = '') =>
    '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<script src="/distrib/jsxgraphcore.js"></script>' +
    '<script type="module">' + LIB + '</script></head><body>' + body + '</body></html>';

let server, browser;
before(async () => {
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

async function open(t, { init, body, dpr = 1 } = {}) {
    const p = await page(browser, null, { dpr, init });
    await p.route('**/__fallbacks.html', (r) => r.fulfill({ contentType: 'text/html', body: html(body) }));
    await p.goto(server.url + '/__fallbacks.html');
    await p.waitForFunction(() => window.T && window.T.ready);
    t.after(() => p.context().close());
    return p;
}

// Checks that depth() answered from the CPU raster.
function cpuDepth(t, source, what) {
    assert.equal(source, 'cpu', what);
}

const NO_WEBGL2 = () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgl2' ? null : get.call(this, type, ...rest);
    };
};

test('webgl2 unavailable: mode webgl1 renders and reads back', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: NO_WEBGL2 });
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode !== 'pending');
        return { mode: s.layer.mode, caps: s.layer.caps, centre: T.centre(s.layer), id: T.centreId(s.layer),
            events: s.events, isGL1: s.layer.gl instanceof WebGLRenderingContext, error: String(s.layer.error),
            mrt: s.layer.renderer.mrt, agree: T.depthSource(s.layer) === 'pending' ? null : T.agree(s) };
    });
    assert.equal(r.mode, 'webgl1');
    assert.ok(r.isGL1);
    assert.equal(r.mrt, false, 'WebGL1 reads back in two passes (no MRT)');
    if (!r.agree) t.diagnostic('WebGL1 GPU vs CPU agreement pending WP1 depth.rasterize');
    else {
        t.diagnostic(`WebGL1 two-pass readback vs CPU: same id ${(100 * r.agree.same).toFixed(2)} %, max |Δuv| ${r.agree.duv.toExponential(2)}`);
        assert.equal(r.agree.source, 'gpu');
        assert.ok(r.agree.same >= 0.99, 'same id on ≥ 99 % of pixels');
        assert.ok(r.agree.hit > 1000 && r.agree.duv <= 1 / 48, 'uv within one grid cell (n = 48)');
    }
    assert.deepEqual(r.caps, { webgl2: false, derivatives: true, highp: true, readback: true });
    assert.equal(r.centre[3], 255, 'the surface is drawn: ' + r.centre);
    assert.equal(r.id, 1, 'the depth/id pass works in WebGL1');
    assert.deepEqual(r.events, ['webgl1']);
    assert.equal(r.error, 'null');
    assert.deepEqual(p.errors, []);
});

test('webgl1 without OES_standard_derivatives: NO_DERIVATIVES path renders', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const init = () => {
        const get = HTMLCanvasElement.prototype.getContext, ext = WebGLRenderingContext.prototype.getExtension;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return type === 'webgl2' ? null : get.call(this, type, ...rest);
        };
        WebGLRenderingContext.prototype.getExtension = function (name) {
            return name === 'OES_standard_derivatives' ? null : ext.call(this, name);
        };
    };
    const p = await open(t, { init });
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode !== 'pending');
        return { mode: s.layer.mode, caps: s.layer.caps, centre: T.centre(s.layer), id: T.centreId(s.layer), error: String(s.layer.error) };
    });
    assert.equal(r.mode, 'webgl1');
    assert.equal(r.caps.derivatives, false);
    assert.equal(r.centre[3], 255, 'drawn without derivatives: ' + r.centre);
    assert.equal(r.id, 1);
    assert.equal(r.error, 'null');
    assert.deepEqual(p.errors, []);
});

test('no WebGL at all: mode cpu, no throw, no export image, CPU depth', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const init = () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return /webgl/.test(type) ? null : get.call(this, type, ...rest);
        };
    };
    const p = await open(t, { init });
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode !== 'pending');
        s.layer.render();
        s.board.update();
        const svg = atob(s.board.renderer.dumpToDataURI().split(',')[1]);
        return { mode: s.layer.mode, events: s.events, snapshot: s.layer.snapshot(), live: T.GLBudget.live(),
            image: svg.includes('<image'), source: T.depthSource(s.layer) };
    });
    assert.equal(r.mode, 'cpu');
    assert.deepEqual(r.events, ['cpu']);
    assert.equal(r.snapshot, null);
    assert.equal(r.live, 0);
    assert.equal(r.image, false);
    cpuDepth(t, r.source, 'cpu mode');
    assert.deepEqual(p.errors, []);
});

test('a shader that fails to compile degrades to cpu without throwing', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const init = () => {
        for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
            const get = C.prototype.getShaderParameter;
            C.prototype.getShaderParameter = function (s, pname) {
                return pname === this.COMPILE_STATUS ? false : get.call(this, s, pname);
            };
        }
    };
    const p = await open(t, { init });
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode !== 'pending');
        return { mode: s.layer.mode, error: String(s.layer.error), live: T.GLBudget.live() };
    });
    assert.equal(r.mode, 'cpu');
    assert.match(r.error, /GL3D shader/);
    assert.equal(r.live, 0);
    assert.deepEqual(p.errors, []);
});

test('context loss: lost → CPU depth, restore → webgl2 and re-rendered', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const s = T.scene(), out = {};
        await T.until(() => s.layer.mode === 'webgl2');
        out.before = T.centre(s.layer);
        const gl = s.layer.gl, ext = gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await T.until(() => s.layer.mode === 'lost');
        out.lost = { live: T.GLBudget.live(), source: T.depthSource(s.layer), snapshot: s.layer.snapshot(),
            img: !!(s.layer.img && !s.layer.img.hidden) };
        s.layer.render(); // no-op while lost
        s.board.update();
        ext.restoreContext();
        await T.until(() => s.layer.mode === 'webgl2');
        out.after = T.centre(s.layer);
        out.sameContext = s.layer.gl === gl;
        out.id = T.centreId(s.layer);
        out.events = s.events;
        out.source = T.depthSource(s.layer);
        return out;
    });
    assert.equal(r.before[3], 255);
    assert.equal(r.lost.live, 0);
    cpuDepth(t, r.lost.source, 'lost mode');
    assert.equal(r.lost.snapshot, null);
    assert.equal(r.lost.img, false, 'lost draws like cpu: no snapshot image (A7.2)');
    assert.equal(r.after[3], 255, 're-rendered after restore: ' + r.after);
    assert.ok(r.sameContext);
    assert.equal(r.id, 1);
    assert.deepEqual(r.events, ['webgl2', 'lost', 'glcontextlost', 'webgl2', 'glcontextrestored']);
    assert.equal(r.source, 'gpu');
    assert.deepEqual(p.errors, []);
});

test('highp missing: drawing stays on GL, depth() uses the CPU raster', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const init = () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return type === 'webgl2' ? null : get.call(this, type, ...rest);
        };
        const fmt = WebGLRenderingContext.prototype.getShaderPrecisionFormat;
        WebGLRenderingContext.prototype.getShaderPrecisionFormat = function (shader, type) {
            const f = fmt.call(this, shader, type);
            return shader === this.FRAGMENT_SHADER && type === this.HIGH_FLOAT
                ? { rangeMin: 0, rangeMax: 0, precision: 0 } : f;
        };
    };
    const p = await open(t, { init });
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode !== 'pending');
        return { mode: s.layer.mode, highp: s.layer.caps.highp, centre: T.centre(s.layer), source: T.depthSource(s.layer) };
    });
    assert.equal(r.mode, 'webgl1');
    assert.equal(r.highp, false);
    assert.equal(r.centre[3], 255);
    cpuDepth(t, r.source, 'no highp');
    assert.deepEqual(p.errors, []);
});

test('lazy: a view 3000 px below the fold stays pending until scrolled into view', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="top"></div><div style="height:3000px"></div><div id="below"></div>' +
        '<div style="height:3000px"></div><div id="export"></div><div style="height:3000px"></div><div id="print"></div>' });
    const r = await p.evaluate(async () => {
        const a = T.scene({ parent: document.getElementById('top') }),
            b = T.scene({ parent: document.getElementById('below') }),
            c = T.scene({ parent: document.getElementById('export') }),
            d = T.scene({ parent: document.getElementById('print') });
        await T.until(() => a.layer.mode === 'webgl2');
        await T.frames(6);
        await new Promise((done) => setTimeout(done, 300));
        const out = { a: a.layer.mode, b: b.layer.mode, live: T.GLBudget.live(), bCanvas: !!b.layer.canvas.parentNode,
            bDepth: T.depthSource(b.layer) };
        // Export and print of a figure that was never on screen acquire it for a real frame.
        out.cBefore = c.layer.mode;
        out.cExport = atob(c.board.renderer.dumpToDataURI().split(',')[1]).includes('<image');
        out.cAfter = c.layer.mode;
        out.dBefore = d.layer.mode;
        window.dispatchEvent(new Event('beforeprint'));
        const img = d.div.querySelector('img.jxg-gl-snapshot');
        out.dPrint = { mode: d.layer.mode, img: !!img && !img.hidden && img.src.startsWith('data:image/png') };
        window.dispatchEvent(new Event('afterprint'));
        out.dAfterPrint = !!img && img.hidden;
        b.div.scrollIntoView();
        await T.until(() => b.layer.mode !== 'pending');
        out.bAfter = b.layer.mode;
        out.centre = T.centre(b.layer);
        out.liveAfter = T.GLBudget.live();
        return out;
    });
    assert.equal(r.a, 'webgl2');
    assert.equal(r.b, 'pending');
    assert.equal(r.live, 1);
    assert.ok(r.bCanvas, 'the canvas is mounted while pending');
    cpuDepth(t, r.bDepth, 'pending mode');
    assert.equal(r.bAfter, 'webgl2');
    assert.equal(r.centre[3], 255);
    assert.equal(r.cBefore, 'pending');
    assert.ok(r.cExport, 'export acquires a pending layer and includes its frame');
    assert.equal(r.cAfter, 'webgl2');
    assert.equal(r.dBefore, 'pending');
    assert.deepEqual(r.dPrint, { mode: 'webgl2', img: true });
    assert.ok(r.dAfterPrint);
    assert.equal(r.liveAfter, 4);
    assert.deepEqual(p.errors, []);
});

test('budget: 8 views with GLBudget.max = 6 keep at most 6 live contexts; offscreen ones show snapshots', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        T.GLBudget.max = 6;
        const scenes = [];
        for (let i = 0; i < 8; i++) scenes.push(T.scene({ height: 400, style: 'margin-bottom:20px' }));
        let maxLive = 0;
        const modes = [];
        for (let i = 0; i < 8; i++) {
            scenes[i].div.scrollIntoView();
            await T.until(() => scenes[i].layer.live);
            await T.frames(3);
            maxLive = Math.max(maxLive, T.GLBudget.live());
            modes.push(scenes.map((s) => s.layer.mode[0]).join(''));
        }
        const released = scenes.filter((s) => s.layer.mode === 'released');
        const shots = released.map((s) => {
            const img = s.div.querySelector('img.jxg-gl-snapshot');
            return { img: !!img, shown: !!img && !img.hidden && getComputedStyle(img).display !== 'none',
                png: !!img && img.src.startsWith('data:image/png'), afterCanvas: !!img && img.previousSibling === s.layer.canvas };
        });
        // Scrolling back to a released view reacquires it (and releases another offscreen one).
        const first = scenes.indexOf(released[0]);
        scenes[first].div.scrollIntoView();
        await T.until(() => scenes[first].layer.live);
        await T.frames(3);
        return { maxLive, modes, released: released.length, shots, back: scenes[first].layer.mode,
            backImg: scenes[first].layer.img.hidden, liveEnd: T.GLBudget.live(), centre: T.centre(scenes[first].layer) };
    });
    t.diagnostic('modes per step (p pending, w webgl2, r released): ' + r.modes.join(' '));
    assert.ok(r.maxLive <= 6, 'at most 6 live: ' + r.maxLive);
    assert.ok(r.released >= 2, 'offscreen views were released: ' + r.released);
    for (const s of r.shots) assert.deepEqual(s, { img: true, shown: true, png: true, afterCanvas: true });
    assert.equal(r.back, 'webgl2');
    assert.equal(r.backImg, true, 'the snapshot hides again after reacquiring');
    assert.ok(r.liveEnd <= 6);
    assert.equal(r.centre[3], 255);
    assert.deepEqual(p.errors, []);
});

test('GLRT-3: 12 visible surfaces respect the budget, show wireframes and regain freed slots', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        install(JXG);
        const scenes = [], contexts = new Set();
        let peak = 0;
        const count = () => Array.from(contexts).filter((gl) => !gl.isContextLost()).length;
        for (let i = 0; i < 12; i++) {
            const s = T.scene({ width: 180, height: 140, style: 'display:inline-block' });
            s.layer.remove(s.drawable);
            s.surface = s.view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {
                resolution: 16, wireframe: { lines: 4 }
            });
            s.board.on('glmode', () => {
                if (s.layer.live) contexts.add(s.layer.gl);
                peak = Math.max(peak, count());
            });
            scenes.push(s);
        }
        await T.until(() => scenes.every((s) => s.layer.mode !== 'pending'), 20000);
        const cpu = scenes.filter((s) => s.layer.mode === 'cpu');
        const initial = { real: count(), live: T.GLBudget.live(), waiting: cpu.length };
        const wires = cpu.filter((s) => s.surface.element2D.rendNode.getAttribute('d')?.length > 100).length;
        const first = scenes.find((s) => s.layer.live);
        first.layer.destroy();
        const promoted = cpu.filter((s) => s.layer.live).length;
        // A frame can hand a slot back to its parent and receive one again, synchronously.
        T.GLBudget.max = 0;
        const paused = [count(), T.GLBudget.live()];
        T.GLBudget.max = 1;
        const resumed = [count(), T.GLBudget.live()];
        return { initial, peak, wires, promoted, paused, resumed };
    });
    assert.deepEqual(result.initial, { real: 6, live: 6, waiting: 6 });
    assert.equal(result.peak, 6);
    assert.equal(result.wires, 6);
    assert.equal(result.promoted, 1);
    assert.deepEqual(result.paused, [0, 0]);
    assert.deepEqual(result.resumed, [1, 1]);
    assert.deepEqual(p.errors, []);
});

test('GLRT-7: device scale changes resize a live canvas without a board update', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const cdp = await p.context().newCDPSession(p);
    await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.live);
        T.layer = s.layer;
        await T.frames(3);
    });
    // Keep the CSS viewport fixed for the silent change, then trigger media
    // query notifications by changing the viewport but not the board.
    for (const [dpr, width] of [[2, 1100], [1.5, 1101], [1, 1100]]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            mobile: false, width, height: 900, deviceScaleFactor: dpr
        });
        const size = await p.evaluate(async (dpr) => {
            await T.until(() => T.layer.canvas.width === 480 * dpr);
            return [devicePixelRatio, T.layer.canvas.width, T.layer.canvas.height];
        }, dpr);
        assert.deepEqual(size, [dpr, 480 * dpr, 400 * dpr]);
    }
    assert.deepEqual(p.errors, []);
});

test('offscreen timeout: a view offscreen for GLBudget.offscreenMs is released', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="a"></div><div style="height:3000px"></div><div id="b"></div>' });
    const r = await p.evaluate(async () => {
        T.GLBudget.offscreenMs = 250;
        const a = T.scene({ parent: document.getElementById('a') });
        await T.until(() => a.layer.mode === 'webgl2');
        document.getElementById('b').scrollIntoView();
        await T.until(() => a.layer.mode === 'released', 5000);
        const out = { released: a.layer.mode, img: !a.layer.img.hidden, live: T.GLBudget.live() };
        a.div.scrollIntoView();
        await T.until(() => a.layer.mode === 'webgl2');
        out.back = a.layer.mode;
        out.events = a.events;
        return out;
    });
    assert.deepEqual(r, { released: 'released', img: true, live: 0, back: 'webgl2', events: ['webgl2', 'released', 'webgl2'] });
    assert.deepEqual(p.errors, []);
});

test('GLRT-8: export and print redraw a released surface and return their contexts', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="a"></div><div style="height:3000px"></div>' });
    const result = await p.evaluate(async () => {
        T.GLBudget.offscreenMs = 100;
        const s = T.scene({ parent: document.getElementById('a'), width: 240, height: 200 });
        const { board, layer, view } = s;
        await T.until(() => layer.live);
        window.scrollTo(0, document.body.scrollHeight);
        await T.until(() => layer.mode === 'released');
        const initial = layer.img.src;
        view.setView(2.5, 0.2);
        board.update();
        let draws = 0;
        const render = layer.render.bind(layer);
        layer.render = () => { draws++; return render(); };
        // This handler runs after the layer's own update listener. Both images
        // must include edits made during acquisition, even without another update.
        let opacity = 0.45;
        board.on('update', () => {
            if (layer.live) s.drawable.opacity = opacity;
        });
        const svg = atob(board.renderer.dumpToDataURI().split(',')[1]);
        const exportDraws = draws;
        draws = 0;
        const current = layer.snapshot();
        const liveDraws = draws;
        const exported = !!current && current !== initial && svg.includes(current) && !svg.includes(initial);
        await T.until(() => layer.mode === 'released');
        const previous = layer.img.src;
        view.setView(1.2, 0.8);
        board.update();
        opacity = 0.85;
        draws = 0;
        window.dispatchEvent(new Event('beforeprint'));
        const printDraws = draws;
        const printed = !layer.img.hidden && layer.img.src !== previous && layer.img.src === layer.snapshot();
        window.dispatchEvent(new Event('afterprint'));
        await T.until(() => layer.mode === 'released');
        return { exported, printed, live: T.GLBudget.live(), exportDraws, liveDraws, printDraws };
    });
    assert.deepEqual(result, { exported: true, printed: true, live: 0, exportDraws: 1, liveDraws: 1, printDraws: 1 });
    assert.deepEqual(p.errors, []);
});

test('print refreshes the snapshot when paper changes the board aspect ratio', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { div, board, layer, view } = T.scene({ style: 'width:100%;height:300px' });
        await T.until(() => layer.live);
        window.dispatchEvent(new Event('beforeprint'));
        const img = layer.img;
        div.style.width = '700px';
        board.updateContainerDims();
        await img.decode();
        const ratio = img.naturalWidth / img.naturalHeight;
        const resized = img.src;
        view.setView(1.2, 0.5);
        board.update();
        const rotated = img.src !== resized;
        window.dispatchEvent(new Event('afterprint'));
        return { ratio, boardRatio: board.canvasWidth / board.canvasHeight, rotated, hidden: img.hidden };
    });
    assert.ok(Math.abs(result.ratio - result.boardRatio) < 0.02, JSON.stringify(result));
    assert.ok(result.rotated && result.hidden);
    assert.deepEqual(p.errors, []);
});

test('print: beforeprint shows a fresh snapshot, afterprint hides it', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode === 'webgl2');
        window.dispatchEvent(new Event('beforeprint'));
        const img = s.div.querySelector('img.jxg-gl-snapshot');
        const during = { img: !!img, shown: !!img && !img.hidden, png: !!img && img.src.startsWith('data:image/png') };
        window.dispatchEvent(new Event('afterprint'));
        const out = { during, after: !!img && img.hidden, mode: s.layer.mode };
        s.layer.destroy();
        window.dispatchEvent(new Event('beforeprint'));
        out.destroyed = s.div.querySelectorAll('img.jxg-gl-snapshot, canvas.jxg-gl').length;
        return out;
    });
    assert.deepEqual(r, { during: { img: true, shown: true, png: true }, after: true, mode: 'webgl2', destroyed: 0 });
    assert.deepEqual(p.errors, []);
});

test('freeBoard: removing the board lets the layer release its context', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const s = T.scene();
        await T.until(() => s.layer.mode === 'webgl2');
        const before = T.GLBudget.live();
        JXG.JSXGraph.freeBoard(s.board);
        // The observer reports the detached container on its next callback.
        await T.until(() => s.layer.destroyed, 3000).catch(() => null);
        return { before, after: T.GLBudget.live(), destroyed: s.layer.destroyed };
    });
    assert.equal(r.before, 1);
    assert.equal(r.destroyed, true);
    assert.equal(r.after, 0);
    assert.deepEqual(p.errors, []);
});

// Count resources at the browser boundary. A layer can clear its own references
// while a browser observer, event target or live context still retains it.
function trackResources() {
    const listeners = [], observers = new Set(), intervals = new Set();
    for (const method of ['addEventListener', 'removeEventListener']) {
        const original = EventTarget.prototype[method];
        EventTarget.prototype[method] = function (type, fn, ...args) {
            if ((this === window && (type === 'beforeprint' || type === 'afterprint')) ||
                (this instanceof HTMLCanvasElement && type.startsWith('webglcontext')) ||
                (this instanceof MediaQueryList && type === 'change' && this.media.includes('resolution'))) {
                const i = listeners.findIndex((l) => l.target === this && l.type === type && l.fn === fn);
                if (method === 'addEventListener' && i < 0) listeners.push({ target: this, type, fn });
                if (method === 'removeEventListener' && i >= 0) listeners.splice(i, 1);
            }
            return original.call(this, type, fn, ...args);
        };
    }
    for (const C of [IntersectionObserver, MutationObserver]) {
        const { observe, disconnect } = C.prototype;
        C.prototype.observe = function (...args) {
            // Track the board containers, excluding Playwright's document observer.
            if (args[0] instanceof HTMLDivElement) observers.add(this);
            return observe.apply(this, args);
        };
        C.prototype.disconnect = function () {
            observers.delete(this);
            return disconnect.call(this);
        };
    }
    const start = window.setInterval, stop = window.clearInterval;
    window.setInterval = (...args) => {
        const id = start(...args);
        intervals.add(id);
        return id;
    };
    window.clearInterval = (id) => {
        intervals.delete(id);
        stop(id);
    };
    window.resources = () => ({
        listeners: listeners.map((l) => l.type).sort(), observers: observers.size, intervals: intervals.size
    });
}

test('clearing a container without freeing its board releases the picture', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: trackResources });
    const result = await p.evaluate(async () => {
        const s = T.scene({ width: 180, height: 140 });
        await T.until(() => s.layer.live);
        const gl = s.layer.gl;
        // A temporary detach during reflow is safe if the SVG comes back in the same task.
        const root = s.div.querySelector('svg');
        root.remove();
        s.div.appendChild(root);
        await Promise.resolve();
        const retained = s.layer.live;
        s.div.replaceChildren();
        await Promise.resolve();
        const end = { retained, destroyed: s.layer.destroyed, lost: gl.isContextLost(), ...window.resources() };
        JXG.JSXGraph.freeBoard(s.board);
        return end;
    });
    assert.deepEqual(result, {
        retained: true, destroyed: true, lost: true, listeners: [], observers: 0, intervals: 0
    });
    assert.deepEqual(p.errors, []);
});

test('TEST-4: release, destroy and freeBoard dispose real contexts, listeners, observers and timers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: trackResources, body: '<div id="top"></div><div style="height:3000px"></div>' });
    const result = await p.evaluate(async () => {
        const create = async () => {
            const s = T.scene({ parent: document.getElementById('top'), width: 180, height: 140 });
            await T.until(() => s.layer.live);
            return s;
        };
        T.GLBudget.offscreenMs = 100;
        const s = await create(), first = s.layer.gl;
        const active = window.resources();
        window.scrollTo(0, document.body.scrollHeight);
        await T.until(() => s.layer.mode === 'released');
        const released = { lost: first.isContextLost(), ...window.resources() };
        s.div.scrollIntoView();
        await T.until(() => s.layer.live);
        const second = s.layer.gl;
        s.layer.destroy();
        const destroyed = { lost: second.isContextLost(), ...window.resources() };
        JXG.JSXGraph.freeBoard(s.board);
        const next = await create(), third = next.layer.gl;
        JXG.JSXGraph.freeBoard(next.board);
        await T.until(() => next.layer.destroyed);
        const freed = { lost: third.isContextLost(), ...window.resources() };
        return { active, released, destroyed, freed };
    });
    const printAndDpr = ['afterprint', 'beforeprint', 'change'];
    assert.deepEqual(result.active, {
        listeners: [...printAndDpr, 'webglcontextlost', 'webglcontextrestored'], observers: 3, intervals: 1
    });
    assert.deepEqual(result.released, { lost: true, listeners: printAndDpr, observers: 3, intervals: 0 });
    const empty = { lost: true, listeners: [], observers: 0, intervals: 0 };
    assert.deepEqual(result.destroyed, empty);
    assert.deepEqual(result.freed, empty);
    assert.deepEqual(p.errors, []);
});

test('TEST-4: twenty losses and restores retain one set of handlers and switch between wireframe and GL', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: trackResources });
    const result = await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        install(JXG);
        const s = T.scene({ width: 180, height: 140 }), { layer } = s;
        layer.remove(s.drawable);
        const surface = s.view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {
            resolution: 16, wireframe: { lines: 4 }
        });
        const wire = () => {
            const node = surface.element2D.rendNode;
            return getComputedStyle(node).display !== 'none' && node.getAttribute('d')?.length > 100;
        };
        await T.until(() => layer.live);
        const gl = layer.gl, ext = gl.getExtension('WEBGL_lose_context');
        const initial = JSON.stringify(window.resources());
        const failures = [];
        for (let i = 1; i <= 20; i++) {
            ext.loseContext();
            await T.until(() => layer.mode === 'lost');
            if (T.GLBudget.live() !== 0 || !gl.isContextLost() || layer.depth().source !== 'cpu' || !wire())
                failures.push(['lost', i]);
            ext.restoreContext();
            await T.until(() => layer.live);
            if (T.GLBudget.live() !== 1 || gl.isContextLost() || layer.depth().source !== 'gpu' ||
                wire() || surface.element2D.numberPoints !== 0 || T.centre(layer)[3] !== 255 || JSON.stringify(window.resources()) !== initial)
                failures.push(['restored', i]);
        }
        return { failures, events: s.events };
    });
    assert.deepEqual(result.failures, []);
    assert.deepEqual(result.events, ['webgl2', ...Array(20).fill(['lost', 'glcontextlost', 'webgl2', 'glcontextrestored']).flat()]);
    assert.deepEqual(p.errors, []);
});

// GLRT-2: a restored WebGL 1 context has no extensions enabled; OES_standard_derivatives must be
// requested again, or the shaders fail and the layer drops to 'cpu' for good.
test('WebGL 1 context loss and restore: back to webgl1 with the derivatives', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: NO_WEBGL2 });
    const r = await p.evaluate(async () => {
        const s = T.scene(),
            out = {};
        await T.until(() => s.layer.mode === 'webgl1');
        out.before = { caps: { ...s.layer.caps }, centre: T.centre(s.layer) };
        const ext = s.layer.gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await T.until(() => s.layer.mode === 'lost');
        ext.restoreContext();
        await T.until(() => s.layer.mode !== 'lost');
        out.after = s.layer.mode;
        out.caps = s.layer.caps && { ...s.layer.caps };
        out.error = s.layer.error ? String(s.layer.error) : null;
        out.centre = out.after === 'webgl1' ? T.centre(s.layer) : null;
        out.events = s.events;
        return out;
    });
    assert.equal(r.before.caps.derivatives, true);
    assert.equal(r.before.centre[3], 255);
    assert.equal(r.after, 'webgl1', r.error ?? '');
    assert.equal(r.caps.derivatives, true);
    assert.equal(r.error, null);
    assert.equal(r.centre[3], 255);
    assert.deepEqual(r.events, ['webgl1', 'lost', 'glcontextlost', 'webgl1', 'glcontextrestored']);
    assert.deepEqual(p.errors, []);
});

test('a visible view replaces an unrestored context once, even if the replacement is lost', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { board, layer } = T.scene({ width: 180, height: 140 });
        await T.until(() => layer.live);
        const first = layer.gl, start = performance.now();
        first.getExtension('WEBGL_lose_context').loseContext();
        await T.until(() => layer.mode === 'lost');
        await T.until(() => layer.live, 4000).catch(() => null);
        if (!layer.live) return { mode: layer.mode };
        const next = layer.gl, ext = next.getExtension('WEBGL_lose_context');
        const out = {
            delayed: performance.now() - start >= 900, fresh: first !== next,
            pixel: T.centre(layer)[3], live: T.GLBudget.live()
        };
        ext.loseContext();
        await T.until(() => layer.mode === 'lost');
        await new Promise((done) => setTimeout(done, 1300));
        out.bounded = layer.mode === 'lost' && layer.gl === next;
        ext.restoreContext();
        await T.until(() => layer.live);
        out.restored = layer.gl === next;
        JXG.JSXGraph.freeBoard(board);
        return out;
    });
    assert.deepEqual(result, { delayed: true, fresh: true, pixel: 255, live: 1, bounded: true, restored: true });
    assert.deepEqual(p.errors, []);
});

test('the retry is cancelled on leaving the screen, restoration and removal', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="a"></div><div style="height:3000px"></div>' });
    const result = await p.evaluate(async () => {
        const { layer, board } = T.scene({ parent: document.getElementById('a'), width: 180, height: 140 });
        await T.until(() => layer.live);
        const pending = new Set(), set = window.setTimeout, clear = window.clearTimeout;
        window.setTimeout = (fn, ms, ...args) => {
            const id = set(fn, ms, ...args);
            if (ms === 1000) pending.add(id);
            return id;
        };
        window.clearTimeout = (id) => {
            pending.delete(id);
            clear(id);
        };
        const ext = layer.gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await T.until(() => layer.mode === 'lost');
        const counts = [pending.size];
        scrollTo(0, 180); // Still within the 200 px margin.
        await T.frames();
        counts.push(pending.size);
        scrollTo(0, 0);
        await T.frames();
        counts.push(pending.size);
        ext.restoreContext();
        await T.until(() => layer.live);
        counts.push(pending.size);
        ext.loseContext();
        await T.until(() => layer.mode === 'lost');
        counts.push(pending.size);
        JXG.JSXGraph.freeBoard(board);
        counts.push(pending.size);
        return counts;
    });
    assert.deepEqual(result, [1, 0, 1, 0, 1, 0]);
    assert.deepEqual(p.errors, []);
});

test('a lost view in the margin yields its slot to a view on screen', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="a"></div><div style="height:3000px"></div>' });
    const result = await p.evaluate(async () => {
        T.GLBudget.max = 1;
        const options = { parent: document.getElementById('a'), width: 180, height: 140 };
        const a = T.scene(options), b = T.scene(options);
        await T.until(() => a.layer.live && b.layer.mode === 'cpu');
        a.layer.gl.getExtension('WEBGL_lose_context').loseContext();
        await T.until(() => a.layer.mode === 'lost');
        scrollTo(0, 180);
        await T.frames(4);
        const state = [a.layer.mode, b.layer.live, T.GLBudget.live()];
        JXG.JSXGraph.freeBoard(a.board);
        JXG.JSXGraph.freeBoard(b.board);
        return state;
    });
    assert.deepEqual(result, ['cpu', true, 1]);
    assert.deepEqual(p.errors, []);
});

// A browser eviction can leave a lost context without a restore event.
test('a lost context that is never restored recovers after the view goes offscreen and back', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="a"></div><div style="height:3000px"></div><div id="b"></div>' });
    const r = await p.evaluate(async () => {
        T.GLBudget.offscreenMs = 250;
        const a = T.scene({ parent: document.getElementById('a') }),
            out = {};
        await T.until(() => a.layer.mode === 'webgl2');
        const gl = a.layer.gl;
        // An eviction: the context is lost and no restore follows.
        gl.getExtension('WEBGL_lose_context').loseContext();
        await T.until(() => a.layer.mode === 'lost');
        await new Promise((done) => setTimeout(done, 400));
        out.stillLostWhileVisible = a.layer.mode;
        document.getElementById('b').scrollIntoView();
        await T.until(() => a.layer.mode === 'released', 5000);
        out.away = a.layer.mode;
        a.div.scrollIntoView();
        await T.until(() => a.layer.mode === 'webgl2', 5000);
        out.back = a.layer.mode;
        out.fresh = a.layer.gl !== gl && !a.layer.gl.isContextLost();
        out.centre = T.centre(a.layer);
        out.source = T.depthSource(a.layer);
        out.live = T.GLBudget.live();
        out.events = a.events;
        return out;
    });
    assert.equal(r.stillLostWhileVisible, 'lost', 'a visible layer keeps drawing the CPU wireframe');
    assert.equal(r.away, 'released');
    assert.equal(r.back, 'webgl2');
    assert.ok(r.fresh);
    assert.equal(r.centre[3], 255);
    assert.equal(r.source, 'gpu');
    assert.equal(r.live, 1);
    assert.deepEqual(r.events, ['webgl2', 'lost', 'glcontextlost', 'released', 'webgl2']);
    assert.deepEqual(p.errors, []);
});
