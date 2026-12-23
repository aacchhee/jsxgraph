// WP3 browser tests: the View3D element layer (gl3d/index.js install, view-ext.js, glsurface3d,
// glbox3d, occlusion, polyline3d, contour3d, arrow3d, axes3d).
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/view3d.browser.js'
//
// The pages load distrib/jsxgraphcore.js and the standalone upstream candidate
// distrib/jsxgraph-gl3d.js (run `make surface` first); one test also loads jsxgraph-surface.js.
// Chromium draws WebGL through SwiftShader (helpers.CHROMIUM_ARGS).
/* global T, JXG, SurfaceMath */ // T: the in-page test library, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

// In-page test library (classic script, after the bundles).
const LIB = String.raw`
const T = (window.T = {});
const G = JXG.GL3D;
T.G = G;
T.hills = (x, y) => 7 * x * y * Math.exp(-(x * x + y * y));
T.sphere = (r = 1) => [
    (u, v) => r * Math.cos(u) * Math.sin(v),
    (u, v) => r * Math.sin(u) * Math.sin(v),
    (u, v) => r * Math.cos(v),
    [0, 2 * Math.PI],
    [0, Math.PI]
];
// World params of a point on the sphere of radius r.
T.sphereUV = (p, r = 1) => {
    let u = Math.atan2(p[1], p[0]);
    if (u < 0) u += 2 * Math.PI;
    return [u, Math.acos(Math.max(-1, Math.min(1, p[2] / r)))];
};

// Deterministic pseudo-random numbers in [0, 1).
T.rng = (seed = 12345) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
};

// A board + createSurfaceView in the explorer layout (scale min(W/3.31, H/3.05)).
T.mount = function ({ width = 560, height = 480, box = [[-2, 2], [-2, 2], [-1.3, 1.3]], boxAspect = [1, 1, 0.74],
        projection = 'parallel', camera = {}, navigation = 'own', size } = {}) {
    const div = document.createElement('div');
    div.style.cssText = 'width:' + width + 'px;height:' + height + 'px;margin:11px 5px;position:relative';
    document.body.appendChild(div);
    const s = Math.min(width / 3.31, height / 3.05);
    const board = JXG.JSXGraph.initBoard(div, { boundingbox: [-width / 2 / s, height / 2 / s, width / 2 / s, -height / 2 / s],
        axis: false, showNavigation: false, showCopyright: false, pan: { enabled: false }, zoom: { enabled: false } });
    const view = G.createSurfaceView(board, { box3D: box, boxAspect, projection, camera, navigation,
        ...(size ? { size } : {}) });
    return { div, board, view };
};

// Frees a board and removes its container (the next mount then sits in the viewport again).
T.free = (board) => {
    const div = board.containerObj;
    JXG.JSXGraph.freeBoard(board);
    div.remove();
};
// View3D azimuth sliders run over [0, 2π]: setView with a wrapped angle.
T.turn = (view, da, el = view.angles.el) => {
    const a = (((view.angles.az + da) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    view.setView(a, el);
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
// Two animation frames, then the renderer's deferred attribute writes (setTimeout) land.
T.settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));

// SVG truth: CSS px of a world point as JSXGraph draws it.
T.scr = (view, p) => {
    const c = view.project3DTo2D(p), b = view.board;
    return [b.origin.scrCoords[1] + (c[1] / c[0]) * b.unitX, b.origin.scrCoords[2] - (c[2] / c[0]) * b.unitY];
};
T.ndc = (view, p) => G.projection.applyMat(G.projection.glMatrixFromView(view), p);
T.zIndex = (view, p) => {
    const r = view.matrix3DRotShift[3];
    return r[0] + r[1] * p[0] + r[2] * p[1] + r[3] * p[2];
};
T.corners = (box) => {
    const out = [];
    for (const z of box[2]) for (const y of box[1]) for (const x of box[0]) out.push([x, y, z]);
    return out;
};

// Unit vector toward the viewer in world coordinates at p (display space = world with Q).
T.toViewer = (view, p) => {
    const e = view.matrix3DRot[3], S = view.getDisplayScale();
    let d;
    if (view.projectionType === 'central') {
        const c = view.bbox3D.map((r) => (r[0] + r[1]) / 2), r = view.getCameraDistance(),
            cam = [0, 1, 2].map((k) => c[k] + (r * e[k + 1]) / S[k]);
        d = [cam[0] - p[0], cam[1] - p[1], cam[2] - p[2]];
    } else d = [e[1] / S[0], e[2] / S[1], e[3] / S[2]];
    const n = Math.hypot(d[0], d[1], d[2]);
    return [d[0] / n, d[1] / n, d[2] / n, n];
};

// Ray cast truth for a graph surface F: true iff the sight line from p (on F) to the viewer stays
// clearly on one side of F (margin) while it is over the domain, and it is not grazing.
T.clearView = (view, F, p, [[x0, x1], [y0, y1]], margin = 0.03) => {
    const d = T.toViewer(view, p), tMax = view.projectionType === 'central' ? d[3] : 20;
    const diff = (t) => {
        const q = [p[0] + t * d[0], p[1] + t * d[1], p[2] + t * d[2]];
        if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1) return null;
        return q[2] - F(q[0], q[1]);
    };
    const d0 = diff(0.02);
    if (d0 === null) return true;
    if (Math.abs(d0) < 0.006) return false;
    const s0 = Math.sign(d0);
    for (let t = 0.02; t < tMax; t += 0.01) {
        const v = diff(t);
        if (v === null) break;
        if (v * s0 <= (t > 0.1 ? margin : 0)) return false;
    }
    return true;
};

// Number of drawn vertices of an SVG path (0 for an empty curve).
T.vertices = (node) => (node && node.getAttribute('d') ? (node.getAttribute('d').match(/[ML]/g) || []).length : 0);
T.pieces = (node) => (node && node.getAttribute('d') ? (node.getAttribute('d').match(/M/g) || []).length : 0);
// A hidden empty curve can retain its last SVG path. Check what is painted
// and check the cleared geometry separately when switching back to WebGL.
T.drawn = (node) => T.vertices(node) >= 2 && /L/.test(node.getAttribute('d')) && getComputedStyle(node).display !== 'none';
T.attr = (el, name) => el.rendNode.getAttribute(name);

// RGBA of the layer canvas at CSS px (render and read in the same task).
T.pixel = function (layer, sx, sy) {
    layer.render();
    const gl = layer.gl, px = new Uint8Array(4), s = layer.canvas.width / layer.board.canvasWidth;
    gl.readPixels(Math.floor(sx * s), layer.canvas.height - 1 - Math.floor(sy * s), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
};

// Length (px) of a NaN-separated user-coordinate polyline (a curve's dataX/dataY).
T.polyLength = (board, X, Y) => {
    let L = 0;
    for (let i = 1; i < X.length; i++) {
        if (!(Number.isFinite(X[i]) && Number.isFinite(X[i - 1]))) continue;
        L += Math.hypot((X[i] - X[i - 1]) * board.unitX, (Y[i] - Y[i - 1]) * board.unitY);
    }
    return L;
};

T.ready = true;
`;

const html = ({ bundles = ['gl3d'], body = '' } = {}) =>
    '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<script src="/distrib/jsxgraphcore.js"></script>' +
    bundles.map((b) => '<script src="/distrib/jsxgraph-' + b + '.js"></script>').join('') +
    '<script>' + LIB + '</script></head><body>' + body + '</body></html>';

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
async function open(t, { dpr = 1, init, bundles, body } = {}) {
    const p = await page(browser, null, { dpr, init });
    const name = '/__view3d_' + ++pageCount + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: html({ bundles, body }) }));
    await p.goto(server.url + name);
    await p.waitForFunction(() => window.T && window.T.ready);
    t.after(() => p.context().close());
    return p;
}

const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');

// --------------------------------------------------------------------------------- install

test('install: JXG.GL3D API; a second install changes nothing; the standalone bundle draws', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const G = JXG.GL3D, P = JXG.View3D.prototype;
        const els = ['glsurface3d', 'glbox3d', 'polyline3d', 'contour3d', 'arrow3d', 'point3d', 'curve3d', 'line3d',
            'text3d', 'functiongraph3d', 'parametricsurface3d'];
        const protos = ['update', 'worldToFocal', 'getCameraDistance', 'pick', 'isOccluded', 'occlusionInfo', 'glLayer',
            'getDisplayScale', 'remove'];
        const opts = ['glsurface3d', 'glbox3d', 'polyline3d', 'contour3d', 'arrow3d', 'point3d', 'curve3d', 'line3d', 'text3d', 'view3d'];
        const snap = () => ({
            els: els.map((n) => JXG.elements[n]),
            protos: protos.map((n) => P[n]),
            opts: opts.map((n) => JXG.Options[n]),
            json: JSON.stringify(opts.map((n) => JXG.Options[n]))
        });
        const a = snap(), again = G.install(JXG), b = snap();
        const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
        const out = {
            keys: Object.keys(G).sort(),
            version: G.version,
            again: again === G,
            elsSame: same(a.els, b.els),
            protosSame: same(a.protos, b.protos),
            optsSame: same(a.opts, b.opts) && a.json === b.json,
            // wrapped exactly once
            wrappedOnce: ['point3d', 'curve3d', 'line3d', 'text3d', 'functiongraph3d', 'parametricsurface3d'].map(
                (n) => typeof JXG.elements[n].__gl3d === 'function' && !JXG.elements[n].__gl3d.__gl3d),
            boxAspectOnce: ['update', 'worldToFocal', 'getCameraDistance'].map(
                (n) => typeof P[n].__gl3dBoxAspect === 'function' && !P[n].__gl3dBoxAspect.__gl3dBoxAspect),
            occlusionDefaults: ['point3d', 'curve3d', 'line3d', 'text3d'].map((n) => JXG.Options[n].occlusion),
            boxAspectDefault: JXG.Options.view3d.boxAspect,
            fns: ['install', 'createBoxAxes', 'createSurfaceView', 'toViewAngles', 'fromViewAngles', 'occlude', 'rampColor']
                .map((k) => typeof G[k]),
            modules: ['mesh', 'contour', 'projection', 'depth', 'runs'].map((k) => typeof G[k] === 'object' && G[k] !== null),
            classes: [typeof G.GLLayer, typeof G.GLBudget.live, G.GLBudget.max],
            ramp: G.ramp.length,
            angles: [G.toViewAngles({ azimuth: -0.55, elevation: 0.52 }), G.fromViewAngles(G.toViewAngles({ azimuth: -0.55, elevation: 0.52 }))],
            surfaceGlobal: typeof window.SurfaceExplorer
        };
        // The standalone bundle draws a surface.
        const { board, view } = T.mount();
        // A board created before install has no options for the new types (install step 2).
        for (const k of ['glsurface3d', 'polyline3d', 'contour3d', 'arrow3d', 'glbox3d']) delete board.options[k];
        delete board.options.view3d.boxaspect;
        const S = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {});
        await T.live(view);
        board.update();
        const layer = view.glLayer(), c = T.scr(view, [0.5, 0.5, T.hills(0.5, 0.5)]);
        out.mode = layer.mode;
        out.pixel = T.pixel(layer, c[0], c[1]);
        out.canvasInSvg = layer.canvas.parentNode.localName === 'foreignObject' &&
            layer.canvas.parentNode.parentNode === board.renderer.layer[0];
        out.elType = S.elType;
        const pl = view.create('polyline3d', [[[0, 0, 0], [1, 1, 1]]], {}), bx = view.create('glbox3d', []),
            ct = view.create('contour3d', [S], { levels: 4 }), ar = view.create('arrow3d', [[0, 0, 0], [1, 0, 0]], {});
        out.lateOptions = [pl, bx, ct, ar].every((e) => !!e && !!board.options[e.elType]) && view.getDisplayScale().join() !== '1,1,1';
        const plain = board.create('view3d', [[-5, -5], [1, 1], [[-1, 1], [-1, 1], [-1, 1]]], { axesPosition: 'none' });
        out.plainScale = plain.getDisplayScale();
        return out;
    });
    assert.deepEqual(r.keys, ['GLBudget', 'GLLayer', 'contour', 'createBoxAxes', 'createSurfaceView', 'depth', 'fromViewAngles',
        'install', 'mesh', 'occlude', 'projection', 'ramp', 'rampColor', 'runs', 'toViewAngles', 'version'].sort());
    assert.equal(r.version, '0.1.0');
    assert.ok(r.again, 'install returns the existing JXG.GL3D');
    assert.ok(r.elsSame, 'element creators unchanged');
    assert.ok(r.protosSame, 'View3D prototype unchanged');
    assert.ok(r.optsSame, 'JXG.Options unchanged');
    assert.deepEqual(r.wrappedOnce, [true, true, true, true, true, true]);
    assert.deepEqual(r.boxAspectOnce, [true, true, true]);
    assert.deepEqual(r.occlusionDefaults, [false, false, false, false]);
    assert.equal(r.boxAspectDefault, null);
    assert.deepEqual(r.fns, Array(7).fill('function'));
    assert.deepEqual(r.modules, [true, true, true, true, true]);
    assert.deepEqual(r.classes, ['function', 'function', 6]);
    assert.equal(r.ramp, 5);
    assert.ok(Math.abs(r.angles[0].az - (Math.PI + 0.55)) < 1e-12 && r.angles[0].el === 0.52);
    assert.ok(Math.abs(r.angles[1].azimuth + 0.55) < 1e-12 && r.angles[1].elevation === 0.52);
    assert.equal(r.surfaceGlobal, 'undefined', 'no surface bundle on this page');
    assert.equal(r.mode, 'webgl2');
    assert.ok(r.pixel[3] > 200, 'surface pixel drawn: ' + r.pixel);
    assert.ok(r.canvasInSvg);
    assert.equal(r.elType, 'glsurface3d');
    assert.ok(r.lateOptions, 'creators copy JXG.Options into an older board');
    assert.deepEqual(r.plainScale, [1, 1, 1], 'boxAspect undefined counts as null (A3.4)');
    noErrors(p);

    // Both bundles on one page, in either order: one JXG.GL3D, every wrapper exactly once.
    for (const bundles of [['gl3d', 'surface'], ['surface', 'gl3d']]) {
        const q = await open(t, { bundles });
        const s = await q.evaluate(async () => {
            const { board, view } = T.mount();
            // The Grid form (math.sample): shares the grid's triangles (invariant 10).
            const f = (x, y) => x * x - y * y, grid = SurfaceMath.sample(f, [[-2, 2], [-2, 2]], 32);
            const S = view.create('glsurface3d', [grid], {});
            const P = view.create('point3d', [0.2, 0.2, 2], { occlusion: true });
            await T.live(view);
            board.update();
            const m = S.mesh(), flat = grid.triangles.flat();
            const q = [0.55, -0.35, f(0.55, -0.35)], hit = view.pick(T.scr(view, q));
            const gridCheck = {
                kind: S.kind,
                shared: m === grid.mesh() && m.indices.length === flat.length && flat.every((v, i) => m.indices[i] === v),
                zRange: [m.zRange[0] === grid.lo, m.zRange[1] === grid.hi],
                range: S.paramRange(),
                interp: Math.abs(S.F(0.5, 0.5)[2] - f(0.5, 0.5)) < 0.01 && S.covers(0.5, 0.5),
                pick: !!hit && hit.element === S && Math.max(...hit.xyz.map((v, k) => Math.abs(v - q[k]))) < 1e-2,
                withF: Math.abs(view.create('glsurface3d', [grid, f], { visible: false }).F(0.123, 0.4)[2] - f(0.123, 0.4)) < 1e-15
            };
            return {
                gridCheck,
                explorer: typeof window.SurfaceExplorer.mount,
                once: ['point3d', 'curve3d', 'line3d', 'text3d', 'functiongraph3d', 'parametricsurface3d'].map(
                    (n) => !JXG.elements[n].__gl3d.__gl3d),
                boxOnce: !JXG.View3D.prototype.update.__gl3dBoxAspect.__gl3dBoxAspect,
                mode: view.glLayer().mode,
                occluded: P.occluded
            };
        });
        assert.equal(s.explorer, 'function', bundles.join('+'));
        assert.deepEqual(s.once, [true, true, true, true, true, true], bundles.join('+'));
        assert.ok(s.boxOnce, bundles.join('+'));
        assert.equal(s.mode, 'webgl2');
        assert.equal(s.occluded, false);
        assert.deepEqual(s.gridCheck, { kind: 'grid', shared: true, zRange: [true, true], range: [[-2, 2], [-2, 2]], interp: true, pick: true,
            withF: true }, bundles.join('+'));
        noErrors(q);
    }
});

