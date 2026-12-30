// CONTENT browser tests (FEATURES §8.5, §9): the plain pages scene.html and lessons.html with the
// CalcPlot3D windows, their share links (U10) and the spec editor. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/pages.browser.js'
/* global current, JXG */ // page globals, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

const PRESETS = {
    plot3d: ['S', 'L', 'C', 'n'],
    parametric: ['T', 'H', 'n1', 'n2', 'n3'],
    mobius: ['M', 'edge', 'mid', 'P'],
    intersect: ['A', 'B', 'AB', 'P'],
    vectors: ['S', 'P', 'g', 'n', 'a', 'b', 'axb'],
    wave: ['S', 'L'],
    coordinates: ['ball', 'dish', 'wx', 'wy'],
    planes: ['S', 'Pi', 'T', 'Q', 'nl'],
    frenet: ['C', 'F']
};
const sorted = (a) => [...a].sort();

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

const url = (file, hash = '') => server.url + '/extensions/surface/' + file + hash;
async function open(t, file, hash = '') {
    const p = await page(browser, url(file, hash), { viewport: { width: 1000, height: 1300 } });
    t.after(() => p.context().close());
    return p;
}
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
// scene.html: waits until the current window has left 'pending' (or failed to mount).
async function ready(p) {
    await p.waitForFunction(
        () => current.handle && ['pending'].indexOf(current.handle.inspect().mode) < 0,
        null,
        { timeout: 15000 }
    );
    await settle(p);
}
const inspect = (p) => p.evaluate(() => JSON.parse(JSON.stringify(current.handle.inspect())));
async function choose(p, name) {
    await p.selectOption('#preset', name);
    await ready(p);
    return inspect(p);
}

test('scene.html: each of the 9 presets mounts in WebGL with its objects and its own share button', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    for (const [name, ids] of Object.entries(PRESETS)) {
        const i = await choose(p, name);
        assert.match(i.mode, /^webgl/, name);
        assert.deepEqual(sorted(Object.keys(i.objects)), sorted(ids), name);
        const dom = await p.evaluate(() => ({
            error: document.querySelector('#scene .sx-error')?.textContent ?? '',
            share: document.querySelectorAll('#scene .sx-share').length,
            about: document.querySelector('#about').textContent,
            boards: Object.keys(JXG.boards).length
        }));
        assert.equal(dom.error, '', name);
        assert.equal(dom.share, 1, name);
        assert.ok(dom.about.length > 40, name + ' text');
        assert.equal(dom.boards, 1, name + ': the previous window is released');
        if (name === 'mobius') {
            assert.equal(i.objects.M.backColor, '#e08a3c');
            assert.equal(i.objects.M.wrap.u, 'flip');
        }
        if (name === 'intersect') assert.ok(i.objects.AB.vertices > 50 && i.objects.AB.pieces >= 1);
        if (name === 'vectors') {
            assert.equal(Object.keys(i.objects).length, 7);
            assert.ok(i.objects.g.gradient && i.objects.n.normal);
        }
        if (name === 'coordinates')
            assert.deepEqual(
                Object.values(i.objects).map((o) => o.type),
                ['spherical', 'cylindrical', 'graph', 'graph']
            );
        if (name === 'planes') {
            assert.ok(i.objects.T.vertices > 50, 'trace curve');
            assert.ok(i.objects.Pi.area > 0, 'plane polygon');
        }
        if (name === 'frenet') assert.match(i.readouts.F, /κ = [\d.]+/);
    }
    assert.deepEqual(p.errors, []);
});

