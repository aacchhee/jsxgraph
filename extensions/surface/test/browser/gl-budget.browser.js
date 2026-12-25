/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Deliver visibility changes out of order, independently of browser scheduling.
/* global JXG */
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page } from './helpers.js';

test('visible boards receive GL slots in document order without reloading their neighbours', async (t) => {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<!doctype html><style>div.box{display:inline-block;width:140px;height:120px}</style>');
    for (const name of ['jsxgraphcore', 'jsxgraph-gl3d']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name + '.js') });
    }
    const result = await p.evaluate(async () => {
        const budget = JXG.GL3D.GLBudget, boxes = [], views = [], opened = [];
        const notify = new Map();
        window.IntersectionObserver = class {
            constructor(callback) { this.callback = callback; }
            observe(target) {
                this.target = target;
                notify.set(target, (visible) => this.callback([{ target, isIntersecting: visible }]));
            }
            disconnect() { notify.delete(this.target); }
        };
        for (let i = 0; i < 8; i++) {
            const box = document.createElement('div');
            box.id = 'board' + i;
            box.className = 'box';
            document.body.appendChild(box);
            boxes.push(box);
        }
        for (const i of [6, 4, 2, 0, 7, 5, 3, 1]) {
            const board = JXG.JSXGraph.initBoard(boxes[i], {
                boundingbox: [-2, 2, 2, -2], showCopyright: false, showNavigation: false
            });
            const view = JXG.GL3D.createSurfaceView(board);
            board.on('glmode', (mode, layer) => { if (layer.live) opened.push(i); });
            view.create('glsurface3d', [(x, y) => x * y, [-1, 1], [-1, 1]], {
                resolution: 8, wireframe: { lines: 4 }
            });
            views[i] = view;
        }
        const layers = views.map((v) => v.glLayer());
        const live = () => layers.flatMap((l, i) => l.live ? [i] : []);
        const deliver = async (indices, visible) => {
            for (const i of indices) notify.get(boxes[i])(visible);
            await new Promise((done) => setTimeout(done, 0));
        };
        await deliver([7, 6, 5, 4, 3, 2, 1, 0], true);
        const out = { initial: live(), opened: opened.slice(), waiting: layers.slice(6).map((l) => l.mode) };
        await deliver([0], false);
        out.scrolled = live();
        out.released = layers[0].mode;
        await deliver([0], true);
        out.returned = live();
        await deliver([7, 6, 3, 1], true);
        out.total = opened.length;
        budget.max = 2;
        out.reduced = live();
        JXG.JSXGraph.freeBoard(views[1].board);
        out.promoted = live();
        budget.max = 4;
        out.expanded = live();
        await deliver([0], false);
        window.dispatchEvent(new Event('beforeprint'));
        await deliver([0], true);
        out.printing = live();
        window.dispatchEvent(new Event('afterprint'));
        await new Promise((done) => setTimeout(done, 0));
        out.afterPrint = live();
        for (const layer of layers) if (!layer.destroyed) JXG.JSXGraph.freeBoard(layer.board);
        out.remaining = budget.live();
        return out;
    });
    assert.deepEqual(p.errors, []);
    assert.deepEqual(result, {
        initial: [0, 1, 2, 3, 4, 5], opened: [0, 1, 2, 3, 4, 5], waiting: ['cpu', 'cpu'],
        scrolled: [1, 2, 3, 4, 5, 6], released: 'released', returned: [0, 1, 2, 3, 4, 5],
        total: 8, reduced: [0, 1], promoted: [0, 2], expanded: [0, 2, 3, 4],
        printing: [2, 3, 4, 5], afterPrint: [0, 2, 3, 4], remaining: 0
    });
});
