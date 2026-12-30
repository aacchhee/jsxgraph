/* global JXG, view, board, make, live, frame, s, see, views, b0, b1 */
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

// Load the renderer from source. Each case owns its document, GL budget and contexts.
async function open(t, tall = false) {
    browser ??= await launch();
    const p = await page(browser);
    t.after(async () => {
        await p.context().close();
        assert.deepEqual(p.errors, []);
    });
    await p.route('**/regression.html', (route) =>
        route.fulfill({
            contentType: 'text/html',
            body:
                '<!doctype html><link rel="stylesheet" href="/distrib/jsxgraph.css">' +
                '<body style="margin:0"><script src="/distrib/jsxgraphcore.js"></script>'
        })
    );
    await p.goto(server.url + '/regression.html');
    await p.evaluate(async (tall) => {
        const { install } = await import('/extensions/surface/gl3d/index.js');
        install(JXG);
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const until = async (ready) => {
            const start = performance.now();
            while (!ready()) {
                if (performance.now() - start > 30000) throw Error('Timed out waiting for WebGL');
                await wait(20);
            }
        };
        const box = (id, style) => {
            const div = document.createElement('div');
            div.id = id;
            div.style.cssText = style;
            document.body.append(div);
        };
        const create = (id) =>
            JXG.JSXGraph.initBoard(id, {
                boundingbox: [-1, 1, 1, -1],
                axis: false,
                showNavigation: false,
                showCopyright: false
            });
        // Core defers some SVG style writes to a timer after a frame.
        window.frame = async () => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            await wait(30);
        };
        if (!tall) {
            box('box', 'width:500px;height:400px');
            window.make = (options = {}) => {
                window.board = create('box');
                window.view = JXG.GL3D.createSurfaceView(board, {
                    box3D: [
                        [-2, 2],
                        [-2, 2],
                        [-2, 2]
                    ],
                    ...options
                });
                return view;
            };
            window.live = () => until(() => view.glLayer().mode !== 'pending');
            return;
        }
        window.views = [0, 1, 2, 3].map((i) => {
            box('b' + i, 'width:400px;height:300px;margin-bottom:3000px');
            const v = JXG.GL3D.createSurfaceView(create('b' + i));
            v.create('glsurface3d', [(x, y) => x * y, [-1, 1], [-1, 1]]);
            return v;
        });
        window.see = async (i, ready) => {
            document.getElementById('b' + i).scrollIntoView();
            await until(() => ready(views[i].glLayer()));
            await wait(200);
        };
    }, tall);
    return p;
}

test('a free point on a surface is shown and one 0.001 behind it is hidden and the attribute agrees with view.isOccluded', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make();
        view.create('glsurface3d', [(x, y) => 0.1, [-2, 2], [-2, 2]], {});
        // Straight from above, so neighbouring pixels have the same depth and only the bias decides.
        await live();
        view.setView(0, Math.PI / 2);
        board.update();
        await frame();
        const out = { on: 0, behind: 0, disagree: 0, n: 0 };
        for (let i = 0; i < 9; i++)
            for (let j = 0; j < 9; j++) {
                const x = -1.7 + 0.41 * i,
                    y = -1.7 + 0.41 * j;
                for (const [key, dz] of [
                    ['on', 0],
                    ['behind', -0.001]
                ]) {
                    const q = JXG.GL3D.occlude(view.create('point3d', [x, y, 0.1 + dz], { withLabel: false, size: 2 }));
                    if (q.occluded) out[key]++;
                    if (q.occluded !== view.isOccluded([x, y, 0.1 + dz])) out.disagree++;
                    if (key === 'on') out.n++;
                    board.removeObject(q);
                }
            }
        return out;
    });
    assert.deepEqual(r, { on: 0, behind: 81, disagree: 0, n: 81 });
});

