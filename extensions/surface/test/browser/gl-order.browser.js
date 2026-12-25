import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page, skipUnlessPlaywright } from './helpers.js';

// One board with a view from the given elevation, straight above by default. `box3D`: the ranges of the axes, `mode`: 'cpu' for a
// browser without WebGL. `run` gets helpers to make graphs, read pixels and count the work of a frame.
async function scene(t, run, elevation = Math.PI / 2, { box3D, mode = 'webgl2' } = {}) {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="board" style="width:320px;height:320px"></div>');
    if (mode === 'cpu')
        await p.evaluate(() => {
            const get = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...more) {
                return /webgl/.test(type) ? null : get.call(this, type, ...more);
            };
        });
    for (const name of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) await p.addScriptTag({ path: join(ROOT, 'distrib', name) });
    const result = await p.evaluate(async ([source, elevation, box3D, mode]) => {
        const board = JXG.JSXGraph.initBoard('board', {
            renderer: 'svg',
            boundingbox: [-1.6, 1.6, 1.6, -1.6],
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
        const view = JXG.GL3D.createSurfaceView(board, { box3D, boxAspect: [1, 1, 1], camera: { azimuth: 0, elevation } });
        const graph = (f, color, more = {}, x = [-1, 1], y = x) =>
            view.create('glsurface3d', [f, x, y], {
                resolution: 24,
                lighting: false,
                wire: { visible: false },
                colorMap: () => color,
                fillOpacity: 0.5,
                ...more
            });
        const layer = view.glLayer();
        if (layer.mode === 'pending') await new Promise((resolve) => board.on('glmode', resolve));
        if (layer.mode !== mode) throw Error(`The mode is ${layer.mode} and not ${mode}`);
        const gl = layer.gl;
        const tools = {
            board,
            view,
            layer,
            gl,
            graph,
            // Colour at a place of the board of 320 x 320 pixels, counted from the lower left corner. The canvas has
            // fewer pixels while the view is dragged.
            pixel(x, y) {
                const rgba = new Uint8Array(4);
                layer.invalidate();
                layer.render();
                const k = gl.drawingBufferWidth / 320;
                gl.readPixels(Math.floor(k * x), Math.floor(k * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                return [...rgba];
            },
            // The colours of a column of the canvas, from the bottom. `x` as in `pixel`
            column(x) {
                const rgba = new Uint8Array(4 * gl.drawingBufferHeight);
                layer.invalidate();
                layer.render();
                gl.readPixels(Math.floor((gl.drawingBufferWidth / 320) * x), 0, 1, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                return Array.from({ length: rgba.length / 4 }, (_, i) => [...rgba.subarray(4 * i, 4 * i + 4)]);
            },
            // Draw calls and triangles of one frame, how often it draws into something else than the canvas, and the
            // lists of triangles that it sends. `change` runs before the frame.
            work(change = () => {}) {
                const draw = gl.drawElements,
                    bind = gl.bindFramebuffer,
                    send = gl.bufferData,
                    n = { draws: 0, triangles: 0, offscreen: 0, lists: 0 };
                gl.drawElements = function (mode, count, ...rest) {
                    n.draws++;
                    n.triangles += count / 3;
                    return draw.call(gl, mode, count, ...rest);
                };
                gl.bindFramebuffer = function (target, framebuffer) {
                    if (framebuffer) n.offscreen++;
                    return bind.call(gl, target, framebuffer);
                };
                gl.bufferData = function (target, ...rest) {
                    if (target === gl.ELEMENT_ARRAY_BUFFER) n.lists++;
                    return send.call(gl, target, ...rest);
                };
                change();
                layer.invalidate();
                layer.render();
                gl.drawElements = draw;
                gl.bindFramebuffer = bind;
                gl.bufferData = send;
                return n;
            },
            // Takes the graphs made so far away, after `make` has made new ones: the layer lives while it has a surface.
            next(make) {
                const old = Object.values(board.objects).filter((el) => el.elType === 'glsurface3d');
                make();
                for (const el of old) board.removeObject(el);
            }
        };
        const out = (0, eval)(source)(tools);
        out.error = gl ? gl.getError() : 0;
        JXG.JSXGraph.freeBoard(board);
        return out;
    }, [`(${run})`, elevation, box3D, mode]);
    assert.deepEqual(p.errors, []);
    assert.equal(result.error, 0);
    return result;
}

// Premultiplied colours of one half-transparent colour over the other.
const redOnTop = [128, 0, 64, 192],
    blueOnTop = [64, 0, 128, 192],
    near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);

test('A translucent colour map stays within its vertex values at partial samples', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, gl, layer, view }) => {
        const surface = graph((x) => 0.25 * x, null, {
            resolution: 72,
            colorMap: (x, y) => x + 0.3 * y > 0 ? [192, 64, 64] : [64, 64, 192]
        });
        let worst = 0, samples = 0;
        const check = (a) => {
            view.setView(a, 0.33);
            layer.invalidate();
            layer.render();
            const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = new Uint8Array(4 * w * h);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            for (let i = 0; i < buf.length; i += 4) {
                const opacity = buf[i + 3] / 255;
                if (!opacity) continue;
                samples++;
                for (const c of [buf[i], buf[i + 2]]) worst = Math.max(worst, c - 192 * opacity, 64 * opacity - c);
            }
        };
        const angles = [0.18, 0.51, 1.09];
        angles.forEach(check);
        // Leave out all four corners, including the first and last vertex.
        const full = samples;
        surface.setData([(x, y) => Math.abs(x) > 0.8 && Math.abs(y) > 0.8 ? NaN : 0.25 * x, [-1, 1], [-1, 1]]);
        angles.forEach(check);
        return { worst, samples: full, withHoles: samples - full };
    }, 0.33);
    assert.ok(result.samples > 1000);
    assert.ok(result.withHoles > 1000);
    assert.ok(result.worst <= 2, 'colour outside the two endpoints by ' + result.worst);
});

