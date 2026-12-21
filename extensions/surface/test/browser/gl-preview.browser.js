// Exercise the actual native-navigation example in a browser with pointer input.
/* global view, board */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve, skipUnlessPlaywright } from './helpers.js';

test('native drags in the standalone example avoid synchronous reads and restore the selected scales', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode === 'webgl2');
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await p.evaluate(() => {
        const layer = view.glLayer();
        layer.renderScale = 0.8;
        layer.pickScale = 0.75;
        board.update();
        const gl = layer.gl, read = gl.readPixels.bind(gl);
        window.reads = 0;
        gl.readPixels = (...args) => { window.reads++; return read(...args); };
        window.state = () => [layer.motion, layer.renderScale, layer.pickScale];
    });
    const state = () => p.evaluate(() => window.state());
    const box = await p.locator('#board').boundingBox();
    const x = box.x + 0.45 * box.width, y = box.y + 0.25 * box.height;
    const idle = [false, 0.8, 0.75], moving = [true, 0.5, 0.25];
    await p.mouse.click(x, y);
    assert.deepEqual(await state(), idle);
    const before = await p.evaluate(() => { window.reads = 0; return view.angles.az; });
    await p.mouse.down();
    await p.mouse.move(x + 30, y + 10, { steps: 5 });
    assert.notEqual(await p.evaluate(() => view.angles.az), before);
    assert.equal(await p.evaluate(() => window.reads), 0);
    await p.clock.runFor(149);
    assert.deepEqual(await state(), moving);
    await p.clock.runFor(1);
    assert.deepEqual(await state(), idle);
    await p.mouse.move(x + 40, y + 12);
    assert.deepEqual(await state(), moving);
    await p.mouse.move(box.x - 10, y);
    await p.mouse.up();
    assert.deepEqual(await state(), idle);
    const result = await p.evaluate(() => {
        const el = board.containerObj;
        const send = (type, id) => el.dispatchEvent(new PointerEvent(type, {
            pointerId: id, pointerType: 'mouse', isPrimary: true, bubbles: true,
            buttons: type === 'pointercancel' ? 0 : 1, clientX: 450, clientY: 250, screenX: 450, screenY: 250
        }));
        el.setPointerCapture = () => {};
        send('pointerdown', 41);
        send('pointermove', 41);
        send('pointercancel', 42);
        const during = window.state();
        send('pointercancel', 41);
        return during;
    });
    assert.deepEqual(result, moving);
    assert.deepEqual(await state(), idle);
    assert.deepEqual(p.errors, []);
});