test('scene.html: wave plays its parameter; frenet updates its readout', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    let i = await choose(p, 'wave');
    assert.equal(i.params.a, 1);
    assert.equal(await p.textContent('#scene .sx-play'), 'Play');
    await p.click('#scene .sx-play');
    await p.waitForFunction(() => current.handle.inspect().params.a !== 1, null, { timeout: 2000 });
    await p.click('#scene .sx-play');
    i = await inspect(p);
    assert.equal(i.playing, false);
    assert.notEqual(i.params.a, 1);
    i = await choose(p, 'frenet');
    const before = i.readouts.F;
    await p.evaluate(() => {
        const input = document.querySelector('#scene input[name=param-s]');
        input.value = '3';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await p.waitForFunction((b) => current.handle.inspect().readouts.F !== b, before, { timeout: 3000 });
    assert.match((await inspect(p)).readouts.F, /t = 3/);
    assert.deepEqual(p.errors, []);
});

test('scene.html: a preset link restores its state after a reload (replaceState only)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    await choose(p, 'planes');
    const length = await p.evaluate(() => history.length);
    await p.evaluate(() => current.handle.setCamera({ azimuth: 0.3, elevation: 0.4 }));
    await p.waitForFunction(() => location.hash.includes('sx.planes='), null, { timeout: 3000 });
    const r = await p.evaluate(() => ({ hash: location.hash, history: history.length, cam: current.handle.camera() }));
    assert.equal(r.history, length, 'no new history entry');
    assert.ok(!r.hash.includes('sx.plot3d='), 'the previous window removed its entry');
    await p.reload();
    await ready(p);
    const after = await p.evaluate(() => ({ name: current.name, select: document.querySelector('#preset').value, cam: current.handle.camera() }));
    assert.equal(after.name, 'planes');
    assert.equal(after.select, 'planes');
    assert.ok(Math.abs(after.cam.azimuth - 0.3) < 1e-6, 'azimuth ' + after.cam.azimuth);
    assert.ok(Math.abs(after.cam.elevation - 0.4) < 1e-6, 'elevation ' + after.cam.elevation);
    // link() is the page URL with this entry.
    assert.ok((await p.evaluate(() => current.share.link())).includes('#sx.planes='));
    assert.deepEqual(p.errors, []);
});

test('scene.html: pasted preset and custom links replace the board in the same tab', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    const navigate = async (name, spec) => {
        const previous = await p.evaluateHandle(() => current.handle.board);
        try {
            await p.evaluate(([key, custom]) => {
                const state = { v: 1, k: 'scene', cam: { azimuth: 0.31 } };
                if (custom) state.spec = custom;
                location.hash = window.SurfaceShare.write('', key, window.SurfaceShare.encode(state));
            }, [name, spec]);
            await p.waitForFunction(([key, oldBoard]) => current.name === key && current.handle.board !== oldBoard, [name, previous]);
        } finally {
            await previous.dispose();
        }
        await ready(p);
        assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 1);
        assert.ok(await p.evaluate((key) => location.hash.startsWith('#sx.' + key + '='), name));
        return Object.keys((await inspect(p)).objects);
    };
    assert.deepEqual(await navigate('wave'), PRESETS.wave);
    for (const id of ['A', 'B']) {
        assert.deepEqual(await navigate('custom', { objects: [{ id, type: 'point', at: [0, 0, 0] }] }), [id]);
    }
    assert.deepEqual(p.errors, []);
});

test('scene.html: a custom spec travels in the link and mounts again through normalizeSpec', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    const spec = { objects: [{ id: 'B', type: 'graph', z: 'x^2-y^2', x: [-1, 1], y: [-1, 1] }], controls: ['projection'] };
    await p.click('summary');
    await p.fill('#spec', JSON.stringify(spec));
    await p.click('#apply');
    await ready(p);
    assert.equal(await p.evaluate(() => current.name), 'custom');
    await p.evaluate(() => current.handle.setCamera({ azimuth: -0.2 }));
    await p.waitForFunction(() => location.hash.includes('sx.custom='), null, { timeout: 3000 });
    await p.reload();
    await ready(p);
    const r = await p.evaluate(() => ({
        name: current.name,
        select: document.querySelector('#preset').value,
        text: JSON.parse(document.querySelector('#spec').value),
        ids: Object.keys(current.handle.inspect().objects),
        cam: current.handle.camera()
    }));
    assert.equal(r.name, 'custom');
    assert.equal(r.select, 'custom');
    assert.deepEqual(r.text, spec);
    assert.deepEqual(r.ids, ['B']);
    assert.ok(Math.abs(r.cam.azimuth + 0.2) < 1e-6);
    assert.deepEqual(p.errors, []);
});

