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
        const result = await p.evaluate(async (action) => {
            const h = action === 'orbit' ? figure : current.handle,
                layer = (h.view3d || h.view)._glLayer,
                surface = layer.drawables.find((d) => d.kind === 'surface'),
                gl = layer.gl,
                read = gl.readPixels.bind(gl),
                el = layer.board.containerObj,
                rect = el.getBoundingClientRect(),
                next = () => new Promise(requestAnimationFrame);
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
            return { before, frames, stalled, after: surface.mesh().indices.length, source: layer.depth().source };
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
        assert.deepEqual(p.errors, []);
    });
}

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
