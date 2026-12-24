/* global JXG */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    server = await serve();
});
after(async () => {
    await browser?.close();
    await server.close();
});

async function open(t, init) {
    browser ??= await launch();
    const p = await page(browser, null, { init });
    t.after(() => p.context().close());
    await p.route('**/surface.html', (r) => r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div id="box" style="position:relative;width:400px;height:400px"></div>' +
            '<script src="/distrib/jsxgraphcore.js"></script>'
    }));
    await p.goto(server.url + '/surface.html');
    await p.evaluate(async () => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        install(JXG);
        window.mount = (options = {}, attr = {}, bounds = [[-2, 2], [-2, 2], [-2, 2]]) => {
            const board = JXG.JSXGraph.initBoard('box', {
                boundingbox: [-4, 4, 4, -4], showCopyright: false, showNavigation: false, ...options
            });
            const view = board.create('view3d', [[-3, -3], [6, 6], bounds], attr);
            return { board, view };
        };
    });
    return p;
}

test('turning a view brings each near wall back in front of the surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const states = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        return [1, 1 + Math.PI, 2.6, 1].map((az) => {
            view.setView(az, 0.45);
            board.update();
            return ['x', 'y', 'z'].map((dir) => {
                const face = view.defaultAxes[dir + 'PlaneRear'].polyhedron.faces[0].element2D;
                return !!(face.rendNode.compareDocumentPosition(layer.canvas) & Node.DOCUMENT_POSITION_FOLLOWING);
            });
        });
    });
    assert.deepEqual(states, [[true, true, true], [false, false, true], [true, false, true], [true, true, true]]);
    assert.deepEqual(p.errors, []);
});

test('non-SVG boards use native surfaces and warn only once per board', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const renderer of ['canvas', 'no']) {
        const p = await open(t);
        const result = await p.evaluate((renderer) => {
            const { view } = window.mount({ renderer });
            const warnings = [];
            JXG.warn = (msg) => warnings.push(msg);
            const R = [-1, 1], opts = { renderer: 'webgl', stepsU: 5, stepsV: 5 };
            const graph = view.create('functiongraph3d', [(x, y) => x + y, R, R], opts);
            const param = view.create('parametricsurface3d', [(u, v) => [u, v, u], R, R], opts);
            let error;
            try {
                view.create('contour3d', [graph], { levels: 3 });
            } catch (e) {
                error = e.message;
            }
            return { error, native: graph.elType === 'functiongraph3d' && param.elType === 'surface3d' && !view.glLayer(false), warnings };
        }, renderer);
        assert.equal(result.native, true);
        assert.equal(result.warnings.length, 1);
        assert.match(result.warnings[0], /SVG/);
        assert.match(result.error, /contour3d.*glsurface3d.*SVG/);
        for (const part of ['contour3d', 'setData', 'mesh', 'pick']) assert.ok(result.warnings[0].includes(part));
    }
});

test('a transformed copy of a GL surface is rejected before registration', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { board, view } = window.mount();
        const s = view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]);
        const up = view.create('transform3d', [0, 0, 1], { type: 'translate' });
        const before = board.objectsList.length;
        try {
            view.create('parametricsurface3d', [s, up]);
        } catch (err) {
            return [err.message, board.objectsList.length - before];
        }
    });
    assert.match(result[0], /transform.*glsurface3d/i);
    assert.equal(result[1], 0);
});

test('redraw survives removed or throwing public update handlers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    for (const remove of [true, false]) {
        const p = await open(t);
        const drawn = await p.evaluate(async (remove) => {
            const { board, view } = window.mount();
            let fail = false, calls = 0;
            board.on('update', () => { if (fail) throw new Error('user handler'); });
            view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]);
            const layer = view.glLayer();
            while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
            const gl = layer.gl, draw = gl.drawElements.bind(gl);
            gl.drawElements = (...args) => { calls++; draw(...args); };
            if (remove) board.off('update');
            fail = true;
            try {
                view.setView(1.9, 0.7);
            } catch (err) {
                if (remove || err.message !== 'user handler') throw err;
            }
            return calls;
        }, remove);
        assert.ok(drawn > 0);
    }
});

