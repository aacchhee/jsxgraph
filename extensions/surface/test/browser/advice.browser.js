import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, ROOT, skipUnlessPlaywright } from './helpers.js';
import { join } from 'node:path';
import { example, variants } from '../advice-cases.js';

test('renderer advice follows the first applicable rule at three camera positions', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="box" style="width:500px;height:500px"></div>');
    for (const name of ['jsxgraphcore', 'jsxgraph-gl3d']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name + '.js') });
    }
    await p.addScriptTag({ content: 'window.example = ' + example.toString() });
    const rows = await p.evaluate(() => {
        const answers = [];
        for (let rule = 0; rule <= 10; rule++) {
            const board = JXG.JSXGraph.initBoard('box', {
                boundingbox: [-4, 4, 4, -4], renderer: rule === 0 ? 'canvas' : 'svg',
                showCopyright: false, showNavigation: false
            });
            const view = window.example(board, rule);
            for (const camera of [[0.3, 0.2], [2.5, 0.9], [5.1, 1.4]]) {
                view.setView(...camera);
                board.update();
                const state = () => document.body.innerHTML +
                    Array.from(document.querySelectorAll('canvas'), c => c.toDataURL()).join('');
                const before = state();
                const suggestion = JXG.GL3D.suggestRenderer(view, { vectorOnly: rule === 1 });
                answers.push({ rule, camera, suggestion, unchanged: before === state() });
            }
            JXG.JSXGraph.freeBoard(board);
        }
        return answers;
    });
    assert.deepEqual(p.errors, []);
    assert.equal(rows.length, 33);
    for (const { rule, camera, suggestion, unchanged } of rows) {
        t.diagnostic(JSON.stringify({ rule, camera, suggestion }));
        assert.equal(unchanged, true);
        assert.equal(suggestion.rule, rule);
        assert.equal(suggestion.renderer, rule === 4 ? 'as written' : rule >= 6 && rule <= 9 ? 'webgl' : 'native');
        assert.ok(suggestion.reason && suggestion.inputs);
        if (rule === 9) assert.equal(suggestion.inputs.faces, 400);
    }
});

test('renderer advice reads visible paint, projection and actual overlaps', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><div id="box" style="width:500px;height:500px"></div>');
    for (const name of ['jsxgraphcore', 'jsxgraph-gl3d']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name + '.js') });
    }
    await p.addScriptTag({ content: 'window.variants = ' + variants.toString() });
    const expected = {
        layers: 5, hidden: 2, clear: 2, circle: 7, disk: 3, plane: 3, polygon: 3, colormap: 4,
        colorarray: 4, gradient: 4, wire: 7, perspective: 6, separate: 10, coincident: 10, thin: 10
    };
    for (const [name, rule] of Object.entries(expected)) {
        const answer = await p.evaluate((name) => {
            const board = JXG.JSXGraph.initBoard('box', { boundingbox: [-4, 4, 4, -4], renderer: 'svg' });
            const view = window.variants(board, name);
            const value = JXG.GL3D.suggestRenderer(view);
            JXG.JSXGraph.freeBoard(board);
            return value;
        }, name);
        t.diagnostic(name + ' ' + JSON.stringify(answer));
        assert.equal(answer.rule, rule, name);
        if (name === 'layers') {
            assert.equal(answer.inputs.maxTranslucentLayers, 3);
            assert.equal(answer.inputs.translucentCrossings, 0);
        }
        if (name === 'thin') assert.equal(answer.inputs.border, 0.1);
    }
    assert.deepEqual(p.errors, []);
});
