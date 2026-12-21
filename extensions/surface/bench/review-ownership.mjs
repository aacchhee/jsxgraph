// Exercise GL3D failure recovery and scene ownership in a real document.
// Usage: node extensions/surface/bench/review-ownership.mjs [scene checkout] [--check]
/* global JXG */
import process from 'node:process';
import assert from 'node:assert/strict';
import { launch, page, serve } from '../test/browser/helpers.js';

const args = process.argv.slice(2);
const server = await serve(args.find((arg) => arg !== '--check') ?? '.');
let browser, failures = 0;
try {
    browser = await launch();
    const p = await page(browser);
    await p.route('**/audit.html', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><link rel="stylesheet" href="/extensions/surface/scene.css">' +
            '<div id="host" style="width:400px;height:400px"></div>'
    }));
    const bundle = (suffix) => p.addScriptTag({ url: '/distrib/jsxgraph' + suffix + '.js' });
    const fresh = async (source = false, direct = false) => {
        await p.goto(server.url + '/audit.html');
        await bundle('core');
        if (source) {
            await p.evaluate(async (direct) => {
                const { install } = await import('/extensions/surface/gl3d/index.js');
                install(JXG);
                if (direct) window.sourceMount = (await import('/extensions/surface/scene.js')).mount;
                else await import('/extensions/surface/index-scene.js');
            }, direct);
        } else {
            await bundle('-gl3d');
            await bundle('-scene');
        }
    };
    function record(name, pass, values) {
        if (!pass) failures++;
        console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(values));
    }

    for (const kind of ['oversized grid', 'invalid replacement']) {
        await fresh();
        const r = await p.evaluate((kind) => {
            const board = JXG.JSXGraph.initBoard('host', {
                axis: false, renderer: 'svg', showNavigation: false, showCopyright: false
            });
            let x = 1;
            const point = board.create('point', [() => x, 0]);
            const view = JXG.GL3D.createSurfaceView(board);
            const take = () => [Object.keys(board.objects).length, Object.keys(view.objects).length,
                view.glLayer(false)?.count ?? 0, document.querySelectorAll('canvas.jxg-gl').length];
            const attempt = (fn) => {
                try { fn(); return null; } catch (e) { return String(e); }
            };
            const s = kind === 'invalid replacement' && view.create('glsurface3d',
                [() => 0, [-1, 1], [-1, 1]], { resolution: 4 });
            const before = take();
            const rejected = attempt(() => {
                if (s) s.setData([() => 1, [-1, 1], null]);
                else view.create('glsurface3d', [{
                    n: 256, domain: [[-1, 1], [-1, 1]], vertices: Array(257 ** 2).fill([0, 0, 0]),
                    triangles: [], lo: 0, hi: 0
                }]);
            });
            const after = take();
            const update = attempt(() => board.update());
            x = 2;
            const retry = attempt(() => board.update());
            const result = { before, after, rejected, update, retry, inUpdate: board.inUpdate, x: point.X() };
            JXG.JSXGraph.freeBoard(board);
            return result;
        }, kind);
        record('B1 ' + kind, r.rejected && r.before.every((v, i) => v === r.after[i]) &&
            !r.update && !r.retry && !r.inUpdate && r.x === 2, r);
    }

    for (const kind of ['same copy', 'source then bundle', 'two cores']) {
        await fresh(kind === 'source then bundle', true);
        await p.evaluate(() => {
            const host = document.getElementById('host');
            const spec = { objects: [{ type: 'graph', z: 'x+y' }] };
            const mount = window.sourceMount ?? JXG.SurfaceScene.mount;
            const handle = mount(host, spec);
            window.first = { host, spec, handle, core: JXG, layer: handle.view.glLayer(false) };
        });
        if (kind === 'two cores') {
            await bundle('core');
            await bundle('-gl3d');
        }
        if (kind !== 'same copy') await bundle('-scene');
        const r = await p.evaluate(() => {
            const { host, spec, handle, core, layer } = window.first;
            const next = JXG.SurfaceScene.mount(host, spec);
            const count = () => Object.keys(core.boards).length +
                (core === JXG ? 0 : Object.keys(JXG.boards).length);
            const live = () => host.contains(next.board.containerObj) && JXG.boards[next.board.id] === next.board;
            const state = { boards: count(), released: layer.destroyed, mounted: live(), sameCore: core === JXG };
            handle.destroy();
            state.survived = live();
            next.destroy();
            state.remaining = count();
            return state;
        });
        assert.equal(r.sameCore, kind !== 'two cores');
        record('B2 ' + kind, r.boards === 1 && r.released && r.mounted && r.survived && !r.remaining, r);
    }

    for (const source of [false, true]) {
        await fresh(source);
        await p.evaluate(() => { window.initial = JXG; });
        await bundle('core');
        const r = await p.evaluate(() => {
            const first = window.initial;
            const owner = () => {
                const handle = first.SurfaceScene.mount(document.getElementById('host'),
                    { objects: [{ type: 'graph', z: 'x+y' }] });
                const result = handle.board && first.boards[handle.board.id] === handle.board
                    ? 'first' : handle.board ? 'other' : handle.errors;
                handle.destroy();
                return result;
            };
            const fresh = owner();
            first.GL3D.install(JXG);
            const installed = owner();
            let rejected = false;
            try { first.GL3D.install({}); } catch { rejected = true; }
            return { fresh, installed, rejected, afterFailure: owner() };
        });
        record('B3 ' + (source ? 'source' : 'bundle'), r.rejected && r.fresh === 'first' &&
            r.installed === 'first' && r.afterFailure === 'first', r);
    }
    assert.deepEqual(p.errors, []);
    console.log(failures, 'discrepancies');
    if (args.includes('--check') && failures) process.exitCode = 1;
} finally {
    await browser?.close();
    await server.close();
}