test('translucent spheres blend the near side last for both windings', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const pixels = await p.evaluate(async () => {
        const { board, view } = window.mount();
        const { sin, cos, PI } = Math;
        const sphere = (sign) => [(u, v) => cos(u) * sin(v), (u, v) => sin(u) * sin(v),
            (u, v) => sign * cos(v), [0, 2 * PI], [0, PI]];
        const s = view.create('glsurface3d', sphere(1), {
            fillOpacity: 0.5, lighting: false, wire: { visible: false },
            colorMap: (x, y) => x * sin(0.7) + y * cos(0.7) > 0 ? [255, 0, 0] : [0, 0, 255]
        });
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        view.setView(0.7, 0.05);
        return [1, -1].map((sign) => {
            s.setData(sphere(sign));
            board.update();
            layer.render();
            const gl = layer.gl, pixel = new Uint8Array(4);
            gl.readPixels(layer.canvas.width / 2, layer.canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return [...pixel];
        });
    });
    for (const [r, , b] of pixels) assert.ok(Math.abs(r - 128) < 4 && Math.abs(b - 64) < 4, pixels);
});

test('mesh and camera stay aligned with SVG in distant boxes', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const worst = await p.evaluate(() => {
        const board = JXG.JSXGraph.initBoard('box', { boundingbox: [-1, 1, 1, -1] });
        const start = 1760000000, day = 2460000, end = start + 3600;
        const view = JXG.GL3D.createSurfaceView(board, {
            box3D: [[start, end], [0, 1], [day, day + 10]], boxAspect: [1, 1, 1]
        });
        const s = view.create('glsurface3d', [(x, y) => day + 10 * y, [start, end], [0, 1]], { resolution: 32 });
        view.setView(0.8, 0.7);
        board.update();
        const m = view.glLayer().matrix(), pos = s.mesh().positions;
        let error = 0;
        for (let i = 0; i <= 32; i++) {
            const k = 3 * i * 34, f = i / 32, q = view.project3DTo2D(start + 3600 * f, f, day + 10 * f);
            const row = (r) => Math.fround(m[r] * pos[k]) + Math.fround(m[4 + r] * pos[k + 1]) +
                Math.fround(m[8 + r] * pos[k + 2]) + m[12 + r];
            error = Math.max(error, Math.hypot(
                (1 + row(0) / row(3)) * 200 - board.origin.scrCoords[1] - q[1] * board.unitX,
                (1 - row(1) / row(3)) * 200 - board.origin.scrCoords[2] + q[2] * board.unitY
            ));
        }
        return error;
    });
    assert.ok(worst < 0.5, worst + ' px');
});

test('descending pairs preserve graph winding, clipping, colours and display scale', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { board } = window.mount();
        const range = [2, -2], clip = [1, -1];
        const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], clip]], { boxAspect: [1, 1, 1] });
        const s = view.create('glsurface3d', [() => 0, () => range, [-1, 1]], {
            zClip: clip, colorRange: range, colorMap: '#00ff00', backColor: '#ff0000',
            wire: { visible: false }, lighting: false
        });
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        view.setView(0.4, 1.3);
        board.update();
        layer.render();
        const pixel = new Uint8Array(4), gl = layer.gl;
        gl.readPixels(200, 200, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return [[...pixel], s.mesh().uRange, s.style().clip, s.style().colorRange,
            view.getDisplayScale(), range, clip];
    });
    assert.deepEqual(result, [[0, 255, 0, 255], [2, -2], [-1, 1], [-2, 2], [1, 1, 2], [2, -2], [1, -1]]);
});

test('graph gliders start vertically on a GL graph and at the nearest point on a native graph', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const pairs = await p.evaluate(() => {
        const { view } = window.mount();
        return [(x) => x, (x) => x * x / 2].map((f) => ['functiongraph3d', 'glsurface3d'].map((type) => {
            const s = view.create(type, [f, [-3, 3], [-3, 3]]);
            return view.create('point3d', [1.5, 0, 0, s]).coords.slice(-3);
        }));
    });
    for (const [[native, gl], z] of [[pairs[0], 1.5], [pairs[1], 1.125]]) {
        assert.deepEqual(gl, [1.5, 0, z]);
        assert.ok(Math.hypot(native[0] - 1.5, native[1], native[2]) < z);
    }
});