test('a point that is moved while the camera rests changes its hidden state at once', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make();
        view.create('glsurface3d', [(x, y) => 0, [-1, 1], [-1, 1]], {});
        const q = JXG.GL3D.occlude(view.create('point3d', [0, 0, 1], { withLabel: false }));
        await live();
        view.setView(0.7, 1.2);
        board.update();
        await frame();
        const out = [q.occluded];
        board.suspendUpdate();
        q.setPosition([0, 0, -1]);
        out.push(q.occluded);
        q.setPosition([0, 0, 1]);
        out.push(q.occluded);
        board.unsuspendUpdate();
        return out;
    });
    assert.deepEqual(r, [false, true, false]);
});

test('a hidden point stays faded while it is highlighted', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make();
        view.create('glsurface3d', [(x, y) => 0, [-1, 1], [-1, 1]], {});
        const q = JXG.GL3D.occlude(view.create('point3d', [0, 0, -1], {
            withLabel: false,
            size: 6,
            fillOpacity: 1,
            highlightFillOpacity: 1,
            strokeOpacity: 1,
            highlightStrokeOpacity: 1 }));
        await live();
        view.setView(0.7, 1.2);
        board.update();
        await frame();
        // The SVG attributes give the target values during a CSS transition.
        const look = () => ['fill-opacity', 'stroke-opacity'].map((k) => Number(q.element2D.rendNode.getAttribute(k)));
        const out = { hidden: q.occluded, before: look() };
        q.element2D.highlight(true);
        await new Promise((f) => setTimeout(f, 400));
        out.over = look();
        return out;
    });
    assert.equal(r.hidden, true);
    assert.deepEqual(r.before, [0.38, 0.38]);
    assert.deepEqual(r.over, [0.38, 0.38]);
});

// One screen pixel in CSS px, as the reader sees it.
async function pixel(p, x, y) {
    const png = (await p.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
    return p.evaluate(async (d) => {
        const i = new Image();
        i.src = 'data:image/png;base64,' + d;
        await i.decode();
        const c = document.createElement('canvas'),
            g = c.getContext('2d');
        g.drawImage(i, 0, 0);
        return [...g.getImageData(0, 0, 1, 1).data];
    }, png);
}
test('a new fillOpacity is drawn', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(async () => {
        const view = make();
        window.s = view.create('glsurface3d', [(x, y) => 0, [-2, 2], [-2, 2]], {
            colorMap: '#ff0000',
            lighting: false,
            wire: { visible: false }
        });
        await live();
        view.setView(0, 1.4);
        board.update();
        await frame();
    });
    const a = await pixel(p, 250, 210);
    await p.evaluate(async () => {
        s.setAttribute({ fillOpacity: 0.4 });
        await frame();
    });
    const b = await pixel(p, 250, 210);
    assert.deepEqual(a.slice(0, 3), [255, 0, 0]);
    assert.ok(Math.abs(b[1] - 153) <= 3, 'expected green 153 for red over white, got ' + b[1]);
});

test('contour colours follow a new colorRange of the surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make();
        const s = view.create('glsurface3d', [(x, y) => x, [-1, 1], [-1, 1]], {}),
            c = view.create('contour3d', [s], { levels: [0], position: 'floor' });
        await live();
        board.update();
        await frame();
        const color = () => c.curves.floor[0].element2D.evalVisProp('strokecolor'),
            out = [color()];
        s.setAttribute({ colorRange: [0, 4] });
        await frame();
        out.push(color());
        return out;
    });
    assert.equal(r[0], '#27b5b2', 'level 0 of [-1, 1] is the middle of the ramp');
    assert.equal(r[1], '#423e99', 'level 0 of [0, 4] is the start of the ramp');
});

test('the SVG wireframe follows a new zClip of a surface that hides nothing', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        JXG.GL3D.GLBudget.max = 0;
        const view = make();
        view.create('glsurface3d', [(x, y) => -1, [-2, 2], [-2, 2]], {});
        const s = view.create('glsurface3d', [(x, y) => x, [-1, 1], [-1, 1]], { occluder: false });
        await live();
        view.setView(0.7, 0.3);
        board.update();
        await frame();
        const size = () => s.element2D.dataX.filter(Number.isFinite).length,
            out = [view.glLayer().mode, size()];
        s.setAttribute({ zClip: [0, 0.2] });
        await frame();
        out.push(size());
        return out;
    });
    assert.equal(r[0], 'cpu');
    assert.ok(r[1] > 0 && r[2] < 0.5 * r[1], r.join(' '));
});

