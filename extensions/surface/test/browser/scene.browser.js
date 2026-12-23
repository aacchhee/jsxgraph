// WP6 browser tests: SurfaceScene (scene.js, C12) and scene.html. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/scene.browser.js'
/* global JXG, SurfaceScene, scene, current */ // page globals, read inside page.evaluate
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
        window.changes = 0;
        scene.onChange(() => window.changes++);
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
    // A11Y-2: the glider G is a tab stop, so the view is a group (it also holds the announcer).
    assert.deepEqual(dom.children, ['sx-view[group]', 'sx-controls', 'sx-error[alert]']);
    assert.deepEqual(dom.tags, [true, true, true, true, true, true]);
    assert.ok(dom.helix > 100, 'helix drawn');
    assert.deepEqual(dom.labels.sort(), ['A', 'G']);
    assert.deepEqual(dom.controls, ['resolution', 'zclip', 'opacity', 'projection']);
    assert.equal(dom.gl, 'webgl2');
    assert.equal(dom.role, 'group');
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
    assert.ok(Math.abs(az - (i.camera.azimuth + 0.12)) < 1e-9, az);
    const after = await p.evaluate(() => {
        scene.destroy();
        return { boards: Object.keys(JXG.boards).length, live: JXG.GL3D.GLBudget.live(), html: document.querySelector('#scene').innerHTML };
    });
    assert.deepEqual(after, { boards: 0, live: 0, html: '' });
    noErrors(p);
});

for (const [trackball, bank] of [[false, 0], [true, 0], [true, 2.1], [true, -Math.PI + 0.05]]) {
    test(`scene keys and pointer move the near point together (trackball ${trackball}, bank ${bank})`, async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const p = await open(t, { ...SPEC, camera: { trackball } });
        const view = p.locator('#scene .sx-view');
        if (bank) {
            await p.evaluate((bank) => scene.setCamera({ bank }), bank);
            await settle(p);
        }
        // Fixed point A is on the near side of the bowl at the initial orientation.
        const frontX = async () => (await p.locator('#scene [data-sx="A"]').boundingBox()).x;
        const start = await frontX();
        await view.press('ArrowRight');
        await settle(p);
        const keyed = await frontX();
        assert.ok(keyed > start, `ArrowRight moved A from ${start} to ${keyed}`);
        await view.press('ArrowLeft');
        await settle(p);
        assert.ok(Math.abs((await frontX()) - start) < 0.5, 'ArrowLeft brings A back');
        assert.ok(Math.abs((await inspect(p)).camera.bank - bank) < 1e-9, 'keys preserve bank');
        const b = await view.boundingBox();
        const x = b.x + b.width / 2, y = b.y + b.height / 2;
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + 30, y, { steps: 6 });
        await p.mouse.up();
        await settle(p);
        const dragged = await frontX();
        assert.ok(dragged > start, `right drag moved A from ${start} to ${dragged}`);
        noErrors(p);
    });
}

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

test('destroying an old error handle leaves its replacement scene mounted', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { objects: [{ type: 'unknown' }] });
    const connected = await p.evaluate(() => {
        const root = document.querySelector('#scene');
        const current = SurfaceScene.mount(root, { objects: [{ type: 'graph', z: 'x+y' }] });
        scene.destroy();
        const alive = root.contains(current.board.containerObj);
        current.destroy();
        return alive;
    });
    assert.equal(connected, true);
    noErrors(p);
});

test('scene.html mounts the plot3d and parametric presets in its one window', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    // scene.html is one window (FEATURES §8.5): the page global is current = {name, handle, share}.
    const p = await page(browser, server.url + '/extensions/surface/scene.html', { viewport: { width: 1000, height: 1700 } });
    t.after(() => p.context().close());
    const shown = async (name) => {
        await p.waitForFunction(
            (n) => typeof current !== 'undefined' && current.name === n && current.handle && current.handle.inspect().mode !== 'pending',
            name,
            { timeout: 15000 }
        );
        await settle(p);
        return p.evaluate(() => {
            const i = current.handle.inspect();
            return { mode: i.mode, objects: Object.keys(i.objects), svg: !!document.querySelector('#scene .sx-view svg') };
        });
    };
    assert.deepEqual(await shown('plot3d'), { mode: 'webgl2', objects: ['S', 'L', 'C', 'n'], svg: true });
    await p.selectOption('#preset', 'parametric');
    assert.deepEqual(await shown('parametric'), { mode: 'webgl2', objects: ['T', 'H', 'n1', 'n2', 'n3'], svg: true });
    assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 1, 'switching presets frees the old board');
    // The spec editor mounts a custom scene; a bad edit shows the error.
    await p.click('summary');
    await p.fill('#spec', '{"objects":[{"type":"graph","z":"x*y"}],"controls":["projection"]}');
    await p.click('#apply');
    assert.deepEqual((await shown('custom')).objects, ['graph1']);
    await p.fill('#spec', '{"objects":[{"type":"bogus"}]}');
    await p.click('#apply');
    assert.match(await p.textContent('#scene [role=alert]'), /Unknown object type “bogus”/);
    await p.fill('#spec', '{"objects":[');
    await p.click('#apply');
    assert.match(await p.textContent('#spec-error'), /not valid JSON/);
    assert.deepEqual(p.errors, []);
});