test('browser CSS colours extend the core parser without accepting invalid values', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const colors = await p.evaluate(async () => {
        const { rgb01 } = await import('/extensions/surface/gl3d/glsurface3d.js');
        return ['rebeccapurple', 'hsl(210, 60%, 40%)', 'rgb(10 200 30)', 'rgb(10%, 50%, 90%)', 'bogus']
            .map((color) => rgb01(JXG, color)?.map((x) => Math.round(x * 255)) ?? null);
    });
    assert.deepEqual(colors, [[102, 51, 153], [41, 102, 163], [10, 200, 30], [26, 128, 230], null]);
});

test('occluded arrows have one head on the run containing the tip', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        view.setView(Math.PI + 0.6, 0.7);
        const heads = [];
        for (const type of ['line3d', 'curve3d']) {
            const from = [0, 0, 1.2], to = [-0.4, 1.9, -1.2];
            const path = (t) => from.map((x, i) => x + t * (to[i] - x));
            const el = JXG.GL3D.occlude(view.create(type, type === 'line3d' ? [from, to] : [path, [0, 1]],
                { firstArrow: true, lastArrow: true, strokeWidth: 3 }));
            board.update();
            for (const c of [el.runCurve || el.element2D, el.hiddenCurve]) {
                const node = c.rendNode, tip = node.getPointAtLength(node.getTotalLength()),
                    q = view.project3DTo2D(...to),
                    x = board.origin.scrCoords[1] + q[1] * board.unitX,
                    y = board.origin.scrCoords[2] - q[2] * board.unitY;
                // The path ends at the marker base. Compare its painted tip with the projection.
                const marker = c.rendNodeTriangleEnd;
                const angle = Number(marker?.getAttribute('orient')) * Math.PI / 180;
                const reach = (10 - Number(marker?.getAttribute('refX'))) * Number(marker?.getAttribute('markerWidth')) / 10;
                const error = Math.hypot(tip.x + reach * Math.cos(angle) - x, tip.y + reach * Math.sin(angle) - y);
                if (c === el.hiddenCurve && (!(error <= 0.5) || c.evalVisProp('strokeopacity') <= 0)) {
                    throw Error(type + ' hidden arrow must end at its projected tip');
                }
                heads.push(['start', 'end'].map((k) => !!node.getAttribute('marker-' + k)));
            }
        }
        return heads;
    });
    assert.deepEqual(result, [[true, false], [false, true], [true, false], [false, true]]);
});

test('explicit occlusion supports all four native types and allows opt-out', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { board, view } = window.mount();
        view.setView(1, 1.3);
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const parents = {
            point3d: [0, 0, -1], text3d: [0, 0, -1, 'T'], line3d: [[-1, 0, -1], [1, 0, -1]],
            curve3d: [(t) => t, () => 0, () => -1, [-1, 1]]
        };
        return Object.entries(parents).map(([type, args]) => {
            const a = JXG.GL3D.occlude(view.create(type, [...args])), b = JXG.GL3D.occlude(view.create(type, [...args]), false);
            board.update();
            const faded = (e) => e.occluded === true || e.occlusionStats?.hidden > 0;
            return [faded(a), faded(b)];
        });
    });
    assert.deepEqual(result, Array(4).fill([true, false]));
});

test('hidden-line work stops when no drawable can hide a curve', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const reads = await p.evaluate(() => {
        const { view } = window.mount();
        const s = view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]], { fillOpacity: 0.4 });
        const layer = view.glLayer(), depth = layer.depth.bind(layer);
        let count = 0;
        layer.depth = () => { count++; return depth(); };
        JXG.GL3D.occlude(view.create('curve3d', [(t) => [t, 0, -1], [-1, 1]]));
        view.setView(1.7, 1.3);
        const empty = count;
        s.setAttribute({ fillOpacity: 1 });
        return [empty, count];
    });
    assert.equal(reads[0], 0);
    assert.ok(reads[1] > 0);
});

test('an unrelated point leaves hidden-line work cached until the camera moves', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { view, board } = window.mount();
        const q = board.create('point', [3, 3]);
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const line = JXG.GL3D.occlude(view.create('line3d', [[-1, 0, 1], [1, 0, -1]]));
        board.update();
        const before = line.runs();
        q.setPosition(JXG.COORDS_BY_USER, [3, 2]);
        board.update(q);
        const after = line.runs();
        view.setView(2.3, 1);
        return [after === before, line.runs() !== after];
    });
    assert.deepEqual(result, [true, true]);
});