test('a refined pick stays on the visible sheet and within 0.75 px of the pointer, or keeps the buffer value', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make({
            box3D: [
                [-3, 3],
                [-3, 3],
                [-2, 2]
            ]
        });
        // A sheet with narrow folds: many pixels lie next to a fold edge.
        const s = view.create('glsurface3d', [(x, y) => 0.8 * Math.sin(3 * x) * Math.cos(2 * y), [-3, 3], [-3, 3]], {
            resolution: 160
        });
        await live();
        view.setView(0.5, 0.18);
        board.update();
        await frame();
        const out = { n: 0, hidden: 0, far: 0, moved: 0, worst: 0 };
        const m = (q) => {
            const c = view.project3DTo2D(q);
            const u = new JXG.Coords(JXG.COORDS_BY_USER, [c[1], c[2]], board);
            return [u.scrCoords[1], u.scrCoords[2]];
        };
        for (let x = 60; x < 440; x += 3)
            for (let y = 60; y < 340; y += 2) {
                const raw = view.pick([x + 0.5, y + 0.5], { refine: false }),
                    hit = view.pick([x + 0.5, y + 0.5]);
                if (!hit || !raw) continue;
                out.n++;
                if (hit.uv[0] === raw.uv[0] && hit.uv[1] === raw.uv[1]) continue;
                out.moved++;
                if (view.isOccluded(hit.xyz, { on: s, uv: hit.uv })) out.hidden++;
                const q = m(hit.xyz),
                    d = Math.hypot(q[0] - x - 0.5, q[1] - y - 0.5);
                if (d > 0.75) out.far++;
                out.worst = Math.max(out.worst, d);
            }
        return out;
    });
    assert.ok(r.moved > 2000, 'refined picks: ' + r.moved);
    assert.equal(r.hidden, 0);
    assert.equal(r.far, 0, 'worst ' + r.worst);
});

// Two flat sheets seen from above, each half transparent, on white.
const over = (top, below) => [0, 1, 2].map((k) => 0.5 * top[k] + 0.25 * below[k] + 0.25 * 255);
const near = (a, b, tol, msg) =>
    assert.ok(
        a.slice(0, 3).every((x, k) => Math.abs(x - b[k]) <= tol),
        msg + ': ' + a.slice(0, 3) + ' instead of ' + b.map(Math.round)
    );

test('translucent surfaces: the near one is blended over the far one, in both creation orders', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    for (const order of [
        ['#ff0000', -1, '#0000ff', 1],
        ['#0000ff', 1, '#ff0000', -1]
    ]) {
        await p.evaluate(async ([c1, z1, c2, z2]) => {
            if (window.board) JXG.JSXGraph.freeBoard(board);
            const view = make(),
                style = (c) => ({ colorMap: c, fillOpacity: 0.5, lighting: false, wire: { visible: false } });
            view.create('glsurface3d', [() => z1, [-1.5, 1.5], [-1.5, 1.5]], style(c1));
            view.create('glsurface3d', [() => z2, [-1.5, 1.5], [-1.5, 1.5]], style(c2));
            await live();
            view.setView(0, 1.4);
            board.update();
            await frame();
        }, order);
        near(await pixel(p, 250, 200), over([0, 0, 255], [255, 0, 0]), 4, 'blue is above red');
    }
});