test('creator wrappers: without `occlusion` (and without renderer:"webgl") the result equals the original creator', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(() => {
        const { board, view } = T.mount();
        const X = (s) => Math.cos(s), Y = (s) => Math.sin(s), Z = (s) => s / 7;
        const fx = (x, y) => x * y;
        const cases = [
            ['point3d', () => [view, 0.5, -0.5, 0.25], { size: 4, strokeColor: '#123456' }],
            ['point3d', () => [view, [1, 1, 1]], {}],
            ['curve3d', () => [view, X, Y, Z, [0, 6]], { strokeWidth: 3 }],
            ['line3d', () => [view, [0, 0, 0], [1, 1, 1]], { strokeColor: 'red' }],
            ['text3d', () => [view, [0, 0, 1], 'label'], { fontSize: 13 }],
            ['functiongraph3d', () => [view, fx, [-1, 1], [-1, 1]], { stepsU: 8, stepsV: 8 }],
            ['parametricsurface3d', () => [view, X, Y, (u, v) => u * v, [0, 1], [0, 1]], { stepsU: 6, stepsV: 6 }]
        ];
        // Deep comparison of attribute trees; elements compare by type only (ids differ).
        const norm = (v, seen = new Set()) => {
            if (typeof v === 'function') return 'fn';
            if (!v || typeof v !== 'object') return v;
            if (v.board && v.id) return 'element:' + (v.elType || v.type);
            if (seen.has(v)) return 'cycle';
            seen.add(v);
            if (Array.isArray(v)) return v.map((x) => norm(x, seen));
            const o = {};
            for (const k of Object.keys(v).sort()) if (k !== 'id' && k !== 'name') o[k] = norm(v[k], seen);
            return o;
        };
        return cases.map(([name, parents, attrs]) => {
            const w = JXG.elements[name], orig = w.__gl3d,
                a = w(board, parents(), { ...attrs }), b = orig(board, parents(), { ...attrs });
            return {
                name,
                proto: Object.getPrototypeOf(a) === Object.getPrototypeOf(b),
                vp: JSON.stringify(norm(a.visProp)) === JSON.stringify(norm(b.visProp)),
                vp2: JSON.stringify(norm(a.element2D && a.element2D.visProp)) === JSON.stringify(norm(b.element2D && b.element2D.visProp)),
                elType: a.elType === b.elType,
                noOcclusion: !('occluded' in a) && !a.hiddenCurve && !a.__gl3dOccluded
            };
        });
    });
    for (const c of r) assert.deepEqual(c, { name: c.name, proto: true, vp: true, vp2: true, elType: true, noOcclusion: true });
    noErrors(p);
});

// --------------------------------------------------------------------------------- createSurfaceView

test('view3d navigation gives Ctrl+arrows on a focused point to the native rotation handlers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const rotate = async (native) => {
        await p.evaluate((native) => {
            const div = document.createElement('div');
            div.style.cssText = 'width:400px;height:400px';
            document.body.appendChild(div);
            const board = JXG.JSXGraph.initBoard(div, { showNavigation: false });
            const view = native
                ? board.create('view3d', [[-1, -1], [2, 2], [[-1, 1], [-1, 1], [-1, 1]]], {})
                : T.G.createSurfaceView(board, { navigation: 'view3d' });
            view.setView(1, 0.6);
            const point = view.create('point3d', [0, 0, 0], { tabindex: 0 });
            // The original 1.14.4 core reaches the handlers but cannot rotate
            // even a plain view. Check dispatch as well as the resulting angles.
            const keys = [];
            for (const name of ['_azEventHandler', '_elEventHandler']) {
                const handler = view[name];
                view[name] = function (event) {
                    keys.push(event.key);
                    return handler.call(this, event);
                };
            }
            point.element2D.rendNode.focus();
            window.rotation = () => {
                const angles = [view.angles.az, view.angles.el];
                T.free(board);
                return { keys, angles };
            };
        }, native);
        await p.keyboard.press('Control+ArrowRight');
        await p.keyboard.press('Control+ArrowUp');
        return p.evaluate(() => window.rotation());
    };
    const plain = await rotate(true);
    assert.deepEqual(plain.keys, ['ArrowRight', 'ArrowUp']);
    assert.deepEqual(await rotate(false), plain);
    noErrors(p);
});

test('createSurfaceView: explorer layout reproduces the legacy projection (B9), no core axes, navigation options, isotropic in both projections', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        // B9: corners vs the legacy project(normalize(p)), scale = min(W/3.31, H/3.05), z half-height .74
        for (const [W, H] of [[560, 480], [400, 300], [320, 520]]) {
            const { board, view } = T.mount({ width: W, height: H });
            board.update();
            const s = Math.min(W / 3.31, H / 3.05), az = -0.55, el = 0.52, c = Math.cos(az), sn = Math.sin(az), h = Math.cos(el), v = Math.sin(el),
                right = [c, sn, 0].map((x) => (2 * x * s) / W), up = [-sn * v, c * v, h].map((x) => (2 * x * s) / H);
            let worst = 0;
            for (const q of T.corners(view.bbox3D)) {
                const n = [q[0] / 2, q[1] / 2, 1.48 * ((q[2] + 1.3) / 2.6 - 0.5)], dot = (a) => a[0] * n[0] + a[1] * n[1] + a[2] * n[2],
                    legacy = [((1 + dot(right)) * W) / 2, ((1 - dot(up)) * H) / 2], svg = T.scr(view, q);
                worst = Math.max(worst, Math.hypot(svg[0] - legacy[0], svg[1] - legacy[1]));
            }
            out['b9 ' + W + 'x' + H] = worst;
            if (W === 560) {
                out.visible = board.objectsList.filter((o) => o.visPropCalc && o.visPropCalc.visible && o !== view).map((o) => o.elType);
                out.angles = [view.angles.az, view.angles.el, view.angles.bank];
                out.camera = T.G.fromViewAngles(view.angles);
                out.own = ['az.pointer.enabled', 'el.pointer.enabled', 'bank.pointer.enabled', 'az.keyboard.enabled', 'el.keyboard.enabled',
                    'trackball.enabled', 'az.slider.visible'].map((k) => view.evalVisProp(k));
                out.sliders = [view.az_slide.visPropCalc.visible, view.el_slide.visPropCalc.visible, view.bank_slide.visPropCalc.visible];
                out.boxAspect = view.evalVisProp('boxaspect');
                out.size = [view.size.slice(), view.llftCorner.slice()];
            }
            T.free(board);
        }
        // navigation 'view3d' with trackball, sliders on, a custom camera
        {
            const { board, view } = T.mount({ navigation: 'view3d', camera: { azimuth: 1, elevation: 0.3 } });
            const v2 = T.G.createSurfaceView(board, { box3D: [[0, 4], [0, 2], [0, 1]], navigation: 'view3d', trackball: true, sliders: true, boxAspect: null });
            out.nav = ['az.pointer.enabled', 'az.pointer.key', 'el.pointer.enabled', 'az.keyboard.enabled', 'trackball.enabled'].map((k) => view.evalVisProp(k));
            out.nav2 = ['trackball.enabled', 'az.keyboard.enabled'].map((k) => v2.evalVisProp(k));
            out.sliders2 = v2.az_slide.visPropCalc.visible;
            out.camera2 = T.G.fromViewAngles(view.angles);
            // isotropic size: [S, S·dy/dx] in parallel, [S, S] in central, following the projection
            board.update();
            const sizes = [v2.size.slice()];
            v2.setAttribute({ projection: 'central' });
            v2.needsUpdate = true;
            board.update();
            sizes.push(v2.size.slice());
            v2.setAttribute({ projection: 'parallel' });
            v2.needsUpdate = true;
            board.update();
            sizes.push(v2.size.slice());
            out.sizes = sizes;
            out.centred = [v2.llftCorner[0] + v2.size[0] / 2, v2.llftCorner[1] + v2.size[1] / 2];
            T.free(board);
        }
        return out;
    });
    for (const k of Object.keys(r).filter((k) => k.startsWith('b9'))) assert.ok(r[k] < 1e-6, k + ' corner error ' + r[k] + ' px');
    assert.deepEqual(r.visible, [], 'no visible core axes, planes or sliders');
    assert.ok(Math.abs(r.angles[0] - (Math.PI + 0.55)) < 1e-12 && r.angles[1] === 0.52 && r.angles[2] === 0);
    assert.ok(Math.abs(r.camera.azimuth + 0.55) < 1e-12 && r.camera.elevation === 0.52);
    assert.deepEqual(r.own, [false, false, false, false, false, false, false]);
    assert.deepEqual(r.sliders, [false, false, false]);
    assert.deepEqual(r.boxAspect, [1, 1, 0.74]);
    assert.deepEqual(r.size, [[2, 2], [-1, -1]]);
    assert.deepEqual(r.nav, [true, 'none', true, true, false]);
    assert.deepEqual(r.nav2, [true, true]);
    assert.equal(r.sliders2, true);
    assert.ok(Math.abs(r.camera2.azimuth - 1) < 1e-12 && Math.abs(r.camera2.elevation - 0.3) < 1e-12);
    assert.deepEqual(r.sizes, [[2, 1], [2, 2], [2, 1]]);
    assert.deepEqual(r.centred, [0, 0]);
    noErrors(p);
});

// --------------------------------------------------------------------------------- lifecycle

