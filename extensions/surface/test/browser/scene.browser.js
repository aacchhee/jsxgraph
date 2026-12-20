// WP6 browser tests: SurfaceScene (scene.js, C12) and scene.html. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/scene.browser.js'
/* global JXG, SurfaceScene, scenes, scene */ // page globals, read inside page.evaluate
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
<style>body{margin:0;padding:16px;font-family:system-ui} #scene{width:640px}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>`;

// Every object type, as in the scene3d example plus a parametric sphere, a vector and two points.
const SPEC = {
    objects: [
        { id: 'bowl', type: 'graph', z: 'x^2+y^2', x: [-1.5, 1.5], y: [-1.5, 1.5] },
        { id: 'rings', type: 'levels', of: 'bowl', levels: 5, on: 'both' },
        { id: 'helix', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: '1+t/6', t: [0, '2pi'] },
        { id: 'ball', type: 'parametric', x: '0.3cos(u)sin(v)', y: '0.3sin(u)sin(v)', z: '3.5+0.3cos(v)', u: [0, '2pi'], v: [0, 'pi'] },
        { id: 'up', type: 'vector', at: [1, 1, 2], v: [0, 0, 1] },
        { id: 'A', type: 'point', at: [-1, -1, 4], name: 'A' },
        { id: 'G', type: 'point', at: { on: 'bowl', uv: [0.5, -0.5] }, name: 'G' }
    ],
    controls: ['resolution', 'zclip', 'opacity', 'projection']
};

let pages = 0;
async function open(t, spec = SPEC) {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    const name = '/__scene_' + ++pages + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + name);
    await p.evaluate((s) => (window.scene = SurfaceScene.mount(document.querySelector('#scene'), s)), spec);
    await p.waitForFunction(() => !scene.view || scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    await settle(p);
    return p;
}
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
const inspect = (p) => p.evaluate(() => JSON.parse(JSON.stringify(scene.inspect())));
const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');

test('every object type is created, tagged and drawn; DOM, keys and destroy', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const i = await inspect(p);
    assert.equal(i.mode, 'webgl2');
    assert.deepEqual(
        Object.fromEntries(Object.entries(i.objects).map(([id, o]) => [id, o.type])),
        { bowl: 'graph', rings: 'levels', helix: 'curve', ball: 'parametric', up: 'vector', A: 'point', G: 'point' }
    );
    const dom = await p.evaluate(() => {
        const root = document.querySelector('#scene'),
            tag = (k) => root.querySelector(`[data-sx="${k}"]`);
        return {
            classes: root.className,
            children: [...root.children].map((c) => c.className + (c.getAttribute('role') ? '[' + c.getAttribute('role') + ']' : '')),
            tags: ['helix', 'up', 'A', 'G', 'rings-surface-0', 'rings-floor-0'].map((k) => !!tag(k)),
            helix: (tag('helix')?.getAttribute('d') || '').length,
            labels: [...root.querySelectorAll('.sx-view svg text')].map((n) => n.textContent).filter((s) => s === 'A' || s === 'G'),
            controls: [...root.querySelectorAll('.sx-controls [name]')].map((n) => n.getAttribute('name')),
            gl: root.querySelector('.sx-view').dataset.gl,
            role: root.querySelector('.sx-view').getAttribute('role'),
            boards: Object.keys(JXG.boards).length,
            error: root.querySelector('.sx-error').textContent
        };
    });
    assert.ok(dom.classes.includes('sx') && dom.classes.includes('sx-scene'));
    assert.deepEqual(dom.children, ['sx-view[img]', 'sx-controls', 'sx-error[alert]']);
    assert.deepEqual(dom.tags, [true, true, true, true, true, true]);
    assert.ok(dom.helix > 100, 'helix drawn');
    assert.deepEqual(dom.labels.sort(), ['A', 'G']);
    assert.deepEqual(dom.controls, ['resolution', 'zclip', 'opacity', 'projection']);
    assert.equal(dom.gl, 'webgl2');
    assert.equal(dom.role, 'img');
    assert.equal(dom.boards, 1);
    assert.equal(dom.error, '');
    // The glider lies on the bowl at its (u, v); the free point where the spec put it.
    assert.deepEqual(i.objects.A.xyz, [-1, -1, 4]);
    assert.equal(i.objects.G.glider, true);
    const [gx, gy, gz] = i.objects.G.xyz;
    assert.ok(Math.abs(gx - 0.5) < 1e-6 && Math.abs(gy + 0.5) < 1e-6 && Math.abs(gz - 0.5) < 1e-6, String(i.objects.G.xyz));
    // Keys rotate (orbitKeys); destroy frees the board.
    await p.focus('#scene .sx-view');
    await p.keyboard.press('ArrowLeft');
    const az = (await inspect(p)).camera.azimuth;
    assert.ok(Math.abs(az - (i.camera.azimuth - 0.12)) < 1e-9, az);
    const after = await p.evaluate(() => {
        scene.destroy();
        return { boards: Object.keys(JXG.boards).length, live: JXG.GL3D.GLBudget.live(), html: document.querySelector('#scene').innerHTML };
    });
    assert.deepEqual(after, { boards: 0, live: 0, html: '' });
    noErrors(p);
});