test('GL3D paints translucent surfaces that cross in the order of each pixel', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(t, ({ layer, graph, pixel, next }) => {
        const RED = [255, 0, 0],
            BLUE = [0, 0, 255],
            out = {};
        // Two planes that cross in the line x = 0. Seen from above, the higher one is in front.
        graph((x) => 0.5 * x, RED);
        graph((x) => -0.5 * x, BLUE);
        out.planes = [pixel(220, 190), pixel(100, 130)];
        // A bowl and a dome that cross in a circle: the dome is on top inside the circle, the bowl outside.
        const bowl = (x, y) => 0.8 * (x * x + y * y) - 0.4,
            dome = (x, y) => 0.4 - 0.8 * (x * x + y * y),
            three = () => [pixel(160, 160), pixel(230, 230), pixel(90, 230)];
        // The same while the view is dragged.
        const drag = () => {
            layer.setMotion(true);
            const c = three();
            layer.setMotion(false);
            return c;
        };
        next(() => (graph(bowl, RED), graph(dome, BLUE)));
        out.curved = three();
        out.curvedDragged = drag();
        next(() => (graph(dome, BLUE), graph(bowl, RED)));
        out.swapped = three();
        // Meshes that do not fit each other.
        next(() => (graph(bowl, RED, { resolution: 17 }), graph(dome, BLUE, { resolution: 9 })));
        out.coarse = three();
        out.coarseDragged = drag();
        return out;
    });
    const [a, b] = r.planes;
    assert.ok(
        (near(a, redOnTop) && near(b, blueOnTop)) || (near(a, blueOnTop) && near(b, redOnTop)),
        'planes: red on top on one side of the crossing, blue on the other: ' + JSON.stringify(r.planes)
    );
    for (const name of ['curved', 'curvedDragged', 'swapped', 'coarse', 'coarseDragged']) {
        const [centre, ...corners] = r[name];
        assert.ok(near(centre, blueOnTop), `${name}: the dome is on top in the middle: ${centre}`);
        for (const c of corners) assert.ok(near(c, redOnTop), `${name}: the bowl is on top outside the circle: ${c}`);
    }
});

test('GL3D fills a flat graph from its corners without losing holes, vertex colours or wires', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, next, work, pixel }) => {
        const f = (x, y) => (x - y) / 3,
            solid = { colorMap: '#1558cc', resolution: 32 };
        graph(f, null, solid);
        const first = pixel(160, 160),
            flat = work();
        next(() => graph((x, y) => (x * x + y * y < 0.04 ? NaN : f(x, y)), null, solid));
        const hole = pixel(160, 160);
        next(() => graph(f, null, { ...solid, colorMap: (x) => x < 0 ? [255, 0, 0] : [0, 0, 255] }));
        const coloured = work();
        next(() => graph(f, null, { ...solid, wire: { visible: true } }));
        const grid = work();
        next(() => graph(f, null, { ...solid, fillOpacity: 1 }));
        return { first, flat, hole, coloured, grid, opaque: work() };
    }, 0.6);
    assert.ok(result.first[3] > 120);
    assert.equal(result.hole[3], 0);
    for (const r of [result.coloured, result.grid, result.opaque]) assert.equal(r.triangles, 2 * 32 * 32);
    assert.equal(result.flat.triangles, 2);
    assert.equal(result.flat.lists, 0);
});

test('Overlapping flat graphs keep their shared sampling when a second graph appears', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, work }) => {
        const f = (x, y) => (x + y) / 4,
            solid = { colorMap: '#1558cc', resolution: 16 };
        graph(f, null, solid);
        const single = work();
        graph(f, null, { ...solid, resolution: 8 }, [-0.5, 0.5]);
        return { single, pair: work() };
    }, 0.4);
    assert.equal(result.single.triangles, 2);
    assert.equal(result.pair.triangles, 2 * (16 * 16 + 8 * 8));
});

test('A small bow on a graph at a large offset keeps its mesh', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, work }) => {
        graph((x) => 1e6 + x + 0.125 * (1 - x * x), null, { colorMap: '#1558cc', resolution: 16 });
        return work();
    }, 0.6, { box3D: [[-1, 1], [-1, 1], [1e6 - 2, 1e6 + 2]] });
    assert.equal(result.triangles, 2 * 16 * 16);
});

test('GL3D paints a translucent bowl inside another one between the walls of the outer one', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(
        t,
        ({ graph, column, work }) => {
            graph((x, y) => 0.8 * (x * x + y * y) - 1, [255, 0, 0]);
            graph((x, y) => 0.8 * (x * x + y * y) - 0.5, [0, 0, 255]);
            return { column: column(160), work: work() };
        },
        0.1
    );
    // Where a line of sight meets all four walls, it meets red, blue, blue, red.
    const four = r.column.filter((c) => Math.abs(c[3] - 239) <= 2);
    assert.ok(four.length > 10, 'pixels with four layers: ' + four.length);
    for (const c of four) assert.ok(near(c, [143, 0, 96, 239]), 'red over blue over blue over red: ' + c);
    // One draw, with one of the bowls in two copies, and no depth pass. The order list is there already.
    assert.deepEqual(r.work, { draws: 1, triangles: 3 * 2 * 24 * 24, offscreen: 0, lists: 0 });
});