test('CSS enlargement increases the colour buffer without changing board coordinates', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { view, board } = window.mount();
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        board.containerObj.style.transform = 'scale(3)';
        await new Promise((resolve) => setTimeout(resolve, 900));
        return [layer.canvas.width, layer.canvas.height, board.canvasWidth, layer.depth().width];
    });
    assert.deepEqual(result, [1200, 1200, 400, 400]);
});

test('CPU wireframes follow webglLayer unless given a layer of their own', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type.includes('webgl') ? null : get.call(this, type, ...args);
        };
    });
    const result = await p.evaluate(async () => {
        const { board, view } = window.mount({}, { webglLayer: 4 });
        const surfaces = [{}, { layer: 2 }].map((a) => view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]], a));
        while (view.glLayer().mode === 'pending') await new Promise(requestAnimationFrame);
        const layers = () => surfaces.map((s) => board.renderer.layer.indexOf(s.element2D.rendNode.parentNode));
        const before = layers();
        view.setAttribute({ webglLayer: 5 });
        board.update();
        return [view.glLayer().mode, before, layers()];
    });
    assert.deepEqual(result, ['cpu', [4, 2], [5, 2]]);
});

test('an oversized box warns once on WebGL 1 and leaves board updates working', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, () => {
        const get = HTMLCanvasElement.prototype.getContext, ext = WebGLRenderingContext.prototype.getExtension;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === 'webgl2' ? null : get.call(this, type, ...args);
        };
        WebGLRenderingContext.prototype.getExtension = function (name) {
            return name === 'OES_element_index_uint' ? null : ext.call(this, name);
        };
    });
    const result = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        const lines = Array.from({ length: 12000 }, (_, i) => -2 + i / 3000);
        const warnings = [];
        JXG.warn = (msg) => warnings.push(msg);
        view.create('glbox3d', [], { gridLines: [lines, lines, lines] });
        let updates = 0;
        board.on('update', () => updates++);
        for (const a of [1, 2, 3]) view.setView(a, 0.4);
        return { mode: layer.mode, warnings, updates };
    });
    assert.equal(result.mode, 'webgl1');
    assert.ok(result.updates >= 3);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /glbox3d.*OES_element_index_uint/);
});

test('SVG names for arrows, axes and points are literal text', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const labels = await p.evaluate(() => {
        const { board, view } = window.mount();
        const names = ['r_u', 'x^2', '<value>'];
        const arrows = names.map((name) => view.create('arrow3d', [[0, 0, 0], [1, 0, 1]], { name }));
        const axes = JXG.GL3D.createBoxAxes(view, { names });
        const point = view.create('point3d', [1, 0, 0], { name: 'P_0', withLabel: true, label: { display: 'internal', parse: false } });
        board.update();
        const text = (el) => el.rendNode.textContent;
        return [...arrows.map((a) => text(a.label)), ...axes.names.map(text), text(point.element2D.label)];
    });
    assert.deepEqual(labels, ['r_u', 'x^2', '<value>', 'r_u', 'x^2', '<value>', 'P_0']);
});

test('motion restores the page scales even after repeated start and stop calls', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const values = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        layer.renderScale = 0.8;
        layer.pickScale = 0.5;
        layer.setMotion(true);
        layer.setMotion(true);
        view.setView(1.2, 0.6);
        layer.setMotion(false);
        layer.setMotion(false);
        board.update();
        return [layer.renderScale, layer.pickScale, layer.canvas.width, layer.depth().width];
    });
    assert.deepEqual(values, [0.8, 0.5, 320, 200]);
});

test('missing sampled grid fields are named before a surface is registered', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { view, board } = window.mount();
        const grid = {
            n: 1, domain: [[0, 1], [0, 1]], lo: 0, hi: 1,
            vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 1]],
            triangles: [[0, 1, 2], [1, 3, 2]]
        };
        const before = board.objectsList.length;
        const missing = Object.keys(grid).filter((key) => !['lo', 'hi'].includes(key)).filter((key) => {
            const bad = { ...grid };
            delete bad[key];
            try {
                view.create('glsurface3d', [bad]);
            } catch (err) {
                return !err.message.includes('grid.' + key);
            }
            return true;
        });
        const added = board.objectsList.length - before;
        return [missing, added, view.create('glsurface3d', [grid]).mesh().zRange];
    });
    assert.deepEqual(result, [[], 0, [0, 1]]);
});