test('phone width: tick labels stay inside the view and do not overlap (label pad, label stride)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    // A tall equal-aspect box (the frenet window) and a flat one with five z ticks (the mobius
    // window), in a 325 px wide figure as on a 390 px phone.
    const specs = [
        {
            box: [[-1, 3], [-2, 2], [-2.5, 2.5]],
            boxAspect: 'equal',
            objects: [{ id: 'C', type: 'curve', x: '1+cos(t)', y: 'sin(t)', z: '2sin(t/2)', t: [0, '4pi'] }]
        },
        {
            boxAspect: 'equal',
            camera: { azimuth: -0.9, elevation: 0.62 },
            objects: [{ id: 'M', type: 'parametric', x: '(2+v*cos(u/2))*cos(u)', y: '(2+v*cos(u/2))*sin(u)', z: 'v*sin(u/2)', u: [0, '2pi'], v: [-0.8, 0.8] }]
        }
    ];
    for (const spec of specs) {
        const p = await open(t, spec);
        await p.evaluate(() => {
            document.querySelector('#scene').style.width = '325px';
            window.dispatchEvent(new Event('resize'));
        });
        await p.waitForTimeout(400);
        await settle(p);
        const r = await p.evaluate(() => {
            const v = document.querySelector('#scene .sx-view'),
                R = v.getBoundingClientRect(),
                shown = [...v.querySelectorAll('.JXGtext')]
                    .filter((n) => getComputedStyle(n).visibility !== 'hidden' && n.style.display !== 'none' && n.textContent.trim())
                    .map((n) => [n.textContent, n.getBoundingClientRect()])
                    .filter(([, b]) => b.width > 0);
            const outside = shown.filter(([, b]) => b.left < R.left - 0.5 || b.right > R.right + 0.5 || b.top < R.top - 0.5 || b.bottom > R.bottom + 0.5).map(([s]) => s);
            const overlaps = [];
            for (let i = 0; i < shown.length; i++)
                for (let j = i + 1; j < shown.length; j++) {
                    const a = shown[i][1],
                        b = shown[j][1];
                    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5)
                        overlaps.push([shown[i][0], shown[j][0]]);
                }
            return { width: Math.round(R.width), labels: shown.length, outside, overlaps, z: scene.inspect().ticks[2].length };
        });
        assert.ok(r.width <= 330 && r.labels >= 6, JSON.stringify(r));
        assert.deepEqual(r.outside, [], JSON.stringify(r));
        assert.deepEqual(r.overlaps, [], JSON.stringify(r));
        noErrors(p);
    }
});

// ---------------------------------------------------------------------------------- SCENE_CORE
// Fix a (nice ticks), fix g (drag scales), readouts (ctx.readout) and parameter errors.

test('nice ticks: inspect().ticks, the axis labels (nb decimal comma) and the auto box', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const auto = await open(t, { objects: [{ id: 'S', type: 'graph', z: 'sin(x)*cos(y)+1', x: [-3, 3], y: [-3, 3] }] });
    const a = await inspect(auto);
    assert.deepEqual(a.box, [
        [-3, 3],
        [-3, 3],
        [0, 2]
    ]);
    assert.deepEqual(a.ticks, [
        [-2, 0, 2],
        [-2, 0, 2],
        [0, 0.5, 1, 1.5, 2]
    ]);
    const nb = await open(t, {
        locale: 'nb',
        box: [
            [-1, 1],
            [-1, 1],
            [-0.3, 0.05]
        ],
        objects: [{ id: 'S', type: 'graph', z: '0.05-0.3(x^2+y^2)/2', x: [-1, 1], y: [-1, 1] }]
    });
    const i = await inspect(nb);
    assert.deepEqual(i.ticks, [
        [-1, -0.5, 0, 0.5, 1],
        [-1, -0.5, 0, 0.5, 1],
        [-0.3, -0.2, -0.1, 0]
    ]);
    const labels = await nb.evaluate(() => [...document.querySelectorAll('#scene .sx-view svg text')].map((n) => n.textContent));
    for (const text of ['−0,5', '0,5', '−0,3', '−0,2', '−0,1']) assert.ok(labels.includes(text), text + ' in ' + labels.join(' '));
    assert.ok(!labels.some((s) => /\d\.\d/.test(s)), 'no decimal points in nb');
    noErrors(nb);
});

