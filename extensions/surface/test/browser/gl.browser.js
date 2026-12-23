// WP2 browser tests: GL runtime (gl3d/layer.js, renderer.js, programs.js).
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/gl.browser.js'
//
// GLLayer reaches a bundle only through WP3's install(), so the page imports the ES module
// sources directly from the helpers.js server (spec A1.6). Chromium runs WebGL through
// SwiftShader (helpers.CHROMIUM_ARGS).
/* global T */ // T: the in-page test library, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { inflateSync } from 'node:zlib';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

// In-page test library (module code). Test-only drawables, no app modules.
const LIB = String.raw`
import { GLLayer, GLBudget } from '/extensions/surface/gl3d/layer.js';
import * as projection from '/extensions/surface/gl3d/projection.js';
import * as depth from '/extensions/surface/gl3d/depth.js';
import * as programs from '/extensions/surface/gl3d/programs.js';
const T = (window.T = { GLLayer, GLBudget, projection, depth, programs });

T.hills = (x, y) => 7 * x * y * Math.exp(-(x * x + y * y));

// A C2-shaped graph mesh of F on [x0,x1]×[y0,y1] with n×n cells.
T.gridMesh = function (F, [x0, x1], [y0, y1], n = 96) {
    const N = (n + 1) * (n + 1),
        positions = new Float32Array(3 * N),
        params = new Float32Array(2 * N),
        indices = new Uint16Array(6 * n * n);
    let lo = Infinity, hi = -Infinity, t = 0;
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const k = j * (n + 1) + i, x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * j) / n, z = F(x, y);
            positions[3 * k] = x; positions[3 * k + 1] = y; positions[3 * k + 2] = z;
            params[2 * k] = i / n; params[2 * k + 1] = j / n;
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

// A test-only C7 drawable around a mesh.
T.drawable = function (mesh, extra = {}) {
    const style = { ramp: null, colorRange: null, color: null, colors: null, clip: null,
        wire: { visible: true, lines: 24, strength: 0.29 }, lighting: true, polygonOffset: 0, ...(extra.style || {}) };
    return {
        id: 0, version: 1, kind: 'surface', occluder: 'auto', opacity: 1, ...extra,
        mesh: () => mesh,
        style: () => style,
        paramRange: () => [mesh.uRange, mesh.vRange],
        surfacePoint: (u, v) => [u, v, T.hills(u, v)]
    };
};

T.mount = function ({ width = 520, height = 410, bbox = [-8, 8, 8, -8], llft = [-6, -6], size = [12, 12],
        box = [[-2, 2], [-2, 2], [-1, 1]], projection = 'parallel', style = '' } = {}) {
    const div = document.createElement('div');
    div.style.cssText = 'width:' + width + 'px;height:' + height + 'px;margin:13px 7px;' + style;
    document.body.appendChild(div);
    const board = JXG.JSXGraph.initBoard(div, { boundingbox: bbox, axis: false, showNavigation: false,
        showCopyright: false, pan: { enabled: false }, zoom: { enabled: false } });
    const view = board.create('view3d', [llft, size, box], { projection, axesPosition: 'none',
        xPlaneRear: { visible: false }, yPlaneRear: { visible: false }, zPlaneRear: { visible: false } });
    return { div, board, view };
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

T.live = (layer) => T.until(() => layer.mode !== 'pending');

// Colour of the layer canvas at CSS px (sx, sy): render and read in the same task.
T.pixel = function (layer, sx, sy) {
    layer.render();
    const gl = layer.gl, px = new Uint8Array(4), s = layer.canvas.width / layer.board.canvasWidth;
    gl.readPixels(Math.floor(sx * s), layer.canvas.height - 1 - Math.floor(sy * s), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
};

// Decodes the raw two-pass readback (GL rows, bottom first) at CSS px (sx, sy), scale 1.
T.decode = function (raw, w, h, sx, sy) {
    const col = Math.floor(sx), row = h - 1 - Math.floor(sy);
    if (col < 0 || row < 0 || col >= w || row >= h) return null;
    const k = 4 * (row * w + col), a = raw.rgbaDepthId, b = raw.rgbaUV;
    if (!a[k + 3]) return { id: 0 };
    return { id: a[k + 3], depth: (a[k] * 65536 + a[k + 1] * 256 + a[k + 2]) / 16777215,
        u: (b[k] * 256 + b[k + 1]) / 65535, v: (b[k + 2] * 256 + b[k + 3]) / 65535 };
};
T.readback = function (layer) {
    const W = layer.board.canvasWidth, H = layer.board.canvasHeight;
    for (const d of layer.drawables) layer.renderer.upload(d);
    return { raw: layer.renderer.readDepth(layer, layer.matrix(), W, H), W, H };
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

async function open(t, { dpr = 1, init, body } = {}) {
    const p = await page(browser, null, { dpr, init });
    await p.route('**/__gl.html', (r) => r.fulfill({ contentType: 'text/html', body: html(body) }));
    await p.goto(server.url + '/__gl.html');
    await p.waitForFunction(() => window.T && window.T.ready);
    t.after(() => p.context().close());
    return p;
}

// Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced): pixel (x, y) as [r, g, b, a].
function pngPixel(buf, x, y) {
    let off = 8, w = 0, h = 0, ct = 0;
    const idat = [];
    while (off < buf.length) {
        const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8),
            data = buf.subarray(off + 8, off + 8 + len);
        if (type === 'IHDR') {
            w = data.readUInt32BE(0);
            h = data.readUInt32BE(4);
            ct = data[9];
        }
        if (type === 'IDAT') idat.push(data);
        off += 12 + len;
    }
    const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat)),
        out = Buffer.alloc(stride * h);
    for (let r = 0; r < h; r++) {
        const f = raw[r * (stride + 1)], src = raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1));
        for (let i = 0; i < stride; i++) {
            const a = i >= bpp ? out[r * stride + i - bpp] : 0, b = r ? out[(r - 1) * stride + i] : 0,
                c = i >= bpp && r ? out[(r - 1) * stride + i - bpp] : 0;
            let v = src[i];
            if (f === 1) v += a;
            else if (f === 2) v += b;
            else if (f === 3) v += (a + b) >> 1;
            else if (f === 4) {
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            out[r * stride + i] = v & 255;
        }
    }
    const k = y * stride + x * bpp;
    return { w, h, rgba: [out[k], out[k + 1], out[k + 2], bpp === 4 ? out[k + 3] : 255] };
}

test('alignment: GL point sprites vs SVG point3d (experiment port, 7 cameras, parallel + central, dpr 1 and 2)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const dpr of [1, 2]) {
        const p = await open(t, { dpr });
        const res = await p.evaluate(async () => {
            const pts = [[-2, -3, -1], [2, -3, -1], [2, 3, -1], [-2, 3, -1], [-2, -3, 5], [2, -3, 5], [2, 3, 5],
                [-2, 3, 5], [0, 0, 2], [1.3, -0.7, 3.9], [-1.1, 2.2, 0.4], [0.5, 1.5, 4.5]];
            const cameras = [null, [0.3, 0.2], [2.5, 0.9], [4.0, 1.4], [5.7, -0.4], [1.0, 0.5, 0.6], 'trackball'];
            const out = {};
            for (const projection of ['parallel', 'central']) {
                const { div, board, view } = T.mount({ llft: [-6, -3], size: [8, 8],
                    box: [[-2, 2], [-3, 3], [-1, 5]], projection });
                const P3 = pts.map((q) => view.create('point3d', q, { size: 3, withLabel: false }));
                const layer = T.GLLayer.of(view);
                await T.live(layer);
                const gl = layer.gl;
                const sh = (type, src) => {
                    const s = gl.createShader(type);
                    gl.shaderSource(s, src);
                    gl.compileShader(s);
                    return s;
                };
                const prog = gl.createProgram();
                gl.attachShader(prog, sh(gl.VERTEX_SHADER,
                    'attribute vec3 p; uniform mat4 m; void main(){ gl_Position = m * vec4(p, 1.0); gl_PointSize = 5.0; }'));
                gl.attachShader(prog, sh(gl.FRAGMENT_SHADER,
                    'precision mediump float; void main(){ gl_FragColor = vec4(1.0); }'));
                gl.linkProgram(prog);
                const aP = gl.getAttribLocation(prog, 'p'), uM = gl.getUniformLocation(prog, 'm'),
                    buf = gl.createBuffer();
                let maxErr = 0, worst = null, sizeOk = true, ndcOk = true, missing = 0;
                for (const cam of cameras) {
                    if (cam === 'trackball') {
                        view.setAttribute({ trackball: { enabled: true } });
                        view._trackball = { dx: 30, dy: -12, x: 40, y: 25 };
                        view._hasMoveTrackball = true;
                        board._change3DView = true;
                        board.update();
                        board._change3DView = false;
                        view._hasMoveTrackball = false;
                    } else if (cam) {
                        view.bank_slide.setValue(cam.length === 3 ? cam[2] : 0);
                        view.setView(cam[0], cam[1]);
                    }
                    board.update();
                    const w = layer.canvas.width, h = layer.canvas.height, m = layer.matrix(),
                        rgba = new Uint8Array(w * h * 4);
                    sizeOk = sizeOk && w === Math.round(board.canvasWidth * layer.dpr) && h === Math.round(board.canvasHeight * layer.dpr);
                    gl.useProgram(prog);
                    gl.uniformMatrix4fv(uM, false, m);
                    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                    gl.viewport(0, 0, w, h);
                    gl.disable(gl.DEPTH_TEST);
                    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
                    gl.enableVertexAttribArray(aP);
                    gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
                    for (let i = 0; i < pts.length; i++) {
                        const q = T.projection.applyMat(m, pts[i]);
                        if (q[2] < -1 || q[2] > 1) ndcOk = false;
                        const node = P3[i].element2D.rendNode,
                            sx = parseFloat(node.getAttribute('cx')), sy = parseFloat(node.getAttribute('cy'));
                        if (!(sx > 4 && sy > 4 && sx < board.canvasWidth - 4 && sy < board.canvasHeight - 4)) continue;
                        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts[i]), gl.STREAM_DRAW);
                        gl.clearColor(0, 0, 0, 0);
                        gl.clear(gl.COLOR_BUFFER_BIT);
                        gl.drawArrays(gl.POINTS, 0, 1);
                        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                        // Coverage-weighted centroid (the context is antialiased) in CSS px, y down.
                        let ax = 0, ay = 0, aw = 0;
                        for (let y = 0; y < h; y++)
                            for (let x = 0; x < w; x++) {
                                const a = rgba[4 * (y * w + x) + 3];
                                if (a) { ax += a * (x + 0.5); ay += a * (h - y - 0.5); aw += a; }
                            }
                        if (!aw) { missing++; continue; }
                        const err = Math.hypot(ax / aw / layer.dpr - sx, ay / aw / layer.dpr - sy);
                        if (err > maxErr) { maxErr = err; worst = { cam: String(cam), i }; }
                    }
                    gl.disableVertexAttribArray(aP);
                }
                gl.deleteBuffer(buf);
                gl.deleteProgram(prog);
                out[projection] = { maxErr, worst, sizeOk, ndcOk, missing, mode: layer.mode, dpr: layer.dpr };
                layer.destroy();
                JXG.JSXGraph.freeBoard(board);
                div.remove();
            }
            return out;
        });
        for (const projection of ['parallel', 'central']) {
            const r = res[projection];
            t.diagnostic(`dpr ${dpr} ${projection}: max |GL − SVG| = ${r.maxErr.toFixed(3)} px (${r.mode})`);
            assert.equal(r.mode, 'webgl2');
            assert.equal(r.missing, 0, 'every on-canvas point rasterised');
            assert.ok(r.sizeOk, 'backing store = round(W·dpr) × round(H·dpr)');
            assert.ok(r.ndcOk, 'NDC z inside [−1, 1]');
            const limit = Math.min(0.5, 0.75 / dpr);
            assert.ok(r.maxErr <= limit, `${projection} dpr ${dpr}: ${r.maxErr} > ${limit} at ${JSON.stringify(r.worst)}`);
        }
        assert.deepEqual(p.errors, []);
    }
});

test('readback alignment: the uv pass under each SVG point3d on the surface is that point (parallel + central, dpr 1 and 2)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const dpr of [1, 2]) {
        const p = await open(t, { dpr });
        const res = await p.evaluate(async () => {
            const out = {};
            for (const projection of ['parallel', 'central']) {
                const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2], 96),
                    { div, board, view } = T.mount({ box: [[-2, 2], [-2, 2], mesh.zRange], projection });
                view.setView(0.8, 1.0);
                const layer = T.GLLayer.of(view), d = T.drawable(mesh);
                layer.add(d);
                await T.live(layer);
                // 50 deterministic surface points (Halton sequence, bases 2 and 3).
                const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
                const pts = [];
                for (let i = 1; pts.length < 50; i++) {
                    const u = 0.02 + 0.96 * halton(i, 2), v = 0.02 + 0.96 * halton(i, 3), x = -2 + 4 * u, y = -2 + 4 * v;
                    pts.push({ u, v, p: view.create('point3d', [x, y, T.hills(x, y)], { size: 2, withLabel: false }) });
                }
                board.update();
                const { raw, W, H } = T.readback(layer), m = layer.matrix();
                let checked = 0, worst = 0, hidden = 0, wrongId = 0;
                for (const { u, v, p: P } of pts) {
                    const node = P.element2D.rendNode,
                        sx = parseFloat(node.getAttribute('cx')), sy = parseFloat(node.getAttribute('cy')),
                        q = T.decode(raw, W, H, sx, sy),
                        wz = T.projection.toScreen(m, [P.X(), P.Y(), P.Z()], W, H)[2];
                    if (!q || q.id !== d.id) { wrongId++; continue; }
                    // Behind another sheet: the front-most fragment is nearer than the point.
                    if (q.depth < wz - 2e-3) { hidden++; continue; }
                    checked++;
                    worst = Math.max(worst, Math.abs(q.u - u), Math.abs(q.v - v));
                }
                out[projection] = { checked, worst, hidden, wrongId, cell: 1 / 96 };
                layer.destroy();
                JXG.JSXGraph.freeBoard(board);
                div.remove();
            }
            return out;
        });
        for (const projection of ['parallel', 'central']) {
            const r = res[projection];
            t.diagnostic(`dpr ${dpr} ${projection}: ${r.checked} visible points, max |Δuv| = ${r.worst.toExponential(2)}, hidden ${r.hidden}`);
            assert.equal(r.wrongId, 0, 'every point lies on the drawn surface');
            assert.ok(r.checked >= 35, 'enough visible points: ' + r.checked);
            assert.ok(r.worst <= r.cell, `uv within one grid cell: ${r.worst}`);
        }
        assert.deepEqual(p.errors, []);
    }
});

async function slopingPlanes(mode) {
    if (mode === 'webgl1') {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === 'webgl2' ? null : get.call(this, type, ...args);
        };
    }
    const { install } = await import('/extensions/surface/gl3d/index.js');
    const { createSurfaceView } = install(JXG);
    const frames = [];
    for (const redFirst of [true, false]) {
        const div = document.createElement('div');
        div.style.cssText = 'width:320px;height:320px';
        document.body.appendChild(div);
        const board = JXG.JSXGraph.initBoard(div, {
            boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false, showNavigation: false, showCopyright: false
        });
        try {
            const view = createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } }),
                layer = view.glLayer(),
                surfaces = {};
            for (const name of redFirst ? ['red', 'green'] : ['green', 'red']) {
                const red = name === 'red', z = red ? 0 : 0.0001;
                surfaces[name] = view.create('glsurface3d', [(x) => x / 2 + z, [-1, 1], [-1, 1]], {
                    resolution: red ? 8 : 31, lighting: false, wire: { visible: false },
                    colorMap: red ? '#ff0000' : '#00ff00'
                });
            }
            await T.live(layer);
            const { red, green } = surfaces;
            // Interior of both planes, about 480 depth steps apart. The colour
            // and pick passes rasterise the vertices at different pixel scales.
            const screen = [190.5, 160.5], xy = [0.305, -0.005];
            for (const phase of ['rest', 'motion', 'settled']) {
                layer.setMotion(phase === 'motion');
                board.update();
                const rgba = T.pixel(layer, ...screen), buf = layer.depth();
                frames.push({
                    mode: layer.mode, phase, redFirst, rgba, source: buf.source, width: buf.width,
                    pickedGreen: view.pick(screen)?.element === green,
                    greenHidden: view.isOccluded(green.F(...xy), { on: green }),
                    redHidden: view.isOccluded(red.F(...xy), { on: red })
                });
            }
        } finally {
            JXG.JSXGraph.freeBoard(board);
            div.remove();
        }
    }
    return frames;
}

test('high-DPI picks and overlays follow the nearer of two differently sampled sloping planes', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const mode of ['webgl2', 'webgl1']) {
        const p = await open(t, { dpr: 2 });
        const frames = await p.evaluate(slopingPlanes, mode);
        assert.deepEqual(p.errors, []);
        for (const row of frames) {
            const detail = JSON.stringify(row), motion = row.phase === 'motion';
            assert.equal(row.mode, mode, detail);
            assert.equal(row.source, motion ? 'cpu' : 'gpu', detail);
            assert.equal(row.width, motion ? 80 : 320, detail);
            assert.deepEqual(row.rgba, [0, 255, 0, 255], detail);
            assert.equal(row.pickedGreen, true, detail);
            assert.equal(row.greenHidden, false, detail);
            assert.equal(row.redHidden, true, detail);
        }
    }
});

test('WebGL 2 draws and picks the final triangle of a 65536-vertex grid', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { body: '<div id="board" style="width:320px;height:320px"></div>' });
    const result = await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        const { createSurfaceView } = install(JXG);
        const board = JXG.JSXGraph.initBoard('board', {
            boundingbox: [0.995, 1.003, 1.003, 0.995], axis: false, showNavigation: false, showCopyright: false
        });
        try {
            // Magnify the last cell. Only its upper triangle uses vertex 65535.
            const view = createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } }),
                layer = view.glLayer(),
                grid = {
                    n: 255, domain: [[0, 1], [0, 1]], lo: 0, hi: 0,
                    vertices: Array.from({ length: 65536 }, (_, i) => [(i % 256) / 255, Math.floor(i / 256) / 255, 0]),
                    triangles: [[65278, 65279, 65534], [65279, 65535, 65534]]
                },
                surface = view.create('glsurface3d', [grid], {
                    colorMap: '#00ff00', lighting: false, wire: { visible: false }
                });
            await T.live(layer);
            board.update();
            const sample = (x) => {
                const [sx, sy] = T.projection.toScreen(layer.matrix(), [x, x, 0], 320, 320);
                return { rgba: T.pixel(layer, sx, sy), picked: view.pick([sx, sy])?.element === surface };
            };
            return { mode: layer.mode, source: layer.depth().source, lower: sample(0.9966), upper: sample(0.9993) };
        } finally {
            JXG.JSXGraph.freeBoard(board);
        }
    });
    assert.deepEqual(p.errors, []);
    const green = { rgba: [0, 255, 0, 255], picked: true };
    assert.deepEqual(result, { mode: 'webgl2', source: 'gpu', lower: green, upper: green });
});

test('GPU vs CPU: layer.depth() agrees with depth.rasterize on a Hills mesh', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const res = await p.evaluate(async () => {
        const out = {};
        for (const projection of ['parallel', 'central']) {
            const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2], 96),
                { div, board, view } = T.mount({ box: [[-2, 2], [-2, 2], mesh.zRange], projection });
            view.setView(1.1, 0.35);
            const layer = T.GLLayer.of(view), d = T.drawable(mesh);
            layer.add(d);
            await T.live(layer);
            board.update();
            const gpu = layer.depth(), again = layer.depth(), m = layer.matrix(),
                W = board.canvasWidth, H = board.canvasHeight,
                cpu = T.depth.rasterize([{ id: d.id, positions: mesh.positions, params: mesh.params,
                    indices: mesh.indices, clip: null }], m, W, H, 1, 'cpu');
            // Depth: SwiftShader snaps vertices to 1/16 px (4 subpixel bits), the CPU twin to 1/256 px,
            // so on steep triangles the same plane is sampled up to ~1/32 px apart (measured: ≤ 0.1 px
            // times the slope). The bound is 1e-4 plus 1/8 px times the local depth slope (CPU
            // buffer, same-sheet neighbours).
            const w = gpu.width;
            let same = 0, both = 0, maxDz = 0, covered = 0, within = 0, bad = 0, worstRatio = 0, sheets = 0;
            for (let i = 0; i < gpu.id.length; i++) {
                if (gpu.id[i] || cpu.id[i]) covered++;
                if (gpu.id[i] === cpu.id[i]) same++;
                if (!(gpu.id[i] && cpu.id[i])) continue;
                both++;
                const dz = Math.abs(gpu.depth[i] - cpu.depth[i]), x = i % w, y = (i - x) / w;
                maxDz = Math.max(maxDz, dz);
                if (dz <= 1e-4) within++;
                let slope = 0, jump = false;
                for (let dy = -1; dy <= 1; dy++)
                    for (let dx = -1; dx <= 1; dx++) {
                        const xx = x + dx, yy = y + dy;
                        if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= gpu.height) continue;
                        const j = yy * w + xx;
                        if (cpu.id[j] !== cpu.id[i]) { jump = true; continue; }
                        const g = Math.abs(cpu.depth[j] - cpu.depth[i]) / Math.hypot(dx, dy);
                        if (g > 0.02) jump = true; // another sheet: a fold or silhouette
                        else slope = Math.max(slope, g);
                    }
                if (jump && dz > 1e-4 + slope / 8) { sheets++; continue; }
                if (dz > 1e-4 + slope / 8) bad++;
                if (slope > 0 && dz > 1e-4) worstRatio = Math.max(worstRatio, dz / slope);
            }
            // 200 random pixels on the surface: pick uv within one grid cell.
            let seed = 7, picks = 0, worstUV = 0, tries = 0;
            const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
            while (picks < 200 && tries++ < 100000) {
                const sx = rnd() * W, sy = rnd() * H, a = T.depth.pickAt(gpu, sx, sy), b = T.depth.pickAt(cpu, sx, sy);
                if (!a || !b || a.id !== d.id || b.id !== d.id) continue;
                picks++;
                worstUV = Math.max(worstUV, Math.abs(a.u - b.u), Math.abs(a.v - b.v));
            }
            out[projection] = { source: gpu.source, cached: gpu === again, size: [gpu.width, gpu.height, W, H],
                sameShare: same / gpu.id.length, coveredSame: (same - (gpu.id.length - covered)) / covered,
                maxDz, within: within / both, bad, sheets: sheets / both, worstRatio, picks, worstUV, key: gpu.key === layer.key() };
            layer.pickScale = 0.5;
            const half = layer.depth();
            out[projection].half = [half.width, half.height, half.scale, Math.round(W / 2), Math.round(H / 2)];
            layer.destroy();
            JXG.JSXGraph.freeBoard(board);
            div.remove();
        }
        return out;
    });
    for (const projection of ['parallel', 'central']) {
        const r = res[projection];
        t.diagnostic(`${projection}: same id ${(100 * r.sameShare).toFixed(2)} % (covered ${(100 * r.coveredSame).toFixed(2)} %), ` +
            `|Δdepth| ≤ 1e-4 on ${(100 * r.within).toFixed(2)} %, worst |Δdepth|/slope ${r.worstRatio.toFixed(4)} px, ` +
            `sheet changes ${(100 * r.sheets).toFixed(3)} %, max |Δuv| ${r.worstUV.toExponential(2)}`);
        assert.equal(r.source, 'gpu');
        assert.ok(r.cached, 'depth() is cached per key');
        assert.ok(r.key, 'buffer key = layer.key()');
        assert.deepEqual(r.size.slice(0, 2), r.size.slice(2));
        assert.ok(r.sameShare >= 0.99, 'same id on ≥ 99 % of pixels');
        assert.equal(r.bad, 0, '|Δdepth| ≤ 1e-4 + slope/8 on every same-sheet pixel');
        assert.ok(r.sheets <= 0.01, 'a different sheet on ≤ 1 % of pixels (folds, silhouettes): ' + r.sheets);
        assert.equal(r.picks, 200);
        assert.ok(r.worstUV <= 1 / 96, 'pick uv within one grid cell: ' + r.worstUV);
        assert.deepEqual(r.half.slice(0, 3), [r.half[3], r.half[4], 0.5], 'pickScale 0.5 halves the buffer');
    }
    assert.deepEqual(p.errors, []);
});

test('canvas: backing store is round(W·dpr) × round(H·dpr), rechecked on board update', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const dpr of [1, 1.5, 2, 3]) {
        const p = await open(t, { dpr });
        const r = await p.evaluate(async () => {
            const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2], 32),
                { div, board, view } = T.mount({ width: 333, height: 251, box: [[-2, 2], [-2, 2], mesh.zRange] });
            const layer = T.GLLayer.of(view);
            layer.add(T.drawable(mesh));
            await T.live(layer);
            const first = [layer.canvas.width, layer.canvas.height, board.canvasWidth, board.canvasHeight];
            div.style.width = '401px';
            div.style.height = '277px';
            board.resizeContainer(401, 277);
            board.update();
            const second = [layer.canvas.width, layer.canvas.height, board.canvasWidth, board.canvasHeight];
            const host = layer.canvas.parentNode;
            return { first, second, dpr: layer.dpr, cls: layer.canvas.className,
                inLayer: host.localName === 'foreignObject' && host.parentNode === board.renderer.layer[0],
                size: [layer.canvas.clientWidth, layer.canvas.clientHeight], pe: getComputedStyle(layer.canvas).pointerEvents,
                top: (() => { const b = div.getBoundingClientRect(), e = document.elementFromPoint(b.left + 200, b.top + 138); return e && e.tagName; })() };
        });
        const k = Math.min(2, dpr);
        assert.equal(r.dpr, k);
        assert.deepEqual(r.first.slice(0, 2), [Math.round(r.first[2] * k), Math.round(r.first[3] * k)]);
        assert.deepEqual(r.second.slice(0, 2), [Math.round(r.second[2] * k), Math.round(r.second[3] * k)]);
        assert.equal(r.cls, 'jxg-gl');
        assert.ok(r.inLayer, 'canvas is in the first SVG layer');
        assert.deepEqual(r.size, r.second.slice(2));
        assert.equal(r.pe, 'none');
        assert.notEqual(r.top, 'CANVAS', 'hit tests reach the SVG, not the canvas');
        assert.deepEqual(p.errors, []);
    }
});

test('program cache: getUniformLocation is never called after the first draw', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const init = () => {
        window.__glCalls = { uniform: 0, attrib: 0 };
        for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
            if (!C) continue;
            const u = C.prototype.getUniformLocation, a = C.prototype.getAttribLocation;
            C.prototype.getUniformLocation = function () { window.__glCalls.uniform++; return u.apply(this, arguments); };
            C.prototype.getAttribLocation = function () { window.__glCalls.attrib++; return a.apply(this, arguments); };
        }
    };
    const p = await open(t, { init });
    const r = await p.evaluate(async () => {
        const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2], 64),
            { board, view } = T.mount({ box: [[-2, 2], [-2, 2], mesh.zRange] });
        const layer = T.GLLayer.of(view);
        layer.add(T.drawable(mesh));
        layer.add(T.drawable(mesh, { opacity: 0.5, style: { color: [0.3, 0.3, 0.8] } }));
        await T.live(layer);
        layer.render();
        const afterFirst = { ...window.__glCalls };
        for (let i = 0; i < 12; i++) {
            view.setView(0.3 * i, 0.2 + 0.05 * i);
            board.update();
        }
        T.readback(layer);
        board.renderer.dumpToDataURI();
        layer.snapshot();
        return { afterFirst, end: { ...window.__glCalls }, mode: layer.mode };
    });
    assert.equal(r.mode, 'webgl2');
    assert.ok(r.afterFirst.uniform > 0, 'the cache was filled at link time');
    assert.deepEqual(r.end, r.afterFirst, 'no location lookups after the first draw');
    assert.deepEqual(p.errors, []);
});

test('export: dumpToDataURI contains the GL frame as an <image> PNG with an opaque centre', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { dpr: 2 });
    const r = await p.evaluate(async () => {
        const mesh = T.gridMesh(T.hills, [-2, 2], [-2, 2], 96),
            { board, view } = T.mount({ box: [[-2, 2], [-2, 2], mesh.zRange] });
        view.create('point3d', [0, 0, 0], { size: 4 });
        const layer = T.GLLayer.of(view);
        layer.add(T.drawable(mesh));
        await T.live(layer);
        const uri = board.renderer.dumpToDataURI(),
            svg = atob(uri.split(',')[1]),
            m = /<image[^>]*href="(data:image\/png;base64,[^"]+)"/.exec(svg);
        return { hasImage: svg.includes('<image'), png: m && m[1].split(',')[1], W: board.canvasWidth, H: board.canvasHeight,
            firstIsImage: /<g[^>]*>\s*<image/.test(svg), left: board.renderer.layer[0].querySelectorAll('image').length,
            restored: layer.canvas.parentNode === board.renderer.layer[0].firstChild };
    });
    assert.ok(r.hasImage, 'export contains <image');
    assert.ok(r.png, 'the image is a PNG data URL');
    assert.ok(r.firstIsImage, 'the image is the first child of a layer group');
    assert.equal(r.left, 0, 'the image is removed after export');
    assert.ok(r.restored, 'the live host is restored in place');
    const png = pngPixel(Buffer.from(r.png, 'base64'), 0, 0);
    const centre = pngPixel(Buffer.from(r.png, 'base64'), png.w >> 1, png.h >> 1);
    assert.equal(png.w, Math.round(r.W * 2));
    assert.equal(centre.rgba[3], 255, 'centre pixel is opaque: ' + centre.rgba);
    assert.deepEqual(p.errors, []);
});

test('renderer: opaque/translucent passes, z clip, occluder rule, lines with fill, events and destroy', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        // The surface covers [-1.5, 1.5]² of a [-2, 2]² box, so the floor shows around it.
        const mesh = T.gridMesh(T.hills, [-1.5, 1.5], [-1.5, 1.5], 96),
            { board, view } = T.mount({ box: [[-2, 2], [-2, 2], [mesh.zRange[0] - 0.05, mesh.zRange[1] + 0.05]] });
        const events = [];
        board.on('glmode', (mode, layer) => events.push([mode, !!layer]));
        view.setView(0.4, 1.4); // nearly top-down: one sheet per pixel
        const layer = T.GLLayer.of(view);
        out.same = T.GLLayer.of(view) === layer && view._glLayer === layer && T.GLLayer.of(view, { create: false }) === layer;
        out.initial = layer.mode;
        const d = T.drawable(mesh);
        out.id = layer.add(d);
        out.idAgain = layer.add(d);
        await T.live(layer);
        out.events = events.slice();
        out.mrt = layer.renderer.mrt;
        board.update();
        const W = board.canvasWidth, H = board.canvasHeight, cx = W / 2, cy = H / 2;
        out.opaque = T.pixel(layer, cx, cy);
        // Translucent: alpha ≈ opacity (premultiplied output), not an occluder under 'auto'.
        d.opacity = 0.5;
        layer.invalidate();
        out.translucent = T.pixel(layer, cx, cy);
        out.occludersAuto = layer.occluders().length;
        d.occluder = true;
        out.occludersForced = layer.occluders().length;
        d.opacity = 1;
        d.occluder = 'auto';
        // z clip: the peak of the hills (x = y = 1/√2) is discarded in colour and readback.
        const peak = [Math.SQRT1_2, Math.SQRT1_2, T.hills(Math.SQRT1_2, Math.SQRT1_2)],
            m = layer.matrix(), sp = T.projection.toScreen(m, peak, W, H);
        let rb = T.readback(layer);
        out.peakBefore = T.decode(rb.raw, W, H, sp[0], sp[1]);
        const keyBefore = layer.key();
        d.style().clip = [mesh.zRange[0], 0.5 * peak[2]];
        layer.invalidate();
        out.keyChanged = layer.key() !== keyBefore;
        rb = T.readback(layer);
        out.peakClipped = T.decode(rb.raw, W, H, sp[0], sp[1]);
        d.style().clip = null;
        // Lines drawable with a fill quad below the surface, larger than the domain: drawn, never an occluder.
        const z0 = mesh.zRange[0] - 0.04, e = 2;
        const box = { version: 1, kind: 'lines', occluder: false, opacity: 1,
            mesh: () => ({ positions: new Float32Array([-e, -e, z0, e, -e, z0, e, e, z0, -e, e, z0]),
                indices: new Uint16Array([0, 1, 1, 2, 2, 3, 3, 0]), triangles: new Uint16Array([0, 1, 2, 0, 2, 3]) }),
            style: () => ({ color: [246, 249, 251], lineColor: [215, 225, 234], lineWidth: 1 }) };
        layer.add(box);
        out.boxId = box.id;
        out.occludersWithBox = layer.occluders().map((x) => x.id);
        // A point of the floor outside the surface's silhouette.
        board.update();
        const corner = T.projection.toScreen(layer.matrix(), [1.9, -1.9, z0], W, H);
        out.floorPixel = T.pixel(layer, corner[0], corner[1]);
        rb = T.readback(layer);
        out.floorReadback = T.decode(rb.raw, W, H, corner[0], corner[1]);
        layer.remove(box);
        out.afterRemove = layer.count;
        // Ids: 1..254, past 254 throws.
        const extra = [];
        for (let i = 0; i < 253; i++) extra.push(layer.add(T.drawable(mesh, { opacity: 0 })));
        out.maxId = Math.max(...extra);
        try { layer.add(T.drawable(mesh)); out.threw = false; } catch (e) { out.threw = true; }
        for (const x of layer.drawables.slice(1)) layer.remove(x);
        // Shader sources carry no display constants.
        const src = Object.values(T.programs.SHADERS).map((s) => s.vs + s.fs).join('\n');
        out.magic = /(^|[^0-9])(0?\.74|1\.48)([^0-9]|$)/.test(src);
        // Destroy restores everything.
        const live = T.GLBudget.live(), proto = Object.getPrototypeOf(board.renderer).dumpToDataURI;
        layer.destroy();
        out.destroyed = { canvas: !!layer.canvas.parentNode, view: '_glLayer' in view, liveDrop: live - T.GLBudget.live(),
            dump: board.renderer.dumpToDataURI === proto, handlers: (board.eventHandlers.update || []).length,
            mode: layer.mode, of: T.GLLayer.of(view, { create: false }) };
        layer.destroy();
        return out;
    });
    assert.ok(r.same, 'one layer per view, stored as view._glLayer');
    assert.equal(r.initial, 'pending');
    assert.deepEqual(r.events, [['webgl2', true]], "'glmode' fires with (mode, layer)");
    assert.equal(r.mrt, true, 'WebGL2 reads depth/id and uv back in one MRT pass');
    assert.equal(r.id, 1);
    assert.equal(r.idAgain, 1, 'adding twice keeps the id');
    assert.equal(r.opaque[3], 255);
    assert.ok(Math.abs(r.translucent[3] - 128) <= 2, 'alpha ≈ 0.5: ' + r.translucent);
    assert.equal(r.occludersAuto, 0, "'auto' with opacity < .75 is not an occluder");
    assert.equal(r.occludersForced, 1);
    assert.equal(r.peakBefore.id, 1);
    assert.ok(r.keyChanged, 'a clip change changes the key');
    assert.ok(r.peakClipped.id === 0 || r.peakClipped.depth > r.peakBefore.depth + 1e-4, 'clipped peak is gone from the readback');
    assert.deepEqual(r.occludersWithBox, [1], 'lines drawables never occlude');
    assert.equal(r.boxId, 2);
    assert.ok(r.floorPixel[3] === 255 && r.floorPixel[0] > 200, 'floor fill drawn: ' + r.floorPixel);
    assert.equal(r.floorReadback.id, 0);
    assert.equal(r.afterRemove, 1);
    assert.equal(r.maxId, 254);
    assert.ok(r.threw, 'past 254 drawables add() throws');
    assert.equal(r.magic, false, 'no literal 0.74 / 1.48 in GLSL');
    assert.deepEqual(r.destroyed, { canvas: false, view: false, liveDrop: 1, dump: true, handlers: 0, mode: 'released', of: null });
    assert.deepEqual(p.errors, []);
});