test('GL3D paints shells, rings, boxes and families of graphs in the right order', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(
        t,
        ({ view, layer, graph, pixel, work, next }) => {
            const RED = [255, 0, 0],
                GREEN = [0, 255, 0],
                BLUE = [0, 0, 255],
                TURN = [0, 2 * Math.PI],
                out = {},
                body = (x, y, z, v, colorMap) =>
                    view.create('glsurface3d', [x, y, z, TURN, v], {
                        resolution: 24,
                        lighting: false,
                        wire: { visible: false },
                        colorMap,
                        fillOpacity: 0.5
                    }),
                ball = (r, color, at = 0) =>
                    body(
                        (u, v) => r * Math.sin(v) * Math.cos(u),
                        (u, v) => r * Math.sin(v) * Math.sin(u) + at,
                        (u, v) => r * Math.cos(v),
                        [0, Math.PI],
                        () => color
                    ),
                // A ring, red in its half near the viewer and blue in the other one
                ring = () =>
                    body(
                        (u, v) => (0.7 + 0.2 * Math.cos(v)) * Math.cos(u),
                        (u, v) => (0.7 + 0.2 * Math.cos(v)) * Math.sin(u),
                        (u, v) => 0.2 * Math.sin(v),
                        TURN,
                        (x, y) => (y < 0 ? RED : BLUE)
                    ),
                // Four walls and a top
                box = (y, height) => {
                    const face = (f) => body(...[0, 1, 2].map((k) => (u, v) => f(u / TURN[1], v)[k]), [0, 1], () => RED);
                    for (const side of [0, 0.5]) {
                        face((u, v) => [side, y + 0.5 * u, height * v]);
                        face((u, v) => [0.5 * u, y + side, height * v]);
                    }
                    face((u, v) => [0.5 * u, y + 0.5 * v, height]);
                },
                // The number of draws and passes, and the triangles in units of one graph
                frame = () => {
                    work();
                    const { draws, offscreen, triangles } = work();
                    return [draws, offscreen, triangles / (2 * 24 * 24)];
                };
            ball(0.9, RED);
            ball(0.5, BLUE);
            out.shells = [pixel(160, 160), frame()];
            next(ring);
            out.ring = [pixel(160, 160), frame()];
            // The balls divide the ring: a line of sight meets them at most twice, but the ring up to four times.
            next(() => (ring(), ball(0.35, [0, 255, 0], 0.7), ball(0.35, [0, 255, 0], -0.7)));
            out.beads = [pixel(160, 160), frame()[1]];
            next(() => [-0.8, -0.5, -0.2, 0.1, 0.4].forEach((c) => graph((x, y) => 0.5 * (x * x + y * y) + c, RED)));
            out.family = frame();
            next(() => [0, 1, 2, 3].forEach((k) => graph((x, y) => 0.4 * Math.sin(3 * x * Math.cos(k) + 3 * y * Math.sin(k)), RED)));
            out.crossing = frame();
            // Six balls around a point, each through its four neighbours. The places are where only one at a side and the upper or the
            // lower one are seen.
            next(() => [0, 1, 2].forEach((axis) => [-0.5, 0.5].forEach((at) => {
                const place = (k) => (u, v) => 0.45 * [Math.sin(v) * Math.cos(u), Math.sin(v) * Math.sin(u), Math.cos(v)][k] + (k === axis ? at : 0);
                body(place(0), place(1), place(2), [0, Math.PI], () => [GREEN, RED, BLUE][axis]);
            })));
            out.balls = [-0.38, 0.38].flatMap((x) => [-0.32, 0.32].map((z) => {
                const [, a, b] = view.project3DTo2D(x, 0, z);
                return pixel(100 * a + 160, 100 * b + 160);
            }));
            // A graph over a part of the domain and one over all of it: the same lines of the grid also while the view is dragged
            const more = { resolution: 40 };
            next(() => (graph((x, y) => 0.6 * Math.sqrt(x + 0.5) * Math.sin(4 * y), RED, more), graph((x, y) => 0.3 * Math.sin(4 * x + y), BLUE, more)));
            out.hole = frame().slice(0, 2);
            layer.setMotion(true);
            out.holeDragged = frame().slice(0, 2);
            layer.setMotion(false);
            // A low box behind a high one
            next(() => (box(0, 0.3), box(-0.5, 0.8)));
            out.boxes = frame();
            return out;
        },
        0.05
    );
    assert.ok(near(r.shells[0], [143, 0, 96, 239]), 'red over blue over blue over red: ' + r.shells[0]);
    assert.deepEqual(r.shells[1], [4, 0, 4], 'each ball twice, with one half left out');
    assert.ok(near(r.ring[0], [191, 0, 48, 239]), 'red over red over blue over blue: ' + r.ring[0]);
    assert.deepEqual(r.ring[1], [1, 0, 1]);
    assert.ok(near(r.beads[0], [96, 152, 6, 254]), 'each ball around its part of the ring: ' + r.beads[0]);
    assert.equal(r.beads[1], 4, 'a depth pass for the near and the far half of each ball');
    assert.deepEqual(r.family, [1, 0, 5], 'five graphs that do not cross: each triangle once');
    assert.deepEqual(r.crossing, [1, 0, 15], 'four graphs that cross: 2^4 - 1 triangles for each place');
    for (const c of r.balls) assert.ok(near(c, [0, 143, 96, 239]), 'green over blue over blue over green: ' + c);
    assert.deepEqual([r.hole, r.holeDragged], [[1, 0], [1, 0]]);
    assert.deepEqual(r.boxes, [10, 0, 10], 'the plane of the low top would cut the high box, but the planes of the walls cut nothing');
});

test('GL3D paints surfaces that coincide in one order: the upper one is on top, or else the one that was made later', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const run = ({ view, layer, graph, column, next }) => {
        const RED = [255, 0, 0],
            BLUE = [0, 0, 255],
            wave = (x, y) => 0.3 * Math.sin(3 * x) * Math.cos(2 * y),
            pulse = (x, y) => (Math.hypot(x, y) < 0.3 ? 9 * x * (0.09 - x * x - y * y) : 0),
            // The colours of the pixels with one layer of each surface, from three sides, at rest and while the view is dragged
            colors = (columns) => {
                const found = [0, 2, 4].flatMap((azimuth) => {
                    view.setView(azimuth, view.el_slide.Value());
                    return [false, true].flatMap((motion) => {
                        layer.setMotion(motion);
                        const c = columns.flatMap(column).filter((c) => c[0] > 40 && c[2] > 40 && Math.abs(c[3] - 192) < 2);
                        layer.setMotion(false);
                        return c.length > 10 ? c.map(String) : ['too few'];
                    });
                });
                return [...new Set(found)];
            },
            out = {};
        // A patch of a surface with a grid of its own. The triangles of the two cross everywhere.
        graph(wave, BLUE);
        graph(wave, RED, { resolution: 7 }, [-0.5, 0.6], [-0.4, 0.5]);
        out.patch = colors([140, 160, 180]);
        // The offset says more than the time.
        next(() => (graph(wave, BLUE, { polygonOffset: -1 }), graph(wave, RED, { resolution: 7 }, [-0.5, 0.6], [-0.4, 0.5])));
        out.offset = colors([140, 160, 180]);
        // A surface with a flat part in the plane of another one
        next(() => (graph(() => 0, BLUE, { resolution: 5 }), graph(pulse, RED)));
        out.ground = colors([110, 210]);
        // Two bells with one foot. The red one is higher everywhere, far away by less than a number of the mesh can say.
        const bell = (h, k) => (x, y) => h * Math.exp(-k * (x * x + y * y)) - 0.2;
        next(() => (graph(bell(0.6, 10), RED), graph(bell(0.5, 12), BLUE)));
        out.bells = colors([70, 100, 130, 190, 220, 250]);
        next(() => (graph(bell(0.6, 10), RED), graph(bell(0.5, 12), BLUE, { resolution: 28 })));
        out.steps = colors([70, 100, 130, 190, 220, 250]);
        return out;
    };
    for (const elevation of [Math.PI / 2, 0.7]) {
        const r = await scene(t, run, elevation),
            only = (name, color) => assert.ok(r[name].every((c) => near(c.split(',').map(Number), color)), `${name}: one order everywhere: ${r[name].join(' or ')}`);
        only('patch', redOnTop);
        only('offset', blueOnTop);
        only('ground', redOnTop);
        only('bells', redOnTop);
        only('steps', redOnTop);
    }
});

