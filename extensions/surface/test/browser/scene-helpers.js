// Each browser suite loads the public bundles in a fresh context for each scene.
/* global JXG, scene */
import { before, after } from 'node:test';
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
<link rel="stylesheet" href="/distrib/jsxgraph.css">
<link rel="stylesheet" href="/extensions/surface/scene.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #scene,#scene2{width:640px}</style>
<div id="scene"></div><div id="scene2"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-gl3d.js"></script>
<script src="/distrib/jsxgraph-scene.js"></script></html>`;

export async function open(t, spec, { reducedMotion = 'reduce', ...options } = {}) {
    const p = await page(browser, null, options);
    t.after(() => p.context().close());
    await p.emulateMedia({ reducedMotion });
    await p.route('**/__scene.html', (route) => route.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + '/__scene.html');
    noErrors(p);
    if (spec) await mount(p, spec);
    return p;
}

export async function mount(p, spec, selector = '#scene', name = 'scene') {
    await p.evaluate(([spec, selector, name]) => {
        const handle = JXG.SurfaceScene.mount(document.querySelector(selector), spec);
        window[name] = handle;
        window.changes = 0;
        handle.onChange(() => window.changes++);
    }, [spec, selector, name]);
    await p.waitForFunction((g) => !window[g].view || window[g].inspect().mode !== 'pending', name, { timeout: 15000 });
    await settle(p);
}

export const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
export const inspect = (p) => p.evaluate(() => JSON.parse(JSON.stringify(scene.inspect())));
export const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');
