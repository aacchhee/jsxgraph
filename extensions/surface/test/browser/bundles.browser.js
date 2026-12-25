/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global JXG, s, view, board, surface, height, line, probe, q, smoothDrag, nativeView, compareLayer, glassView */
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve } from './helpers.js';

test('the standalone example uses stock core, one picture on the saddle board and a live slider', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    assert.deepEqual(p.errors, []);
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    const result = await p.evaluate(() => {
        if (document.getElementById('motion-code').textContent.indexOf(smoothDrag.toString()) !== 0)
            throw Error('The page must show its drag handler');
        const first = surface.mesh().positions[2];
        const split = line.occlusionStats.hidden > 0 && line.occlusionStats.visible > 0;
        height.setValue(0.125);
        board.update();
        return {
            split, change: surface.mesh().positions[2] - first,
            canvases: document.querySelectorAll('#board canvas.jxg-gl').length,
            mode: view.glLayer().mode,
            installed: !!JXG.GL3D
        };
    });
    assert.deepEqual(result, { split: true, change: 0.25, canvases: 1, mode: 'webgl2', installed: true });
    assert.deepEqual(p.errors, []);
});

test('the saddle example gives keyboard access to the slider, gliders and camera', async (t) => {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    const controls = [];
    for (let i = 0; i < 3; i++) {
        await p.keyboard.press('Tab');
        const before = await p.evaluate(() => ({
            label: document.activeElement.getAttribute('aria-label'),
            value: height.Value(), position: probe.coords.slice(), guide: q.X()
        }));
        controls.push(before.label);
        await p.keyboard.press('ArrowRight');
        const after = await p.evaluate(() => [height.Value(), probe.coords.slice(), q.X()]);
        if (before.label === 'Saddle height') assert.ok(after[0] > before.value);
        else if (before.label === 'Point Q on the guide') assert.ok(after[2] > before.guide);
        else assert.notDeepEqual(after[1], before.position);
    }
    assert.deepEqual(controls.sort(), ['Point P', 'Point Q on the guide', 'Saddle height']);
    const azimuth = () => p.evaluate(() => view.az_slide.Value());
    const before = await azimuth();
    await p.keyboard.press('Control+ArrowRight');
    assert.notEqual(await azimuth(), before);
    assert.deepEqual(p.errors, []);
});

test('the bundle loads and draws an occluded arrow without the built-ins of ES2022', async (t) => {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html', {
        init: () => {
            delete Object.hasOwn;
            delete Array.prototype.at;
            delete window.structuredClone;
        }
    });
    assert.deepEqual(p.errors, []);
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    const result = await p.evaluate(() => {
        const arrow = view.create('line3d', [[-1.5, 0, -0.5], [1.5, 0, 1]], {
            straightFirst: false, straightLast: false, lastArrow: true
        });
        JXG.GL3D.occlude(arrow, { on: surface });
        const curve = view.create('curve3d', [(s) => s, () => 0.4, () => 0.5, [-1.5, 1.5]], {
            lastArrow: true, dash: 2
        });
        JXG.GL3D.occlude(curve, { on: surface });
        board.update();
        return { mode: view.glLayer().mode, hidden: arrow.occlusionStats.hidden > 0, old: [Object.hasOwn, [].at].map(String) };
    });
    assert.deepEqual(result, { mode: 'webgl2', hidden: true, old: ['undefined', 'undefined'] });
    assert.deepEqual(p.errors, []);
});

test('the narrow page toggles layers and retains picking through WebGL loss', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html', {
        viewport: { width: 390, height: 844 }, hasTouch: true
    });
    await p.waitForFunction(() => view.glLayer().live);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const layer of [3, 1]) {
        await p.tap('#layer');
        assert.equal(await p.evaluate(() => view.glLayer().picture.visProp.layer), layer);
    }
    for (const [selector, mode] of [['#cpu', 'cpu'], ['#loss', 'lost']]) {
        await p.tap(selector);
        await p.waitForFunction((value) => view.glLayer().mode === value, mode);
        const info = await p.evaluate(() => {
            const { unitX, unitY, origin } = board;
            const point = view.project3DTo2D([0, 0, height.Value()]);
            const hit = view.pick([
                origin.scrCoords[1] + unitX * point[1],
                origin.scrCoords[2] - unitY * point[2]
            ]);
            return {
                source: view.glLayer().depth().source,
                pick: hit?.element === surface,
                path: surface.element2D.rendNode.getTotalLength() > 0
            };
        });
        assert.deepEqual(info, { source: 'cpu', pick: true, path: true });
        await p.tap(selector);
        await p.waitForFunction(() => view.glLayer().live);
    }
    assert.deepEqual(p.errors, []);
});