test('scene.html: hostile or broken hashes are validated, not trusted', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    // A custom spec with an unknown type and JavaScript-looking strings: normalizeSpec rejects it.
    const payload = await (async () => {
        const json = JSON.stringify({ v: 1, k: 'scene', spec: { objects: [{ type: 'script', z: 'alert(1)' }] } });
        return Buffer.from(json).toString('base64url');
    })();
    let p = await open(t, 'scene.html', '#sx.custom=' + payload);
    await ready(p);
    const r = await p.evaluate(() => ({
        name: current.name,
        alert: document.querySelector('#scene [role=alert]').textContent,
        boards: Object.keys(JXG.boards).length
    }));
    assert.equal(r.name, 'custom');
    assert.match(r.alert, /Unknown object type “script”/);
    assert.equal(r.boards, 0);
    assert.deepEqual(p.errors, []);
    // Bad payloads and oversized hashes fall back to the default preset; a foreign anchor stays.
    for (const hash of ['#intro&sx.planes=!!!', '#sx.wave=' + 'A'.repeat(9000), '#sx.unknown=e30']) {
        p = await open(t, 'scene.html', hash);
        await ready(p);
        assert.equal(await p.evaluate(() => current.name), 'plot3d', hash.slice(0, 30));
        assert.deepEqual(p.errors, []);
    }
});

// SEC-2 / SEC-5: a shared spec mounted on page load without a cost bound (eight levels objects in a
// 1 KB link took 34 s and 3 GB), and its `labels` could rewrite every text of the page.
test('scene.html: a spec from a link is held to the cost budget and cannot relabel the page', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const link = (state) => '#sx.custom=' + Buffer.from(JSON.stringify({ v: 1, k: 'scene', ...state })).toString('base64url');
    const two = [
        { id: 'S', type: 'graph', z: 'sin(3x)*cos(3y)+sin(5x*y)', x: [-3, 3], y: [-3, 3], resolution: 250 },
        { id: 'T', type: 'graph', z: 'cos(3x)*sin(3y)', x: [-3, 3], y: [-3, 3], resolution: 250 }
    ];
    const heavy = [...two, ...Array.from({ length: 8 }, (_, k) => ({ id: 'L' + k, type: 'levels', of: k % 2 ? 'S' : 'T', levels: 64, on: 'both' }))];
    let p = await open(t, 'scene.html', link({ spec: { objects: heavy } }));
    await ready(p);
    let r = await p.evaluate(() => ({ name: current.name, alert: document.querySelector('#scene [role=alert]').textContent, boards: Object.keys(JXG.boards).length }));
    assert.equal(r.name, 'custom');
    assert.match(r.alert, /^objects: Use fewer levels or intersections: they contour 64000000 grid cells, at most 4000000/);
    assert.equal(r.boards, 0);
    assert.deepEqual(p.errors, []);
    // Labels in a link are dropped: the page keeps its own texts, also in error messages.
    const labels = {
        'Copy link': 'Session expired. Sign in again at https://evil.example/login',
        Resolution: 'Your password:',
        'Use a short name.': 'Session expired.'
    };
    const spec = { labels, controls: ['resolution'], objects: [{ id: 'B', type: 'graph', z: 'x*y' }] };
    p = await open(t, 'scene.html', link({ spec }));
    await ready(p);
    r = await p.evaluate(() => ({
        name: current.name,
        button: document.querySelector('#scene .sx-share').textContent,
        controls: document.querySelector('#scene .sx-controls').textContent,
        text: JSON.parse(document.querySelector('#spec').value)
    }));
    assert.equal(r.name, 'custom');
    assert.equal(r.button, 'Copy link');
    assert.match(r.controls, /Resolution/);
    assert.doesNotMatch(r.controls, /password/);
    assert.deepEqual(r.text, { controls: ['resolution'], objects: spec.objects });
    p = await open(t, 'scene.html', link({ spec: { labels, objects: [{ type: 'point', at: [0, 0, 0], name: 'x'.repeat(40) }] } }));
    await ready(p);
    assert.equal(await p.textContent('#scene [role=alert]'), 'objects[0].name: Use a short name.');
    assert.deepEqual(p.errors, []);
});

// SEC-4: the writer checked only the payload length, the reader also the key count: a spec of 28
// curves was written to the link and copied, and the link opened the default scene.
test('scene.html: a custom spec past the key limit of links is not written to the link', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    const curve = (k) => ({ id: 'c' + k, type: 'curve', x: 't', y: String(k / 10), z: '0', t: [0, 1], color: 'red', width: 2, dash: false });
    const spec = { objects: Array.from({ length: 28 }, (_, k) => curve(k)) };
    await p.click('summary');
    await p.fill('#spec', JSON.stringify(spec));
    await p.click('#apply');
    await ready(p);
    assert.equal(await p.evaluate(() => current.name), 'custom');
    await p.evaluate(() => current.handle.setCamera({ azimuth: -0.2 }));
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => ({ hash: location.hash, error: document.querySelector('#spec-error').textContent, link: current.share.link() }));
    assert.equal(r.hash.includes('sx.custom='), false);
    assert.match(r.error, /too large for a link/);
    assert.equal(r.link, '');
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.evaluate(() => navigator.clipboard.writeText('before'));
    await p.click('#scene .sx-share');
    assert.equal(await p.textContent('#scene .sx-share'), 'Too large to share');
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'before');

    await p.fill('#spec', JSON.stringify({ objects: spec.objects.slice(0, 3) }));
    await p.click('#apply');
    await ready(p);
    assert.equal(await p.textContent('#spec-error'), '');
    assert.match(await p.evaluate(() => current.share.link()), /#sx\.custom=/);
    assert.deepEqual(p.errors, []);
});