test('the resolution control changes the vertex count', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const before = (await inspect(p)).objects.bowl.vertices;
    await p.selectOption('#scene [name=resolution]', '32');
    await settle(p);
    const i = await inspect(p);
    assert.equal(i.resolution, 32);
    assert.equal(i.objects.bowl.vertices, 33 * 33);
    assert.notEqual(before, 33 * 33);
    await p.selectOption('#scene [name=resolution]', '128');
    await settle(p);
    assert.equal((await inspect(p)).objects.bowl.vertices, 129 * 129);
    noErrors(p);
});

test('z clip: a pick above the clip returns null; the control sets the clip', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    // The bowl's corner (1.5, 1.5, 4.5) is the highest point; nothing else is drawn there.
    const pick = () =>
        p.evaluate(() => {
            const s = scene.inspect();
            return s.pick(s.project([1.5, 1.5, 4.5]).map((v, k) => v + (k ? 3 : -3)));
        });
    const hit = await pick();
    assert.equal(hit && hit.id, 'bowl', JSON.stringify(hit));
    await p.evaluate(() => scene.setZClip([-1, 2]));
    await settle(p);
    assert.equal(await pick(), null);
    const i = await inspect(p);
    assert.deepEqual(i.zClip, [-1, 2]);
    assert.deepEqual(i.objects.bowl.zClip, [-1, 2]);
    // A pick below the clip still hits.
    const low = await p.evaluate(() => {
        const s = scene.inspect();
        return s.pick(s.project([0, 0.3, 0.09]));
    });
    assert.equal(low && low.id, 'bowl');
    // The slider: full range means no clip, half way clips.
    await p.evaluate(() => {
        const el = document.querySelector('#scene [name=zclip]');
        el.value = '100';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal((await inspect(p)).zClip, false);
    await p.evaluate(() => {
        const el = document.querySelector('#scene [name=zclip]');
        el.value = '50';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(p);
    const half = await inspect(p);
    assert.ok(Array.isArray(half.zClip), JSON.stringify(half.zClip));
    assert.equal(await pick(), null);
    noErrors(p);
});

test('the opacity control makes surfaces translucent (no longer occluders); setVisible', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const hidden = async () => (await inspect(p)).objects.helix.stats.hidden;
    assert.ok((await hidden()) > 0, 'the bowl hides part of the helix');
    await p.evaluate(() => {
        const el = document.querySelector('#scene [name=opacity]');
        el.value = '0.5';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(p);
    const i = await inspect(p);
    assert.equal(i.objects.bowl.opacity, 0.5);
    assert.equal(i.objects.ball.opacity, 0.5);
    assert.equal(await hidden(), 0, 'a translucent surface hides nothing');
    await p.evaluate(() => scene.setVisible('up', false));
    await settle(p);
    assert.equal((await inspect(p)).objects.up.visible, false);
    noErrors(p);
});

test('floor levels fade under the surface; surface levels stay on it', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const rings = (await inspect(p)).objects.rings;
    assert.ok(rings.levels.length >= 3, String(rings.levels));
    assert.ok(rings.floor.hidden > 0, 'floor levels fade ' + JSON.stringify(rings.floor));
    assert.ok(rings.surface.visible > rings.surface.hidden, JSON.stringify(rings.surface));
    noErrors(p);
});

test('answer, restore and onChange; projection control and setCamera', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {},
            calls = [];
        scene.onChange((a) => calls.push(a));
        out.answer = scene.answer();
        out.restored = scene.restore({ points: { G: [-0.5, 0.75, 0.8125], A: [0, 0, 0] } });
        await new Promise((r) => requestAnimationFrame(r));
        out.after = scene.answer();
        out.bad = scene.restore({ nothing: 1 });
        out.calls = calls.length;
        document.querySelector('#scene [name=projection]').value = 'central';
        document.querySelector('#scene [name=projection]').dispatchEvent(new Event('change'));
        out.projection = scene.inspect().camera.projection;
        scene.setCamera({ azimuth: 1, elevation: 0.3, projection: 'parallel' });
        out.camera = scene.inspect().camera;
        return out;
    });
    assert.deepEqual(Object.keys(r.answer.points).sort(), ['A', 'G']);
    assert.equal(r.restored, true);
    assert.deepEqual(r.after.points.A, [-1, -1, 4], 'a fixed point is not moved');
    r.after.points.G.forEach((v, k) => assert.ok(Math.abs(v - [-0.5, 0.75, 0.8125][k]) < 1e-6, String(r.after.points.G)));
    assert.equal(r.bad, false);
    assert.equal(r.calls, 0, 'restore does not notify');
    assert.equal(r.projection, 'central');
    assert.ok(Math.abs(r.camera.azimuth - 1) < 1e-9 && Math.abs(r.camera.elevation - 0.3) < 1e-9, JSON.stringify(r.camera));
    assert.equal(r.camera.projection, 'parallel');
    noErrors(p);
});

