// Interaction performance should not require stale depth or skipped frames.
/* global current, figure */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    if (skipUnlessPlaywright({ skip() {} })) return;
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

for (const interaction of ['orbit', 'trackball', 'play']) {
    test(interaction + ': motion uses fresh depth without blocking readbacks, then restores full detail', async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const explorer = interaction === 'orbit';
        const p = await page(browser, server.url + '/extensions/surface/' + (explorer ? 'index' : 'scene') + '.html');
        t.after(() => p.context().close());
        if (!explorer) await p.selectOption('#preset', 'wave');
        await p.waitForFunction((exp) => (exp ? figure : current.handle).inspect().mode === 'webgl2', explorer);
        // A loaded renderer can take longer than the 150 ms idle timeout between
        // two real animation frames. Keep pointer moves one browser frame apart.
        // Playback and the separate interaction benchmark still run in real time.
        if (interaction !== 'play') {
            await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
            await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
            await p.exposeFunction('advanceDrag', (ms) => p.clock.runFor(ms));
        }
        const result = await p.evaluate(async (action) => {
            const h = action === 'orbit' ? figure : current.handle,
                layer = (h.view3d || h.view)._glLayer,
                surface = layer.drawables.find((d) => d.kind === 'surface'),
                gl = layer.gl,
                read = gl.readPixels.bind(gl),
                el = layer.board.containerObj,
                rect = el.getBoundingClientRect(),
                next = action === 'play' ? () => new Promise(requestAnimationFrame) : () => window.advanceDrag(16);
            let reads = 0;
            gl.readPixels = (...args) => {
                reads++;
                return read(...args);
            };
            const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
                pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, buttons: type === 'pointerup' ? 0 : 1,
                clientX: rect.left + x, clientY: rect.top + 45, screenX: x, screenY: 45
            }));
            el.setPointerCapture = () => {};
            const before = surface.mesh().indices.length;
            // Exercise the ready-queue path deterministically even on SwiftShader.
            gl.clientWaitSync = () => gl.CONDITION_SATISFIED;
            const play = action === 'play';
            if (play) h.play();
            else send('pointerdown', 40);
            const frames = [];
            for (let i = 1; i <= 5; i++) {
                if (!play) send('pointermove', 40 + 12 * i);
                await next();
                if (i > 2) {
                    const depth = layer.depth();
                    frames.push([depth.source, depth.key, surface.mesh().indices.length, depth.id.includes(surface.id)]);
                } else reads = 0;
            }
            const stalled = reads;
            if (play) h.pause();
            else send('pointerup', 100);
            await next();
            const after = surface.mesh().indices.length, source = layer.depth().source;
            const idle = [];
            if (action === 'trackball') {
                // A second gesture stays down. Check the exact transition, then
                // resume moving and require fresh preview depth again.
                send('pointerdown', 100);
                reads = 0;
                send('pointermove', 112);
                await window.advanceDrag(149);
                idle.push([layer.motion, layer.depth().source, reads]);
                await window.advanceDrag(1);
                idle.push([layer.motion, layer.depth().source, surface.mesh().indices.length]);
                reads = 0;
                send('pointermove', 124);
                await next();
                idle.push([layer.motion, layer.depth().source, reads]);
                send('pointerup', 124);
            }
            return { before, frames, stalled, after, source, idle };
        }, interaction);
        assert.equal(result.stalled, 0, 'no synchronous readPixels during motion');
        assert.equal(new Set(result.frames.map((f) => f[1])).size, 3, 'fresh camera or data for every frame');
        for (const [source, , indices, covered] of result.frames) {
            assert.equal(source, 'cpu');
            assert.ok(covered && indices > 0 && indices <= 6 * 32 * 32, 'bounded, nonempty preview');
        }
        assert.equal(result.source, 'gpu');
        assert.ok(result.before > 6 * 32 * 32);
        assert.equal(result.after, result.before);
        if (interaction === 'trackball') {
            assert.deepEqual(result.idle, [[true, 'cpu', 0], [false, 'gpu', result.before], [true, 'cpu', 0]]);
        }
        assert.deepEqual(p.errors, []);
    });
}

