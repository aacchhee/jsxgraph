// U10 browser tests (FEATURES §4.2–§4.4): the scene handle's shareable state and SurfaceShare.attach
// with the real location/history. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/share.browser.js'
/* global SurfaceScene, SurfaceShare, scene, share */ // page globals, read inside page.evaluate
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

const HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #scene{width:560px}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>`;

const SPEC = {
    params: [{ name: 'a', min: 0, max: 2, value: 1, step: 0.05 }],
    controls: ['resolution', 'zclip', 'opacity', 'projection'],
    objects: [
        { id: 'S', type: 'graph', z: 'a*sin(x)*cos(y)', x: [-3, 3], y: [-3, 3] },
        { id: 'L', type: 'levels', of: 'S', levels: 7, on: 'floor' },
        { id: 'P', type: 'point', at: { on: 'S', uv: [1, 0.5] }, name: 'P' },
        { id: 'Q', type: 'point', at: [0, 0, 2], name: 'Q' }
    ]
};

const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
async function open(t, path = '/__share.html') {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    await p.route('**/__share*.html', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + path);
    return p;
}
// Mounts SPEC (or the spec given) and waits for the GL layer.
async function mount(p, spec = SPEC) {
    await p.evaluate((s) => {
        window.changes = 0;
        window.scene = SurfaceScene.mount(document.querySelector('#scene'), s);
        scene.onChange(() => window.changes++);
    }, spec);
    await p.waitForFunction(() => scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    await settle(p);
}
const shared = (p) => p.evaluate(() => scene.shareState());

// The scene coalesces changes on the next frame. Only then does the link's
// debounce start. A long frame can exhaust a sleep in the Node test runner.
async function checkDebouncedEdit(p, debounce, edit) {
    const original = await p.evaluate(() => location.hash);
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await p.evaluate(edit, debounce);
    await p.clock.runFor(16 + debounce - 1);
    assert.equal(await p.evaluate(() => location.hash), original, 'no early hash write');
    await p.clock.runFor(1);
    assert.notEqual(await p.evaluate(() => location.hash), original, 'write at the debounce deadline');
    await p.clock.resume();
}

test('shareState / applyShareState round trip: camera, params, glider uv, visibility, controls', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await mount(p);
    const initial = await shared(p);
    assert.deepEqual(Object.keys(initial), ['v', 'k', 'cam', 'par', 'pts', 'vis', 'ctl']);
    assert.deepEqual([initial.v, initial.k, initial.par, initial.vis], [1, 'scene', { a: 1 }, {}]);
    assert.deepEqual(initial.pts, { P: [1, 0.5] }, 'gliders only');
    // The scene resolution is in the link only once it was changed (SCENE-3).
    assert.deepEqual(initial.ctl, { zClip: false });
    assert.equal(initial.cam.bank, 0);
    await p.evaluate(() => {
        scene.setCamera({ azimuth: 1.1, elevation: 0.3, zoom: 1.4, projection: 'central' });
        scene.params().set('a', 1.5);
        const P = scene.object('P');
        P.position = [-0.7, 1.2];
        P.setPosition(P.slide.F(-0.7, 1.2), true);
        scene.setVisible('L', false);
        scene.setResolution(32);
        scene.setZClip([-1, 0.5]);
        document.querySelector('[name=opacity]').value = '0.6';
        document.querySelector('[name=opacity]').dispatchEvent(new Event('input'));
    });
    await settle(p);
    const state = await shared(p);
    assert.equal(state.cam.projection, 'central');
    assert.ok(Math.abs(state.cam.azimuth - 1.1) < 1e-12 && Math.abs(state.cam.elevation - 0.3) < 1e-12);
    assert.equal(state.cam.zoom, 1.4);
    assert.deepEqual(state.par, { a: 1.5 });
    assert.deepEqual(state.pts, { P: [-0.7, 1.2] });
    assert.deepEqual(state.vis, { L: false });
    assert.deepEqual(state.ctl, { resolution: 32, zClip: [-1, 0.5], opacity: 0.6 });

    // A fresh scene takes the state through the payload (as a link does).
    const again = await p.evaluate(async ([s, spec]) => {
        const payload = SurfaceShare.encode(s);
        scene.destroy();
        window.scene = SurfaceScene.mount(document.querySelector('#scene'), spec);
        scene.onChange(() => window.changes++);
        await new Promise((r) => setTimeout(r, 50));
        const r = scene.applyShareState(SurfaceShare.decode(payload));
        return { r, state: scene.shareState(), changes: window.changes, inputs: {
            resolution: document.querySelector('[name=resolution]').value,
            opacity: document.querySelector('[name=opacity]').value,
            projection: document.querySelector('[name=projection]').value,
            a: document.querySelector('[name=param-a]').value
        } };
    }, [state, SPEC]);
    assert.equal(again.r.ok, true);
    assert.deepEqual(again.r.rejected, []);
    assert.deepEqual(again.r.applied.sort(), ['cam.azimuth', 'cam.bank', 'cam.elevation', 'cam.projection', 'cam.zoom', 'ctl.opacity', 'ctl.resolution', 'ctl.zClip', 'par.a', 'pts.P', 'vis.L'].sort());
    for (const k of ['azimuth', 'elevation']) assert.ok(Math.abs(again.state.cam[k] - state.cam[k]) < 1e-6, k);
    assert.deepEqual({ ...again.state, cam: null }, { ...state, cam: null });
    assert.deepEqual(again.inputs, { resolution: '32', opacity: '0.6', projection: 'central', a: '1.5' });
    const P = await p.evaluate(() => scene.inspect().objects.P);
    assert.ok(Math.abs(P.xyz[2] - 1.5 * Math.sin(P.xyz[0]) * Math.cos(P.xyz[1])) < 1e-9, 'the glider lies on the surface');
    assert.equal(again.changes, 0, 'applyShareState never notifies onChange');
    assert.deepEqual(p.errors, []);
});