test('a filled box stays below the CPU wireframe in either creation order', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type.includes('webgl') ? null : get.call(this, type, ...args);
        };
    });
    const checks = await p.evaluate(async () => {
        const results = [];
        for (const first of [false, true]) {
            const { board, view } = window.mount();
            const box = () => view.create('glbox3d', [], { fillOpacity: 1 });
            const early = first && box();
            const wire = view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]).element2D;
            const walls = (early || box()).element2D;
            const fixed = view.create('glbox3d', [], { layer: 2 }).element2D;
            while (view.glLayer().mode === 'pending') await new Promise(requestAnimationFrame);
            for (const level of [0, 4, 1]) {
                view.setAttribute({ webglLayer: level });
                board.update();
                results.push(view.glLayer().mode === 'cpu' && wire.dataX.length > 0 &&
                    walls.rendNode.parentNode === board.renderer.layer[level] &&
                    fixed.rendNode.parentNode === board.renderer.layer[2] &&
                    !!(walls.rendNode.compareDocumentPosition(wire.rendNode) & Node.DOCUMENT_POSITION_FOLLOWING));
            }
            JXG.JSXGraph.freeBoard(board);
        }
        return results;
    });
    assert.deepEqual(checks, Array(6).fill(true));
    assert.deepEqual(p.errors, []);
});

test('the central eye sees the surface in front of a nearly edge-on rear wall', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const sides = await p.evaluate(async () => {
        const { view } = window.mount({}, { projection: 'central' });
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        const wall = view.defaultAxes.xPlaneRear.polyhedron.faces[0].element2D.rendNode;
        return [0, 2 * Math.PI - 0.05, Math.PI + 0.05, 1.5 * Math.PI].map((az) => {
            view.setView(az, 0.3);
            return !!(wall.compareDocumentPosition(layer.canvas) & Node.DOCUMENT_POSITION_FOLLOWING);
        });
    });
    assert.deepEqual(sides, [true, true, true, false]);
});

test('a descending box range puts the rear plane on the opposite side', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const sides = await p.evaluate(async () => {
        const { view } = window.mount({}, {}, [[2, -2], [-2, 2], [-2, 2]]);
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        return [1, 1 + Math.PI].map((az) => {
            view.setView(az, 0.45);
            const wall = view.defaultAxes.xPlaneRear.polyhedron.faces[0].element2D.rendNode;
            return !!(wall.compareDocumentPosition(layer.canvas) & Node.DOCUMENT_POSITION_FOLLOWING);
        });
    });
    assert.deepEqual(sides, [false, true]);
});

test('the first redraw after a turn sorts returning walls with the other faces and lines', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const stable = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        view.create('line3d', [[-2, -2, 1], [2, -2, 1]], { strokeColor: 'magenta', layer: 12 });
        while (view.glLayer().mode === 'pending') await new Promise(requestAnimationFrame);
        view.setView(1, 0.45);
        view.setView(4.2, 0.45);
        const order = () => Array.from(board.renderer.layer[12].children);
        const first = order();
        board.update();
        const next = order();
        return first.length > 1 && first.length === next.length && first.every((node, i) => node === next[i]);
    });
    assert.equal(stable, true);
});

test('minimizing reflow keeps the scaled colour buffer stable during rotation', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const widths = await p.evaluate(async () => {
        const result = [];
        for (const minimizeReflow of ['svg', 'all']) {
            const { board, view } = window.mount({ minimizeReflow });
            board.containerObj.style.transform = 'scale(2)';
            view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
            const layer = view.glLayer();
            while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
            layer.render();
            const seen = new Set([layer.canvas.width]);
            for (let i = 0; i < 40; i++) {
                view.setView(1 + i / 50, 0.45);
                seen.add(layer.canvas.width);
            }
            result.push([...seen]);
            JXG.JSXGraph.freeBoard(board);
        }
        return result;
    });
    assert.deepEqual(widths, [[800], [800]]);
});

