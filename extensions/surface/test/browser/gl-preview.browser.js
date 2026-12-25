/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Exercise the actual native-navigation example in a browser with pointer input.
/* global view, board */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve } from './helpers.js';

test('native drags in the standalone example avoid synchronous reads and restore the selected scales', async (t) => {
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

test('the near side of the saddle follows a right drag even after a long vertical drag', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode === 'webgl2');
    const b = await p.locator('#board').boundingBox();
    const drag = async (dx, dy) => {
        const x = b.x + b.width * 0.42, y = b.y + b.height * 0.4;
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + dx, y + dy, { steps: 4 });
        await p.mouse.up();
    };
    for (const dy of [0, b.height * 0.28]) {
        if (dy) await drag(0, dy);
        const point = await p.evaluate(() => view.matrix3DRot[3].slice(1).map((v) => v / 2));
        const screenX = () => p.evaluate((xyz) => board.unitX * view.project3DTo2D(xyz)[1], point);
        const before = await screenX();
        await drag(28, 0);
        assert.ok(await screenX() > before, 'near point moves right after vertical drag of ' + dy);
    }
    assert.deepEqual(p.errors, []);
});

test('a click on a line of the example leaves no frame around it, the keyboard still shows one', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode === 'webgl2');
    const spot = await p.evaluate(() => {
        const line = [...document.querySelectorAll('#board path[tabindex]')]
            .find((path) => path.getTotalLength() > 60 && getComputedStyle(path).visibility !== 'hidden');
        const at = line.getPointAtLength(line.getTotalLength() * 0.35), m = line.getScreenCTM();
        return [at.x * m.a + m.e, at.y * m.d + m.f];
    });
    const frame = () => p.evaluate(() => {
        const el = document.activeElement;
        return [el.tagName, getComputedStyle(el).outlineStyle];
    });
    await p.mouse.click(...spot);
    assert.deepEqual(await frame(), ['path', 'none']);
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press('Tab');
    assert.equal((await frame())[1], 'solid');
    assert.deepEqual(p.errors, []);
});
