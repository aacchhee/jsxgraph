// C10. Count actual board updates rather than relying on a particular refresh rate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, nextFrame, skipUnlessPlaywright } from './helpers.js';

test('map drag batches the map and 3D overlays together and tracks the last move', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    const url = server.url + '/map-drag.html';
    await p.route(url, (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
            <link rel="stylesheet" href="/distrib/jsxgraph.css">
            <link rel="stylesheet" href="/extensions/surface/explorer.css">
            <div id="figure"></div>
            <script src="/distrib/jsxgraphcore.js"></script>
            <script src="/distrib/jsxgraph-surface.js"></script>`
    }));
    await p.goto(url);
    for (const pointerType of ['touch', 'mouse']) {
        await t.test(pointerType, async () => {
            await p.evaluate((snap) => {
                window.SurfaceExplorer.mount('#figure', {
                    expression: 'xy', domain: [[-2, 2], [-2, 2]], point: [1, 1],
                    overlays: ['gradient', 'direction'], snap, resolution: 32
                });
            }, pointerType === 'mouse' ? 0.5 : false);
            await nextFrame(p);
            const { burst, moved, sameCell, after } = await p.evaluate(async (pointerType) => {
                const fig = document.querySelector('#figure').explorer;
                const map = document.querySelector('.sx-map');
                const r = map.querySelector('[data-sx=field]').getBoundingClientRect();
                const send = (type, x) => map.dispatchEvent(new PointerEvent(type, {
                    bubbles: true, pointerType, pointerId: 1, isPrimary: true,
                    clientX: r.left + r.width * (x + 2) / 4, clientY: r.top + r.height / 2
                }));
                let maps = 0, views = 0;
                fig.mapBoard.on('update', () => maps++);
                fig.board3d.on('update', () => views++);
                const counts = () => [maps, views];
                // Press between snap points, where a hit test on the rounded point misses.
                send('pointerdown', -1.2);
                for (let i = 0; i <= 15; i++) send('pointermove', -1 + i / 10);
                const burst = counts();
                await new Promise(requestAnimationFrame);
                const moved = { counts: counts(), answer: fig.answer().point, xyz: fig.inspect().point.xyz };
                if (pointerType === 'mouse') {
                    send('pointermove', 0.6);
                    await new Promise(requestAnimationFrame);
                }
                const sameCell = counts();
                send('pointerup', 1.5);
                return { burst, moved, sameCell, after: fig.answer().point };
            }, pointerType);
            assert.ok(Math.abs(moved.answer[0] - 0.5) < 0.02, 'last move before release: ' + moved.answer);
            assert.deepEqual(moved.xyz.slice(0, 2), moved.answer);
            assert.deepEqual(burst, [0, 0], 'no intermediate redraws');
            assert.deepEqual(moved.counts, [1, 1], 'one map and one 3D redraw for the burst');
            assert.deepEqual(sameCell, [1, 1], 'unchanged snapped point needs no redraw');
            assert.ok(Math.abs(after[0] - 1.5) < 0.02, 'release flushes the final position');
        });
    }
    assert.deepEqual(p.errors, []);
});