test('lifecycle: glsurface3d create/update/remove cleans view and board, removes the drawable, the last removal destroys the layer', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const live0 = T.G.GLBudget.live();
        const S1 = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {});
        const S2 = view.create('glsurface3d', T.sphere(0.6), {});
        const C = view.create('contour3d', [S1], { levels: 6, position: 'both' });
        await T.live(view);
        board.update();
        await T.settle();
        const layer = view.glLayer();
        out.count = layer.count;
        out.ids = [S1.drawable.id, S2.drawable.id];
        out.live = T.G.GLBudget.live() - live0;
        // update: setData bumps the version and the layer key
        const v0 = S1.version, k0 = layer.key();
        S1.setData([(x, y) => 0.3 * x * y, [-2, 2], [-2, 2]]);
        board.update();
        out.updated = S1.version > v0 && layer.key() !== k0;
        out.zRange = Array.from(S1.mesh().zRange);
        // the contour follows the new data
        out.contourLevels = C.levels.slice();
        const kids = [S1.element2D.id, C.id, ...C.curves.surface.map((c) => c.id), ...C.curves.floor.map((c) => c.id),
            ...C.curves.surface.map((c) => c.element2D.id), ...C.curves.floor.map((c) => c.hiddenCurve.id)];
        const d1 = S1.drawable;
        view.removeObject(S1);
        board.update();
        out.after1 = {
            view: S1.id in view.objects,
            board: S1.id in board.objects,
            kids: kids.filter((id) => id in board.objects || id in view.objects).length,
            list: board.objectsList.filter((o) => kids.includes(o.id) || o === S1).length,
            count: layer.count,
            drawable: layer.drawable(d1.id),
            occluders: layer.occluders().map((d) => d.element.id),
            destroyed: layer.destroyed,
            canvas: layer.canvas.isConnected
        };
        view.removeObject(S2);
        board.update();
        out.after2 = {
            board: S2.id in board.objects,
            e2: S2.element2D.id in board.objects,
            destroyed: layer.destroyed,
            canvas: layer.canvas.isConnected,
            glLayer: view.glLayer(false),
            live: T.G.GLBudget.live() - live0,
            pick: view.pick([280, 240]),
            occluded: view.isOccluded([0, 0, -1])
        };
        // A new surface gets a new layer; freeBoard destroys it.
        const S3 = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {});
        await T.live(view);
        const layer3 = view.glLayer(false);
        out.newLayer = !!layer3 && layer3 !== layer && layer3.mode === 'webgl2' && S3.layer === layer3;
        // glbox3d removal: the drawable goes, the surface layer stays
        const B = view.create('glbox3d', []);
        out.boxCount = layer3.count;
        view.removeObject(B);
        out.boxRemoved = layer3.count === 1 && !layer3.destroyed && !(B.element2D.id in board.objects);
        JXG.JSXGraph.freeBoard(board);
        await T.until(() => layer3.destroyed, 3000).catch(() => null);
        out.freed = { destroyed: layer3.destroyed, live: T.G.GLBudget.live() - live0, boards: Object.keys(JXG.boards).length };
        return out;
    });
    assert.equal(r.count, 2);
    assert.deepEqual(r.ids, [1, 2]);
    assert.equal(r.live, 1);
    assert.ok(r.updated, 'setData bumps version and layer key');
    assert.ok(Math.abs(r.zRange[1] - 1.2) < 1e-6 && Math.abs(r.zRange[0] + 1.2) < 1e-6, String(r.zRange));
    assert.ok(r.contourLevels.length > 0 && Math.max(...r.contourLevels) <= 1.2 + 1e-9, String(r.contourLevels));
    assert.deepEqual(r.after1, { view: false, board: false, kids: 0, list: 0, count: 1, drawable: null, occluders: [r.after1.occluders[0]],
        destroyed: false, canvas: true });
    assert.deepEqual(r.after2, { board: false, e2: false, destroyed: true, canvas: false, glLayer: null, live: 0, pick: null, occluded: false });
    assert.ok(r.newLayer);
    assert.equal(r.boxCount, 2);
    assert.ok(r.boxRemoved);
    assert.deepEqual(r.freed, { destroyed: true, live: 0, boards: 0 });
    noErrors(p);
});

// --------------------------------------------------------------------------------- pick

test('pick: 50 visible Hills points (96², boxAspect) return the surface and xyz within 1e-2, parallel and central; A4 sub-pixel precision', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        for (const projection of ['parallel', 'central']) {
            const { board, view } = T.mount({ projection });
            const S = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], { resolution: 96 });
            // SVG truth: point3d elements on the surface.
            const rnd = T.rng(projection === 'parallel' ? 7 : 11), pts = [];
            for (let k = 0; k < 3000 && pts.length < 50; k++) {
                const x = -1.95 + 3.9 * rnd(), y = -1.95 + 3.9 * rnd(), q = [x, y, T.hills(x, y)];
                if (T.clearView(view, T.hills, q, [[-2, 2], [-2, 2]])) pts.push(q);
            }
            const P3 = pts.map((q) => view.create('point3d', q, { size: 1, withLabel: false }));
            await T.live(view);
            board.update();
            const layer = view.glLayer();
            let worst = 0, wrong = 0, misses = 0, svgVsGL = 0;
            for (let i = 0; i < pts.length; i++) {
                const e2 = P3[i].element2D, sx = e2.coords.scrCoords[1], sy = e2.coords.scrCoords[2];
                const g = T.G.projection.toScreen(layer.matrix(), pts[i], board.canvasWidth, board.canvasHeight);
                svgVsGL = Math.max(svgVsGL, Math.hypot(g[0] - sx, g[1] - sy));
                const hit = view.pick([sx, sy]);
                if (!hit) { misses++; continue; }
                if (hit.element !== S) wrong++;
                worst = Math.max(worst, ...hit.xyz.map((v, k) => Math.abs(v - pts[i][k])));
            }
            // A PointerEvent-like argument is accepted too.
            const rect = board.containerObj.getBoundingClientRect(), e0 = P3[0].element2D.coords.scrCoords;
            const viaEvent = view.pick({ clientX: rect.left + e0[1], clientY: rect.top + e0[2] });
            out[projection] = { n: pts.length, worst, wrong, misses, svgVsGL, source: layer.depth().source,
                viaEvent: !!viaEvent && viaEvent.element === S && Math.abs(viaEvent.xyz[0] - pts[0][0]) < 1e-2,
                outside: view.pick([3, 3]) };
            T.free(board);
        }
        // A4: bilinear buffer pick (refine: false) on a tilted plane, sub-pixel positions; exact truth.
        for (const projection of ['parallel', 'central']) {
            const { board, view } = T.mount({ projection });
            const F = (x, y) => 0.35 * x - 0.25 * y;
            const S = view.create('glsurface3d', [F, [-2, 2], [-2, 2]], { resolution: 24 });
            await T.live(view);
            board.update();
            const rnd = T.rng(projection === 'parallel' ? 3 : 5);
            let raw = 0, refined = 0, n = 0;
            for (let k = 0; k < 100; k++) {
                const x = -1.8 + 3.6 * rnd(), y = -1.8 + 3.6 * rnd(), s = T.scr(view, [x, y, F(x, y)]);
                const a = view.pick(s, { refine: false }), b = view.pick(s);
                if (!a || !b || a.element !== S) continue;
                n++;
                raw = Math.max(raw, Math.abs(a.uv[0] - x) / 4, Math.abs(a.uv[1] - y) / 4);
                refined = Math.max(refined, Math.abs(b.uv[0] - x), Math.abs(b.uv[1] - y), Math.abs(b.xyz[2] - F(x, y)));
            }
            out['a4 ' + projection] = { n, raw, refined };
            // projectScreenCoords goes through the pick
            const q = [0.4, -0.3, F(0.4, -0.3)], c = view.project3DTo2D(q), params = [];
            const res = S.projectScreenCoords([c[1] / c[0], c[2] / c[0]], params);
            out['psc ' + projection] = Math.max(Math.abs(res[1] - q[0]), Math.abs(res[2] - q[1]), Math.abs(res[3] - q[2]),
                Math.abs(params[0] - q[0]), Math.abs(params[1] - q[1]));
            T.free(board);
        }
        return out;
    });
    for (const projection of ['parallel', 'central']) {
        const s = r[projection], a4 = r['a4 ' + projection];
        t.diagnostic(projection + ': 50 picks, worst |Δxyz| ' + s.worst.toExponential(2) + ', SVG vs GL ' + s.svgVsGL.toExponential(2) +
            ' px; A4 raw normalised uv ' + a4.raw.toExponential(2) + ' (' + a4.n + ' picks), refined ' + a4.refined.toExponential(2));
        assert.equal(s.n, 50, projection + ': 50 ray-cast visible points');
        assert.equal(s.misses, 0, projection);
        assert.equal(s.wrong, 0, projection);
        assert.ok(s.worst <= 1e-2, projection + ' worst xyz error ' + s.worst);
        assert.ok(s.svgVsGL <= 1e-2, projection + ' SVG vs GL matrix ' + s.svgVsGL + ' px');
        assert.equal(s.source, 'gpu');
        assert.ok(s.viaEvent, projection + ' PointerEvent argument');
        assert.equal(s.outside, null);
        const a = r['a4 ' + projection];
        assert.ok(a.n >= 95, projection + ' A4 picks ' + a.n);
        // 16-bit uv, bilinear between pixel centres, GPU vertex snapping: well below one 1/96 cell.
        assert.ok(a.raw <= 5e-4, projection + ' A4 raw normalised uv error ' + a.raw);
        assert.ok(a.refined <= 1e-6, projection + ' refined error ' + a.refined);
        assert.ok(r['psc ' + projection] <= 1e-6, projection + ' projectScreenCoords ' + r['psc ' + projection]);
    }
    noErrors(p);
});

// --------------------------------------------------------------------------------- isOccluded

test('isOccluded: points in front of and behind a plane; front vs back sheet of a sphere by the uv test (parallel + central)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        for (const projection of ['parallel', 'central']) {
            const o = (out[projection] = {});
            // Plane z = 0 seen from above.
            {
                const { board, view } = T.mount({ projection });
                const plane = view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
                await T.live(view);
                board.update();
                o.front = view.isOccluded([0.3, -0.2, 0.5]);
                o.behind = view.isOccluded([0.3, -0.2, -0.5]);
                o.homog = view.isOccluded([1, 0.3, -0.2, -0.5]);
                const P = view.create('point3d', [0.3, -0.2, -0.5], { withLabel: false });
                o.point3d = view.isOccluded(P);
                o.onPlane = view.isOccluded([0.3, -0.2, 0], { on: plane, uv: [0.3, -0.2] });
                const info = view.occlusionInfo([0.3, -0.2, -0.5]);
                o.info = { occluded: info.occluded, outside: info.outside, by: info.by === plane, test: info.test, depth: info.depth > 0 && info.depth < 1 };
                const far = view.occlusionInfo([0.3, -0.2, 0.5]);
                o.infoFront = { occluded: far.occluded, by: far.by };
                // Under the camera from below: every point below the plane is visible.
                T.turn(view, 0, 2 * Math.PI - 0.5);
                board.update();
                o.below = [view.isOccluded([0.3, -0.2, -0.5]), view.isOccluded([0.3, -0.2, 0.5])];
                T.free(board);
            }
            // Unit sphere (folded parametric surface), equal display scale.
            {
                const { board, view } = T.mount({ projection, box: [[-1.3, 1.3], [-1.3, 1.3], [-1.3, 1.3]], boxAspect: [1, 1, 1] });
                const sphere = view.create('glsurface3d', T.sphere(1), { resolution: 96 });
                await T.live(view);
                board.update();
                const rnd = T.rng(projection === 'parallel' ? 21 : 22);
                let n = 0, errors = 0, uvTests = 0, depthErrors = 0;
                for (let k = 0; k < 600; k++) {
                    const u = 2 * Math.PI * rnd(), v = Math.acos(1 - 2 * rnd()), q = sphere.F(u, v);
                    const d = T.toViewer(view, q), facing = d[0] * q[0] + d[1] * q[1] + d[2] * q[2];
                    if (Math.abs(facing) < 0.25) continue; // skip the silhouette band
                    n++;
                    const hidden = view.isOccluded(q, { on: sphere, uv: [u, v] });
                    if (hidden !== facing < 0) errors++;
                    if (view.occlusionInfo(q, { on: sphere, uv: [u, v] }).test === 'uv') uvTests++;
                    // A free-space point slightly outside the sphere: depth test.
                    const qo = q.map((c) => c * 1.02);
                    if (view.isOccluded(qo) !== facing < 0) depthErrors++;
                }
                o.sphere = { n, errors, uvTests, depthErrors };
                // A section point on the front sheet vs its mirror on the back sheet.
                const e = T.toViewer(view, [0, 0, 0]), f = [0.6 * e[0] + 0.3, 0.6 * e[1] - 0.2, 0.6 * e[2] + 0.1],
                    nf = Math.hypot(...f), front = f.map((c) => c / nf), back = front.map((c) => -c);
                o.section = [view.isOccluded(front, { on: sphere, uv: T.sphereUV(front) }),
                    view.isOccluded(back, { on: sphere, uv: T.sphereUV(back) })];
                // A glider brings its own surface and params.
                const g1 = view.create('point3d', [...front, sphere], { withLabel: false }),
                    g2 = view.create('point3d', [...back, sphere], { withLabel: false });
                board.update();
                o.gliders = [view.isOccluded(g1), view.isOccluded(g2), view.occlusionInfo(g1).test];
                T.free(board);
            }
        }
        return out;
    });
    for (const projection of ['parallel', 'central']) {
        const o = r[projection];
        assert.equal(o.front, false, projection);
        assert.equal(o.behind, true, projection);
        assert.equal(o.homog, true, projection);
        assert.equal(o.point3d, true, projection);
        assert.equal(o.onPlane, false, projection);
        assert.deepEqual(o.info, { occluded: true, outside: false, by: true, test: 'depth', depth: true }, projection);
        assert.deepEqual(o.infoFront, { occluded: false, by: null }, projection);
        assert.deepEqual(o.below, [false, true], projection);
        assert.ok(o.sphere.n > 300, projection + ' samples ' + o.sphere.n);
        assert.equal(o.sphere.errors, 0, projection + ' uv test errors');
        assert.equal(o.sphere.uvTests, o.sphere.n, projection + ' all by uv');
        assert.equal(o.sphere.depthErrors, 0, projection + ' depth test errors');
        assert.deepEqual(o.section, [false, true], projection);
        assert.deepEqual(o.gliders, [false, true, 'uv'], projection);
    }
    noErrors(p);
});

