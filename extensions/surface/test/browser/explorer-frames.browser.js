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