test('a zoomed SVG gives its canvas an explicit board height, including after resize', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const sizes = await p.evaluate(async () => {
        document.body.style.zoom = '2';
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        const measure = () => {
            const svg = board.renderer.svgRoot;
            const canvas = svg.querySelector('foreignObject canvas');
            return [canvas.style.height, canvas.getBoundingClientRect().height, svg.getBoundingClientRect().height,
                layer.canvas.height];
        };
        const before = measure();
        board.resizeContainer(400, 280);
        layer.render();
        return [before, measure()];
    });
    assert.deepEqual(sizes, [['400px', 800, 800, 800], ['280px', 560, 560, 560]]);
});

test('unchanged sampled paths reuse hidden lines across unrelated point moves', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(() => {
        const { view, board } = window.mount();
        const q = board.create('point', [3, 3]);
        const s = view.create('glsurface3d', [(x, y) => x * y, [-1, 1], [-1, 1]]);
        const contour = view.create('contour3d', [s], { levels: 12 });
        const line = view.create('polyline3d', [() => [[0, 0, 1], [0, 0, -1]]], { occlusion: true });
        const arrow = view.create('arrow3d', [[0, 1, 1], [1, 0, -1]], { occlusion: true });
        board.update();
        const curves = [line, arrow.shaft, ...contour.curves.surface];
        const before = curves.map((c) => c.runs());
        q.setPosition(JXG.COORDS_BY_USER, [3, 2]);
        board.update(q);
        return [curves.length, curves.filter((c, i) => c.runs() !== before[i]).length];
    });
    assert.ok(result[0] > 2);
    assert.equal(result[1], 0);
});

test('changing arrow attributes keeps a single head on each end of an occluded curve', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const heads = await p.evaluate(() => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        view.setView(Math.PI + 0.6, 0.7);
        const curve = JXG.GL3D.occlude(view.create('curve3d', [(t) => [-0.4 * t, 1.9 * t, 1.2 - 2.4 * t], [0, 1]]));
        const markers = (value) => {
            curve.setAttribute({ firstArrow: value, lastArrow: value });
            board.update();
            return [curve.element2D, curve.hiddenCurve].map((c) =>
                ['start', 'end'].map((k) => !!c.rendNode.getAttribute('marker-' + k)));
        };
        return [markers(true), markers(false)];
    });
    assert.deepEqual(heads, [[[true, false], [false, true]], [[false, false], [false, false]]]);
});

test('literal point labels honour inherited internal text display', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const label = await p.evaluate(() => {
        JXG.Options.text.display = 'internal';
        const { board, view } = window.mount();
        const point = view.create('point3d', [1, 0, 0], { name: 'P_1', withLabel: true, label: { parse: false } });
        board.update();
        return point.element2D.label.rendNode.textContent;
    });
    assert.equal(label, 'P_1');
});

test('sampled grid colour limits default to finite heights of used vertices', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const ranges = await p.evaluate(() => {
        const { view } = window.mount();
        const grid = {
            n: 1, domain: [[0, 1], [0, 1]],
            vertices: [[0, 0, -1], [1, 0, 0], [0, 1, 2], [1, 1, 99]],
            triangles: [[0, 1, 2]]
        };
        return [{ lo: NaN, hi: 1 }, {}, { hi: 1 }, { lo: 0 }, { lo: 0, hi: Infinity },
            { lo: -2, hi: 5 }, { triangles: [] }].map((attrs) =>
            view.create('glsurface3d', [{ ...grid, ...attrs }]).mesh().zRange);
    });
    assert.deepEqual(ranges, [[-1, 2], [-1, 2], [-1, 2], [-1, 2], [-1, 2], [-2, 5], [0, 1]]);
});