test('bad fields are rejected one by one; a wrong kind applies nothing', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await mount(p);
    const r = await p.evaluate(() => {
        const before = JSON.stringify(scene.shareState());
        const wrong = scene.applyShareState({ v: 1, k: 'explorer', cam: { azimuth: 2 } });
        const same = JSON.stringify(scene.shareState()) === before;
        const mixed = scene.applyShareState({
            v: 1,
            k: 'scene',
            cam: { azimuth: 7, elevation: 9, zoom: 99, projection: 'fisheye', roll: 1 },
            par: { a: 5, b: 1, c: 'x' },
            pts: { P: [1, 'x'], Q: [0, 0], nope: [0, 0] },
            vis: { L: 'no', S: false, zz: true },
            ctl: { resolution: 1, zClip: [2, 1], opacity: 3 },
            spec: { objects: [] },
            extra: 1
        });
        return { wrong, same, mixed, state: scene.shareState() };
    });
    assert.deepEqual(r.wrong, { ok: false, applied: [], rejected: ['k'] });
    assert.equal(r.same, true);
    assert.equal(r.mixed.ok, true);
    assert.deepEqual(r.mixed.applied.sort(), ['cam.azimuth', 'cam.elevation', 'cam.zoom', 'par.a', 'vis.S'].sort());
    assert.deepEqual(r.mixed.rejected.sort(), ['cam.projection', 'cam.roll', 'ctl.opacity', 'ctl.resolution', 'ctl.zClip', 'extra', 'par.b', 'par.c', 'pts.P', 'pts.Q', 'pts.nope', 'vis.L', 'vis.zz'].sort());
    // Clamped and wrapped values; spec is ignored.
    assert.ok(Math.abs(r.state.cam.azimuth - (7 - 2 * Math.PI)) < 1e-9, 'azimuth mod 2π');
    assert.ok(Math.abs(r.state.cam.elevation - Math.PI / 2) < 1e-9, 'elevation clamped');
    assert.equal(r.state.cam.zoom, 2, 'zoom: [0.25, 4], then the scene range');
    assert.deepEqual(r.state.par, { a: 2 });
    assert.deepEqual(r.state.vis, { S: false });
    assert.equal(r.state.spec, undefined);
    assert.deepEqual(p.errors, []);
});

