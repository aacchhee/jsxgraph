/* global JXG */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve, skipUnlessPlaywright } from './helpers.js';

test('scene script requires GL3D, reuses its namespace and owns only its own mounts', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, null);
    const load = (name) => p.addScriptTag({ url: server.url + '/distrib/jsxgraph' + name + '.js' });
    await load('core');
    await load('-scene');
    assert.equal(p.errors.length, 1);
    assert.match(p.errors.pop(), /Load jsxgraphcore.js and jsxgraph-gl3d.js/);
    await load('-gl3d');
    await p.evaluate(() => {
        window.first = { core: JXG, gl: JXG.GL3D, creator: JXG.elements.point3d };
    });
    await load('-scene');
    await p.evaluate(() => { window.first.scene = JXG.SurfaceScene; });
    await load('-scene');
    await load('core');
    const result = await p.evaluate(() => {
        const { core, gl, creator, scene } = window.first;
        const host = document.createElement('div');
        host.style.width = '360px';
        const unrelated = { calls: 0, destroy() { this.calls++; } };
        host.explorer = unrelated;
        document.body.appendChild(host);
        const handle = scene.mount(host, { objects: [{ type: 'graph', z: 'x+y' }] });
        const registered = !!handle.view && core.boards[handle.view.board.id] === handle.view.board;
        handle.destroy();
        return {
            same: scene === core.SurfaceScene && gl === core.GL3D && creator === core.elements.point3d,
            isolated: core !== JXG && !JXG.GL3D && !JXG.SurfaceScene && !window.SurfaceExplorer,
            host: host.explorer === unrelated && unrelated.calls === 0,
            registered,
            remaining: Object.keys(core.boards).length
        };
    });
    assert.deepEqual(result, { same: true, isolated: true, host: true, registered: true, remaining: 0 });
    assert.deepEqual(p.errors, []);
});

test('a scene host has one owner across source, compiled scripts and a second core', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.route('**/owners.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><style>.sx-view{width:320px;height:320px}</style><div id="host"></div>' +
            '<script src="/distrib/jsxgraphcore.js"></script>'
    }));
    await p.goto(server.url + '/owners.html');
    const states = await p.evaluate(async () => {
        const load = (suffix) => new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.onload = resolve;
            script.onerror = reject;
            script.src = '/distrib/jsxgraph' + suffix + '.js';
            document.head.appendChild(script);
        });
        const { install } = await import('/extensions/surface/gl3d/index.js');
        const { mount } = await import('/extensions/surface/scene.js');
        const host = document.getElementById('host'), first = JXG;
        const spec = { resolution: 8, objects: [{ type: 'graph', z: 'x+y' }] };
        install(first);
        let current = mount(host, spec);
        const count = () => Object.keys(first.boards).length + (first === JXG ? 0 : Object.keys(JXG.boards).length);
        const replace = (next, core) => {
            const previous = current, layer = previous.view.glLayer();
            current = next(host, spec);
            const boards = count(), released = layer.destroyed;
            previous.destroy();
            return { boards, released, views: host.querySelectorAll('.sx-view').length,
                attached: host.contains(current.board.containerObj),
                registered: core.boards[current.board.id] === current.board };
        };
        await load('-scene');
        const mixed = replace(first.SurfaceScene.mount, first);
        await load('core');
        await load('-gl3d');
        await load('-scene');
        const second = replace(JXG.SurfaceScene.mount, JXG);
        first.GL3D.install(JXG);
        const original = replace(first.SurfaceScene.mount, first);
        current.destroy();
        return { mixed, second, original, remaining: count(), nodes: host.childElementCount };
    });
    const live = { boards: 1, released: true, views: 1, attached: true, registered: true };
    assert.deepEqual(states, { mixed: live, second: live, original: live, remaining: 0, nodes: 0 });
    assert.deepEqual(p.errors, []);
});

test('the example moves the level set to the other axis', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    assert.deepEqual(p.errors, []);
    assert.equal(await p.locator('.sx-error').textContent(), '');
    const axes = await p.evaluate(() => {
        /* global section */
        const levels = () => {
            const line = section.object('section');
            const samples = line.path().filter(Boolean).map((s) => s.p || s);
            const nearest = (k) => Math.min(...samples.map((p) => Math.abs(p[k])));
            return [nearest(0), nearest(1)];
        };
        const positive = levels();
        section.params().set('a', -0.25);
        return [positive, levels()];
    });
    assert.ok(Math.abs(axes[0][0] - 0.5) < 0.002 && axes[0][1] < 0.01, JSON.stringify(axes));
    assert.ok(Math.abs(axes[1][1] - 0.5) < 0.002 && axes[1][0] < 0.01, JSON.stringify(axes));
    assert.deepEqual(p.errors, []);
});