test('a busy GL queue never blocks release and the next pose resumes GPU picking', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    t.after(() => p.context().close());
    await p.waitForFunction(() => current.handle.inspect().mode === 'webgl2');
    const result = await p.evaluate(() => {
        const h = current.handle, s = h.object('S'), layer = s.layer, gl = layer.gl;
        const read = gl.readPixels.bind(gl), fence = gl.fenceSync.bind(gl), drop = gl.deleteSync.bind(gl);
        const live = new Set(), waits = [];
        let reads = 0, max = 0;
        gl.readPixels = (...args) => { reads++; return read(...args); };
        gl.fenceSync = (...args) => {
            const sync = fence(...args);
            live.add(sync);
            max = Math.max(max, live.size);
            return sync;
        };
        gl.deleteSync = (sync) => { live.delete(sync); drop(sync); };
        gl.clientWaitSync = (sync, flags, timeout) => {
            waits.push([flags, timeout]);
            return gl.TIMEOUT_EXPIRED;
        };
        const full = s.mesh(), az = h.camera().azimuth;
        layer.setMotion(true);
        for (let i = 1; i <= 8; i++) h.setCamera({ azimuth: az + i * 0.02 });
        layer.setMotion(false);
        h.board.update();
        const buf = layer.depth(), r = {
            reads, waits, max, leaks: live.size, full: s.drawable.mesh() === full,
            scale: buf.scale, source: buf.source, covered: buf.id.includes(s.drawable.id),
            reused: buf === layer.depth()
        };
        h.setCamera({ azimuth: az });
        r.next = layer.depth().source;
        return r;
    });
    assert.equal(result.reads, 0);
    assert.deepEqual(result.waits, [[0, 0]]);
    assert.ok(result.max > 0 && result.max <= 3);
    assert.equal(result.leaks, 0);
    assert.ok(result.full && result.covered && result.reused);
    assert.equal(result.scale, 1);
    assert.equal(result.source, 'cpu');
    assert.equal(result.next, 'gpu');
    assert.deepEqual(p.errors, []);
});

test('motion keeps callback colours aligned with the preview and invalidates depth when the mesh changes', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    t.after(() => p.context().close());
    await p.waitForFunction(() => current.handle.inspect().mode === 'webgl2');
    const frames = await p.evaluate(() => {
        const layer = current.handle.view._glLayer;
        const surface = layer.drawables.find((d) => d.kind === 'surface');
        layer.setMotion(true);
        const callback = (x, y, z, u, v) => [255 * v, 0, 0];
        return [{ colorMap: 'ramp' }, { colorMap: callback }, { colorMap: 'ramp' }, { resolution: 16 }].map((attrs) => {
            surface.element.setAttribute(attrs);
            const mesh = surface.mesh(), colors = surface.style().colors, full = surface.element.style().colors;
            return {
                count: layer.renderer.upload(surface).count, mesh: mesh.indices.length, key: layer.depth().key,
                full: surface.element.mesh().indices.length,
                aligned: colors && !!mesh.sourceIndices && colors.length === mesh.positions.length &&
                    colors.every((c, i) => c === full[3 * mesh.sourceIndices[Math.floor(i / 3)] + i % 3])
            };
        });
    });
    for (const f of frames) assert.equal(f.count, f.mesh);
    assert.ok(frames[1].mesh < frames[1].full);
    assert.equal(frames[1].aligned, true);
    for (const i of [0, 2]) {
        assert.equal(frames[i].aligned, null);
        assert.equal(frames[i].mesh, frames[1].mesh);
        assert.equal(frames[i].key, frames[1].key);
    }
    assert.equal(frames[3].mesh, 6 * 16 * 16);
    assert.notEqual(frames[3].key, frames[2].key);
    assert.deepEqual(p.errors, []);
});

test('hidden rear planes do not construct a shaded polyhedron per wall', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    t.after(() => p.context().close());
    const planes = await p.evaluate(() => ['x', 'y', 'z'].map((axis) => {
        const wall = current.handle.view.defaultAxes[axis + 'PlaneRear'];
        return [wall.evalVisProp('visible'), !!wall.polyhedron, wall.mesh3d?.evalVisProp('visible')];
    }));
    assert.deepEqual(planes, Array(3).fill([false, false, false]));
});