test('GL3D paints a surface through many walls in the order of each pixel', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const run = ({ view, layer, graph, column, next }) => {
        const RED = [255, 0, 0],
            BLUE = [0, 0, 255],
            body = (x, y, z, u, v, color) =>
                view.create('glsurface3d', [x, y, z, u, v], { resolution: 24, lighting: false, wire: { visible: false }, colorMap: () => color, fillOpacity: 0.5 }),
            // A flat piece at a place of one axis, over a part of the other two
            wall = (axis, at, size) => {
                const place = (k) => (u, v) => (k === axis ? at : (k === (axis + 1) % 3 ? u : v) * size[k]);
                body(place(0), place(1), place(2), [-1, 1], [-1, 1], BLUE);
            },
            // At rest and while the view is dragged
            twice = (columns) =>
                [false, true].map((motion) => {
                    layer.setMotion(motion);
                    const c = columns.map(column);
                    layer.setMotion(false);
                    return c;
                }),
            out = {};
        // Six walls of a box, and a ball that comes out of each of them
        for (const axis of [0, 1, 2]) for (const at of [-0.6, 0.6]) wall(axis, at, [0.6, 0.6, 0.6]);
        body((u, v) => 0.8 * Math.sin(v) * Math.cos(u), (u, v) => 0.8 * Math.sin(v) * Math.sin(u), (u, v) => 0.8 * Math.cos(v), [0, 2 * Math.PI], [0, Math.PI], RED);
        out.box = twice([90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220, 230]);
        // Two parallel walls through a graph that goes on next to them
        next(() => (wall(1, -0.4, [0.2, 0, 0.5]), wall(1, 0.4, [0.2, 0, 0.5]), graph((x, y) => 0.2 * (x * x - y * y), RED)));
        out.beside = twice([100, 107, 114, 121, 200, 207, 214, 221]);
        return out;
    };
    const { box } = await scene(t, run, 0.01),
        { beside } = await scene(t, run, 0.9);
    // In the box a line of sight along the walls meets ball, wall, wall, ball, or wall, ball, ball, wall. Between the two the circles
    // on the front wall and on the back wall are a pixel apart.
    for (const columns of box) {
        const four = columns.flat().filter((c) => Math.abs(c[3] - 239) <= 2),
            wrong = four.filter((c) => !near(c, [143, 0, 96, 239]) && !near(c, [96, 0, 143, 239]));
        assert.ok(four.length > 200, 'pixels with four layers: ' + four.length);
        assert.ok(wrong.length < 0.05 * four.length, `${wrong.length} of ${four.length} pixels of the box have another order, like ${wrong[0]}`);
    }
    // Next to the walls their planes leave no line on the graph.
    for (const columns of beside)
        for (const c of columns) {
            const inside = c.slice(c.findIndex((v) => v[3]) + 2, c.findLastIndex((v) => v[3]) - 1);
            assert.ok(inside.length > 50 && inside.every((v) => near(v, [128, 0, 0, 128])), 'one colour next to the walls: ' + [...new Set(inside.map(String))].join(' or '));
        }
});

test('GL3D paints a function and its approximations where they are, also while the view is dragged', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const run = ({ view, layer, graph, column, next }) => {
        const RED = [255, 0, 0],
            BLUE = [0, 0, 255],
            GREEN = [0, 255, 0],
            // A surface of revolution from its radius and height
            round = (r, z, to, color) =>
                view.create('glsurface3d', [(u, v) => r(v) * Math.cos(u), (u, v) => r(v) * Math.sin(u), (u, v) => z(v), [0, 2 * Math.PI], [0, to]], {
                    lighting: false,
                    wire: { visible: false },
                    colorMap: () => color,
                    fillOpacity: 0.5
                }),
            // The pixels with this number of layers, at rest and while the view is dragged
            pixels = (layers, columns = [90, 110, 130, 150, 170, 190, 210, 230]) =>
                [false, true].map((motion) => {
                    layer.setMotion(motion);
                    const c = columns.flatMap(column).filter((c) => Math.abs(c[3] - 255 * (1 - 0.5 ** layers)) < 2);
                    layer.setMotion(false);
                    return c;
                }),
            dome = (x, y) => 0.6 - 0.5 * (x * x + y * y),
            wave = (x, y) => 0.3 * Math.cos(2 * x) * Math.cos(2 * y),
            // Its Taylor polynomials
            square = (x, y) => 0.3 - 0.6 * (x * x + y * y),
            fourth = (x, y) => square(x, y) + 0.2 * (x ** 4 + 6 * x * x * y * y + y ** 4),
            steps = { resolution: 40 },
            out = {};
        // The triangles between points of a dome lie under it, although they are made later.
        graph(dome, RED);
        graph(dome, BLUE, { resolution: 4 });
        out.triangles = pixels(2);
        next(() => (graph((x, y) => 0.1 - dome(x, y), RED, { resolution: 9 }), graph((x, y) => -dome(x, y), BLUE, { resolution: 8 })));
        out.bowls = pixels(2);
        next(() => (graph(wave, RED, steps), graph(square, BLUE, steps, [-0.5, 0.5])));
        // Not where the two touch
        out.taylor = pixels(2, [113, 118, 123, 197, 202, 207]);
        next(() => (graph(wave, RED, steps), graph(square, BLUE, steps), graph(fourth, GREEN, steps)));
        out.degrees = pixels(3);
        // The paraboloid lies over the ball, up to the point where they touch.
        next(() => (round(Math.sin, Math.cos, Math.PI / 2, RED), round((v) => v, (v) => 1 - (v * v) / 2, 0.9, BLUE)));
        out.touch = pixels(3, [148, 151, 154, 157, 160, 163, 166, 169, 172]);
        return out;
    };
    const r = await scene(t, run, 0.7);
    for (const [name, order, share = 0.9] of [['triangles', redOnTop], ['bowls', redOnTop], ['taylor', redOnTop], ['degrees', [64, 128, 32, 223]], ['touch', [96, 0, 128, 223], 0.95]])
        r[name].forEach((c, dragged) => {
            const right = c.filter((v) => near(v, order)).length;
            assert.ok(right > 100 && right > share * c.length, `${name}${dragged ? ', dragged' : ''}: ${right} of ${c.length} pixels have the right order`);
        });
});