test('the saddle starts without WebGL and exports its visible wireframe', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html', {
        init: () => {
            const get = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (name, ...rest) {
                return name.includes('webgl') ? null : get.call(this, name, ...rest);
            };
        }
    });
    await p.waitForFunction(() => view.glLayer().mode === 'cpu');
    assert.equal(await p.evaluate(() => {
        const svg = atob(board.renderer.dumpToDataURI().split(',')[1]);
        const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
        const path = xml.getElementById(surface.element2D.rendNode.id);
        return !xml.querySelector('canvas, image') && !!path?.getAttribute('d') &&
            Number(path.getAttribute('stroke-opacity')) > 0;
    }), true);
    assert.deepEqual(p.errors, []);
});

test('the first README example fits the surface and turns on drag', async (t) => {
    const readme = await readFile(new URL('../../gl3d/README.md', import.meta.url), 'utf8');
    const html = readme.split('```html')[1].split('```')[0];
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser);
    await p.route('**/example.html', (route) => route.fulfill({
        contentType: 'text/html', body: '<!doctype html>' + html
    }));
    await p.goto(server.url + '/distrib/example.html');
    await p.waitForFunction(() => view.glLayer().live);
    const bounds = () => p.evaluate(() => {
        const { positions } = s.mesh();
        const [left, top, right, bottom] = board.getBoundingBox();
        for (let i = 0; i < positions.length; i += 3) {
            const [, x, y] = view.project3DTo2D(positions[i], positions[i + 1], positions[i + 2]);
            if (!(left < x && x < right && bottom < y && y < top)) return false;
        }
        return true;
    });
    const initial = await bounds();
    const azimuth = () => p.evaluate(() => view.az_slide.Value());
    const before = await azimuth();
    const { x, y } = await p.locator('#box').boundingBox();
    await p.mouse.move(x + 120, y + 140);
    await p.mouse.down();
    await p.mouse.move(x + 220, y + 140, { steps: 8 });
    await p.mouse.up();
    assert.deepEqual(p.errors, []);
    assert.deepEqual([initial, await azimuth() !== before, await bounds()], [true, true, true]);
});

test('the visible glider P starts with a solid fill and white outline', async (t) => {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().live);
    const style = await p.evaluate(() => {
        const paint = getComputedStyle(probe.element2D.rendNode);
        return [paint.fill, paint.fillOpacity, paint.stroke, paint.strokeWidth];
    });
    assert.deepEqual(style, ['rgb(214, 65, 24)', '1', 'rgb(255, 255, 255)', '2px']);
    assert.deepEqual(p.errors, []);
});

test('both rotation views follow the grid choice and release the old boards', async (t) => {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    const grids = await p.evaluate(() => {
        const select = document.getElementById('grid');
        if (!select) throw Error('Missing rotation grid selector');
        return [20, 64, 20].map((steps) => {
            if (Number(select.value) !== steps) {
                select.value = String(steps);
                select.dispatchEvent(new Event('change'));
            }
            return [
                nativeView.board.objectsList.filter((el) => el.elType === 'face3d').length,
                compareLayer.drawables[0].mesh().indices.length / 3,
                Object.keys(JXG.boards).length
            ];
        });
    });
    assert.deepEqual(grids, [[400, 800, 4], [4096, 8192, 4], [400, 800, 4]]);
    assert.deepEqual(p.errors, []);
});

test('the translucent shapes follow the choice and the opacity and release the old board', async (t) => {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    const shapes = await p.evaluate(() => {
        const byId = (id) => document.getElementById(id);
        return [...byId('shape').options].map(({ value }) => {
            byId('shape').value = value;
            byId('shape').dispatchEvent(new Event('change'));
            byId('alpha').value = '0.8';
            byId('alpha').dispatchEvent(new Event('input'));
            const surfaces = Object.values(glassView.objects).filter((el) => el.elType === 'glsurface3d');
            const opacity = surfaces.every((el) => el.evalVisProp('fillopacity') === 0.8);
            byId('alpha').value = '0.5';
            return [value, surfaces.length, opacity, byId('shape-code').textContent.startsWith(value + '('),
                Object.keys(JXG.boards).length];
        });
    });
    assert.deepEqual(shapes, [
        ['waves', 2, true, true, 4], ['ball', 4, true, true, 4], ['tube', 2, true, true, 4], ['klein', 1, true, true, 4]
    ]);
    assert.deepEqual(p.errors, []);
});