// --------------------------------------------------------------------------------- occlusion attribute

test('occlusion attribute: point3d and text3d fade after one frame; curve3d, polyline3d and line3d split into visible and hidden paths', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
        await T.live(view);
        const Ph = view.create('point3d', [0.3, -0.2, -0.5], { occlusion: true, size: 5, gradient: null, fillOpacity: 0.9, withLabel: false });
        const Pv = view.create('point3d', [0.3, -0.2, 0.5], { occlusion: true, size: 5, gradient: null, fillOpacity: 0.9, withLabel: false });
        const Pr = view.create('point3d', [-0.3, 0.4, -0.4], { size: 5, gradient: null, fillColor: '#db285d', strokeColor: '#ffffff',
            strokeWidth: 2.5, withLabel: false,
            occlusion: { hiddenFill: 'none', hiddenStroke: '#db285d', hiddenStrokeWidth: 1.5, opacity: 0.55, tag: 'P' } });
        const Px = view.create('point3d', [-0.6, 0.6, -0.4], { size: 5, withLabel: false, occlusion: { hide: true } });
        const Th = view.create('text3d', [[0.3, -0.2, -0.5], 'hidden'], { occlusion: true, display: 'internal' });
        const Tv = view.create('text3d', [[0.3, -0.2, 0.5], 'visible'], { occlusion: true, display: 'internal' });
        const helixPts = [];
        for (let i = 0; i <= 240; i++) {
            const s = (i / 240) * 2 * Math.PI;
            helixPts.push([1.5 * Math.cos(s), 1.5 * Math.sin(s), 0.5 * Math.sin(3 * s)]);
        }
        const C = view.create('curve3d', [(s) => 1.5 * Math.cos(s), (s) => 1.5 * Math.sin(s), (s) => 0.5 * Math.sin(3 * s), [0, 2 * Math.PI]],
            { occlusion: true, strokeWidth: 2, strokeColor: '#ad3913' });
        const L = view.create('polyline3d', [helixPts], { occlusion: true, strokeWidth: 2, tag: 'helix', halo: true });
        const Ln = view.create('line3d', [[-1, -1, 0.6], [1, 1, -0.6]], { occlusion: true, strokeWidth: 2 });
        const N = view.create('polyline3d', [helixPts], { strokeWidth: 2 });
        const Zc = view.create('polyline3d', [() => helixPts], { zClip: [-0.2, 0.2] });
        board.update();
        await T.settle();
        out.points = {
            hidden: [Ph.occluded, T.attr(Ph.element2D, 'fill-opacity'), T.attr(Ph.element2D, 'stroke-opacity')],
            visible: [Pv.occluded, T.attr(Pv.element2D, 'fill-opacity'), T.attr(Pv.element2D, 'stroke-opacity')],
            ring: [Pr.occluded, T.attr(Pr.element2D, 'fill-opacity'), T.attr(Pr.element2D, 'stroke'), T.attr(Pr.element2D, 'stroke-width'),
                T.attr(Pr.element2D, 'stroke-opacity'), Pr.element2D.rendNode.dataset.sx],
            hide: [Px.occluded, Px.element2D.rendNode.getAttribute('display')]
        };
        out.texts = [Th.occluded, T.attr(Th.element2D, 'fill-opacity'), Tv.occluded, T.attr(Tv.element2D, 'fill-opacity')];
        const paths = (el, visibleCurve = el.element2D) => ({
            visible: T.drawn(visibleCurve.rendNode),
            hidden: !!el.hiddenCurve && T.drawn(el.hiddenCurve.rendNode),
            stats: el.occlusionStats,
            hiddenStyle: el.hiddenCurve ? [T.attr(el.hiddenCurve, 'stroke-opacity'), T.attr(el.hiddenCurve, 'stroke-width'), T.attr(el.hiddenCurve, 'stroke')] : null
        });
        out.curve3d = paths(C);
        out.polyline3d = paths(L);
        out.polyTags = [L.element2D.rendNode.dataset.sx, L.hiddenCurve.rendNode.dataset.sx, L.haloCurves.length];
        out.line3d = { ...paths(Ln, Ln.runCurve), runCurve: Ln.runCurve !== Ln.element2D, segment: T.attr(Ln.element2D, 'stroke-opacity') };
        out.none = { visible: T.drawn(N.element2D.rendNode), hidden: N.hiddenCurve, stats: N.occlusionStats };
        const zs = Zc.samples();
        out.zClip = [zs.filter((q) => q === null).length > 10, zs.every((q) => !q || Math.abs(q.p[2]) <= 0.2), T.pieces(Zc.element2D.rendNode) >= 4];
        // The hidden part follows the camera: from below, the helix parts above the plane hide.
        const before = C.occlusionStats.hidden;
        T.turn(view, 0, 2 * Math.PI - 0.6);
        board.update();
        await T.settle();
        out.fromBelow = { anyHidden: C.occlusionStats.anyHidden, changed: Math.abs(C.occlusionStats.hidden - before) > 1,
            points: [Ph.occluded, Pv.occluded], ph: T.attr(Ph.element2D, 'fill-opacity'), pv: T.attr(Pv.element2D, 'fill-opacity') };
        // The explicit form.
        const Q = view.create('point3d', [0.1, 0.1, 0.5], { withLabel: false });
        // (the camera is below the plane now, so a point above it is hidden)
        out.explicit = [T.G.occlude(Q, { opacity: 0.2 }) === Q, typeof Q.occluded, Q.occluded];
        return out;
    });
    assert.deepEqual(r.points.hidden, [true, '0.342', '0.38']);
    assert.deepEqual(r.points.visible, [false, '0.9', '1']);
    assert.deepEqual(r.points.ring, [true, '0', '#db285d', '1.5px', '0.55', 'P']);
    assert.deepEqual(r.points.hide, [true, 'none']);
    assert.deepEqual(r.texts, [true, '0.38', false, '1']);
    for (const k of ['curve3d', 'polyline3d', 'line3d']) {
        const c = r[k];
        assert.ok(c.visible, k + ' visible path drawn');
        assert.ok(c.hidden, k + ' hidden path drawn');
        assert.ok(c.stats.anyHidden && c.stats.hidden > 10 && c.stats.visible > 10, k + ' ' + JSON.stringify(c.stats));
        assert.deepEqual(c.hiddenStyle.slice(0, 2), ['0.38', '1.1px'], k);
    }
    assert.deepEqual(r.polyTags, ['helix', 'helix-hidden', 2]);
    assert.ok(r.line3d.runCurve);
    assert.equal(r.line3d.segment, '0', 'the line3d segment stays for hit tests only');
    assert.deepEqual(r.none, { visible: true, hidden: null, stats: r.none.stats });
    assert.equal(r.none.stats.anyHidden, false);
    assert.deepEqual(r.zClip, [true, true, true]);
    assert.ok(r.fromBelow.anyHidden && r.fromBelow.changed);
    assert.deepEqual(r.fromBelow.points, [false, true]);
    assert.deepEqual([r.fromBelow.ph, r.fromBelow.pv], ['0.9', '0.342']);
    assert.deepEqual(r.explicit, [true, 'boolean', true]);
    noErrors(p);
});

test('occlusion dashes: the dash phase is continuous across visible/hidden transitions (polyline dash and hidden-only dash)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const { board, view } = T.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
        await T.live(view);
        // A straight segment that dives under the plane and comes back (two transitions).
        const path = [];
        for (let i = 0; i <= 60; i++) {
            const s = i / 60;
            path.push([-1.8 + 3.6 * s, 0.4 - 0.8 * s, 0.6 * Math.cos(2 * Math.PI * s)]);
        }
        const A = view.create('polyline3d', [path], { occlusion: true, dash: [6, 4] });
        const B = view.create('polyline3d', [path], { occlusion: { dash: [3, 3] } });
        board.update();
        await T.settle();
        // setAttribute: a px pattern stays on the 3D element; colours reach both curves.
        const C = view.create('polyline3d', [path], { occlusion: true });
        board.update();
        const before = [C._runs.visible.length, C._runs.hidden.length];
        C.setAttribute({ dash: [4, 4], strokeColor: '#ff0000' });
        board.update();
        await T.settle();
        const setAttr = { before, after: [C._runs.visible.length, C._runs.hidden.length], curveDash: C.element2D.evalVisProp('dash'),
            stroke: [T.attr(C.element2D, 'stroke'), T.attr(C.hiddenCurve, 'stroke')], dashAttr: C.element2D.rendNode.getAttribute('stroke-dasharray') };
        const pieces = (runs) => runs.map((q) => {
            let len = 0;
            for (let i = 1; i < q.points.length; i++) len += Math.hypot(q.points[i][0] - q.points[i - 1][0], q.points[i][1] - q.points[i - 1][1]);
            return { start: q.start, len, hidden: q.hidden };
        });
        const total = A.occlusionStats.visible + A.occlusionStats.hidden;
        return {
            setAttr,
            total,
            stats: A.occlusionStats,
            a: pieces([...A._runs.visible, ...A._runs.hidden]),
            b: { visible: pieces(B._runs.visible), hidden: pieces(B._runs.hidden) },
            dom: [T.pieces(A.element2D.rendNode), T.pieces(A.hiddenCurve.rendNode), T.pieces(B.element2D.rendNode), T.pieces(B.hiddenCurve.rendNode)]
        };
    });
    assert.ok(r.setAttr.after[0] > r.setAttr.before[0] + 3 && r.setAttr.after[1] > r.setAttr.before[1] + 3, JSON.stringify(r.setAttr));
    assert.equal(r.setAttr.curveDash, 0);
    assert.equal(r.setAttr.dashAttr, null);
    assert.deepEqual(r.setAttr.stroke, ['#ff0000', '#ff0000']);
    const eps = 1e-6;
    // Pattern [6, 4]: each piece lies inside one "on" interval [10k, 10k + 6] of the arc length,
    // and together they cover every "on" interval exactly (visible and hidden alike).
    const a = r.a.slice().sort((x, y) => x.start - y.start);
    assert.ok(r.stats.anyHidden && r.stats.visible > 50 && r.stats.hidden > 50, JSON.stringify(r.stats));
    assert.ok(a.some((q) => q.hidden) && a.some((q) => !q.hidden));
    let covered = 0, cuts = 0;
    for (const q of a) {
        const k = Math.floor((q.start + eps) / 10), phase = q.start - 10 * k;
        assert.ok(phase >= -eps && phase + q.len <= 6 + 1e-4, 'piece ' + JSON.stringify(q));
        if (phase > 1e-3) cuts++; // starts inside a dash: a visibility transition
        covered += q.len;
    }
    let expected = 0;
    for (let s = 0; s < r.total; s += 10) expected += Math.min(6, r.total - s);
    assert.ok(Math.abs(covered - expected) < 0.05, 'covered ' + covered + ' of ' + expected);
    assert.ok(cuts >= 1 && cuts <= 2, 'transitions inside dashes ' + cuts);
    // Hidden-only dash [3, 3]: visible runs solid, hidden pieces on the global phase.
    let hiddenLen = 0;
    for (const q of r.b.hidden) {
        const k = Math.floor((q.start + eps) / 6), phase = q.start - 6 * k;
        assert.ok(phase >= -eps && phase + q.len <= 3 + 1e-4, 'hidden piece ' + JSON.stringify(q));
        hiddenLen += q.len;
    }
    assert.ok(r.b.visible.length <= 3, 'visible runs stay solid: ' + r.b.visible.length);
    assert.ok(hiddenLen > 0.3 * r.stats.hidden && hiddenLen < 0.7 * r.stats.hidden, 'hidden dash share ' + hiddenLen);
    assert.ok(r.dom[0] > 5 && r.dom[1] > 5 && r.dom[2] <= 3 && r.dom[3] > 5, 'DOM pieces ' + r.dom);
    noErrors(p);
});

// --------------------------------------------------------------------------------- glider