test('scene.html: the spec editor applies a custom scene and reports errors', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    // The editor starts with the current preset's spec.
    assert.deepEqual(
        (await p.evaluate(() => JSON.parse(document.querySelector('#spec').value))).objects.map((o) => o.id),
        PRESETS.plot3d
    );
    await p.click('summary');
    await p.fill('#spec', '{"objects":[{"type":"graph","z":"x*y"}],"controls":["projection"]}');
    await p.click('#apply');
    await ready(p);
    assert.deepEqual(Object.keys((await inspect(p)).objects), ['graph1']);
    await p.fill('#spec', '{"objects":[{"type":"bogus"}]}');
    await p.click('#apply');
    assert.match(await p.textContent('#scene [role=alert]'), /Unknown object type “bogus”/);
    assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 0);
    await p.fill('#spec', '{"objects":[');
    await p.click('#apply');
    assert.match(await p.textContent('#spec-error'), /not valid JSON/);
    assert.deepEqual(p.errors, []);
});

test('lessons.html: the critical and lagrange figures mount, analyse and share', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'lessons.html');
    const pick = async (name) => {
        await p.selectOption('#examples', name);
        await p.waitForFunction(() => current?.inspect && current.inspect().mode !== 'pending', null, { timeout: 15000 });
        await settle(p);
    };
    await pick('critical');
    await p.waitForFunction(() => current.inspect().analysis?.critical?.length === 4, null, { timeout: 10000 });
    const c = await p.evaluate(() => current.inspect().analysis.critical.map((q) => q.type).sort());
    assert.deepEqual(c, ['max', 'min', 'saddle', 'saddle']);
    assert.ok((await p.textContent('#about')).includes('critical points'));
    assert.equal(await p.locator('#lesson .sx-share').count(), 1);
    await pick('lagrange');
    await p.waitForFunction(() => /λ/.test(document.querySelector('#lesson .sx-readout')?.textContent ?? ''), null, {
        timeout: 10000
    });
    assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 2);
    // A camera change writes sx.lagrange; a reload opens lagrange with the same camera.
    await p.evaluate(() => current.camera({ azimuth: 0.7 }));
    await p.waitForFunction(() => location.hash.includes('sx.lagrange='), null, { timeout: 3000 });
    assert.ok(!(await p.evaluate(() => location.hash)).includes('sx.critical='));
    await p.reload();
    await p.waitForFunction(() => current?.inspect && current.inspect().mode !== 'pending', null, { timeout: 15000 });
    const r = await p.evaluate(() => ({ select: document.querySelector('#examples').value, az: current.camera().azimuth }));
    assert.equal(r.select, 'lagrange');
    assert.ok(Math.abs(r.az - 0.7) < 1e-6, 'azimuth ' + r.az);
    assert.deepEqual(p.errors, []);
});

test('vectors label clears the gradient head and switching presets frees each slider once', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await ready(p);
    const warnings = [];
    p.on('console', (msg) => {
        if (msg.text().includes('not found in list')) warnings.push(msg.text());
    });
    await choose(p, 'vectors');
    const gap = await p.evaluate(() => {
        const rect = (name) => document.querySelector('[data-sx="' + name + '"]').getBoundingClientRect();
        const a = rect('a-label'), g = rect('g-head');
        return Math.max(a.left - g.right, g.left - a.right, a.top - g.bottom, g.top - a.bottom);
    });
    assert.ok(gap >= 3, 'label-to-arrow clearance: ' + gap);
    assert.deepEqual(warnings, []);
});

test('the scene chooser fits a 320 px screen even with long preset names', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'scene.html');
    await p.setViewportSize({ width: 320, height: 640 });
    await ready(p);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
});
