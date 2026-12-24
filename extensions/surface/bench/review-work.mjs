// Count work in the actual standalone example after make core gl3d.
// Usage: node extensions/surface/bench/review-work.mjs [candidate checkout] [--check]
// --check tests for redundant work and stale walls. Wall times are descriptive.
/* global view, board, surface, height */
import assert from 'node:assert/strict';
import process from 'node:process';
import { launch, page, serve } from '../test/browser/helpers.js';

const args = process.argv.slice(2);
const server = await serve(args.find((arg) => arg !== '--check') ?? '.');
let browser;
try {
    browser = await launch();
    const p = await page(browser, server.url + '/extensions/surface/gl3d.html');
    await p.waitForFunction(() => view.glLayer().mode === 'webgl2');
    console.log('Chromium', browser.version(), await p.evaluate(() => {
        const layer = view.glLayer(), now = performance.now.bind(performance);
        let counters;
        window.startSample = () => {
            counters = { reads: 0, pixels: 0, readMs: 0, bytes: 0, draws: 0, triangleIndices: [] };
        };
        window.startSample();
        window.sample = () => ({ ...counters, azimuth: view.az_slide.Value() });
        function observe(obj, key, record) {
            const original = obj[key];
            obj[key] = function (...params) {
                const start = now();
                const result = original.apply(this, params);
                record(params, now() - start);
                return result;
            };
        }
        const gl = WebGL2RenderingContext.prototype;
        observe(gl, 'readPixels', ([, , w, h], elapsed) => {
            counters.reads++;
            counters.pixels += w * h;
            counters.readMs += elapsed;
        });
        observe(gl, 'bufferData', ([, data]) => { counters.bytes += data.byteLength ?? data; });
        observe(gl, 'drawElements', ([mode, count]) => {
            if (mode === layer.gl.TRIANGLES) counters.triangleIndices.push(count);
        });
        observe(layer.renderer, 'drawColor', () => { counters.draws++; });
        return [layer.canvas.width, layer.canvas.height];
    }));

    // The example ends its preview 150 ms after the last move. Stop its clock, so that a
    // slow computer cannot end the preview, and read back the depth, in the middle of a drag.
    await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));

    const results = {};
    const rect = await p.locator('#board').boundingBox();
    const x = rect.x + rect.width * 0.45, y = rect.y + rect.height * 0.25;
    for (const preview of [false, true]) {
        const name = preview ? 'preview' : 'native';
        await p.mouse.move(x, y);
        await p.mouse.down();
        const start = await p.evaluate((usePreview) => {
            if (usePreview) view.glLayer().setMotion(true);
            window.startSample();
            return window.sample().azimuth;
        }, preview);
        // The first move may upload the preview mesh.
        await p.mouse.move(x + 6, y + 2);
        const { bytes } = await p.evaluate(() => window.sample());
        await p.mouse.move(x + 30, y + 10, { steps: 4 });
        results[name] = await p.evaluate(() => window.sample());
        results[name].laterBytes = results[name].bytes - bytes;
        assert.notEqual(results[name].azimuth, start, name + ' drag must rotate the view');
        await p.evaluate(() => window.startSample());
        await p.mouse.up();
        results[name + 'Release'] = await p.evaluate((usePreview) => {
            if (usePreview) {
                view.glLayer().setMotion(false);
                board.update();
            }
            return window.sample();
        }, preview);
    }

    Object.assign(results, await p.evaluate(() => {
        const layer = view.glLayer();
        const box = layer.drawables.find((item) => item.kind === 'lines').element;
        const run = (fn) => {
            window.startSample();
            fn();
            return window.sample();
        };
        const stationary = run(() => { board.update(); board.update(); });
        const filled = run(() => layer.render());
        const empty = run(() => box.setAttribute({ fillColor: 'none' }));
        const restored = run(() => box.setAttribute({ fillColor: '#f6f9fb' }));
        surface.setAttribute({ occluder: false });
        const noOccluders = run(() => {
            for (const v of [0.1, 0.09]) {
                height.setValue(v);
                board.update();
            }
        });
        noOccluders.empty = layer.occluders().length === 0 && !layer.depth().id.some(Boolean);
        surface.setAttribute({ occluder: true });
        let z = 0;
        view.create('glsurface3d', [() => z, [-1, 1], [-1, 1]], {
            visible: false, resolution: 96, dataKey: () => z
        });
        board.update();
        // Copy buffers before the edit in case the renderer recycles its arrays.
        const arrays = () => {
            const d = layer.depth();
            return [layer.matrix(), d.depth, d.id, d.u, d.v];
        };
        const before = arrays().map((a) => a.slice());
        window.startSample();
        z = 0.5;
        board.update();
        const after = arrays();
        const hidden = window.sample();
        hidden.unchanged = before.every((a, i) => a.length === after[i].length &&
            a.every((v, j) => Object.is(v, after[i][j])));
        return { stationary, filled, empty, restored, noOccluders, hidden };
    }));
    console.log(JSON.stringify(results, null, 2));
    assert.deepEqual(p.errors, []);
    assert.ok(results.native.draws && results.preview.draws, 'both drags must render');
    assert.ok(results.noOccluders.empty && results.hidden.unchanged, 'depth controls');
    const walls = (r) => r.triangleIndices.includes(18);
    assert.ok(walls(results.filled) && walls(results.restored), 'filled and restored walls');
    const failures = [];
    if (walls(results.empty)) failures.push('R7 unfilled walls still drawn');
    if (results.native.reads || results.preview.reads) failures.push('synchronous reads during drag');
    // Five moves. The timer that watches the size of the canvas may add a paint.
    if (results.native.draws >= 10 || results.preview.draws >= 10) failures.push('several paints for each move');
    if (results.native.laterBytes || results.preview.laterBytes) failures.push('repeated uploads during drag');
    if (results.noOccluders.reads) failures.push('readback with no occluders');
    if (results.hidden.reads || results.hidden.bytes || results.hidden.draws) failures.push('hidden mesh work');
    if (results.stationary.reads || results.stationary.draws || results.stationary.bytes) failures.push('stationary view work');
    console.log('Findings', failures);
    if (args.includes('--check') && failures.length) process.exitCode = 1;
} finally {
    await browser?.close();
    await server.close();
}
