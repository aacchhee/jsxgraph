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