test('GL3D paints what lies beside a dividing surface, between its folds, and what an open one holds, in the right order', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(
        t,
        ({ view, layer, graph, pixel, column, next }) => {
            const RED = [255, 0, 0],
                GREEN = [0, 255, 0],
                BLUE = [0, 0, 255],
                body = (x, y, z, v, color) =>
                    view.create('glsurface3d', [x, y, z, [0, 2 * Math.PI], v], { resolution: 32, lighting: false, wire: { visible: false }, colorMap: () => color, fillOpacity: 0.5 }),
                ball = (r, color, [x, y, z]) =>
                    body(
                        (u, v) => x + r * Math.sin(v) * Math.cos(u),
                        (u, v) => y + r * Math.sin(v) * Math.sin(u),
                        (u, v) => z + r * Math.cos(v),
                        [0, Math.PI],
                        color
                    ),
                // The line of sight meets its waves up to three times, so other surfaces divide it.
                waves = () => graph((x, y) => 0.15 * Math.sin(8 * y), GREEN, { resolution: 40 }),
                // The colour at a point in space, at rest and while the view is dragged
                twice = (x, y, z) => {
                    const [, a, b] = view.project3DTo2D(x, y, z);
                    return [false, true].map((motion) => {
                        layer.setMotion(motion);
                        const c = pixel(100 * a + 160, 100 * b + 160);
                        layer.setMotion(false);
                        return c;
                    });
                },
                out = {};
            // The red ball divides the waves. The blue one lies behind it, but before the waves.
            waves();
            ball(0.3, RED, [0.1, -0.5, 0]);
            ball(0.2, BLUE, [-0.1, 0.2, 0.5]);
            out.beside = twice(-0.1, 0.2, 0.5);
            // A ball in a tube that is open above and below: one sees it through the opening, and only the wall behind it.
            next(() => {
                body((u, v) => 0.7 * Math.cos(u), (u, v) => 0.7 * Math.sin(u), (u, v) => v, [-0.5, 0.5], RED);
                ball(0.3, BLUE, [0, -0.1, 0.1]);
                waves();
            });
            out.held = twice(0, -0.1, 0.2);
            // The pixels with so many layers, at rest and while the view is dragged
            const pixels = (layers) =>
                [false, true].map((motion) => {
                    layer.setMotion(motion);
                    const c = Array.from({ length: 21 }, (_, i) => 130 + 3 * i)
                        .flatMap(column)
                        .filter((c) => Math.abs(c[3] - 255 * (1 - 0.5 ** layers)) < 1);
                    layer.setMotion(false);
                    return c;
                });
            // Two bells with grids of their own, the first one over the second one. The line of sight meets each of them at its
            // front, at its back and at its foot. The range of one of them may run backwards, which turns its triangles.
            const bell = (h, k) => (x, y) => h * Math.exp(-k * (x * x + y * y)) - 0.4;
            out.bells = [RED, BLUE].map((top) => {
                const [x, other] = top === RED ? [[-1, 1], BLUE] : [[1, -1], RED];
                next(() => (graph(bell(1, 9), top, { resolution: 40 }, x, [-1, 1]), graph(bell(0.8, 10), other, { resolution: 36 })));
                return pixels(6);
            });
            // Two linked rings from low down. The line of sight meets the front of each of them, then the back of each of them.
            const ring = (move, color) => {
                const at = (c) => (u, v) => move((0.6 + 0.2 * Math.cos(v)) * Math.cos(u), (0.6 + 0.2 * Math.cos(v)) * Math.sin(u), 0.2 * Math.sin(v))[c];
                body(at(0), at(1), at(2), [0, 2 * Math.PI], color);
            };
            view.setView(4.7, 0.1);
            out.rings = [RED, BLUE].map((flat) => {
                next(() => (ring((x, y, z) => [x - 0.3, y, z], flat), ring((x, y, z) => [x + 0.3, z, y], flat === RED ? BLUE : RED)));
                return pixels(8);
            });
            return out;
        },
        0.6
    );
    for (const c of r.beside) assert.ok(near(c, [0, 32, 192, 223]), 'blue over blue over green: ' + c);
    for (const c of r.held) assert.ok(near(c, [16, 64, 160, 239]), 'blue over green over blue over red: ' + c);
    // From the eye: once the first one, twice the other one, twice the first one, once the other one; or twice each in turn
    for (const [name, most, least, alpha] of [['bells', 151, 100, 251], ['rings', 204, 51, 254]])
        r[name].forEach((c, second) =>
            c.forEach((all, dragged) => {
                const right = all.filter((v) => near(v, second ? [least, 0, most, alpha] : [most, 0, least, alpha])).length;
                assert.ok(right > 100 && right > 0.9 * all.length, `${name}${dragged ? ', dragged' : ''}: ${right} of ${all.length} pixels have the right order`);
            })
        );
});

