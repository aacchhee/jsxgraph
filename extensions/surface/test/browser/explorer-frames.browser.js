// Count completed board updates, independent of the browser's refresh rate.
/* global figure, fig, SurfaceExplorer */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, nextFrame, skipUnlessPlaywright } from './helpers.js';

const parameter = { name: 'a', min: 1, max: 2, value: 1.2, step: 0.01, animate: { period: 4, autoplay: true } };

async function open(t, options) {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await p.evaluate((opts) => {
        figure.destroy();
        window.fig = SurfaceExplorer.mount('#figure', { resolution: 80, ...opts });
    }, options);
    await p.waitForFunction(() => fig.inspect().mode !== 'pending');
    await nextFrame(p);
    return p;
}

test('unused explorer parameters stay idle and retain values across formula edits', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { expression: 'x*y', params: [parameter] });
    const idle = await p.evaluate(async () => {
        const surface = fig.view3d.glLayer().drawables.find((d) => d.kind === 'surface').element;
        const version = surface.version;
        let views = 0, maps = 0;
        fig.board3d.on('update', () => views++);
        fig.mapBoard.on('update', () => maps++);
        fig.play();
        fig.params().set('a', 1.5);
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
        return {
            views, maps, meshes: surface.version - version, steps: surface.mesh().nu,
            playing: fig.inspect().playing, value: fig.shareState().par.a,
            hidden: document.querySelector('.sx-play').hidden && document.querySelector('.sx-params').hidden
        };
    });
    assert.deepEqual(idle, { views: 0, maps: 0, meshes: 0, steps: 80, playing: false, value: 1.5, hidden: true });

    // The same declared controls survive both edits. Only a successful plot changes dependencies.
    const plot = async (source) => {
        await p.fill('[name=formula]', source);
        await p.click('.sx-go');
    };
    await plot('a*x*y');
    await p.waitForFunction(() => fig.inspect().playing && fig.params().get('a') > 1.5);
    await plot('a*');
    assert.equal(await p.evaluate(() => fig.inspect().playing), true);
    await plot('x*y');
    await nextFrame(p);
    assert.deepEqual(await p.evaluate(() => [fig.inspect().playing, document.querySelector('.sx-play').hidden,
        fig.view3d.glLayer().drawables.find((d) => d.kind === 'surface').mesh().nu]), [false, true, 80]);
    assert.deepEqual(p.errors, []);
});

test('the explorer plays a constraint parameter without advancing a hidden parameter', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        expression: 'x*y', params: [parameter, { ...parameter, name: 'b', animate: true }],
        constraint: { g: 'b*x', c: 1 }, overlays: ['constraint']
    });
    const result = await p.evaluate(async () => {
        const path = () => document.querySelector('.sx-map .sx-constraint').getAttribute('d');
        const autoplay = fig.inspect().playing, before = path();
        fig.play();
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
        fig.pause();
        const input = document.querySelector('[name=param-b]');
        return { autoplay, changed: path() !== before, ...fig.inspect().params,
            visible: !input.closest('label').hidden, value: input.getAttribute('aria-valuetext') };
    });
    assert.equal(result.autoplay, false);
    assert.equal(result.a, 1.2);
    assert.ok(result.visible && result.b > 1.2 && result.changed, JSON.stringify(result));
    assert.match(result.value, /^b = /);
    assert.deepEqual(p.errors, []);
});