test('a torus pick detects both seams without wrapping contours or hidden lines', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { board, view } = window.mount({}, { axesPosition: 'none' }, [[-3, 3], [-3, 3], [-3, 3]]);
        const range = [0, 2 * Math.PI];
        const s = view.create('glsurface3d', [
            (u, v) => (1.5 + 0.6 * Math.cos(v)) * Math.cos(u),
            (u, v) => (1.5 + 0.6 * Math.cos(v)) * Math.sin(u),
            (u, v) => 0.6 * Math.sin(v), range, range
        ], { resolution: 96 });
        while (view.glLayer().mode === 'pending') await new Promise(requestAnimationFrame);
        view.setView(0.9, 0.5);
        const screen = (point) => {
            const q = view.project3DTo2D(...point);
            return [board.origin.scrCoords[1] + q[1] * board.unitX, board.origin.scrCoords[2] - q[2] * board.unitY];
        };
        const [x, y] = screen(s.F(0, 0));
        let misses = 0, far = 0;
        for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) {
            const a = x + i / 10, b = y + j / 10;
            const hit = view.pick([a, b]);
            if (!hit) { misses++; continue; }
            const [u, v] = screen(hit.xyz);
            if (Math.hypot(u - a, v - b) > 2) far++;
        }
        return [misses, far, s.uvWrap()];
    });
    assert.deepEqual(result, [0, 0, { u: 'none', v: 'none' }]);
});

test('a shifted colour ramp reuses preview colours across camera frames', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const result = await p.evaluate(async () => {
        const { view } = window.mount({}, { axesPosition: 'none' }, [[-2, 2], [-2, 2], [200, 206]]);
        const s = view.create('glsurface3d', [(x) => 203 + x, [-2, 2], [-2, 2]],
            { resolution: 96, colorMap: (x) => [100 + 50 * x, 0, 0] });
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        layer.setMotion(true);
        layer.render();
        const gl = layer.gl, upload = gl.bufferData;
        let uploads = 0;
        gl.bufferData = function (...args) {
            uploads++;
            return upload.apply(this, args);
        };
        for (let i = 0; i < 10; i++) view.setView(1 + i / 10, 0.45);
        const during = uploads;
        s.setAttribute({ colorMap: () => [0, 255, 0] });
        layer.render();
        return [during, uploads > during, s.drawable.style().colorRange];
    });
    assert.deepEqual(result, [0, true, [-2, 2]]);
});

test('occluded arrow shafts stop at the head while dashed tips reach their targets', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const checks = await p.evaluate(() => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        view.setView(Math.PI + 0.6, 0.7);
        const result = [];
        for (const type of ['line3d', 'curve3d']) for (const x of [-0.4, -0.2]) {
            const from = [0, 0, 1.2], to = [x, 1.9, -1.2];
            const path = (t) => from.map((x, i) => x + t * (to[i] - x));
            const el = JXG.GL3D.occlude(view.create(type, type === 'line3d' ? [from, to] : [path, [0, 1]], {
                firstArrow: true, lastArrow: true, strokeWidth: 6, strokeOpacity: 0.4
            }), { dash: [5, 4] });
            board.update();
            for (const start of [true, false]) {
                const c = start ? el.runCurve || el.element2D : el.hiddenCurve;
                const node = c.rendNode, marker = start ? c.rendNodeTriangleStart : c.rendNodeTriangleEnd;
                const end = node.getPointAtLength(start ? 0 : node.getTotalLength());
                const q = view.project3DTo2D(...(start ? from : to));
                const gap = Math.hypot(board.origin.scrCoords[1] + q[1] * board.unitX - end.x,
                    board.origin.scrCoords[2] - q[2] * board.unitY - end.y);
                const size = Number(marker.getAttribute('markerWidth'));
                const anchor = Number(marker.getAttribute('refX'));
                result.push([Math.round(gap), Math.round(size), Math.round(size * (start ? anchor : 10 - anchor) / 10)]);
            }
        }
        return result;
    });
    for (const [gap, size, reach] of checks) {
        assert.ok(gap === size && gap === reach && gap > 0, JSON.stringify(checks));
    }
});

test('an overlay-only drag keeps the full colour frame while previewing depth', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const values = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [(x) => x, [-1, 1], [-1, 1]]);
        const point = JXG.GL3D.occlude(view.create('point3d', [0, 0, 0]));
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        board.update();
        const draw = layer.renderer.drawColor, full = layer.depth();
        let draws = 0;
        layer.renderer.drawColor = function (...args) {
            draws++;
            return draw.apply(this, args);
        };
        layer.setMotion(true, { overlayOnly: true });
        point.setPosition([0.2, 0, 0]);
        board.update();
        const during = [layer.renderScale, layer.canvas.width, layer.depth().width, draws];
        layer.setMotion(false);
        board.update();
        const restored = [layer.depth() === full, draws];
        layer.setMotion(true);
        board.update();
        layer.setMotion(true, { overlayOnly: true });
        board.update();
        return [during, restored, layer.renderScale, layer.canvas.width, layer.depth().width];
    });
    assert.deepEqual(values, [[1, 400, 100, 0], [true, 0], 1, 400, 100]);
});