test('SurfaceShare.attach writes the hash with replaceState only, a reload restores it, Copy link', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, '/__share.html#intro');
    await p.evaluate(() => {
        window.pushes = 0;
        const push = history.pushState.bind(history);
        history.pushState = (...a) => (window.pushes++, push(...a));
    });
    await mount(p);
    const length = await p.evaluate(() => history.length);
    await checkDebouncedEdit(p, 50, (debounce) => {
        window.share = SurfaceShare.attach(scene, { key: 'wave', button: true, debounce });
        scene.setCamera({ azimuth: 0.8, elevation: 0.4 });
        scene.params().set('a', 0.35);
    });
    const written = await p.evaluate(() => ({
        hash: location.hash,
        pushes: window.pushes,
        length: history.length,
        link: share.link(),
        button: document.querySelector('.sx-controls .sx-share')?.textContent
    }));
    assert.match(written.hash, /^#intro&sx\.wave=[A-Za-z0-9_-]+$/, 'foreign parts kept, entry appended');
    assert.equal(written.pushes, 0);
    assert.equal(written.length, length, 'replaceState: no new history entry');
    assert.ok(written.link.endsWith(written.hash));
    assert.equal(written.button, 'Copy link');
    const state = await shared(p);

    // Reload: the same page attaches again and restores the camera and a.
    await p.reload();
    await mount(p);
    const restored = await p.evaluate(() => {
        window.share = SurfaceShare.attach(scene, { key: 'wave' });
        return scene.shareState();
    });
    assert.ok(Math.abs(restored.cam.azimuth - state.cam.azimuth) < 1e-5 && Math.abs(restored.cam.elevation - state.cam.elevation) < 1e-5);
    assert.deepEqual(restored.par, { a: 0.35 });

    // Copy link: the clipboard gets the link; without clipboard access a selected field shows it.
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const copied = await p.evaluate(async () => {
        share.detach();
        window.share = SurfaceShare.attach(scene, { key: 'wave', button: true });
        document.querySelector('.sx-share').click();
        await new Promise((r) => setTimeout(r, 100));
        return { text: document.querySelector('.sx-share').textContent, clip: await navigator.clipboard.readText(), link: share.link() };
    });
    assert.equal(copied.text, 'Link copied');
    assert.equal(await p.locator('.sx-share-status[role=status]').textContent(), 'Link copied');
    assert.equal(copied.clip, copied.link);
    const field = await p.evaluate(async () => {
        navigator.clipboard.writeText = () => Promise.reject(Error('denied'));
        document.querySelector('.sx-share').click();
        await new Promise((r) => setTimeout(r, 50));
        const f = document.querySelector('.sx-share-link');
        return f && { value: f.value, readOnly: f.readOnly, focused: document.activeElement === f };
    });
    assert.deepEqual(field, { value: copied.link, readOnly: true, focused: true });
    assert.deepEqual(p.errors, []);
});

test('a custom spec travels in the link with spec: true and mounts again from it', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const custom = { objects: [{ id: 'B', type: 'graph', z: 'x^2-y^2', x: [-1, 1], y: [-1, 1] }, { id: 'R', type: 'point', at: { on: 'B', uv: [0.2, 0.3] } }] };
    const p = await open(t);
    await mount(p, custom);
    await checkDebouncedEdit(p, 20, (debounce) => {
        window.share = SurfaceShare.attach(scene, { key: 'custom', spec: true, debounce });
        scene.setCamera({ azimuth: 0.2 });
    });
    // What scene.html does on load: decode the entry, mount its spec, apply the rest.
    await p.reload();
    const r = await p.evaluate(async () => {
        const state = SurfaceShare.decode(SurfaceShare.read(location.hash, 'custom'));
        window.scene = SurfaceScene.mount(document.querySelector('#scene'), state.spec);
        await new Promise((done) => setTimeout(done, 50));
        const applied = scene.applyShareState(state);
        return { spec: state.spec, ids: Object.keys(scene.inspect().objects), applied, cam: scene.camera() };
    });
    assert.deepEqual(r.spec, custom);
    assert.deepEqual(r.ids, ['B', 'R']);
    assert.equal(r.applied.ok, true);
    assert.ok(Math.abs(r.cam.azimuth - 0.2) < 1e-6);
    assert.deepEqual(p.errors, []);
});