test('GL3D paints graphs one above the other, and what lies over or between them, in the right order', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(
        t,
        ({ view, layer, graph, pixel, column, next, work }) => {
            const RED = [255, 0, 0],
                GREEN = [0, 255, 0],
                BLUE = [0, 0, 255],
                YELLOW = [255, 255, 0],
                BLACK = [0, 0, 0],
                body = (x, y, z, v, color) =>
                    view.create('glsurface3d', [x, y, z, [0, 2 * Math.PI], v], { resolution: 32, lighting: false, wire: { visible: false }, colorMap: () => color, fillOpacity: 0.5 }),
                ball = (r, color, [x, y, z]) =>
                    body(
                        (u, v) => x + r * Math.sin(v) * Math.cos(u),
                        (u, v) => y + r * Math.sin(v) * Math.sin(u),
                        (u, v) => z + r * Math.cos(v),
                        [0, Math.PI],
                        color
                    ),
                ring = (R, r, color, [x, y, z]) =>
                    body(
                        (u, v) => x + (R + r * Math.cos(v)) * Math.cos(u),
                        (u, v) => y + (R + r * Math.cos(v)) * Math.sin(u),
                        (u, v) => z + r * Math.sin(v),
                        [0, 2 * Math.PI],
                        color
                    ),
                // The colour at a point in space
                at = (x, y, z) => {
                    const [, a, b] = view.project3DTo2D(x, y, z);
                    return pixel(100 * a + 160, 100 * b + 160);
                },
                out = {};
            // A calm bowl over a steep one, with the same grid or not, and a ball over both in each corner
            out.balls = [24, 20].flatMap((resolution) => {
                const corners = [-0.6, 0.6].flatMap((x) => [-0.6, 0.6].map((y) => [x, y, 0.24]));
                next(() => {
                    graph((x, y) => 0.1 * (x * x + y * y), RED);
                    graph((x, y) => 0.5 * (x * x + y * y) - 0.9, BLUE, { resolution });
                    for (const c of corners) ball(0.15, GREEN, c);
                });
                return corners.map((c) => at(...c));
            });
            // Three rings in and over two valleys. The black ring and the blue valley divide the others.
            next(() => {
                ring(0.205, 0.08, GREEN, [0.395, -0.29, -0.12]);
                graph((x, y) => 0.62 * x * x - 0.455 + 0.2 * (x * x + y * y), BLUE, { resolution: 36 });
                graph((x) => 0.62 * x * x - 0.6, RED, { resolution: 36 });
                ring(0.335, 0.055, YELLOW, [-0.45, 0.425, -0.19]);
                ring(0.35, 0.075, BLACK, [0.39, -0.06, 0.56]);
            });
            view.setView(0.7, 0.35);
            out.ring = [150, 180, 210].map((u) => at(0.395 + 0.205 * Math.cos((u * Math.PI) / 180), -0.29 + 0.205 * Math.sin((u * Math.PI) / 180), -0.04));
            // Seen from above: four graphs, the upper one with a grid of its own, and a ball that crosses the lower ones
            view.setView(3.6, 0.9);
            const low = (x) => 0.75 * Math.exp(-3.72 * (x + 1)) - 0.65,
                hill = (x, y) => low(x) + 0.19 * Math.exp(-6.7 * (x * x + y * y));
            next(() => {
                graph((x, y) => hill(x, y) + 0.285, YELLOW);
                graph(low, RED);
                ball(0.19, BLACK, [0.66, 0.27, -0.28]);
                graph((x, y) => hill(x, y) + 0.45 + 0.24 * (x * x + y * y), GREEN, { resolution: 21 });
                graph(hill, BLUE);
            });
            out.four = [100, 130, 160, 190, 220].flatMap(column).filter((c) => c[3] === 240);
            // Two bells hang from nearly the same height, the blue one over the red one, with grids of their own: from low down, dragged
            const bell = (h, k) => (x, y) => 0.25 - h * Math.exp(-k * (x * x + y * y));
            next(() => (graph(bell(0.565, 8.84), RED), graph(bell(0.495, 9.88), BLUE, { resolution: 30 })));
            view.setView(4.7, 0.1);
            layer.setMotion(true);
            out.bells = Array.from({ length: 64 }, (_, i) => 5 * i)
                .flatMap(column)
                .filter((c) => c[3] === 192 && c[2] > 0);
            layer.setMotion(false);
            // The work for two graphs of which the upper one touches the other one along a line, and for two pairs of waves
            const count = (make) => {
                    next(make);
                    work();
                    return work();
                },
                wave = (x) => 0.13 * Math.sin(2.5 * x),
                folds = (c) => (x, y) => 0.2 * Math.sin(6 * x) * Math.cos(3 * y) + c;
            view.setView(3.6, 0.9);
            out.touch = count(() => (graph(wave, RED), graph((x, y) => wave(x) + 0.5 * (y - 0.5 * x) ** 2, BLUE, { resolution: 20 })));
            view.setView(0, 0.3);
            out.pairs = count(() => [-0.7, -0.6, 0.6, 0.7].forEach((c, i) => graph(folds(c), [RED, BLUE, GREEN, YELLOW][i])));
            return out;
        },
        0.6
    );
    // The steep bowl is not behind each of the balls.
    for (const c of r.balls) assert.ok(near(c, c[3] > 230 ? [32, 192, 16, 240] : [32, 192, 0, 224]), 'green over green over red over blue: ' + c);
    for (const c of r.ring) assert.ok(near(c, [0, 96, 144, 240]), 'blue over green over green over blue: ' + c);
    assert.ok(r.four.length > 100, 'the four graphs');
    for (const c of r.four) assert.ok(near(c, [80, 192, 32, 240]), 'green over yellow over blue over red: ' + c);
    const wrong = r.bells.filter((c) => !near(c, [64, 0, 128, 192])).length;
    assert.ok(r.bells.length > 200 && wrong < 0.01 * r.bells.length, `${wrong} of ${r.bells.length} pixels have the red bell on top`);
    for (const [name, n] of [['graphs that touch', r.touch], ['two pairs of waves', r.pairs]]) assert.deepEqual([n.draws, n.offscreen], [2, 0], name + ': one draw for each graph, or for each pair');
});

test('GL3D paints the same figure whatever the units of its axes are, and next to a graph without any point', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const run = ({ view, graph, column }) => {
        // From -1 .. 1 to the units of the axes
        const [x, y, z] = view.bbox3D.map(([lo, hi]) => (s) => lo + ((s + 1) / 2) * (hi - lo)),
            back = ([lo, hi], v) => (2 * (v - lo)) / (hi - lo) - 1,
            over = (f, color) => graph((a, b) => z(f(back(view.bbox3D[0], a), back(view.bbox3D[1], b))), color, {}, [x(-1), x(1)], [y(-1), y(1)]),
            colors = () => [100, 150, 200].map(column);
        // The pressure of a gas over its volume and temperature, a plane that crosses it, and one that is nearly parallel to that
        over((u, v) => (0.8 * (v + 2)) / (u + 2) - 1, [255, 0, 0]);
        over((u) => 0.2 * u, [0, 0, 255]);
        over((u) => 0.3 * u, [0, 255, 0]);
        const out = { figure: colors() };
        over(() => NaN, [0, 0, 0]);
        out.next = colors();
        return out;
    };
    const plain = await scene(t, run, 0.7),
        gas = await scene(t, run, 0.7, { box3D: [[0.01, 0.05], [200, 500], [1e5, 4e5]] });
    assert.ok(new Set(plain.figure.flat().map(String)).size > 4, 'several orders of the three colours');
    for (const [name, r] of Object.entries({ 'the empty graph': plain.next, 'other units': gas.figure, 'both': gas.next }))
        r.forEach((c, k) => {
            const other = c.filter((v, i) => !near(v, plain.figure[k][i])).length;
            assert.ok(other < 3, `${name}: ${other} of ${c.length} pixels of a column have another colour`);
        });
});