test('the bar of arrow type 3 ends at its target, and highlighting does not move a head', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const gaps = await p.evaluate(() => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-2, 2], [-2, 2]]);
        view.setView(Math.PI + 0.6, 0.7);
        const from = [0, 0, 1.2], to = [-0.4, 1.9, 1.4];
        const path = (t) => from.map((x, i) => x + t * (to[i] - x));
        const result = [];
        for (const type of ['line3d', 'curve3d']) for (const head of [1, 3]) for (const lit of [false, true]) {
            const el = JXG.GL3D.occlude(view.create(type, type === 'line3d' ? [from, to] : [path, [0, 1]], {
                lastArrow: { type: head }, strokeWidth: 3, highlightStrokeWidth: 6, highlight: true
            }));
            board.update();
            const c = el.runCurve || el.element2D;
            if (lit) c.highlight(true);
            const node = c.rendNode, marker = c.rendNodeTriangleEnd;
            const end = node.getPointAtLength(node.getTotalLength()), q = view.project3DTo2D(...to);
            const gap = Math.hypot(board.origin.scrCoords[1] + q[1] * board.unitX - end.x,
                board.origin.scrCoords[2] - q[2] * board.unitY - end.y);
            // The head reaches from the end of the shaft to its tip, at 10 or, for the bar, at 10/3 units.
            const reach = ((head === 3 ? 3.33 : 10) - Number(marker.getAttribute('refX'))) * Number(marker.getAttribute('markerWidth')) / 10;
            result.push([type, head, lit, Math.abs(gap - reach)]);
        }
        return result;
    });
    for (const [type, head, lit, gap] of gaps) assert.ok(gap < 0.6, [type, head, lit, gap].join(' '));
});

test('camera frames do not read the size of the canvas on the page', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const reads = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        const read = Element.prototype.getBoundingClientRect;
        let count = 0;
        layer.canvas.getBoundingClientRect = function () { count++; return read.call(this); };
        for (let i = 0; i < 10; i++) view.setView(1 + i / 10, 0.4);
        const turning = count;
        board.resizeContainer(400, 280);
        layer.render();
        return [turning, count > turning];
    });
    assert.deepEqual(reads, [0, true]);
});

test('the picture for print has the height of a zoomed board', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const heights = await p.evaluate(async () => {
        document.body.style.zoom = '1.5';
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        window.dispatchEvent(new Event('beforeprint'));
        const shown = [layer.img.style.height, layer.img.hidden];
        window.dispatchEvent(new Event('afterprint'));
        return [...shown, board.canvasHeight + 'px'];
    });
    assert.deepEqual(heights, [heights[2], false, heights[2]]);
});

test('page styles for canvas and img neither move nor squeeze the surface, on the screen or in print', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.addStyleTag({
        content: 'canvas, img { max-width: 80%; max-height: 300px; margin: 1em; border: 3px solid; padding: 9px; box-sizing: border-box }'
    });
    const [board, ...shown] = await p.evaluate(async () => {
        const { board, view } = window.mount();
        view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]]);
        const layer = view.glLayer();
        while (layer.mode === 'pending') await new Promise(requestAnimationFrame);
        const measure = (node) => {
            const { x, y, width, height } = node.getBoundingClientRect(), style = getComputedStyle(node);
            return [x, y, width, height, parseFloat(style.borderTopWidth) || 0, parseFloat(style.paddingTop) || 0];
        };
        const svg = measure(board.renderer.svgRoot), canvas = measure(layer.canvas);
        window.dispatchEvent(new Event('beforeprint'));
        return [svg, canvas, measure(layer.img)];
    });
    assert.deepEqual(board.slice(2), [400, 400, 0, 0]);
    assert.deepEqual(shown, [board, board]);
    assert.deepEqual(p.errors, []);
});