test('a translucent closed surface: its near side is blended over its far side', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(async () => {
        const view = make();
        // A cylinder with outward normal F_u x F_v: red outside, blue inside.
        view.create(
            'glsurface3d',
            [(u, v) => Math.cos(u), (u, v) => Math.sin(u), (u, v) => v, [0, 2 * Math.PI], [-1.5, 1.5]],
            { colorMap: '#ff0000', backColor: '#0000ff', fillOpacity: 0.5, lighting: false, wire: { visible: false } }
        );
        await live();
        view.setView(0.3, 0.05);
        board.update();
        await frame();
    });
    const c = await pixel(p, 250, 200);
    assert.ok(c[0] > c[2] + 30, 'the red near side must dominate: ' + c);
});

test('the depth range covers a surface again after its zClip was removed', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make(),
            s = view.create('glsurface3d', [(x, y) => 4 * x, [-2, 2], [-2, 2]], { zClip: [-1, 1] });
        await live();
        board.update();
        const b = () =>
                view
                    .glLayer()
                    .dataBounds()[2]
                    .map((v) => Math.round(1000 * v) / 1000),
            out = [b()];
        s.setAttribute({ zClip: false });
        out.push(b());
        return out;
    });
    assert.deepEqual(r, [
        [-1, 1],
        [-8, 8]
    ]);
});

test('removing coloured surfaces gives their GPU buffers back', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        let n = 0;
        for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
            const make = C.prototype.createBuffer,
                free = C.prototype.deleteBuffer;
            C.prototype.createBuffer = function () {
                n++;
                return make.call(this);
            };
            C.prototype.deleteBuffer = function (b) {
                if (b) n--;
                return free.call(this, b);
            };
        }
        const view = make();
        view.create('glsurface3d', [() => -1, [-1, 1], [-1, 1]], {}); // stays, so that the layer keeps its renderer
        const one = async () => {
            const s = view.create('glsurface3d', [(x, y) => (x * y) / 4, [-1, 1], [-1, 1]], {
                colorMap: (x) => [100 + 50 * x, 0, 0]
            });
            await live();
            board.update();
            await frame();
            view.pick([250, 200]);
            board.removeObject(s);
            board.update();
            await frame();
            return n;
        };
        return [await one(), await one(), await one()];
    });
    assert.equal(r[1], r[0], 'buffers alive after each round: ' + r);
    assert.equal(r[2], r[0], 'buffers alive after each round: ' + r);
});

test('createBoxAxes().remove() takes its update listener with it', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make();
        JXG.GL3D.createBoxAxes(view).remove();
        const n = () => board.eventHandlers.update?.length ?? 0,
            first = n();
        for (let i = 0; i < 3; i++) JXG.GL3D.createBoxAxes(view).remove();
        return [first, n()];
    });
    assert.equal(r[1], r[0]);
});

test('a full budget takes the context of the view that was seen longest ago', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, true);
    const r = await p.evaluate(async () => {
        JXG.GL3D.GLBudget.max = 3;
        for (const i of [0, 1, 2, 3]) await see(i, (l) => l.live);
        return views.map((v) => v.glLayer().mode);
    });
    assert.deepEqual(r, ['released', 'webgl2', 'webgl2', 'webgl2']);
});

test('a lost context keeps its slot in the budget', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, true);
    const r = await p.evaluate(async () => {
        JXG.GL3D.GLBudget.max = 1;
        JXG.GL3D.GLBudget.offscreenMs = 1e9;
        const both = document.createElement('div'); // the first two boards side by side, both in view
        document.body.prepend(both);
        both.append(b0, b1);
        b0.style.marginBottom = b1.style.marginBottom = '0';
        await see(0, (l) => l.live);
        const l = views[0].glLayer(),
            ext = l.gl.getExtension('WEBGL_lose_context');
        ext.loseContext();
        await see(0, (x) => x.mode === 'lost');
        await new Promise((f) => setTimeout(f, 300));
        JXG.GL3D.GLBudget.max = 1; // wakes waiting views
        await new Promise((f) => setTimeout(f, 300));
        return [l.mode, views[1].glLayer().mode];
    });
    // A second after the loss the first view asks for a fresh context, so it can be drawn again by now.
    assert.ok(['lost', 'webgl2'].includes(r[0]), r[0]);
    assert.equal(r[1], 'cpu');
});