test('GL3D orders translucent surfaces without more passes than surfaces need', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(t, ({ board, graph, work, next }) => {
        const RED = [255, 0, 0],
            BLUE = [0, 0, 255],
            out = {};
        let height = 0.4;
        graph((x, y) => 0.3 * (x * x - y * y), RED);
        work();
        out.one = work();
        next(() => (graph((x) => 0.5 * x, RED), graph((x) => -0.5 * x, BLUE)));
        work();
        out.planes = work();
        const dataKey = () => height;
        next(() => (graph((x, y) => 0.8 * (x * x + y * y) - 0.4, RED), graph((x, y) => height - 0.8 * (x * x + y * y), BLUE, { dataKey })));
        work();
        out.curved = work();
        // New heights for one of them: the board draws once, `work` once more.
        out.step = work(() => {
            height = 0.3;
            board.update();
        });
        next(() => (graph((x) => 0.5 * x, RED, { fillOpacity: 1 }), graph((x) => -0.5 * x, BLUE, { fillOpacity: 1 })));
        work();
        out.opaque = work();
        return out;
    });
    const triangles = 2 * 24 * 24;
    // One sheet: one draw. Two planes: one of them in two parts. Two curved graphs over one grid: one draw, with one of
    // them in two copies.
    assert.deepEqual(r.one, { draws: 1, triangles, offscreen: 0, lists: 0 });
    assert.deepEqual(r.planes, { draws: 3, triangles: 3 * triangles, offscreen: 0, lists: 0 });
    assert.deepEqual(r.curved, { draws: 1, triangles: 3 * triangles, offscreen: 0, lists: 0 });
    assert.equal(r.step.lists, 0, 'new heights send no new list of triangles');
    assert.deepEqual(r.opaque, { draws: 2, triangles: 2 * triangles, offscreen: 0, lists: 0 });
});

test('GL3D orders a ball through a curved graph by depth layers, also while the view is dragged', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const run = ({ board, view, layer, gl, graph, pixel, work }) => {
        const ball = (k) => (u, v) => 0.6 * [Math.sin(v) * Math.cos(u), Math.sin(v) * Math.sin(u), Math.cos(v)][k],
            out = {},
            // Textures that are made and not yet deleted
            count = { made: 0 },
            make = gl.createTexture,
            free = gl.deleteTexture;
        gl.createTexture = function () {
            count.made++;
            return make.call(gl);
        };
        gl.deleteTexture = function (texture) {
            if (texture) count.made--;
            return free.call(gl, texture);
        };
        graph((x, y) => 0.3 * (x * x - y * y), [0, 0, 255]);
        work();
        out.before = count.made;
        const red = view.create('glsurface3d', [ball(0), ball(1), ball(2), [0, 2 * Math.PI], [0, Math.PI]], {
            resolution: 24,
            lighting: false,
            wire: { visible: false },
            colorMap: () => [255, 0, 0],
            fillOpacity: 0.5
        });
        out.rest = pixel(160, 160);
        // Asking for the state of a framebuffer waits for the drawing to end: once when it is made, not in a frame.
        const ask = gl.checkFramebufferStatus;
        out.asked = 0;
        gl.checkFramebufferStatus = function (...a) {
            out.asked++;
            return ask.apply(gl, a);
        };
        out.work = work();
        layer.setMotion(true);
        out.dragged = pixel(160, 160);
        out.dragging = work();
        layer.setMotion(false);
        out.after = pixel(160, 160);
        gl.checkFramebufferStatus = ask;
        out.layers = count.made - out.before;
        board.removeObject(red);
        work();
        out.left = count.made - out.before;
        return out;
    };
    // Through the middle a line of sight meets the far half of the ball, the graph and the near half.
    const exact = [159, 0, 64, 223];
    // From above the graph shows one side only, so its one layer divides the ball: the depth of the graph, both halves of
    // the ball behind it, the graph, and both halves before it. From low down the ball divides the graph: the depth of its
    // two halves, these halves, and the graph behind, between and before them.
    for (const [elevation, draws, offscreen] of [
        [Math.PI / 2, 6, 1],
        [0.4, 7, 2]
    ]) {
        const r = await scene(t, run, elevation);
        for (const name of ['rest', 'dragged', 'after']) assert.ok(near(r[name], exact), `${name}: red over blue over red: ${r[name]}`);
        for (const name of ['work', 'dragging']) assert.deepEqual([r[name].draws, r[name].offscreen], [draws, offscreen], name);
        assert.equal(r.asked, 0, 'questions about a framebuffer in a frame');
        assert.equal(r.layers, 1, 'one texture for the depth layers');
        assert.equal(r.left, 0, 'it is freed when no surface needs it');
    }
});

test('GL3D without WebGL draws translucent graphs with a fine mesh, also while the view is dragged', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const r = await scene(
        t,
        ({ board, layer, graph }) => {
            const s = graph((x, y) => 0.5 * x * y, [255, 0, 0], { resolution: 40 }),
                points = () => s.element2D.dataX.length;
            graph((x, y) => 0.3 - 0.5 * x * y, [0, 0, 255], { resolution: 40 });
            board.update();
            const out = { rest: points() };
            layer.setMotion(true);
            board.update();
            out.dragged = points();
            layer.setMotion(false);
            board.update();
            out.after = points();
            return out;
        },
        0.7,
        { mode: 'cpu' }
    );
    assert.ok(r.rest > 0 && r.dragged > 0, JSON.stringify(r));
    assert.equal(r.after, r.rest);
});