for (const occlusion of [false, true]) {
    test('a 5 px drag stays on the back sheet with occlusion ' + occlusion, async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const p = await open(t);
        const start = await p.evaluate(async (occlusion) => {
            const { board, view, div } = T.mount({
                width: 600, height: 500, box: [[-2, 2], [-2, 2], [-2, 2]], boxAspect: null,
                camera: { azimuth: Math.PI - 1, elevation: 0.4 }
            });
            const sphere = view.create('glsurface3d', T.sphere(1.5), { seam: 'auto' });
            await T.live(view);
            const uv = [3.04, 1.948];
            const point = view.create('point3d', [...sphere.F(...uv), sphere], { size: 5, occlusion });
            point.position = uv.slice();
            board.update();
            window.readGlider = () => {
                const rect = div.getBoundingClientRect(), [, x, y] = point.element2D.coords.scrCoords;
                return { x: rect.left + x, y: rect.top + y, xyz: point.coords.slice(1), hidden: view.isOccluded(point) };
            };
            return window.readGlider();
        }, occlusion);
        assert.equal(start.hidden, true);
        await p.mouse.move(start.x, start.y);
        await p.mouse.down();
        await p.mouse.move(start.x + 4, start.y + 3, { steps: 4 });
        await p.mouse.up();
        const end = await p.evaluate(() => window.readGlider());
        const distance = Math.hypot(...end.xyz.map((x, i) => x - start.xyz[i]));
        assert.ok(distance > 0 && distance < 0.3, '3D distance ' + distance);
        assert.ok(Math.hypot(end.x - start.x - 4, end.y - start.y - 3) < 2);
        assert.equal(end.hidden, true);
        noErrors(p);
    });
}

test('glider: a point3d dragged on the front sheet of a folded glsurface3d stays on the front sheet', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const start = await p.evaluate(async () => {
        const { board, view } = T.mount({ box: [[-1.3, 1.3], [-1.3, 1.3], [-1.3, 1.3]], boxAspect: [1, 1, 1] });
        const sphere = view.create('glsurface3d', T.sphere(1), { resolution: 96 });
        const e = T.toViewer(view, [0, 0, 0]), f = [e[0] + 0.25, e[1] - 0.2, e[2] + 0.15], n = Math.hypot(...f);
        const G = view.create('point3d', [f[0] / n, f[1] / n, f[2] / n, sphere], { size: 6, withLabel: false });
        await T.live(view);
        board.update();
        window.__g = { board, view, sphere, G };
        const rect = board.containerObj.getBoundingClientRect(), c = G.element2D.coords.scrCoords,
            o = T.scr(view, [0, 0, 0]);
        return { x: rect.left + c[1], y: rect.top + c[2], cx: rect.left + o[0], cy: rect.top + o[1] };
    });
    const check = () => p.evaluate(() => {
        const { view, sphere, G } = window.__g, q = G.coords.slice(1), d = T.toViewer(view, q);
        return { r: Math.hypot(...q), facing: d[0] * q[0] + d[1] * q[1] + d[2] * q[2], occluded: view.isOccluded(G),
            uvOk: Math.max(...sphere.F(G.position[0], G.position[1]).map((v, k) => Math.abs(v - q[k]))) };
    });
    const states = [await check()];
    await p.mouse.move(start.x, start.y);
    await p.mouse.down();
    // Sweep across the disc: left, through the centre, right and down.
    const path = [[-60, 0], [-90, 30], [0, 0], [60, -40], [95, 10], [40, 70]];
    let px = start.x, py = start.y;
    const trail = [];
    for (const [dx, dy] of path) {
        const tx = start.cx + dx, ty = start.cy + dy;
        // JSXGraph drops pointer moves above its frame rate (board.checkFrameRate): pace them.
        for (let k = 1; k <= 6; k++) {
            await p.waitForTimeout(35);
            await p.mouse.move(px + ((tx - px) * k) / 6, py + ((ty - py) * k) / 6);
        }
        px = tx;
        py = ty;
        const s = await check();
        const pos = await p.evaluate(() => {
            const { board, G } = window.__g, rect = board.containerObj.getBoundingClientRect(), c = G.element2D.coords.scrCoords;
            return [rect.left + c[1], rect.top + c[2]];
        });
        trail.push(Math.hypot(pos[0] - tx, pos[1] - ty));
        states.push(s);
    }
    await p.mouse.up();
    states.push(await check());
    for (const s of states) {
        assert.ok(Math.abs(s.r - 1) < 1e-6, 'on the sphere ' + JSON.stringify(s));
        assert.ok(s.facing > 0, 'front sheet ' + JSON.stringify(s));
        assert.equal(s.occluded, false);
        assert.ok(s.uvOk < 1e-9, 'position = params ' + s.uvOk);
    }
    // The glider follows the pointer inside the disc.
    assert.ok(Math.max(...trail) < 1.5, 'pointer offsets ' + trail);
    noErrors(p);
});

// --------------------------------------------------------------------------------- boxAspect

test('boxAspect: [1,1,0.74] on z [−30, 30] keeps world values real; extreme scales keep NDC z in [−1, 1] and GL aligned with SVG', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        for (const projection of ['parallel', 'central']) {
            const { board, view } = T.mount({ projection, box: [[-2, 2], [-2, 2], [-30, 30]], boxAspect: [1, 1, 0.74] });
            const P = view.create('point3d', [1, -1, 20], { withLabel: false });
            const axes = T.G.createBoxAxes(view, { fmt: (v) => String(Math.round(v * 1000) / 1000) });
            board.update();
            const corners = T.corners(view.bbox3D), nd = corners.map((c) => T.ndc(view, c));
            const S = view.getDisplayScale();
            // Displayed proportions: the box's screen height/width matches an unscaled [−2,2]×[−2,2]×[−1.48,1.48]... box.
            out[projection] = {
                Z: P.Z(), coords: P.coords.slice(),
                labels: axes.labels.z.map((t) => t.rendNode.textContent),
                xlabels: axes.labels.x.map((t) => t.rendNode.textContent),
                ndc: [Math.min(...nd.map((q) => q[2])), Math.max(...nd.map((q) => q[2]))],
                w: Math.min(...nd.map((q) => q[3])),
                scale: S,
                align: Math.max(...corners.map((c) => {
                    const a = T.scr(view, c), b = T.G.projection.toScreen(T.G.projection.glMatrixFromView(view), c, board.canvasWidth, board.canvasHeight);
                    return Math.hypot(a[0] - b[0], a[1] - b[1]);
                }))
            };
            T.free(board);
        }
        // Extreme scales: display-scale z from 0.006 to 148, both projections; picks still land.
        const cases = [
            { box: [[-1, 1], [-1, 1], [-1, 1]], boxAspect: [1, 1, 40] },
            { box: [[-1, 1], [-1, 1], [-1, 1]], boxAspect: [1, 1, 0.02] },
            { box: [[-2, 2], [-2, 2], [-0.01, 0.01]], boxAspect: [1, 1, 0.74] },
            { box: [[-2, 2], [-2, 2], [-500, 500]], boxAspect: [1, 1, 0.74] },
            { box: [[0, 1000], [-1, 1], [5, 6]], boxAspect: [1, 0.5, 0.5] }
        ];
        out.extreme = [];
        for (const c of cases)
            for (const projection of ['parallel', 'central']) {
                const { board, view } = T.mount({ projection, box: c.box, boxAspect: c.boxAspect });
                const [[x0, x1], [y0, y1], [z0, z1]] = c.box, cz = (z0 + z1) / 2;
                // A plane tilted by 1/16 of the box width per half box (display units), whatever the z scale.
                const sz = view.getDisplayScale()[2] / ((x1 - x0) / 4),
                    F = (x, y) => cz + (0.25 / sz) * ((x - (x0 + x1) / 2) / ((x1 - x0) / 2) - 0.5 * ((y - (y0 + y1) / 2) / ((y1 - y0) / 2)));
                const S = view.create('glsurface3d', [F, [x0, x1], [y0, y1]], { resolution: 48 });
                const q = [x0 + 0.62 * (x1 - x0), y0 + 0.35 * (y1 - y0)], P = view.create('point3d', [q[0], q[1], F(q[0], q[1])], { withLabel: false });
                await T.live(view);
                board.update();
                const corners = T.corners(view.bbox3D), nd = corners.map((v) => T.ndc(view, v)),
                    e = P.element2D.coords.scrCoords, hit = view.pick([e[1], e[2]]);
                out.extreme.push({
                    box: c.box, aspect: c.boxAspect, projection, scale: view.getDisplayScale(),
                    ndc: [Math.min(...nd.map((v) => v[2])), Math.max(...nd.map((v) => v[2]))],
                    w: Math.min(...nd.map((v) => v[3])),
                    hit: !!hit && hit.element === S,
                    err: hit ? [Math.abs(hit.xyz[0] - q[0]) / (x1 - x0), Math.abs(hit.xyz[1] - q[1]) / (y1 - y0), Math.abs(hit.xyz[2] - F(q[0], q[1])) / (z1 - z0)] : null,
                    size: view.size.slice(),
                    span: Math.hypot(...((a, b) => [a[0] - b[0], a[1] - b[1]])(T.scr(view, [x0, y0, F(x0, y0)]), T.scr(view, [x1, y1, F(x1, y1)]))),
                    occluded: view.isOccluded([q[0], q[1], F(q[0], q[1]) + 0.2 / sz]),
                    below: view.isOccluded([q[0], q[1], F(q[0], q[1]) - 0.2 / sz])
                });
                T.free(board);
            }
        // boxAspect null leaves View3D untouched: matrices equal a plain view3d.
        {
            const { board, view } = T.mount({ boxAspect: null });
            const plain = board.create('view3d', [view.llftCorner, view.size, view.bbox3D], { projection: 'parallel', axesPosition: 'none', r: 1 });
            plain.setView(view.angles.az, view.angles.el);
            board.update();
            out.nullAspect = { scale: view.getDisplayScale(), q: view._gl3dQ ?? null,
                same: JSON.stringify(view.matrix3D) === JSON.stringify(plain.matrix3D) };
            T.free(board);
        }
        return out;
    });
    for (const projection of ['parallel', 'central']) {
        const o = r[projection];
        assert.equal(o.Z, 20, projection);
        assert.deepEqual(o.coords, [1, 1, -1, 20], projection);
        assert.deepEqual(o.labels, ['-30', '0', '30'], projection);
        assert.deepEqual(o.xlabels, ['-2', '0', '2'], projection);
        assert.ok(o.ndc[0] >= -1 && o.ndc[1] <= 1, projection + ' ndc ' + o.ndc);
        assert.ok(o.w > 0, projection);
        assert.ok(Math.abs(o.scale[2] - (0.74 * 4) / 60) < 1e-12 && o.scale[0] === 1 && o.scale[1] === 1, String(o.scale));
        assert.ok(o.align < 1e-2, projection + ' SVG vs GL ' + o.align);
    }
    for (const e of r.extreme) {
        const tag = JSON.stringify([e.box, e.aspect, e.projection]);
        assert.ok(e.ndc[0] >= -1 && e.ndc[1] <= 1, tag + ' ndc ' + e.ndc);
        assert.ok(e.w > 0, tag);
        assert.ok(e.hit, tag + ' pick');
        assert.ok(Math.max(...e.err) < 1e-2, tag + ' pick error ' + e.err);
        assert.equal(e.occluded, false, tag);
        // The depth test resolves 0.2/4 of the box width once the plane is large on screen (a
        // 2×2×80 box in central projection shrinks the plane to a few pixels).
        if (e.span > 100) assert.equal(e.below, true, tag);
        // Isotropic screen scale: [S, S·dy/dx] in parallel projection, [S, S] in central projection.
        const dx = e.box[0][1] - e.box[0][0], dy = e.box[1][1] - e.box[1][0];
        assert.deepEqual(e.size, [2, e.projection === 'central' ? 2 : (2 * dy) / dx], tag);
    }
    assert.deepEqual(r.nullAspect, { scale: [1, 1, 1], q: null, same: true });
    noErrors(p);
});

// --------------------------------------------------------------------------------- axes, box