test('each gradient map frame paints the final field, contours, labels and point together', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        expression: 'a*x^2+y^2', params: [{ ...parameter, animate: true }], overlays: ['gradient', 'direction']
    });
    const r = await p.evaluate(async () => {
        const frame = () => new Promise(requestAnimationFrame);
        const map = document.querySelector('.sx-map'), board = fig.mapBoard, updates = [];
        board.on('update', () => updates.push(board.needsFullUpdate ? 'full' : 'regular'));
        const image = () => map.querySelector('[data-sx=field]').getAttribute('href');
        const labels = () => [...map.querySelectorAll('svg text')].filter((el) =>
            !el.classList.contains('sx-tick') && Number.isFinite(parseFloat(el.textContent)));
        const placements = () => JSON.stringify(labels().map((el) =>
            [el.textContent, el.getAttribute('x'), el.getAttribute('y')]));
        const snapshot = () => JSON.stringify({
            heat: image(), paths: [...map.querySelectorAll('path')].map((el) => el.getAttribute('d')),
            labels: placements(),
            point: fig.inspect().map
        });
        const initial = image();
        fig.params().set('a', 1.5);
        await frame();
        const edit = updates.splice(0), changed = image() !== initial;
        fig.play();
        for (let i = 0; i < 4; i++) await frame();
        updates.length = 0;
        const playback = [];
        for (let i = 0; i < 4; i++) {
            await frame();
            playback.push(updates.splice(0));
        }
        fig.pause();
        const pause = updates.splice(0);
        fig.restore({ point: [1, 0.5] });
        const restore = updates.splice(0), painted = snapshot();
        board.fullUpdate();
        const result = {
            changed, edit, playback, pause, restore, stable: snapshot() === painted,
            labels: labels().length, contours: map.querySelectorAll('[data-sx=contour]').length,
            aria: document.querySelector('.sx-z').getAttribute('aria-label'),
            live: document.querySelector('.sx-live').textContent, point: fig.inspect().point.xyz,
            a: fig.params().get('a')
        };

        // A held touch defers label placement even if the grid changes under it.
        const box = map.querySelector('[data-sx=field]').getBoundingClientRect();
        const touch = (type) => map.dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerType: 'touch', pointerId: 1, isPrimary: true,
            clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
        }));
        const before = placements();
        touch('pointerdown');
        fig.params().set('a', 1);
        await frame();
        result.held = placements() === before;
        updates.length = 0;
        touch('pointercancel');
        result.released = placements() !== before;
        result.release = updates;
        return result;
    });
    assert.ok(r.held && r.released, JSON.stringify(r));
    assert.ok(r.changed && r.stable && r.labels && r.contours, JSON.stringify(r));
    assert.deepEqual(r.point, [1, 0.5, r.a + 0.25]);
    assert.match(r.aria, /f\(P\)/);
    assert.match(r.live, /∇f/);
    for (const updates of [r.edit, ...r.playback, r.pause, r.restore, r.release]) assert.deepEqual(updates, ['full']);
    assert.deepEqual(p.errors, []);
});

test('inactive parameters stay out of the layout and keyboard focus', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        expression: 'b*x',
        params: [{ ...parameter, animate: false }, { ...parameter, name: 'b', animate: false }]
    });
    const states = await p.evaluate(() => ['a', 'b'].map((name) => {
        const input = document.querySelector('[name=param-' + name + ']');
        input.focus();
        return [input.getClientRects().length > 0, document.activeElement === input];
    }));
    assert.deepEqual(states, [[false, false], [true, true]]);
    assert.deepEqual(p.errors, []);
});

test('a browser without Object.hasOwn gets the Explorer compatibility message', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.addScriptTag({ url: server.url + '/distrib/jsxgraphcore.js' });
    await p.evaluate(() => { delete Object.hasOwn; });
    await p.addScriptTag({ url: server.url + '/distrib/jsxgraph-surface.js' });
    const message = await p.evaluate(() => {
        const host = document.createElement('div');
        try {
            SurfaceExplorer.mount(host);
        } catch (e) {
            return [e.message, host.querySelector('[role=alert]')?.textContent];
        }
    });
    assert.match(message[0], /too old.*Object\.hasOwn/);
    assert.equal(message[0], message[1]);
    assert.deepEqual(p.errors, []);
});

test('host ownership leaves an unrelated explorer field intact', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { expression: 'x+y' });
    const result = await p.evaluate(async () => {
        fig.destroy();
        const root = document.getElementById('figure');
        const other = { calls: 0, destroy() { this.calls++; } };
        root.explorer = other;
        const current = SurfaceExplorer.mount(root);
        const { mountTimeLesson } = await import('/extensions/surface/time.js');
        const lesson = mountTimeLesson(root, 'clock');
        current.destroy();
        const boards = root.querySelectorAll('.sx-board').length;
        lesson.destroy();
        return [root.explorer === other, other.calls, boards, root.childElementCount];
    });
    assert.deepEqual(result, [true, 0, 2, 0]);
    assert.deepEqual(p.errors, []);
});

test('lesson teardown never reads a host application getter', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { expression: 'x+y' });
    const result = await p.evaluate(async () => {
        fig.destroy();
        const host = document.getElementById('figure');
        const { mountTimeLesson } = await import('/extensions/surface/time.js');
        const get = () => { throw Error('Host property is private'); };
        Object.defineProperty(host, 'explorer', { get });
        const states = [];
        for (const mount of [() => SurfaceExplorer.mount(host), () => mountTimeLesson(host, 'clock')]) {
            const handle = mount();
            let error;
            try { handle.destroy(); } catch (e) { error = e.message; }
            states.push([error || '', Object.keys(window.JXG.boards).length, host.childElementCount,
                Object.getOwnPropertyDescriptor(host, 'explorer')?.get === get]);
        }
        return states;
    });
    assert.deepEqual(result, [['', 0, 0, true], ['', 0, 0, true]]);
    assert.deepEqual(p.errors, []);
});