test('animated explorer reuses contours and updates the 3D board once per grid', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    t.after(() => p.context().close());
    await p.evaluate(() => {
        figure.destroy();
        window.anim = window.SurfaceExplorer.mount('#figure', {
            expression: 'a*x*y', point: [0.5, 0.5],
            params: [{ name: 'a', min: 1, max: 1.1, step: 0.01, animate: { mode: 'bounce', period: 4 } }]
        });
    });
    await p.waitForFunction(() => window.anim.inspect().mode === 'webgl2');
    const stats = await p.evaluate(async () => {
        const h = window.anim, l = h.view3d._glLayer;
        l.gl.clientWaitSync = () => l.gl.CONDITION_SATISFIED;
        const next = () => new Promise(requestAnimationFrame);
        h.play();
        for (let i = 0; i < 5; i++) await next();
        const path = document.querySelector('.sx-map [data-sx=contour]');
        const labels = [...document.querySelectorAll('.sx-map svg text')];
        const encode = HTMLCanvasElement.prototype.toDataURL;
        const heat = [];
        HTMLCanvasElement.prototype.toDataURL = function (...args) {
            const ctx = this.getContext('2d');
            if (ctx) heat.push(ctx.getContextAttributes().willReadFrequently);
            return encode.apply(this, args);
        };
        const before = h.inspect().point.xyz[2];
        let updates = 0;
        h.board3d.on('update', () => updates++);
        const times = [];
        for (let i = 0; i < 8; i++) {
            const t = performance.now();
            await next();
            times.push(Math.round(performance.now() - t));
        }
        const r = { heat, labels: labels.every((el) => el.isConnected), times, updates, source: l.depth().source, before, after: h.inspect().point.xyz[2], reused: !!path?.isConnected };
        HTMLCanvasElement.prototype.toDataURL = encode;
        h.pause();
        return r;
    });
    t.diagnostic(JSON.stringify(stats));
    assert.notEqual(stats.before, stats.after);
    assert.equal(stats.source, 'cpu');
    assert.equal(stats.updates, 8);
    assert.ok(stats.reused);
    assert.deepEqual(stats.heat, Array(8).fill(true));
    assert.ok(stats.labels, 'reuse the native map labels');
    await p.waitForFunction(() => window.anim.view3d._glLayer.depth().source === 'gpu');
    assert.deepEqual(p.errors, []);
});

test('pausing an animated explorer with a busy GL queue restores grid and overlays in one update', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    t.after(() => p.context().close());
    await p.evaluate(() => {
        figure.destroy();
        window.anim = window.SurfaceExplorer.mount('#figure', {
            expression: 'a*x*y', point: [0.5, 0.5], resolution: 80,
            params: [{ name: 'a', min: 1, max: 2, step: 0.01, animate: { mode: 'bounce', period: 4 } }]
        });
    });
    await p.waitForFunction(() => window.anim.inspect().mode === 'webgl2');
    const result = await p.evaluate(async () => {
        const h = window.anim, layer = h.view3d._glLayer, gl = layer.gl;
        const surface = layer.drawables.find((d) => d.kind === 'surface');
        let waits = 0, reads = 0, updates = 0;
        const read = gl.readPixels.bind(gl);
        gl.readPixels = (...args) => { reads++; return read(...args); };
        gl.clientWaitSync = () => { waits++; return gl.TIMEOUT_EXPIRED; };
        h.play();
        for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
        const preview = surface.mesh().nu;
        h.board3d.on('update', () => updates++);
        h.pause();
        const depth = layer.depth();
        const stats = {
            reads, waits, updates, preview, full: surface.mesh().nu, scale: depth.scale,
            source: depth.source, covered: depth.id.includes(surface.id),
            z: h.inspect().point.xyz[2], expected: 0.25 * h.params().get('a')
        };
        h.camera({ azimuth: 1 });
        stats.next = layer.depth().source;
        return stats;
    });
    t.diagnostic(JSON.stringify(result));
    assert.equal(result.waits, 1);
    assert.equal(result.reads, 0);
    assert.equal(result.updates, 1);
    assert.equal(result.preview, 32);
    assert.equal(result.full, 80);
    assert.equal(result.scale, 1);
    assert.equal(result.source, 'cpu');
    assert.ok(result.covered);
    assert.ok(Math.abs(result.z - result.expected) < 1e-8);
    assert.equal(result.next, 'gpu');
    assert.deepEqual(p.errors, []);
});