test('createBoxAxes: labels sit on the front edges and move when az changes by π; texts follow bbox3D; aria-hidden; remove()', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const axes = T.G.createBoxAxes(view, { fmt: (v) => v.toFixed(1) });
        board.update();
        const snap = () => {
            const e = axes.state(), b = view.bbox3D;
            // Front: the label edge is nearer to the viewer than the opposite edge.
            const frontX = T.zIndex(view, [0, e.nearY, b[2][0]]) > T.zIndex(view, [0, e.farY, b[2][0]]);
            const frontY = T.zIndex(view, [e.nearX, 0, b[2][0]]) > T.zIndex(view, [e.farX, 0, b[2][0]]);
            return {
                nearY: e.nearY, nearX: e.nearX, farX: e.farX, zLeft: e.zLeft, frontX, frontY,
                x0: axes.labels.x[0].coords.scrCoords.slice(1),
                z0: axes.labels.z[0].coords.scrCoords.slice(1),
                texts: axes.labels.z.map((t) => t.rendNode.textContent)
            };
        };
        out.a = snap();
        T.turn(view, Math.PI);
        board.update();
        out.b = snap();
        T.turn(view, -0.5 * Math.PI);
        board.update();
        out.c = snap();
        // bbox3D change: function-valued text follows without a rebuild
        view.bbox3D[2] = [-5, 5];
        view.needsUpdate = true;
        board.update();
        out.zTexts = axes.labels.z.map((t) => t.rendNode.textContent);
        const axes2 = T.G.createBoxAxes(view, { fmt: (v) => v.toFixed(2), fmtZ: (v) => v.toFixed(0), names: ['u', 'v', 'w'] });
        board.update();
        out.fmtZ = [axes2.labels.x[0].rendNode.textContent, axes2.labels.z[2].rendNode.textContent, axes2.names.map((t) => t.rendNode.textContent).join('')];
        axes2.remove();
        out.aria = axes.elements.every((el) => el.rendNode.getAttribute('aria-hidden') === 'true');
        out.svgText = axes.labels.x.every((t) => t.rendNode.tagName.toLowerCase() === 'text');
        out.edges = T.drawn(axes.edges.rendNode);
        out.element3d = axes.elements.every((el) => el.visProp.element3d === view);
        const ids = axes.elements.map((el) => el.id);
        axes.remove();
        out.removed = ids.filter((id) => id in board.objects).length;
        return out;
    });
    for (const k of ['a', 'b', 'c']) assert.ok(r[k].frontX && r[k].frontY, k + ' ' + JSON.stringify(r[k]));
    assert.equal(r.b.nearY, -r.a.nearY, 'x labels change edge');
    assert.equal(r.b.nearX, -r.a.nearX, 'y labels change edge');
    assert.ok(Math.hypot(r.a.x0[0] - r.b.x0[0], r.a.x0[1] - r.b.x0[1]) > 20, 'x label moved');
    // z labels: [farX, nearY] goes to the antipodal vertical edge, which projects to the same side.
    assert.equal(r.b.farX, -r.a.farX, 'z labels change edge');
    assert.ok(Math.hypot(r.a.z0[0] - r.b.z0[0], r.a.z0[1] - r.b.z0[1]) < 1, 'z labels keep their screen side');
    assert.notEqual(r.c.zLeft, undefined);
    assert.deepEqual(r.a.texts, ['-1.3', '0.0', '1.3']);
    assert.deepEqual(r.zTexts, ['-5.0', '0.0', '5.0']);
    assert.deepEqual(r.fmtZ, ['-2.00', '5', 'uvw']);
    assert.ok(r.aria);
    assert.ok(r.svgText);
    assert.ok(r.edges);
    assert.ok(r.element3d);
    assert.equal(r.removed, 0);
    noErrors(p);
});

test('glbox3d: the back walls switch sides with the camera; depth-tested lines, not an occluder; SVG in cpu/lost mode', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const B = view.create('glbox3d', [], { grid: 8 });
        await T.live(view);
        board.update();
        const layer = view.glLayer();
        const snap = () => {
            const w = B.walls(), b = view.bbox3D, c = [0, 0, 0];
            return {
                x: w.x, y: w.y, floor: w.floor, version: B.version,
                // the drawn walls are behind the box centre
                behind: T.zIndex(view, [w.x, 0, 0]) < T.zIndex(view, c) && T.zIndex(view, [0, w.y, 0]) < T.zIndex(view, c),
                floorBehind: T.zIndex(view, [0, 0, b[2][0]]) < T.zIndex(view, c)
            };
        };
        out.a = snap();
        const wallPx = (w) => T.scr(view, [w.x, 0.3, 0.2]);
        const pa = wallPx(out.a);
        out.pixelA = T.pixel(layer, pa[0], pa[1]);
        T.turn(view, Math.PI);
        board.update();
        out.b = snap();
        // central projection as well
        view.setAttribute({ projection: 'central' });
        view.needsUpdate = true;
        board.update();
        out.c = snap();
        out.occluders = layer.occluders().length;
        out.kind = B.drawable.kind;
        out.pick = view.pick(pa);
        out.svgInGL = T.drawn(B.element2D.rendNode);
        // Lost context: the box is drawn in SVG.
        const ext = layer.gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await T.until(() => layer.mode === 'lost');
        board.update();
        await T.settle();
        out.svgLost = T.drawn(B.element2D.rendNode);
        ext.restoreContext();
        await T.until(() => layer.mode === 'webgl2');
        board.update();
        await T.settle();
        out.svgRestored = T.drawn(B.element2D.rendNode);
        out.boxPoints = B.element2D.numberPoints;
        return out;
    });
    assert.equal(r.a.x, -r.b.x, 'x wall switches');
    assert.equal(r.a.y, -r.b.y, 'y wall switches');
    assert.ok(r.b.version > r.a.version);
    for (const k of ['a', 'b', 'c']) {
        assert.ok(r[k].behind, k + ' walls behind the centre');
        assert.ok(r[k].floorBehind, k + ' floor behind the centre');
        assert.equal(r[k].floor, -1.3);
    }
    assert.ok(r.pixelA[3] > 0, 'wall drawn ' + r.pixelA);
    assert.equal(r.occluders, 0);
    assert.equal(r.kind, 'lines');
    assert.equal(r.pick, null);
    assert.equal(r.svgInGL, false);
    assert.ok(r.svgLost);
    assert.equal(r.svgRestored, false);
    assert.equal(r.boxPoints, 0);
    noErrors(p);
});

// --------------------------------------------------------------------------------- contour3d, arrow3d

test('contour3d: levels on surface and floor; floor curves fade under the surface; levels follow the data', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const S = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], {});
        const C = view.create('contour3d', [S], { position: 'both', levels: 12, tag: 'lv' });
        await T.live(view);
        board.update();
        await T.settle();
        const sum = (list, k) => list.reduce((s, c) => s + c.occlusionStats[k], 0);
        out.levels = C.levels.slice();
        out.counts = [C.curves.surface.length, C.curves.floor.length];
        out.floor = { visible: sum(C.curves.floor, 'visible'), hidden: sum(C.curves.floor, 'hidden'),
            dom: C.curves.floor.some((c) => T.drawn(c.hiddenCurve.rendNode)),
            z: C.curves.floor[0].points3D().find((q) => q)[2] };
        out.surface = { visible: sum(C.curves.surface, 'visible'), hidden: sum(C.curves.surface, 'hidden'),
            uv: C.curves.surface[0].points3D().find((q) => q).length,
            onSurface: C.curves.surface.every((c) => c.points3D().every((q) => !q || Math.abs(q[2] - C.levels[c.level]) < 1e-9)) };
        out.colors = [C.color('surface', 0), C.color('floor', 0)];
        out.tags = [C.curves.surface[0].element2D.rendNode.dataset.sx, C.curves.floor[1].hiddenCurve.rendNode.dataset.sx];
        // New data: the levels are recomputed (and more curves appear when needed).
        S.setData([(x, y) => 3 * Math.sin(x) * Math.cos(y), [-2, 2], [-2, 2]]);
        board.update();
        await T.settle();
        board.update();
        out.levels2 = C.levels.slice();
        out.counts2 = [C.curves.surface.length, C.curves.floor.length];
        out.drawn2 = C.curves.surface.filter((c) => c.level < C.levels.length && T.drawn(c.element2D.rendNode)).length;
        // levels as an array; position switch to 'surface' hides the floor copies
        C.setAttribute({ levels: [-1, 0, 1], position: 'surface' });
        board.update();
        await T.settle();
        out.levels3 = C.levels.slice();
        out.floorShown = C.curves.floor.filter((c) => c.element2D.visPropCalc.visible).length;
        return out;
    });
    assert.ok(r.levels.length >= 8, String(r.levels));
    assert.deepEqual(r.counts, [r.levels.length, r.levels.length]);
    assert.ok(r.floor.hidden > 0 && r.floor.dom, 'floor curves fade under the surface ' + JSON.stringify(r.floor));
    assert.equal(r.floor.z, -1.3);
    assert.ok(r.surface.visible > r.surface.hidden, JSON.stringify(r.surface));
    assert.equal(r.surface.uv, 5, 'surface entries carry (u, v)');
    assert.ok(r.surface.onSurface);
    assert.ok(/^#[0-9a-f]{6}$/.test(r.colors[0]) && r.colors[0] !== r.colors[1]);
    assert.deepEqual(r.tags, ['lv-surface-0', 'lv-floor-1-hidden']);
    assert.notDeepEqual(r.levels2, r.levels);
    assert.ok(Math.max(...r.levels2) <= 3 && Math.min(...r.levels2) >= -3);
    assert.ok(r.counts2[0] >= r.levels2.length && r.counts2[1] >= r.levels2.length);
    assert.ok(r.drawn2 >= r.levels2.length - 2, 'curves drawn after a data change ' + r.drawn2);
    assert.deepEqual(r.levels3, [-1, 0, 1]);
    assert.equal(r.floorShown, 0);
    noErrors(p);
});

test('arrow3d: shaft and head; the head fades when the tip is hidden; vector mode and point3d ends', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const { board, view } = T.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
        await T.live(view);
        const A = view.create('arrow3d', [[0.5, 0.5, 0.9], [0.5, 0.5, 0.2]], { occlusion: true, strokeColor: '#a10e48', tag: 'arrow' });
        const B = view.create('arrow3d', [[-0.5, -0.5, 0.8], [-0.5, -0.5, -0.6]], { occlusion: true, strokeColor: '#a10e48' });
        const P = view.create('point3d', [1, -1, 0.5], { withLabel: false });
        const V = view.create('arrow3d', [P, [0, 0, 0.6]], { mode: 'vector', headSize: 12 });
        board.update();
        await T.settle();
        const head = (a) => ({ drawn: T.drawn(a.head.rendNode), fill: T.attr(a.head, 'fill'), opacity: T.attr(a.head, 'fill-opacity'),
            tip: a.tipOccluded(), shaftHidden: a.shaft.occlusionStats.anyHidden });
        const out = { A: head(A), B: head(B), V: head(V), tipV: V.tip(), tags: [A.shaft.element2D.rendNode.dataset.sx, A.head.rendNode.dataset.sx] };
        // The head sits at the projected tip, pointing along the shaft.
        const tip = T.scr(view, [0.5, 0.5, 0.2]), X = A.head.dataX, Y = A.head.dataY, b = board;
        out.headTip = Math.hypot(b.origin.scrCoords[1] + X[0] * b.unitX - tip[0], b.origin.scrCoords[2] - Y[0] * b.unitY - tip[1]);
        // A point3d end moves the arrow.
        P.setPosition([1, -1, 0.9]);
        board.update();
        out.tipV2 = V.tip();
        // Removal takes shaft and head along.
        const ids = [V.id, V.shaft.id, V.head.id, V.shaft.element2D.id];
        view.removeObject(V);
        out.removed = ids.filter((id) => id in board.objects).length;
        return out;
    });
    assert.deepEqual(r.A, { drawn: true, fill: '#a10e48', opacity: '1', tip: false, shaftHidden: false });
    assert.deepEqual(r.B, { drawn: true, fill: '#a10e48', opacity: '0.38', tip: true, shaftHidden: true });
    assert.equal(r.V.drawn, true);
    assert.deepEqual(r.tipV, [1, -1, 1.1]);
    assert.deepEqual(r.tipV2, [1, -1, 1.5]);
    assert.ok(r.headTip < 1e-6, 'head tip at the projected tip ' + r.headTip);
    assert.deepEqual(r.tags, ['arrow', 'arrow-head']);
    assert.equal(r.removed, 0);
    noErrors(p);
});

// --------------------------------------------------------------------------------- glsurface3d options

