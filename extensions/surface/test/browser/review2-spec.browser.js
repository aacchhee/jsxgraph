// Review round 2 (fixer 'spec'): SurfaceScene.mount and its handle with hostile or heavy specs and
// shared states (SEC-2, SEC-5, SEC-6, SCENE-9). Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/review2-spec.browser.js'
/* global SurfaceScene, scene */ // page globals, read inside page.evaluate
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

async function open(t) {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    await p.route('**/__spec.html', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + '/__spec.html');
    return p;
}
// Mounts `spec`; for a valid spec waits for the GL layer.
async function mount(p, spec) {
    await p.evaluate((s) => {
        window.changes = 0;
        window.scene = SurfaceScene.mount(document.querySelector('#scene'), s);
        scene.onChange(() => window.changes++);
    }, spec);
    await p.waitForFunction(() => !scene.view || scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
}
const alertText = (p) => p.textContent('#scene [role=alert]');

// SEC-5: on the error path, mount translated the messages with the raw `labels` of the spec.
test('an invalid spec translates its errors only with labels that are an object of strings', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const point = { type: 'point', at: [0, 0, 0], name: 'x'.repeat(40) };
    await mount(p, { labels: { 'Use a short name.': 7, 'Use an object of strings.': ['x'] }, objects: [point] });
    assert.equal(await alertText(p), 'labels: Use an object of strings.\nobjects[0].name: Use a short name.');
    await mount(p, { labels: { 'Use a short name.': 'Bruk et kort navn.' }, objects: [point] });
    assert.equal(await alertText(p), 'objects[0].name: Bruk et kort navn.');
    assert.deepEqual(p.errors, []);
});

// SEC-6 / SCENE-12: ids that a plain object cannot hold are rejected; the maps keyed by id have no
// prototype.
test('reserved ids are spec errors; answer, share state and inspect maps have no prototype', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const graph = { id: 'S', type: 'graph', z: 'x*y', x: [-1, 1], y: [-1, 1] };
    for (const id of ['__proto__', 'constructor', 'prototype']) {
        await mount(p, { objects: [graph, { id, type: 'point', at: { on: 'S', uv: [0.5, 0.5] } }] });
        assert.match(await alertText(p), /^objects\[1\]\.id: /, id);
        assert.equal(await p.evaluate(() => scene.view), null, id);
    }
    await mount(p, { objects: [graph, { id: 'toString', type: 'point', at: { on: 'S', uv: [0.5, 0.5] } }, { id: 'L', type: 'levels', of: 'S' }] });
    await p.evaluate(() => scene.setVisible('L', false));
    const r = await p.evaluate(() => {
        const a = scene.answer(),
            s = scene.shareState(),
            i = scene.inspect();
        return {
            protos: [a.points, s.pts, s.vis, i.objects].map((m) => Object.getPrototypeOf(m)),
            answer: JSON.parse(JSON.stringify(a)),
            pts: Object.keys(s.pts),
            vis: { ...s.vis },
            ids: Object.keys(i.objects)
        };
    });
    assert.deepEqual(r.protos, [null, null, null, null]);
    assert.deepEqual(Object.keys(r.answer.points), ['toString']);
    assert.equal(r.answer.points.toString.length, 3);
    assert.deepEqual(r.pts, ['toString']);
    assert.deepEqual(r.vis, { L: false });
    assert.deepEqual(r.ids, ['S', 'toString', 'L']);
    assert.deepEqual(p.errors, []);
});

// SCENE-9: a locale the pattern accepted but Intl rejects made the number format throw.
test('a locale that Intl rejects is a spec error, not an exception', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await mount(p, { locale: 'en-US-US', objects: [{ type: 'graph', z: 'x*y' }] });
    assert.equal(await alertText(p), 'locale: Use a language tag such as en or nb.');
    await mount(p, { locale: 'de-CH', objects: [{ type: 'graph', z: 'x*y' }] });
    assert.equal(await alertText(p), '');
    assert.notEqual(await p.evaluate(() => scene.view), null);
    assert.deepEqual(p.errors, []);
});

// SEC-2: each setAttribute updates the board (every occlusion test), so a shared state or a control
// over every object cost one full update per element: 14 hidden surfaces in a link added 8 s.
test('a shared state and the scene controls update the board once, not once per element', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const graphs = Array.from({ length: 6 }, (_, k) => ({ id: 'S' + k, type: 'graph', z: 'a*x*y+' + k / 4, x: [-1, 1], y: [-1, 1] }));
    await mount(p, {
        params: [{ name: 'a', min: 0, max: 2, value: 1, step: 0.05 }],
        objects: [...graphs, { id: 'L', type: 'levels', of: 'S0', levels: 5 }, { id: 'P', type: 'point', at: { on: 'S0', uv: [0.5, 0.5] } }]
    });
    // The board updates while one handle call runs.
    const updates = (method, arg) =>
        p.evaluate(
            ([m, a]) => {
                let n = 0;
                const count = () => n++;
                scene.board.on('update', count);
                try {
                    if (m === 'param') scene.params().set('a', a);
                    else scene[m](a);
                } finally {
                    scene.board.off('update', count);
                }
                return n;
            },
            [method, arg]
        );
    const vis = Object.fromEntries(graphs.slice(1).map((g) => [g.id, false]));
    const applied = await p.evaluate(
        (v) => scene.applyShareState({ v: 1, k: 'scene', vis: v, par: { a: 1.5 }, ctl: { resolution: 32, opacity: 0.5, zClip: [-1, 1] } }),
        vis
    );
    assert.deepEqual(applied.rejected, []);
    const shown = Object.fromEntries(graphs.slice(1).map((g) => [g.id, true]));
    const state = { v: 1, k: 'scene', vis: shown, par: { a: 0.5 }, ctl: { resolution: 48, opacity: 0.8, zClip: false } };
    assert.equal(await updates('applyShareState', state), 1);
    assert.equal(await updates('setResolution', 16), 1);
    assert.equal(await updates('setZClip', [-0.5, 0.5]), 1);
    assert.equal(await updates('param', 1.25), 1);
    const s = await p.evaluate(() => {
        const i = scene.inspect();
        return {
            resolution: i.resolution,
            zClip: i.zClip,
            visible: Object.values(i.objects).map((o) => o.visible),
            vertices: i.objects.S3.vertices,
            P: i.objects.P.xyz,
            a: scene.params().get('a')
        };
    });
    assert.equal(s.resolution, 16);
    assert.deepEqual(s.zClip, [-0.5, 0.5]);
    assert.deepEqual(s.visible, [true, true, true, true, true, true, true, true]);
    assert.equal(s.vertices, 17 * 17);
    assert.equal(s.a, 1.25);
    // The glider followed S0 = a·x·y in the one update; a shared state is never the user's answer.
    assert.ok(Math.abs(s.P[2] - 1.25 * s.P[0] * s.P[1]) < 1e-9, JSON.stringify(s.P));
    assert.equal(await p.evaluate(() => window.changes), 0);
    assert.deepEqual(p.errors, []);
});