test('map drags isolate the static grid and contours only until release or cancellation', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    t.after(() => p.context().close());
    const results = await p.evaluate(async () => {
        const el = document.querySelector('.sx-map'), rect = el.getBoundingClientRect();
        const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
            clientX: rect.left + x * rect.width, clientY: rect.top + 0.46 * rect.height
        }));
        const layers = figure.mapBoard.renderer.layer;
        const isolated = () => layers.flatMap((g, i) => getComputedStyle(g).willChange === 'transform' ? [i] : []);
        const paths = () => Array.from(el.querySelectorAll('[data-sx=contour]'), (node) => node.getAttribute('d'));
        const original = paths(), results = [];
        for (const end of ['pointerup', 'pointercancel']) {
            send('pointerdown', 0.35);
            const down = isolated();
            send('pointermove', 0.4);
            await new Promise(requestAnimationFrame);
            const moving = isolated(), before = figure.answer().point;
            send('pointermove', 0.56);
            await new Promise(requestAnimationFrame);
            const after = figure.answer().point;
            const same = original.length > 0 && JSON.stringify(original) === JSON.stringify(paths());
            send(end, 0.56);
            results.push({ down, moving, before, after, same, idle: isolated() });
        }
        return results;
    });
    for (const frame of results) {
        assert.deepEqual(frame.down, []);
        assert.deepEqual(frame.moving, [3, 4]);
        assert.notDeepEqual(frame.before, frame.after);
        assert.ok(frame.same);
        assert.deepEqual(frame.idle, []);
    }
    assert.deepEqual(p.errors, []);
});

test('a stationary camera reuses its depth through a map drag and invalidates on orbit', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    t.after(() => p.context().close());
    await p.waitForFunction(() => figure.inspect().mode === 'webgl2');
    const result = await p.evaluate(async () => {
        const layer = figure.view3d._glLayer, before = layer.depth(),
            el = document.querySelector('.sx-map'), rect = el.getBoundingClientRect(),
            read = layer.gl.readPixels.bind(layer.gl);
        let reads = 0;
        layer.gl.readPixels = (...args) => {
            reads++;
            return read(...args);
        };
        const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerId: 1, isPrimary: true,
            clientX: rect.left + x * rect.width, clientY: rect.top + 0.45 * rect.height
        }));
        send('pointerdown', 0.4);
        send('pointermove', 0.55);
        await new Promise(requestAnimationFrame);
        const moving = layer.depth().key;
        send('pointerup', 0.6);
        const after = layer.depth();
        const mapReads = reads;
        figure.camera({ azimuth: 1 });
        return { mapReads, moving, before: before.key, restored: after === before, fresh: layer.depth() !== before };
    });
    assert.equal(result.mapReads, 0);
    assert.equal(result.restored, true);
    assert.notEqual(result.moving, result.before);
    assert.equal(result.fresh, true);
    assert.deepEqual(p.errors, []);
});

test('startup draws the colour pass after the first depth readback', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html', {
        init: () => {
            window.passes = [];
            const gl = WebGL2RenderingContext.prototype;
            for (const name of ['readPixels', 'drawElements']) {
                const original = gl[name];
                gl[name] = function (...args) {
                    if (name === 'readPixels' || !this.getParameter(this.FRAMEBUFFER_BINDING)) window.passes.push(name);
                    return original.apply(this, args);
                };
            }
        }
    });
    t.after(() => p.context().close());
    await p.waitForFunction(() => figure.inspect().mode === 'webgl2' && window.passes.includes('drawElements'));
    assert.equal(await p.evaluate(() => window.passes[0]), 'readPixels');
    assert.deepEqual(p.errors, []);
});

test('CPU motion bounds analytic wireframe samples and restores the full path', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html', {
        init: () => {
            const get = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                return /webgl/i.test(type) ? null : get.call(this, type, ...args);
            };
        }
    });
    t.after(() => p.context().close());
    await p.waitForFunction(() => current.handle.inspect().mode === 'cpu');
    const { before, after, samples, reduced, rotated, repeated } = await p.evaluate(() => {
        const h = current.handle, s = h.object('S'), l = s.layer, evaluate = s.F.bind(s);
        const path = () => s.element2D.dataX.slice();
        h.setResolution(128);
        const before = path();
        let samples = 0;
        s.F = (...args) => {
            samples++;
            return evaluate(...args);
        };
        l.setMotion(true);
        h.board.update();
        const reduced = path();
        const camera = h.camera(), first = samples;
        h.setCamera({ azimuth: camera.azimuth + 0.2 });
        const rotated = path(), repeated = samples - first;
        s.F = evaluate;
        h.setCamera(camera);
        l.setMotion(false);
        h.board.update();
        return { before, after: path(), samples: first, reduced, rotated, repeated };
    });
    assert.ok(samples <= 26 * 33, 'at most 32 steps along each preview wire, got ' + samples);
    assert.ok(reduced.length > 0 && reduced.length < before.length);
    assert.notDeepEqual(rotated, reduced);
    assert.equal(repeated, 0, 'an orbit only reprojects the current wire samples');
    assert.deepEqual(after, before);
    assert.deepEqual(p.errors, []);
});