test('glsurface3d: renderer:"webgl" aliases, resolution (n, [nu,nv], cap, auto), fillOpacity/occluder, zClip, colorMap, style().wire', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const fg = view.create('functiongraph3d', [T.hills, [-2, 2], [-2, 2]], { renderer: 'webgl', resolution: 40 });
        const ps = view.create('parametricsurface3d', [...T.sphere(0.5)], { renderer: 'WebGL', resolution: [30, 20] });
        const ps3 = view.create('parametricsurface3d', [(u, v) => [u, v, u * v], [-1, 1], [-1, 1]], { renderer: 'webgl', resolution: 300, visible: false });
        const core = view.create('functiongraph3d', [T.hills, [-2, 2], [-2, 2]], { stepsU: 6, stepsV: 6, visible: false });
        out.types = [fg.elType, fg.kind, ps.elType, ps.kind, ps3.kind, core.elType];
        out.steps = [[fg.mesh().nu, fg.mesh().nv], [ps.mesh().nu, ps.mesh().nv], [ps3.mesh().nu, ps3.mesh().nv]];
        out.F3 = ps3.F(0.5, -0.5);
        out.wire = fg.style().wire;
        out.rangeU = ps.paramRange()[0];
        // 'auto': autoSteps from the container size and the number of surfaces
        const auto = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], { resolution: 'auto', visible: false });
        out.auto = [auto.mesh().nu, T.G.mesh.autoSteps(board.canvasWidth, board.canvasHeight, 4)];
        view.removeObject([ps3, auto, core]);
        await T.live(view);
        board.update();
        const layer = view.glLayer();
        // Translucent: not an occluder (auto), not pickable; occluder:true forces it.
        const c = T.scr(view, [0.8, -0.6, T.hills(0.8, -0.6)]);
        out.opaquePick = view.pick(c)?.element === fg;
        fg.setAttribute({ fillOpacity: 0.5 });
        board.update();
        out.translucent = { pick: view.pick(c)?.element === fg, occluders: layer.occluders().length, behind: view.isOccluded([0.8, -0.6, T.hills(0.8, -0.6) - 0.3]) };
        fg.setAttribute({ occluder: true });
        board.update();
        out.forced = { pick: view.pick(c)?.element === fg, occluders: layer.occluders().length };
        fg.setAttribute({ fillOpacity: 1, occluder: 'auto' });
        // zClip: clipped parts are neither drawn into the depth buffer nor pickable.
        const top = [0.7, 0.7, T.hills(0.7, 0.7)], ct = T.scr(view, top);
        out.beforeClip = view.pick(ct)?.element === fg;
        fg.setAttribute({ zClip: [-0.5, 0.5] });
        board.update();
        out.clip = { style: fg.style().clip, pick: view.pick(ct) && view.pick(ct).element === fg && view.pick(ct).xyz[2] <= 0.5 + 1e-6 };
        fg.setAttribute({ zClip: 'auto' });
        out.clipAuto = fg.style().clip.map((v) => Math.round(v * 1e6) / 1e6);
        fg.setAttribute({ zClip: false });
        // colorMap: a CSS colour and a function (per-vertex colours)
        fg.setAttribute({ colorMap: '#5957c4' });
        out.color = fg.style().color.map((v) => Math.round(v * 255));
        fg.setAttribute({ colorMap: (x, y, z) => [255, 0, z > 0 ? 255 : 0] });
        const cols = fg.style().colors;
        out.colors = [cols.length, fg.mesh().positions.length];
        board.update();
        const px = T.pixel(layer, c[0], c[1]);
        out.pixel = px;
        // colorRange and polygonOffset reach style()
        fg.setAttribute({ colorMap: 'ramp', colorRange: [-2, 2], polygonOffset: -1 });
        out.style = [fg.style().colorRange, fg.style().polygonOffset, fg.style().color];
        // visible:false leaves the colour frame and the depth buffer
        fg.setAttribute({ visible: false });
        board.update();
        out.hidden = { pick: view.pick(c)?.element === fg };
        return out;
    });
    assert.deepEqual(r.types, ['glsurface3d', 'graph', 'glsurface3d', 'parametric', 'parametric', 'functiongraph3d']);
    assert.deepEqual(r.steps, [[40, 40], [30, 20], [250, 250]]);
    assert.deepEqual(r.F3, [0.5, -0.5, -0.25]);
    assert.deepEqual(r.wire, { visible: true, lines: 24, strength: 0.29 });
    assert.deepEqual(r.rangeU, [0, 2 * Math.PI]);
    assert.equal(r.auto[0], r.auto[1]);
    assert.ok(r.opaquePick);
    assert.deepEqual(r.translucent, { pick: false, occluders: 1, behind: false });
    assert.deepEqual(r.forced, { pick: true, occluders: 2 });
    assert.ok(r.beforeClip);
    assert.deepEqual(r.clip.style, [-0.5, 0.5]);
    assert.ok(!r.clip.pick, 'nothing above the clip is picked');
    assert.ok(Math.abs(r.clipAuto[0] + 1.29) < 0.01 && Math.abs(r.clipAuto[1] - 1.29) < 0.01, String(r.clipAuto));
    assert.deepEqual(r.color, [89, 87, 196]);
    assert.equal(r.colors[0], r.colors[1]);
    assert.ok(r.pixel[0] > 150 && r.pixel[1] < 80, 'per-vertex colours drawn ' + r.pixel);
    assert.deepEqual(r.style, [[-2, 2], -1, null]);
    assert.equal(r.hidden.pick, false);
    noErrors(p);
});

// --------------------------------------------------------------------------------- SCENE_OBJECTS attributes

test('glsurface3d: backColor (front = side of F_u × F_v, from above and below), seam/uvWrap, colorRange in the ramp', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount({ camera: { azimuth: -0.55, elevation: 0.6 } });
        // A graph: F_u × F_v = (−f_x, −f_y, 1) points up.
        const g = view.create('glsurface3d', [(x, y) => 0.1 * (x * x + y * y), [-2, 2], [-2, 2]], {
            colorMap: '#ff0000', backColor: '#0000ff', wire: { visible: false }, lighting: false });
        await T.live(view);
        board.update();
        await T.settle();
        const layer = view.glLayer(), c = T.scr(view, [0, 0, 0]);
        out.above = T.pixel(layer, c[0], c[1]);
        view.setView(view.angles.az, 2 * Math.PI - 0.6);
        board.update();
        await T.settle();
        const c2 = T.scr(view, [0, 0, 0]);
        out.below = T.pixel(layer, c2[0], c2[1]);
        out.style = g.style().backColor;
        // Central projection: the same sides.
        view.setAttribute({ projection: 'central' });
        view.setView(view.angles.az, 0.6);
        board.update();
        await T.settle();
        const c3 = T.scr(view, [0, 0, 0]);
        out.centralAbove = T.pixel(layer, c3[0], c3[1]);
        view.setView(view.angles.az, 2 * Math.PI - 0.6);
        board.update();
        await T.settle();
        const c4 = T.scr(view, [0, 0, 0]);
        out.centralBelow = T.pixel(layer, c4[0], c4[1]);
        view.setAttribute({ projection: 'parallel' });
        board.update();
        g.setAttribute({ backColor: null });
        board.update();
        out.noBack = T.pixel(layer, c2[0], c2[1]);
        out.styleNull = g.style().backColor;
        // Seams.
        const torus = [(u, v) => (2 + 0.5 * Math.cos(v)) * Math.cos(u), (u, v) => (2 + 0.5 * Math.cos(v)) * Math.sin(u),
            (u, v) => 0.5 * Math.sin(v), [0, 2 * Math.PI], [0, 2 * Math.PI]];
        const mob = [(u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u), (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
            (u, v) => v * Math.sin(u / 2), [0, 2 * Math.PI], [-0.8, 0.8]];
        const T1 = view.create('glsurface3d', torus, { seam: 'auto', visible: false }),
            T2 = view.create('glsurface3d', torus, { visible: false }),
            M = view.create('glsurface3d', mob, { seam: 'auto', visible: false }),
            E = view.create('glsurface3d', mob, { seam: { u: 'periodic' }, visible: false });
        out.wrap = [T1.uvWrap(), T2.uvWrap(), M.uvWrap(), E.uvWrap(), g.uvWrap()];
        g.setAttribute({ seam: 'auto' });
        out.graphAuto = g.uvWrap();
        // New data: detected again.
        M.setData([(u, v) => Math.cos(u), (u, v) => Math.sin(u), (u, v) => v, [0, Math.PI], [0, 1]]);
        out.wrapAfter = M.uvWrap();
        // colorRange: fixed ramp range in style() (what the shader gets as uColorRange).
        g.setAttribute({ colorMap: 'ramp', colorRange: [-2, 2] });
        out.colorRange = g.style().colorRange;
        g.setAttribute({ colorRange: 'auto' });
        out.colorAuto = g.style().colorRange.map((v) => Math.round(v * 1e6) / 1e6);
        return out;
    });
    const red = (px) => px[0] > 200 && px[2] < 60,
        blue = (px) => px[2] > 200 && px[0] < 60;
    assert.ok(red(r.above), 'front colour from above ' + r.above);
    assert.ok(blue(r.below), 'back colour from below ' + r.below);
    assert.ok(red(r.noBack), 'without backColor the front colour on both sides ' + r.noBack);
    assert.ok(red(r.centralAbove) && blue(r.centralBelow), 'central projection ' + r.centralAbove + ' / ' + r.centralBelow);
    assert.deepEqual(r.style, [0, 0, 1]);
    assert.equal(r.styleNull, null);
    assert.deepEqual(r.wrap, [
        { u: 'periodic', v: 'periodic' },
        { u: 'none', v: 'none' },
        { u: 'flip', v: 'none' },
        { u: 'periodic', v: 'none' },
        { u: 'none', v: 'none' }
    ]);
    assert.deepEqual(r.graphAuto, { u: 'none', v: 'none' });
    assert.deepEqual(r.wrapAfter, { u: 'none', v: 'none' });
    assert.deepEqual(r.colorRange, [-2, 2]);
    assert.deepEqual(r.colorAuto, [0, 0.8]);
    noErrors(p);
});

test('glider and polyline3d on a Möbius strip: seam-aware uv test, the same class for (u, v) and (u + 2π, −v)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const { board, view } = T.mount({ box: [[-3, 3], [-3, 3], [-1, 1]], camera: { azimuth: -0.9, elevation: 0.62 } });
        const X = (u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u), Y = (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
            Z = (u, v) => v * Math.sin(u / 2);
        const M = view.create('glsurface3d', [X, Y, Z, [0, 2 * Math.PI], [-0.8, 0.8]], { seam: 'auto', resolution: [144, 24] });
        await T.live(view);
        board.update();
        await T.settle();
        const out = { mismatch: 0, checked: 0, hidden: 0 };
        for (let k = 0; k <= 400; k++) {
            const u = (2 * Math.PI * k) / 400, v = 0.8 * Math.cos(7 * k);
            const q = [X(u, v), Y(u, v), Z(u, v)];
            const a = view.isOccluded(q, { on: M, uv: [u, v] }), b = view.isOccluded(q, { on: M, uv: [u + 2 * Math.PI, -v] });
            out.checked++;
            if (a !== b) out.mismatch++;
            if (a) out.hidden++;
        }
        // The edge u = t, v = 0.8 for t ∈ [0, 4π] (two turns): hidden runs pair up across the turns.
        const N = 721, path = [];
        for (let i = 0; i < N; i++) {
            const tt = (4 * Math.PI * i) / (N - 1);
            path.push([X(tt, 0.8), Y(tt, 0.8), Z(tt, 0.8), tt, 0.8]);
        }
        const edge = view.create('polyline3d', [path], { occlusion: { on: M } });
        board.update();
        await T.settle();
        out.edge = edge.occlusionStats;
        // Without the wrap the second turn is never on the surface: all of it reads hidden.
        M.setAttribute({ seam: 'none' });
        board.update();
        await T.settle();
        out.seamChangeOnly = edge.occlusionStats;
        edge.setPath(path.slice());
        board.update();
        await T.settle();
        out.edgeNoSeam = edge.occlusionStats;
        return out;
    });
    assert.ok(r.checked === 401 && r.hidden > 20 && r.hidden < 380, JSON.stringify(r));
    assert.equal(r.mismatch, 0);
    assert.ok(r.edge.visible > 2 * r.edge.hidden, JSON.stringify(r.edge));
    assert.ok(r.edgeNoSeam.hidden > r.edge.hidden + 200, JSON.stringify(r.edgeNoSeam));
    assert.deepEqual(r.seamChangeOnly, r.edgeNoSeam);
    noErrors(p);
});

test('arrow3d name: a label beyond the tip that fades with the head', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const { board, view } = T.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], {});
        await T.live(view);
        const A = view.create('arrow3d', [[0.5, 0.5, 0.2], [0, 0, 0.6]], { mode: 'vector', occlusion: { opacity: 0.3 }, name: 'a', tag: 'va' });
        const B = view.create('arrow3d', [[-0.5, -0.5, 0.8], [0, 0, -1.4]], { mode: 'vector', occlusion: { opacity: 0.3 }, name: 'b' });
        const C = view.create('arrow3d', [[0, 0, 0], [1, 0, 0]], { mode: 'vector' });
        board.update();
        await T.settle();
        const tip = T.scr(view, A.tip()), lab = A.label, b = board;
        const lx = b.origin.scrCoords[1] + lab.X() * b.unitX, ly = b.origin.scrCoords[2] - lab.Y() * b.unitY;
        return {
            text: [A.label.plaintext, B.label.plaintext, C.label],
            dist: Math.hypot(lx - tip[0], ly - tip[1]),
            tag: lab.rendNode.dataset.sx,
            opacity: [lab.evalVisProp('strokeopacity'), B.label.evalVisProp('strokeopacity'), Number(T.attr(B.head, 'fill-opacity'))]
        };
    });
    assert.deepEqual(r.text, ['a', 'b', null]);
    assert.ok(r.dist > 5 && r.dist < 20, String(r.dist));
    assert.equal(r.tag, 'va-label');
    assert.deepEqual(r.opacity, [1, 0.3, 0.3]);
    noErrors(p);
});

// --------------------------------------------------------------------------------- CPU wireframe