test('a surface is lit alike on both sides', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(async () => {
        const view = make();
        // The wall x = 0. The light comes from (-0.5, -0.32, 1), so one of its sides faces away from it.
        view.create('glsurface3d', [() => 0, (u, v) => u, (u, v) => v, [-1.5, 1.5], [-1.5, 1.5]], {
            colorMap: '#808080',
            wire: { visible: false }
        });
        await live();
    });
    for (const az of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI].map((a) => a + 0.4)) {
        await p.evaluate(async (a) => {
            view.setView(a, 0.2);
            board.update();
            await frame();
        }, az);
        near(await pixel(p, 250, 200), [117, 117, 117], 3, 'azimuth ' + az.toFixed(2));
    }
});

test('a surface is drawn on a board whose updates are suspended while the context arrives', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(async () => {
        const view = make();
        board.suspendUpdate();
        view.create('glsurface3d', [() => 0, [-1.5, 1.5], [-1.5, 1.5]], {
            colorMap: '#ff0000',
            lighting: false,
            wire: { visible: false }
        });
        await live();
        await frame();
        await frame();
    });
    near(await pixel(p, 250, 200), [255, 0, 0], 2, 'the first frame');
});

test('a pick beside a cut edge stays on the part that zClip keeps', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const [n, worst] = await p.evaluate(async () => {
        const view = make(),
            clip = [-0.5, 0.75];
        view.create('glsurface3d', [(x, y) => (x * x - y * y) / 2, [-2, 2], [-2, 2]], { zClip: clip });
        await live();
        view.setView(0.9, 0.7);
        board.update();
        let n = 0,
            worst = 0;
        for (let x = 0.5; x < 500; x += 2)
            for (let y = 0.5; y < 400; y += 2) {
                const hit = view.pick([x, y]);
                if (!hit) continue;
                n++;
                worst = Math.max(worst, clip[0] - hit.xyz[2], hit.xyz[2] - clip[1]);
            }
        return [n, worst];
    });
    assert.ok(n > 1000, 'picks: ' + n);
    assert.ok(worst < 2e-3, 'outside by ' + worst);
});

test('picks and hidden points survive a browser that answers readPixels with noise', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const read = WebGL2RenderingContext.prototype.readPixels;
        WebGL2RenderingContext.prototype.readPixels = function (...args) {
            read.apply(this, args);
            for (let i = 0; i < args[6].length; i++) args[6][i] = (i * 1103515245 + 12345) >>> 16;
        };
        const view = make(),
            s = view.create('glsurface3d', [(x, y) => (x * x - y * y) / 4, [-2, 2], [-2, 2]]);
        await live();
        const seen = (z) => view.isOccluded([0, 0, z]);
        return [view.pick([250, 200])?.element === s, seen(0.5), seen(-0.5), view.glLayer().mode];
    });
    assert.deepEqual(r, [true, false, true, 'webgl2']);
});

test('an export right after a context loss contains the wireframe', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const view = make(),
            s = view.create('glsurface3d', [(x, y) => (x * x - y * y) / 4, [-2, 2], [-2, 2]]),
            layer = view.glLayer(),
            events = [];
        await live();
        for (const name of ['glmode', 'glcontextlost']) board.on(name, (mode) => events.push(name === 'glmode' ? mode : name));
        const extension = layer.gl.getExtension('WEBGL_lose_context');
        extension.loseContext();
        const svg = atob(board.renderer.dumpToDataURI(false).split(',')[1]);
        const drawn = svg.includes(s.element2D.rendNode.getAttribute('d')) && s.element2D.dataX.length > 1000;
        while (!events.includes('glcontextlost')) await frame();
        extension.restoreContext();
        while (!layer.live) await frame();
        return { drawn, events, wireframe: s.element2D.dataX.length };
    });
    assert.deepEqual(r, { drawn: true, events: ['lost', 'glcontextlost', 'webgl2'], wireframe: 0 });
});