for (const example of ['index', 'scene']) {
    test(example + ': zoom, camera changes and resize each paint only the final view', async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const p = await page(browser, server.url + '/extensions/surface/' + example + '.html');
        t.after(() => p.context().close());
        await p.waitForFunction((exp) => (exp ? figure : current.handle).inspect().mode === 'webgl2', example === 'index');
        const result = await p.evaluate(async (explorer) => {
            const h = explorer ? figure : current.handle,
                view = h.view3d || h.view, layer = view.glLayer(), board = view.board, el = board.containerObj,
                frame = () => new Promise(requestAnimationFrame);
            await frame();
            await frame();
            let updates = 0, resizes = 0, draws = 0, boxes = 0;
            board.on('update', () => updates++);
            board.on('boundingbox', () => boxes++);
            const resize = board.renderer.resize, draw = layer.renderer.drawColor;
            board.renderer.resize = function (...args) {
                resizes++;
                return resize.apply(this, args);
            };
            layer.renderer.drawColor = function (...args) {
                draws++;
                return draw.apply(this, args);
            };
            const snapshot = () => {
                const counts = [updates, resizes, draws, boxes];
                updates = resizes = draws = boxes = 0;
                return counts;
            };
            const unit = board.unitX, start = h.camera();
            el.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
            const zoom = snapshot(), scale = board.unitX / unit, after = h.camera();
            const next = { zoom: 1.3, azimuth: 1.8, projection: 'central' };
            if (explorer) h.camera(next);
            else h.setCamera(next);
            const combined = snapshot(), camera = h.camera(), w = el.clientWidth;
            el.style.setProperty('width', (w - 40) + 'px', 'important');
            await frame();
            await frame();
            return {
                start, zoom, scale, after, combined, camera, resize: snapshot(), diff: w - board.canvasWidth,
                svg: Number(board.renderer.svgRoot.getAttribute('width')) === board.canvasWidth
            };
        }, example === 'index');
        assert.ok(Math.abs(result.scale - 1.1) < 1e-8);
        assert.ok(Math.abs(result.start.azimuth - result.after.azimuth) < 1e-8);
        assert.ok(Math.abs(result.camera.azimuth - 1.8) < 1e-8);
        assert.equal(result.camera.projection, 'central');
        assert.equal(result.camera.zoom, 1.3);
        assert.equal(result.diff, 40);
        assert.equal(result.svg, true);
        assert.deepEqual([result.zoom, result.combined, result.resize], [[1, 0, 1, 1], [1, 0, 1, 1], [1, 1, 1, 1]]);
        assert.deepEqual(p.errors, []);
    });
}

test('release before the next orbit frame draws the final pose at full quality once', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    t.after(() => p.context().close());
    await p.waitForFunction(() => figure.inspect().mode === 'webgl2');
    const results = await p.evaluate(async () => {
        const layer = figure.view3d.glLayer(), el = layer.board.containerObj, rect = el.getBoundingClientRect(),
            draw = layer.renderer.drawColor, frames = [], results = [], tick = () => new Promise(requestAnimationFrame);
        el.setPointerCapture = () => {};
        const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
            isPrimary: true, pointerId: 1, pointerType: 'mouse', bubbles: true,
            clientX: rect.left + x, clientY: rect.top + 40, buttons: type === 'pointerup' ? 0 : 1
        }));
        await tick();
        await tick();
        layer.renderer.drawColor = function (...args) {
            frames.push([layer.renderScale, layer.pickScale]);
            return draw.apply(this, args);
        };
        for (const wait of [false, true]) {
            const start = figure.camera().azimuth;
            send('pointerdown', 40);
            send('pointermove', 52);
            send('pointermove', 70);
            if (wait) await tick();
            frames.length = 0;
            send('pointerup', 70);
            await tick();
            await tick();
            results.push({ frames: frames.slice(), delta: figure.camera().azimuth - start });
        }
        return results;
    });
    for (const result of results) {
        assert.ok(Math.abs(result.delta + 0.36) < 1e-8);
        assert.deepEqual(result.frames, [[1, 1]]);
    }
    assert.deepEqual(p.errors, []);
});