test('drags lower the GL render and pick scales; a glider dragged at low scales ends on the surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    assert.deepEqual((await inspect(p)).gl, { renderScale: 1, pickScale: 1 });
    const box = await p.locator('#scene .sx-view').boundingBox();
    // Sample in the move handler. A round trip to the test runner can exceed IDLE.
    await p.evaluate(() => {
        window.moveScales = [];
        document.querySelector('#scene .sx-view').addEventListener('pointermove', (e) => {
            if (e.buttons) window.moveScales.push(scene.inspect().gl);
        });
    });
    // A rotation: low scales while the pointer is down, full scales after pointerup.
    await p.mouse.move(box.x + 60, box.y + 60);
    await p.mouse.down();
    await p.mouse.move(box.x + 90, box.y + 70, { steps: 3 });
    const during = await p.evaluate(() => window.moveScales.at(-1));
    await p.mouse.up();
    await settle(p);
    const after = (await inspect(p)).gl;
    assert.deepEqual(during, { renderScale: 0.5, pickScale: 0.25 });
    assert.deepEqual(after, { renderScale: 1, pickScale: 1 });
    // 150 ms without moves restores them too, with the pointer still down.
    await p.mouse.move(box.x + 60, box.y + 60);
    await p.mouse.down();
    await p.mouse.move(box.x + 70, box.y + 64);
    await p.waitForFunction(() => scene.inspect().gl.pickScale === 1);
    assert.deepEqual((await inspect(p)).gl, { renderScale: 1, pickScale: 1 });
    await p.mouse.up();
    // A glider drag at the low scales.
    const g = await p.evaluate(() => {
        const i = scene.inspect();
        return i.project(i.objects.G.xyz);
    });
    await p.evaluate(() => (window.moveScales = []));
    await p.mouse.move(box.x + g[0], box.y + g[1]);
    await p.mouse.down();
    for (let k = 1; k <= 6; k++) {
        await p.mouse.move(box.x + g[0] - 6 * k, box.y + g[1] + 3 * k);
    }
    await p.mouse.up();
    await settle(p);
    const end = await inspect(p);
    const seen = await p.evaluate(() => window.moveScales.map((gl) => gl.pickScale));
    assert.ok(seen.length && seen.every((s) => s === 0.25), JSON.stringify(seen));
    assert.deepEqual(end.gl, { renderScale: 1, pickScale: 1 });
    const [x, y, z] = end.objects.G.xyz;
    assert.ok(Math.hypot(x - 0.5, y + 0.5) > 0.1, 'the glider moved: ' + end.objects.G.xyz);
    assert.ok(Math.abs(z - (x * x + y * y)) < 1e-9, 'on the bowl: ' + end.objects.G.xyz);
    noErrors(p);
});