test('context loss → SVG hidden-line wireframe (mode lost), restore → GL; no WebGL → cpu wireframe, picks and occlusion still answer', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {};
        const { board, view } = T.mount();
        const S = view.create('glsurface3d', [T.hills, [-2, 2], [-2, 2]], { wireframe: { strokeColor: '#5a7fa8', strokeWidth: 0.8, lines: 16 } });
        const P = view.create('point3d', [0, 0, -0.6], { occlusion: true, withLabel: false });
        const modes = [];
        board.on('glmode', (m) => modes.push(m));
        await T.live(view);
        board.update();
        await T.settle();
        const layer = view.glLayer();
        const c = T.scr(view, [0.8, -0.6, T.hills(0.8, -0.6)]);
        out.gl = { wire: T.drawn(S.element2D.rendNode), opacity: T.attr(S.element2D, 'stroke-opacity'), occ: P.occluded };
        const ext = layer.gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await T.until(() => layer.mode === 'lost');
        await T.settle();
        out.lost = { wire: T.drawn(S.element2D.rendNode), opacity: T.attr(S.element2D, 'stroke-opacity'),
            stroke: T.attr(S.element2D, 'stroke'), width: T.attr(S.element2D, 'stroke-width'),
            source: layer.depth().source, pick: view.pick(c)?.element === S, occ: P.occluded };
        // The wireframe follows the camera.
        const d0 = S.element2D.rendNode.getAttribute('d');
        T.turn(view, 0.4);
        board.update();
        out.lost.moved = S.element2D.rendNode.getAttribute('d') !== d0;
        ext.restoreContext();
        await T.until(() => layer.mode === 'webgl2');
        board.update();
        await T.settle();
        const wire = S.element2D;
        out.restored = {
            wire: T.drawn(wire.rendNode), points: wire.numberPoints,
            opacity: wire.evalVisProp('strokeopacity'),
            paintedOpacity: getComputedStyle(wire.rendNode).display === 'none' ? '0' : T.attr(wire, 'stroke-opacity'),
            source: layer.depth().source
        };
        out.modes = modes;
        return out;
    });
    assert.deepEqual(r.gl, { wire: false, opacity: '0', occ: true });
    assert.deepEqual(r.lost, { wire: true, opacity: '1', stroke: '#5a7fa8', width: '0.8px', source: 'cpu', pick: true, occ: true, moved: true });
    assert.deepEqual(r.restored, { wire: false, points: 0, opacity: 0, paintedOpacity: '0', source: 'gpu' });
    assert.deepEqual(r.modes, ['webgl2', 'lost', 'webgl2']);
    noErrors(p);

    // No WebGL at all: mode cpu from the start; the wireframe is hidden-line.
    const noGL = () => {
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            if (/webgl/i.test(type)) return null;
            return orig.call(this, type, ...rest);
        };
    };
    const q = await open(t, { init: noGL });
    const s = await q.evaluate(async () => {
        const { board, view } = T.mount({ box: [[-1.3, 1.3], [-1.3, 1.3], [-1.3, 1.3]], boxAspect: [1, 1, 1] });
        const S = view.create('glsurface3d', T.sphere(1), { resolution: 48, wireframe: { lines: 12 } });
        const B = view.create('glbox3d', []);
        await T.live(view);
        board.update();
        await T.settle();
        const layer = view.glLayer();
        // Hidden-line: compare with the full (unoccluded) wireframe of the same parameter lines.
        const ns = 48, n = 12, [[u0, u1], [v0, v1]] = S.paramRange();
        let fullLen = 0;
        const add = (pts) => {
            for (let i = 1; i < pts.length; i++) fullLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        };
        for (let k = 0; k <= n; k++) {
            const u = u0 + ((u1 - u0) * k) / n, v = v0 + ((v1 - v0) * k) / n, a = [], b = [];
            for (let j = 0; j <= ns; j++) {
                a.push(T.scr(view, S.F(u, v0 + ((v1 - v0) * j) / ns)));
                b.push(T.scr(view, S.F(u0 + ((u1 - u0) * j) / ns, v)));
            }
            add(a);
            add(b);
        }
        const drawn = T.polyLength(board, S.element2D.dataX, S.element2D.dataY);
        const wireLength = (scale) => {
            layer.renderScale = scale;
            board.update();
            return T.polyLength(board, S.element2D.dataX, S.element2D.dataY);
        };
        const coarse = wireLength(0.5), restored = wireLength(1);
        const c = T.scr(view, [0, 0, 0]);
        return {
            mode: layer.mode, canvas: layer.canvas.isConnected, gl: layer.gl,
            wire: T.drawn(S.element2D.rendNode), ratio: drawn / fullLen, coarse, restored, drawn,
            box: T.drawn(B.element2D.rendNode),
            pick: view.pick(c)?.element === S, source: layer.depth().source,
            occluded: [view.isOccluded([0, 0, 0]), view.isOccluded(T.toViewer(view, [0, 0, 0]).slice(0, 3).map((v) => 1.2 * v))]
        };
    });
    assert.equal(s.mode, 'cpu');
    assert.equal(s.gl, null);
    assert.ok(s.wire && s.box);
    assert.ok(s.coarse > 0 && s.coarse < 0.75 * s.drawn, 'CPU drags use a coarser mesh outline');
    assert.equal(s.restored, s.drawn, 'full wireframe restored without moving the camera');
    assert.ok(s.ratio > 0.3 && s.ratio < 0.7, 'hidden-line wireframe keeps about half of the sphere: ' + s.ratio);
    assert.ok(s.pick);
    assert.equal(s.source, 'cpu');
    assert.deepEqual(s.occluded, [true, false]);
    noErrors(q);
});

test('A3.2: picks cross both sides of periodic and flipped seams, including the CPU twin', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const cpu of [false, true]) {
        const init = () => {
            const original = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                return /webgl/i.test(type) ? null : original.call(this, type, ...args);
            };
        };
        const p = await open(t, { init: cpu ? init : undefined });
        const results = await p.evaluate(async () => {
            const out = [], period = 2 * Math.PI, range = [0, period];
            const torus = [(u, v) => (2 + 0.7 * Math.cos(v)) * Math.cos(u), (u, v) => (2 + 0.7 * Math.cos(v)) * Math.sin(u),
                (u, v) => 0.7 * Math.sin(v), range, range];
            const mobius = [(u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u), (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
                (u, v) => v * Math.sin(u / 2), range, [-0.8, 0.8]];
            for (const width of [300, 600]) {
                const { board, view } = T.mount({ width, height: width, box: [[-3, 3], [-3, 3], [-1, 1]],
                    camera: { azimuth: 1.17, elevation: 0.85 } });
                const S = view.create('glsurface3d', torus, { resolution: [96, 48], seam: 'auto', wireframe: { lines: 3 } });
                await T.live(view);
                for (const projection of ['parallel', 'central']) {
                    view.setAttribute({ projection });
                    for (const flip of [false, true]) {
                        S.setData(flip ? mobius : torus);
                        board.update();
                        const v = flip ? 0.35 : Math.asin(0.25 / 0.7);
                        let worst = 0, visible = 0;
                        for (const u of [-0.003, -0.002, 0, 0.002, 0.003]) {
                            const xyz = S.F(u, v), hit = view.pick(T.scr(view, xyz));
                            if (hit?.element !== S || view.isOccluded(xyz, { on: S, uv: [u, v] })) continue;
                            const [a, b] = hit.uv, high = a > Math.PI;
                            worst = Math.max(worst, Math.abs((high ? a - period : a) - u), Math.abs((flip && high ? -b : b) - v));
                            visible++;
                        }
                        out.push({ width, projection, flip, worst, visible, source: view.glLayer().depth().source });
                    }
                }
                T.free(board);
            }
            return out;
        });
        for (const r of results) {
            assert.equal(r.source, cpu ? 'cpu' : 'gpu');
            assert.equal(r.visible, 5, JSON.stringify(r));
            assert.ok(r.worst <= 1e-3, JSON.stringify(r));
        }
        noErrors(p);
    }
});

test('GEO-4: the front torus contour stays visible across its parameter seam', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const results = await p.evaluate(async () => {
        const { board, view } = T.mount({ width: 300, height: 300, box: [[-3, 3], [-3, 3], [-1, 1]],
            camera: { azimuth: Math.PI / 2, elevation: 0.85 } });
        const S = view.create('glsurface3d', [(u, v) => (2 + 0.7 * Math.cos(v)) * Math.cos(u),
            (u, v) => (2 + 0.7 * Math.cos(v)) * Math.sin(u), (u, v) => 0.7 * Math.sin(v),
            [0, 2 * Math.PI], [0, 2 * Math.PI]], { seam: 'auto', resolution: [96, 48] });
        const level = view.create('contour3d', [S], { levels: [0.25] }).curves.surface[0];
        await T.live(view);
        return ['parallel', 'central'].map((projection) => {
            view.setAttribute({ projection });
            board.update();
            const [sx, sy] = T.scr(view, S.F(0, Math.asin(0.25 / 0.7)));
            const atSeam = (run) => run.points.some(([x, y]) => Math.hypot(x - sx, y - sy) < 2);
            const { visible, hidden } = level.runs();
            return [visible.some(atSeam), hidden.some(atSeam)];
        });
    });
    assert.deepEqual(results, [[true, false], [true, false]]);
    noErrors(p);
});

test('V3D-6: automatic resolution tracks live surfaces, including additions and removals', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const rows = await p.evaluate(async () => {
        const { board, view } = T.mount({ width: 500, height: 500 });
        view.create('glbox3d', []);
        const surfaces = [], rows = [];
        const measure = () => {
            board.update();
            rows.push(surfaces.map((s) => s.mesh().nu));
        };
        for (let k = 0; k < 3; k++) {
            surfaces.push(view.create('glsurface3d', [() => k / 4, [-2, 2], [-2, 2]], { resolution: 'auto' }));
            measure();
        }
        await T.live(view);
        view.removeObject(surfaces.pop());
        measure();
        return rows;
    });
    assert.deepEqual(rows, [[83], [59, 59], [48, 48, 48], [59, 59]]);
    noErrors(p);
});

test('V3D-7: polyline and contour painter attributes update existing and new curves', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const out = await p.evaluate(async () => {
        const { board, view } = T.mount({ width: 500, height: 500 });
        const S = view.create('glsurface3d', [(x) => 0.1 * x, [-2, 2], [-2, 2]], { resolution: 48 });
        const line = view.create('polyline3d', [[[0, 0, -0.55], [0, 0, 0.55]]]);
        const contour = view.create('contour3d', [S], { levels: [0], position: 'both', occlusion: false });
        await T.live(view);
        const original = line.element2D;
        const change = { occlusion: { opacity: 0.25 }, halo: { strokeWidth: 6 }, tag: 'trace' };
        line.setAttribute(change);
        contour.setAttribute({ ...change, levels: [0, 0.05] });
        board.update();
        await T.settle();
        const read = (c) => ({
            tag: c.element2D.rendNode.dataset.sx,
            hiddenTag: c.hiddenCurve?.rendNode.dataset.sx,
            opacity: c.hiddenCurve?.evalVisProp('strokeopacity'),
            halos: c.haloCurves.map((h) => h.evalVisProp('strokewidth')),
            faded: c.occlusionStats.anyHidden
        });
        const on = [line, ...contour.curves.floor].map(read);
        const attached = contour.curves.surface.map((c) => c.occlusion?.on === S);
        const helpers = [line.hiddenCurve, ...line.haloCurves];
        line.setAttribute({ tag: 'other', occlusion: { hide: true }, halo: false });
        board.update();
        const hide = read(line);
        const off = { occlusion: false, halo: null, tag: null };
        line.setAttribute(off);
        contour.setAttribute(off);
        board.update();
        await T.settle();
        return { on, attached, hide, retained: original === line.element2D,
            clean: helpers.every((e) => e && !board.objects[e.id] && !line.inherits.includes(e)),
            off: [line, ...contour.curves.floor].map(read) };
    });
    const style = (tag) => ({ tag, hiddenTag: tag + '-hidden', opacity: 0.25, halos: [3, 6], faded: true });
    assert.deepEqual(out.on, ['trace', 'trace-floor-0', 'trace-floor-1'].map(style));
    assert.deepEqual(out.attached, [true, true]);
    assert.ok(out.retained && out.clean);
    assert.deepEqual(out.hide, { tag: 'other', hiddenTag: undefined, opacity: undefined, halos: [], faded: true });
    assert.deepEqual(out.off, Array(3).fill({ tag: undefined, hiddenTag: undefined, opacity: undefined, halos: [], faded: false }));
    noErrors(p);
});

test('GLRT-9 / V3D-9: explorer drag scales match the public table and a drag back to the start never picks', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { bundles: ['surface'], body: '<div id="host" style="width:880px"></div>' });
    await p.addStyleTag({ url: server.url + '/extensions/surface/explorer.css' });
    const { readFile } = await import('node:fs/promises');
    const doc = await readFile(new URL('../../gl3d/README.md', import.meta.url), 'utf8');
    for (const trackball of [false, true]) {
        await p.evaluate((trackball) => {
            T.fig?.destroy();
            T.fig = window.SurfaceExplorer.mount('#host', { expression: 'x^2-y^2', camera: { trackball } });
            T.picks = 0;
            const view = T.fig.view3d, pick = view.pick;
            view.pick = function (...args) {
                T.picks++;
                return pick.apply(this, args);
            };
            return T.live(view).then(() => T.settle());
        }, trackball);
        const box = await p.locator('.sx-view').boundingBox(), x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
        const scales = () => p.evaluate(() => {
            const { renderScale, pickScale } = T.fig.inspect().gl;
            return renderScale + ', ' + pickScale;
        });
        await p.mouse.move(x, y);
        await p.mouse.down();
        const states = [await scales()];
        await p.mouse.move(x + 5, y);
        assert.equal(await scales(), '1, 1');
        await p.mouse.move(x + 25, y);
        states.push(await scales());
        await p.waitForTimeout(200); // Beyond the scene's idle timer.
        states.push(await scales());
        await p.mouse.move(x, y);
        await p.mouse.up();
        states.push(await scales());
        assert.equal(await p.evaluate(() => T.picks), 0);
        await p.mouse.click(x, y);
        assert.equal(await p.evaluate(() => T.picks), 1);
        const row = trackball ? 'Explorer trackball' : 'Explorer orbit';
        assert.ok(doc.includes('| ' + row + ' | ' + states.join(' | ') + ' |'), row + ' ' + JSON.stringify(states));
    }
    noErrors(p);
});