test('a bad spec shows its errors in role=alert and creates no board', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { objects: [{ id: 'S', type: 'cone' }, { type: 'levels', of: 'Q' }] });
    const r = await p.evaluate(() => ({
        alert: document.querySelector('#scene [role=alert]')?.textContent,
        boards: Object.keys(JXG.boards).length,
        view: scene.view,
        errors: scene.inspect().errors.map((e) => e.path)
    }));
    assert.match(r.alert, /objects\[0\]\.type: Unknown object type “cone”/);
    assert.match(r.alert, /objects\[1\]\.of: No object with id “Q”/);
    assert.equal(r.boards, 0);
    assert.equal(r.view, null);
    assert.deepEqual(r.errors, ['objects[0].type', 'objects[1].of']);
    noErrors(p);
});

test('scene.html mounts the plot3d and parametric presets', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html', { viewport: { width: 1000, height: 1700 } });
    t.after(() => p.context().close());
    await p.waitForFunction(
        () => typeof scenes !== 'undefined' && Object.values(scenes).every((s) => s.inspect().mode !== 'pending'),
        null,
        { timeout: 15000 }
    );
    await settle(p);
    const r = await p.evaluate(() =>
        Object.fromEntries(
            Object.entries(scenes).map(([k, s]) => {
                const i = s.inspect();
                return [k, { mode: i.mode, objects: Object.keys(i.objects), svg: !!document.querySelector('#' + k + ' .sx-view svg') }];
            })
        )
    );
    assert.deepEqual(r.plot3d, { mode: 'webgl2', objects: ['S', 'L', 'C', 'n'], svg: true });
    assert.deepEqual(r.parametric, { mode: 'webgl2', objects: ['T', 'H', 'n1', 'n2', 'n3'], svg: true });
    // The spec editor remounts plot3d; a bad edit shows the error.
    await p.click('summary');
    await p.fill('#spec', '{"objects":[{"type":"graph","z":"x*y"}],"controls":["projection"]}');
    await p.click('#apply');
    await p.waitForFunction(() => scenes.plot3d.inspect().mode !== 'pending');
    assert.deepEqual(Object.keys((await p.evaluate(() => scenes.plot3d.inspect())).objects), ['graph1']);
    await p.fill('#spec', '{"objects":[{"type":"bogus"}]}');
    await p.click('#apply');
    assert.match(await p.textContent('#plot3d [role=alert]'), /Unknown object type “bogus”/);
    assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 1, 'only the parametric board is left');
    await p.fill('#spec', '{"objects":[');
    await p.click('#apply');
    assert.match(await p.textContent('#spec-error'), /not valid JSON/);
    assert.deepEqual(p.errors, []);
});