// ESM sources (A1.6): a probe type registered in the module registry calls ctx.readout.
const ESM_HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #scene{width:560px}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>
<script type="module">
import { mount } from '/extensions/surface/scene.js';
import { TYPES } from '/extensions/surface/scene-objects/index.js';
// A readout of the parameter value; ids and texts as a frame or analysis type would write them.
TYPES.set('probe', {
    type: 'probe',
    provides: [],
    phase: 2,
    keys: ['value'],
    normalize(o, v, { path }) {
        return { value: v.constant(o.value, path + '.value') };
    },
    build(o, ctx) {
        ctx.readout(o.id, ctx.tr('Curvature') + ' κ = ' + ctx.fmt(o.value));
        window.ctxKeys = Object.keys(ctx).sort();
        window.ctxBox = ctx.box();
        return null;
    },
    update(el, o, ctx) {
        ctx.readout(o.id, o.value > 1.5 ? null : ctx.tr('Curvature') + ' κ = ' + ctx.fmt(o.value));
        ctx.refresh();
        return el;
    }
});
window.mountESM = mount;
window.esmReady = true;
</script>`;

test('ctx.readout writes .sx-readout paragraphs below the controls; ctx has params, box and refresh', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, null);
    t.after(() => p.context().close());
    await p.route('**/__esm.html', (r) => r.fulfill({ contentType: 'text/html', body: ESM_HTML }));
    await p.goto(server.url + '/__esm.html');
    await p.waitForFunction(() => window.esmReady === true);
    await p.evaluate(() => {
        window.scene = window.mountESM(document.querySelector('#scene'), {
            locale: 'nb',
            labels: { Curvature: 'Krumning' },
            params: [{ name: 'k', min: 0, max: 2, value: 0.5, step: 0.25 }],
            controls: ['projection'],
            objects: [
                { id: 'S', type: 'graph', z: 'x^2+y^2', x: [-1, 1], y: [-1, 1] },
                { id: 'R', type: 'probe', value: 'k' }
            ]
        });
    });
    await p.waitForFunction(() => scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    const read = () =>
        p.evaluate(() => ({
            readouts: scene.inspect().readouts,
            nodes: [...document.querySelectorAll('#scene .sx-readout')].map((n) => [n.dataset.for, n.getAttribute('aria-live'), n.textContent]),
            last: document.querySelector('#scene .sx-controls').lastElementChild.className
        }));
    const first = await read();
    assert.deepEqual(first.readouts, { R: 'Krumning κ = 0,5' });
    assert.deepEqual(first.nodes, [['R', null, 'Krumning κ = 0,5']]);
    assert.equal(first.last, 'sx-readout', 'below the controls');
    const ctx = await p.evaluate(() => ({ keys: window.ctxKeys, box: window.ctxBox }));
    for (const k of ['params', 'readout', 'box', 'refresh', 'tr', 'fmt', 'element', 'spec']) assert.ok(ctx.keys.includes(k), k);
    assert.equal(ctx.box.length, 3);
    await p.evaluate(() => scene.params().set('k', 1.25));
    assert.deepEqual((await read()).nodes, [['R', null, 'Krumning κ = 1,25']], 'immediate when not playing');
    await p.evaluate(() => scene.params().set('k', 2));
    const gone = await read();
    assert.deepEqual([gone.readouts, gone.nodes], [{}, []], 'null removes the paragraph');
    assert.deepEqual(p.errors, []);
});

test('scene axes preserve fractional steps at large offsets', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        box: [[-1, 1], [-1, 1], [100, 101]],
        objects: [{ type: 'graph', z: '100.5+x*y/4', x: [-1, 1], y: [-1, 1] }]
    });
    const labels = await p.locator('#scene .sx-view svg text').allTextContents();
    for (const z of ['100', '100.25', '100.5', '100.75', '101']) assert.ok(labels.includes(z), labels.join(' '));
});

test('scene sliders expose clip height, off state and opacity percentage', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { box: [[-1, 1], [-1, 1], [0, 2]], controls: ['zclip', 'opacity'],
        objects: [{ type: 'graph', z: 'x*y', opacity: 0.75 }] });
    const clip = p.locator('[name=zclip]'), opacity = p.locator('[name=opacity]');
    assert.equal(await clip.getAttribute('aria-valuetext'), 'off');
    assert.equal(await opacity.getAttribute('aria-valuetext'), '75%');
    await clip.fill('25');
    await opacity.fill('0.5');
    assert.equal(await clip.getAttribute('aria-valuetext'), 'z ≤ 0.5');
    assert.equal(await opacity.getAttribute('aria-valuetext'), '50%');
});

test('scene.html follows pasted preset and custom links in the same tab', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    t.after(() => p.context().close());
    const navigate = (key, state) => p.evaluate(([name, value]) => new Promise((resolve) => {
        window.addEventListener('hashchange', () => resolve([current.name, Object.keys(current.handle.inspect().objects)]), { once: true });
        location.hash = window.SurfaceShare.write('', name, window.SurfaceShare.encode(value));
    }), [key, state]);
    const state = { v: 1, k: 'scene', cam: { azimuth: 0.31 } };
    assert.equal((await navigate('wave', state))[0], 'wave');
    for (const id of ['A', 'B']) {
        const spec = { objects: [{ id, type: 'point', at: [0, 0, 0] }] };
        assert.deepEqual(await navigate('custom', { ...state, spec }), ['custom', [id]]);
        assert.ok(await p.evaluate(() => location.hash.startsWith('#sx.custom=')));
    }
    noErrors(p);
});

test('scene sliders distinguish every year, including the spoken value', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        params: [{ name: 'a', min: 2000, max: 2030, step: 1, value: 2000 }],
        objects: [{ id: 'S', type: 'graph', z: 'x/a' }]
    });
    const labels = await p.locator('[name=param-a]').evaluate((input) =>
        Array.from({ length: 31 }, (_, k) => {
            input.value = 2000 + k;
            input.dispatchEvent(new Event('input'));
            return [input.parentElement.querySelector('output').textContent, input.getAttribute('aria-valuetext')];
        })
    );
    assert.equal(new Set(labels.map(([text]) => text)).size, 31);
    for (const [k, [text, spoken]] of labels.entries()) {
        assert.equal(text, String(2000 + k));
        assert.ok(spoken.endsWith(text));
    }
});

test('mount accepts a selector and releases the previous scene', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, SPEC);
    assert.equal(await p.evaluate(() => {
        const h = (window.SurfaceScene ?? JXG.SurfaceScene).mount('#scene', { objects: [{ type: 'graph', z: 'x+y' }] });
        return !!h.view && document.querySelectorAll('#scene .sx-view').length === 1;
    }), true);
    noErrors(p);
});

test('a wireframe fallback explains why the shading is missing', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = { objects: [{ type: 'graph', z: 'x+y' }] };
    const p = await open(t, spec);
    assert.doesNotMatch(await p.locator('#scene').innerText(), /wireframe/i);
    await p.evaluate((s) => {
        const context = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type.includes('webgl') ? null : context.call(this, type, ...args);
        };
        window.scene = (window.SurfaceScene ?? JXG.SurfaceScene).mount(document.querySelector('#scene'), s);
    }, spec);
    await p.waitForFunction(() => scene.inspect().mode === 'cpu', null, { timeout: 5000 });
    assert.match(await p.locator('#scene').innerText(), /WebGL.*wireframe/);
});

test('a throwing observer cannot block answer or share notifications', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        objects: [
            { type: 'graph', id: 'S', z: 'x*y' },
            { type: 'point', id: 'P', at: { on: 'S', uv: [0, 0] } }
        ]
    });
    await p.evaluate(() => {
        window.received = [];
        for (const event of ['onChange', 'onShareChange']) {
            scene[event](() => { throw Error('listener failed'); });
            scene[event](() => window.received.push(event));
        }
    });
    await p.locator('.sx-glider').press('ArrowRight');
    await settle(p);
    assert.deepEqual(await p.evaluate(() => window.received), ['onChange', 'onShareChange']);
});

test('playback pauses when an ancestor hides the scene', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        params: [{ name: 'a', min: 0, max: 1, value: 0.5, animate: true }],
        objects: [{ type: 'graph', z: 'a*x' }]
    });
    await p.evaluate(() => scene.play());
    await settle(p);
    assert.equal((await inspect(p)).playing, true);
    await p.evaluate(() => { document.querySelector('#scene').style.display = 'none'; });
    await settle(p);
    assert.equal((await inspect(p)).playing, false);
});

test('readouts announce the final slider value once after a pause', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        params: [{ name: 's', min: 0, max: 6, value: 1, step: 0.05, animate: true }],
        objects: [
            { id: 'C', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't/4', t: [0, 6] },
            { type: 'frame', of: 'C', at: 's', length: 0.7 }
        ]
    });
    // Finish the initial announcement before timing a burst of real key events.
    await p.waitForFunction(() => document.querySelector('.sx-controls [aria-live=polite]').textContent);
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await p.evaluate(() => {
        window.spoken = [];
        for (const el of document.querySelectorAll('.sx-controls [aria-live=polite]')) {
            new MutationObserver(() => window.spoken.push(el.textContent)).observe(el, { subtree: true, childList: true });
        }
    });
    // Host load can otherwise leave a genuine 350 ms pause between presses.
    for (let i = 0; i < 4; i++) {
        await p.locator('.sx-params input').press('ArrowRight');
        await p.clock.runFor(100);
    }
    assert.deepEqual(await p.evaluate(() => window.spoken), []);
    await p.clock.runFor(500);
    assert.deepEqual(await p.evaluate(() => window.spoken), [await p.locator('.sx-readout').textContent()]);
    await p.clock.resume();
    await p.evaluate(() => scene.play());
    await p.waitForTimeout(700);
    assert.equal(await p.evaluate(() => window.spoken.length), 1);
});

test('forced colours use the system foreground for axis numbers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { objects: [{ type: 'graph', z: 'x' }] });
    await p.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
    const fills = await p.locator('.sx-view svg text').evaluateAll((nodes) => {
        const sample = document.createElement('span');
        sample.style.color = 'CanvasText';
        document.body.append(sample);
        return nodes.map((node) => getComputedStyle(node).fill === getComputedStyle(sample).color);
    });
    assert.ok(fills.length && fills.every(Boolean));
});

test('a delayed animation frame advances by at most one tenth of a second', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        params: [{ name: 'a', min: 0, max: 10, value: 0, animate: { mode: 'once', period: 10 } }],
        objects: [{ type: 'graph', z: 'a*x' }]
    });
    const [before, after] = await p.evaluate(() => {
        const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
        const queue = new Map();
        let id = 0;
        window.requestAnimationFrame = (fn) => { queue.set(++id, fn); return id; };
        window.cancelAnimationFrame = (key) => queue.delete(key);
        function tick(now) {
            const callbacks = [...queue.values()];
            queue.clear();
            callbacks.forEach((fn) => fn(now));
            return scene.params().get('a');
        }
        try {
            scene.play();
            tick(1000);
            return [tick(1050), tick(6050)];
        } finally {
            scene.pause();
            window.requestAnimationFrame = request;
            window.cancelAnimationFrame = cancel;
        }
    });
    assert.ok(Math.abs(before - 0.05) < 1e-9);
    assert.ok(after > before && after - before <= 0.100000001);
});

test('destroying a scene disconnects its resize observers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const spec = { objects: [{ type: 'graph', z: 'x*y' }] };
    const p = await open(t, spec);
    const [before, after] = await p.evaluate((s) => {
        scene.destroy();
        const active = new Set();
        window.ResizeObserver = class extends ResizeObserver {
            observe(node, options) {
                active.add(this);
                super.observe(node, options);
            }
            disconnect() {
                active.delete(this);
                super.disconnect();
            }
        };
        const handle = (window.SurfaceScene ?? JXG.SurfaceScene).mount(document.querySelector('#scene'), s);
        const count = active.size;
        handle.destroy();
        return [count, active.size];
    }, spec);
    assert.ok(before > 0);
    assert.equal(after, 0);
});

test('releasing the pointer after applying shared coordinates sends no answer', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { objects: [
        { id: 'f', type: 'graph', z: 'x*y' },
        { id: 'P', type: 'point', at: { on: 'f', uv: [0, 0] } }
    ] });
    await p.evaluate(() => {
        window.answers = [];
        scene.onChange((answer) => window.answers.push(answer.points.P));
        scene.applyShareState({ v: 1, k: 'scene', pts: { P: [0.5, 0.25] } });
        scene.view.board.triggerEventHandlers(['up'], [{}]);
    });
    await settle(p);
    assert.deepEqual(await p.evaluate(() => scene.answer().points.P), [0.5, 0.25, 0.125]);
    assert.deepEqual(await p.evaluate(() => window.answers), []);
});

test('graph normals point towards the positive dependent axis', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { objects: [
        { id: 'g', type: 'graph', axis: 'y', y: 'x/2+z/4', x: [-1, 1], z: [-1, 1] },
        { id: 'n', type: 'normal', of: 'g', at: [0, 0] }
    ] });
    const normal = (await inspect(p)).objects.n.normal;
    const expected = [-0.5, 1, -0.25];
    expected.forEach((value, i) => assert.ok(Math.abs(normal[i] - value / Math.hypot(...expected)) < 1e-6));
});

test('clipping surfaces also shortens the displayed intersection', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { box: [[-1, 1], [-1, 1], [-1, 1]], objects: [
        { id: 'A', type: 'graph', z: 'x', x: [-1, 1], y: [-1, 1] },
        { id: 'B', type: 'plane', normal: [0, 1, 0], point: [0, 0, 0] },
        { id: 'I', type: 'intersection', of: ['A', 'B'] }
    ] });
    const length = () => p.evaluate(() => {
        const curve = scene.object('I');
        const { dataX, dataY } = curve.element2D ?? curve;
        const span = (values) => {
            const finite = values.filter(Number.isFinite);
            return Math.max(...finite) - Math.min(...finite);
        };
        return Math.hypot(span(dataX), span(dataY));
    });
    const full = await length();
    await p.evaluate(() => scene.setZClip([-0.25, 0.25]));
    await settle(p);
    assert.ok(Math.abs(await length() / full - 0.25) < 0.02);
});