test('GL3D fades a translucent panel narrower than one antialiasing sample', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, gl, layer }) => {
        const red = [255, 0, 0],
            blue = [0, 0, 255],
            height = (x, y) => 0.3 * y + 0.1 * x * x;
        graph(height, red, { fillOpacity: 0.05 });
        // Twenty-five horizontal rectangles cut through the graph. Only the central one is blue.
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
            const x = 0.4 * i, y = 0.4 * j;
            graph(() => height(x, y), i || j ? red : blue, { resolution: 1 }, [x - 0.2, x + 0.2], [y - 0.2, y + 0.2]);
        }
        const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight,
            samples = gl.getParameter(gl.SAMPLES),
            data = new Uint8Array(4);
        // Project onto x and z, with y foreshortened until each rectangle is just 'width' pixels tall.
        // Move the centre of the blue rectangle across one row to find the largest contribution.
        const peak = (width) => {
            let max = 0;
            for (let k = 0; k < 8; k++) {
                const matrix = new Float32Array([
                    0.8, 0, 0, 0,
                    0, -2 * width / (0.4 * h), -0.2, 0,
                    0, 0.8, 0, 0,
                    0, 2 * k / (8 * h), 0, 1
                ]);
                layer.renderer.drawColor(layer, matrix, w, h);
                gl.readPixels(w / 2, h / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
                max = Math.max(max, data[2]);
            }
            return max;
        };
        return { samples, thin: peak(0.125), full: peak(2) };
    });
    if (result.samples !== 4) return t.skip('Requires four samples per pixel');
    // At half opacity the exact blue is at most 16 and 128 respectively. The graph can absorb 5%.
    assert.ok(result.thin >= 11 && result.thin <= 21, 'one eighth of a pixel: ' + result.thin);
    assert.ok(result.full >= 119 && result.full <= 130, 'full pixel: ' + result.full);
});

test('GL3D keeps a shared edge of broad translucent panels as blue as their interiors', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, gl, layer }) => {
        // The nearly invisible graph crosses all 25 rectangles and makes the renderer divide them by its depth.
        graph((x, y) => 0.04 * (Math.sin(5 * Math.PI * x) + Math.cos(5 * Math.PI * y)), [255, 0, 0], { fillOpacity: 0.005 });
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
            const x = 0.4 * i, y = 0.4 * j;
            graph(() => 0, [0, 0, 255], { resolution: 1 }, [x - 0.2, x + 0.2], [y - 0.2, y + 0.2]);
        }
        const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight,
            samples = gl.getParameter(gl.SAMPLES),
            data = new Uint8Array(12 * 4);
        let min = 255, max = 0;
        // From above, move the common edge at x = 0.2 through one pixel in small fractions.
        for (let k = 0; k <= 16; k++) {
            const matrix = new Float32Array([
                0.8, 0, 0, 0,
                0, 0.8, 0, 0,
                0, 0, -0.8, 0,
                -0.16 + 2 * k / (16 * w), 0, 0, 1
            ]);
            layer.renderer.drawColor(layer, matrix, w, h);
            gl.readPixels(w / 2 - 6, h / 2, 12, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
            for (let i = 2; i < data.length; i += 4) {
                min = Math.min(min, data[i]);
                max = Math.max(max, data[i]);
            }
        }
        return { samples, min, max };
    });
    if (result.samples !== 4) return t.skip('Requires four samples per pixel');
    // Each sample sees exactly one half-opaque blue panel. The graph can take away at most one level.
    assert.ok(result.min >= 125 && result.max <= 130, 'premultiplied blue across the edge: ' + JSON.stringify(result));
});

test('GL3D preserves a row covered by eight adjoining narrow panels', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const result = await scene(t, ({ graph, gl, layer }) => {
        // The height at every midpoint is zero. Each rectangle crosses the faint graph.
        graph((x) => 0.04 * Math.sin(5 * Math.PI * x), [255, 0, 0], { fillOpacity: 0.005 });
        for (let i = -2; i <= 2; i++) for (let j = 0; j < 8; j++) {
            const x = 0.4 * i;
            graph(() => 0, [0, 0, 255], { resolution: 1 }, [x - 0.2, x + 0.2], [-1 + j / 4, -1 + (j + 1) / 4]);
        }
        const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight,
            samples = gl.getParameter(gl.SAMPLES),
            columns = Math.floor(w / 2),
            data = new Uint8Array(columns * 4),
            // One row of eight bands. A sixteenth of a pixel offset puts the samples inside the bands.
            matrix = new Float32Array([
                0.8, 0, 0, 0,
                0, 1 / h, -0.2, 0,
                0, 0.8, 0, 0,
                0, 1.125 / h, 0, 1
            ]);
        layer.renderer.drawColor(layer, matrix, w, h);
        gl.readPixels(Math.floor(w / 4), h / 2, columns, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
        let min = 255, max = 0;
        for (let i = 2; i < data.length; i += 4) {
            min = Math.min(min, data[i]);
            max = Math.max(max, data[i]);
        }
        return { samples, min, max };
    });
    if (result.samples !== 4) return t.skip('Requires four samples per pixel');
    assert.ok(result.min >= 125 && result.max <= 130, 'premultiplied blue across the row: ' + JSON.stringify(result));
});

test('outer walls behind a graph keep their order at partially covered pixels', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const counts = await scene(t, ({ graph, view, work }) => {
        const hill = (x, y) => 1.8 - 0.3 * x * x - 0.2 * y * y,
            style = { resolution: 1, colorMap: '#2050d0', fillOpacity: 0.5, wire: { visible: false } };
        graph(hill, null, { resolution: 64, colorMap: '#d02020' }, [-2, 2]);
        for (let x = -2; x < 2; x++) for (let y = -2; y < 2; y++) {
            const X = [x, x + 1], Y = [y, y + 1], top = hill(x + 0.5, y + 0.5), Z = [-2, top];
            for (const a of X) view.create('glsurface3d', [() => a, u => u, (u, v) => v, Y, Z], style);
            for (const b of Y) view.create('glsurface3d', [u => u, () => b, (u, v) => v, X, Z], style);
            graph(() => top, null, style, X, Y);
        }
        return { draws: [0.9, 0.9 + Math.PI].map(a => {
            view.setView(a, 0.55);
            return work().draws;
        }) };
    }, 0.55, { box3D: [[-3, 3], [-3, 3], [-3, 3]] });
    // Four draws for the hill. The sixteen outside walls need only one
    // draw each, even where a sample sees the hill but the pixel centre misses it.
    for (const n of counts.draws) assert.ok(n > 80 && n <= 4 + 16 + 64 * 3, n + ' draws');
});
