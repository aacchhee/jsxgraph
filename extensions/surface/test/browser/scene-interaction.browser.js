/* global scene, scene2, JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skipUnlessPlaywright } from './helpers.js';
import { open, mount, settle, noErrors } from './scene-helpers.js';

async function viewCentre(p, sel = '#scene') {
    const b = await p.locator(sel + ' .sx-view').boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
}
async function drag(p, [x, y], [dx, dy], steps = 8) {
    await p.mouse.move(x, y);
    await p.mouse.down();
    for (let k = 1; k <= steps; k++) await p.mouse.move(x + (dx * k) / steps, y + (dy * k) / steps);
    await p.mouse.up();
}

const BOWL = {
    objects: [
        { id: 'bowl', type: 'graph', z: '(x^2+y^2)/2', x: [-1.5, 1.5], y: [-1.5, 1.5] },
        { id: 'G', type: 'point', at: { on: 'bowl', uv: [0.5, -0.5] }, name: 'G' }
    ]
};

test('a scene glider is a tab stop; the arrow keys move it and change the answer', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, BOWL);
    const before = await p.evaluate(() => scene.answer().points.G);
    await p.focus('#scene .sx-view');
    await p.keyboard.press('Tab');
    const focused = await p.evaluate(() => {
        const a = document.activeElement;
        return {
            glider: a.classList.contains('sx-glider'),
            role: a.getAttribute('role'),
            label: a.getAttribute('aria-label'),
            view: document.querySelector('#scene .sx-view').getAttribute('role')
        };
    });
    assert.equal(focused.glider, true, 'Tab reaches the glider');
    assert.equal(focused.role, 'application');
    assert.equal(focused.view, 'group', 'a view with tab stops is not role=img');
    assert.match(focused.label, /^Point G at \(0\.5, -0\.5, 0\.25\)\. Arrow keys move it on the surface\.$/);
    const az = await p.evaluate(() => scene.camera().azimuth);
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowUp');
    await p.waitForTimeout(500);
    const after = await p.evaluate(() => ({
        G: scene.answer().points.G,
        az: scene.camera().azimuth,
        label: document.activeElement.getAttribute('aria-label'),
        said: document.querySelector('#scene .sx-sr').textContent
    }));
    // u and v move by 1/50 of [-1.5, 1.5]; the point stays on the surface.
    assert.ok(Math.abs(after.G[0] - (before[0] + 0.06)) < 1e-9 && Math.abs(after.G[1] - (before[1] + 0.06)) < 1e-9, JSON.stringify(after.G));
    assert.ok(Math.abs(after.G[2] - (after.G[0] ** 2 + after.G[1] ** 2) / 2) < 1e-9);
    assert.equal(after.az, az, 'the keys move the point, not the camera');
    assert.equal(after.said, after.label);
    assert.match(after.said, /^Point G at \(0\.56, -0\.44, /);
    noErrors(p);
});

test('a parameter edit and an empty click stay silent, a glider drag reports one answer', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        resolution: 16,
        camera: { azimuth: 0, elevation: Math.PI / 2 },
        params: [{ name: 'a', min: 0, max: 1, value: 0, step: 0.1 }],
        objects: [
            { id: 'S', type: 'graph', x: [-1, 1], y: [-1, 1], z: 'a*x' },
            { id: 'P', type: 'point', at: { on: 'S', uv: [0.25, 0.25] } }
        ]
    });
    const edited = await p.evaluate(() => {
        scene.params().set('a', 0.5);
        return scene.answer();
    });
    assert.deepEqual(edited, { points: { P: [0.25, 0.25, 0.125] } });
    const box = await p.locator('#scene .sx-view').boundingBox();
    await p.mouse.click(box.x + 15, box.y + 15);
    await settle(p);
    assert.equal(await p.evaluate(() => window.changes), 0);
    const point = await p.locator('#scene .sx-glider').boundingBox();
    const x = point.x + point.width / 2, y = point.y + point.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 32, y + 14, { steps: 8 });
    // A playback frame between the last move and release must preserve the pending drag.
    await p.evaluate(() => scene.params().set('a', 0.6));
    await p.mouse.up();
    await settle(p);
    const result = await p.evaluate(() => ({ changes: window.changes, xyz: scene.answer().points.P }));
    assert.equal(result.changes, 1);
    assert.ok(Math.abs(result.xyz[0] - 0.25) > 0.02);
    assert.ok(Math.abs(result.xyz[2] - 0.6 * result.xyz[0]) < 1e-8);
    noErrors(p);
});

test('shareState carries the trackball bank; the shared view draws the box where it was', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, BOWL);
    await drag(p, await viewCentre(p), [90, 25]);
    await settle(p);
    const state = await p.evaluate(() => scene.shareState());
    assert.ok(Math.abs(state.cam.bank) > 0.05, 'a trackball drag rolls the view: ' + JSON.stringify(state.cam));
    await mount(p, BOWL, '#scene2', 'scene2');
    const r = await p.evaluate((s) => {
        const res = scene2.applyShareState(s);
        scene2.board.update();
        const scr = (h, q) => {
            const c = h.view.project3DTo2D(q);
            return [c[1] / c[0], c[2] / c[0]].map((v, k) => (k ? -v * h.board.unitY : v * h.board.unitX));
        };
        const corners = [[1.5, 1.5, 1.125], [-1.5, 1.5, 0], [1.5, -1.5, 0]];
        return {
            res,
            bank: scene2.camera().bank,
            shift: Math.max(...corners.map((q) => Math.hypot(...scr(scene, q).map((v, k) => v - scr(scene2, q)[k]))))
        };
    }, state);
    assert.ok(Math.abs(r.bank - state.cam.bank) < 1e-9, 'bank ' + r.bank + ' vs ' + state.cam.bank);
    assert.ok(r.shift < 0.5, 'box corners move by ' + r.shift + ' px');
    noErrors(p);
});

test('applying a shared state keeps each surface’s own resolution', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = {
        objects: [
            { id: 'torus', type: 'parametric', x: '(1+0.3cos(v))cos(u)', y: '(1+0.3cos(v))sin(u)', z: '0.3sin(v)', u: [0, '2pi'], v: [0, '2pi'], resolution: [24, 8] },
            { id: 'g', type: 'graph', z: 'x*y/4', x: [-1, 1], y: [-1, 1], resolution: 12 }
        ],
        controls: ['resolution']
    };
    const p = await open(t, spec);
    const r = await p.evaluate(async () => {
        const v = () => ['torus', 'g'].map((id) => scene.inspect().objects[id].vertices);
        const out = { before: v(), state: scene.shareState() };
        out.res = scene.applyShareState(scene.shareState());
        await new Promise((res) => setTimeout(res, 50));
        out.after = v();
        scene.setResolution(40);
        out.set = scene.shareState().ctl?.resolution;
        return out;
    });
    assert.deepEqual(r.before, [225, 169]);
    assert.equal(r.state.ctl?.resolution, undefined, 'no shared scene resolution until it is changed');
    assert.deepEqual(r.after, r.before);
    assert.equal(r.set, 40);
    noErrors(p);
});

const PLAYING = {
    params: [{ name: 'a', min: 0.5, max: 1.5, value: 1, step: 0.01, label: 'a', animate: { mode: 'bounce', period: 4 } }],
    objects: [
        { id: 'S', type: 'graph', z: 'a*x*y', x: [-1.5, 1.5], y: [-1.5, 1.5] },
        { id: 'P', type: 'plane', point: [0, 0, 0.3], normal: [0, 0, 1] },
        { id: 'I', type: 'intersection', of: ['S', 'P'] },
        { id: 'C', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 'a*t/6', t: [0, '2pi'] },
        { id: 'F', type: 'frame', of: 'C', at: 'a' }
    ]
};

test('during Play the readout changes at most 4 times a second and intersections run at the play resolution', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, PLAYING);
    const r = await p.evaluate(async () => {
        const out = { idle: scene.inspect().objects.I.resolution };
        const node = document.querySelector('#scene .sx-readout');
        let changes = 0;
        const mo = new MutationObserver((list) => (changes += list.length));
        mo.observe(node, { childList: true, characterData: true, subtree: true });
        scene.play();
        const t0 = performance.now();
        let low = null;
        while (performance.now() - t0 < 2000) {
            await new Promise((res) => requestAnimationFrame(res));
            const i = scene.inspect();
            if (i.playing) low = Math.min(low ?? Infinity, i.objects.I.resolution);
        }
        out.seconds = (performance.now() - t0) / 1000;
        out.changes = changes;
        out.low = low;
        out.playing = scene.inspect().playing;
        scene.pause();
        await new Promise((res) => setTimeout(res, 400));
        mo.disconnect();
        out.restored = scene.inspect().objects.I.resolution;
        out.text = node.textContent;
        return out;
    });
    assert.equal(r.playing, true);
    assert.ok(r.changes <= Math.ceil(r.seconds * 4) + 1, r.changes + ' readout changes in ' + r.seconds + ' s');
    assert.ok(r.changes >= 2, 'the readout still updates during Play: ' + r.changes);
    assert.equal(r.idle, 160);
    assert.equal(r.low, 64, 'intersection lowered while a parameter plays');
    assert.equal(r.restored, 160, 'back to its own resolution after Play');
    assert.match(r.text, /κ/);
    noErrors(p);
});

test('with trackball:false a drag keeps rotating after a pause and during Play', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = { ...PLAYING, camera: { trackball: false } };
    const p = await open(t, spec);
    const [x, y] = await viewCentre(p);
    const az = () => p.evaluate(() => scene.camera().azimuth);
    const a0 = await az();
    await p.mouse.move(x, y);
    await p.mouse.down();
    for (let k = 1; k <= 8; k++) await p.mouse.move(x + 10 * k, y);
    const a1 = await az();
    await p.waitForTimeout(400);
    for (let k = 1; k <= 8; k++) await p.mouse.move(x + 80 + 10 * k, y);
    const a2 = await az();
    await p.mouse.up();
    assert.ok(Math.abs(a1 - a0) > 0.1, 'first half rotates ' + (a1 - a0));
    assert.ok(Math.abs(a2 - a1) > 0.1, 'second half after a pause rotates ' + (a2 - a1));

    await p.evaluate(() => scene.play());
    await p.waitForTimeout(300);
    const b0 = await az();
    await drag(p, [x, y], [-80, 0]);
    const b1 = await az();
    await p.evaluate(() => scene.pause());
    assert.ok(Math.abs(b1 - b0) > 0.1, 'a drag during Play rotates ' + (b1 - b0));
    noErrors(p);
});

test('Ctrl/Cmd/Alt keys on the view are left to the browser', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, BOWL);
    const r = await p.evaluate(() => {
        const view = document.querySelector('#scene .sx-view'),
            cam0 = JSON.stringify(scene.camera());
        const send = (key, mods = {}) => {
            const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods });
            view.dispatchEvent(e);
            return e.defaultPrevented;
        };
        const out = {
            modified: [
                send('+', { ctrlKey: true }),
                send('=', { ctrlKey: true }),
                send('-', { metaKey: true }),
                send('ArrowLeft', { altKey: true }),
                send('PageUp', { ctrlKey: true })
            ],
            unchanged: JSON.stringify(scene.camera()) === cam0
        };
        out.plain = [send('+'), send('ArrowLeft')];
        out.moved = JSON.stringify(scene.camera()) !== cam0;
        return out;
    });
    assert.deepEqual(r.modified, [false, false, false, false, false]);
    assert.equal(r.unchanged, true, 'modified keys do not move the camera');
    assert.deepEqual(r.plain, [true, true]);
    assert.equal(r.moved, true);
    noErrors(p);
});

test('a mount that throws in its build phase frees the board and shows the error', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(() => {
        const boards = () => Object.keys(JXG.boards).length,
            n0 = boards(),
            root = document.querySelector('#scene');
        // The view is built, then creating the surface throws (after the board and the GL layer).
        const orig = JXG.GL3D.createSurfaceView;
        JXG.GL3D.createSurfaceView = function (...args) {
            const view = orig.apply(this, args),
                create = view.create;
            view.create = function (type, ...rest) {
                if (type === 'glsurface3d') throw Error('boom');
                return create.call(this, type, ...rest);
            };
            return view;
        };
        let handle = null,
            thrown = null;
        try {
            handle = JXG.SurfaceScene.mount(root, { objects: [{ id: 'S', type: 'graph', z: 'x*y' }] });
        } catch (e) {
            thrown = String(e);
        }
        JXG.GL3D.createSurfaceView = orig;
        const out = { thrown, boards: boards() - n0, error: root.querySelector('.sx-error')?.textContent ?? null, view: !!handle?.view,
            canvases: root.querySelectorAll('canvas').length };
        // The same root mounts a good scene afterwards.
        const good = JXG.SurfaceScene.mount(root, { objects: [{ id: 'S', type: 'graph', z: 'x*y' }] });
        out.good = [!!good.view, boards() - n0];
        good.destroy();
        out.end = boards() - n0;
        return out;
    });
    assert.equal(r.thrown, null, 'mount reports the error instead of throwing');
    assert.equal(r.boards, 0, 'no board is left behind');
    assert.equal(r.canvases, 0);
    assert.match(r.error, /boom/);
    assert.equal(r.view, false);
    assert.deepEqual(r.good, [true, 1]);
    assert.equal(r.end, 0);
});

test('a second finger during a one-finger rotation does not leave the GL layer at low resolution', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, BOWL);
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const idle = await p.evaluate(() => JSON.stringify(scene.inspect().gl));
    const b = await p.locator('.sx-view').first().boundingBox();
    const cx = b.x + b.width / 2,
        cy = b.y + b.height / 2;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    await touch('touchStart', [[cx, cy]]);
    for (let k = 1; k <= 6; k++) await touch('touchMove', [[cx + 8 * k, cy]]);
    const during = await p.evaluate(() => JSON.stringify(scene.inspect().gl));
    await touch('touchStart', [[cx + 48, cy], [cx - 60, cy + 40]]);
    await touch('touchMove', [[cx + 52, cy], [cx - 64, cy + 44]]);
    await touch('touchEnd', []);
    await p.waitForTimeout(400);
    const afterTouch = await p.evaluate(() => JSON.stringify(scene.inspect().gl));
    assert.notEqual(during, idle, 'the rotation lowers the GL scales: ' + during);
    assert.equal(afterTouch, idle, 'the scales are back after the fingers lift');
    noErrors(p);
});
