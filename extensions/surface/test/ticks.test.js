// Fix a (FEATURES §7a): nice box ranges and ticks (gl3d/ticks.js). Pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceRange, niceTicks, niceGrid } from '../gl3d/ticks.js';

test('the FEATURES §7a table', () => {
    const rows = [
        // input, range, ticks (null: not in the table)
        [[-3, 3], [-3, 3], [-2, 0, 2]], // plot3d x, y
        [[-1, 2.1416], [-1, 2.5], [-1, 0, 1, 2]], // plot3d z
        [[-3, 4], [-4, 4], [-4, -2, 0, 2, 4]], // parametric x, y
        [[-1, 1.5708], [-1, 2], [-1, 0, 1, 2]], // parametric z
        [[-1, 2.137], [-1, 2.5], [-1, 0, 1, 2]],
        [[-2, 2], [-2, 2], [-2, -1, 0, 1, 2]],
        [[-1, 1.2], [-1.5, 1.5], [-1, 0, 1]],
        [[0, 6.283], [0, 7], [0, 2, 4, 6]],
        [[-0.3, 0.05], [-0.3, 0.05], [-0.3, -0.2, -0.1, 0]],
        [[0, 8], [0, 8], [0, 2, 4, 6, 8]]
    ];
    for (const [input, range, ticks] of rows) {
        assert.deepEqual(niceRange(input), range, JSON.stringify(input));
        assert.deepEqual(niceTicks(range), ticks, JSON.stringify(range));
    }
});

test('degenerate and non-finite ranges', () => {
    assert.deepEqual(niceRange([NaN, 1]), [-1, 1]);
    assert.deepEqual(niceRange([Infinity, -Infinity]), [-1, 1]);
    assert.deepEqual(niceRange([2, 2]), [1, 3]);
    assert.deepEqual(niceRange([3, -3]), [-3, 3], 'reversed input');
    assert.deepEqual(niceTicks([1, 1]), [1, 1]);
    assert.deepEqual(niceTicks([NaN, 1]), []);
    // No binary noise in the values.
    for (const t of niceTicks([0, 0.7])) assert.equal(String(t).length <= 4, true, String(t));
});

test('grid lines: half tick steps, ends always, none hugging an end', () => {
    assert.deepEqual(niceGrid([-3, 3]), [-3, -2, -1, 0, 1, 2, 3]);
    assert.deepEqual(niceGrid([-1, 2.5]), [-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5]);
    assert.deepEqual(niceGrid([-1.6, 1.6]), [-1.6, -1, -0.5, 0, 0.5, 1, 1.6]);
    assert.deepEqual(niceGrid([1, 1]), []);
});

// SCENE-2 / GEO-2 / SEC-1: narrow ranges at a large offset (|a|/step ≥ 2^53) used to loop forever.
// Run in a worker so a regression fails after a timeout instead of hanging the suite.
import { Worker } from 'node:worker_threads';

function inWorker(code, ms = 5000) {
    const url = new URL('../gl3d/ticks.js', import.meta.url).href;
    const source = `import { niceRange, niceTicks, niceGrid } from ${JSON.stringify(url)};
        import { parentPort } from 'node:worker_threads';
        parentPort.postMessage((() => { ${code} })());`;
    return new Promise((done, fail) => {
        const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(source)), { resourceLimits: { maxOldGenerationSizeMb: 256 } });
        const timer = setTimeout(() => {
            w.terminate();
            fail(Error('timed out: ' + code));
        }, ms);
        w.once('message', (m) => {
            clearTimeout(timer);
            w.terminate();
            done(m);
        });
        w.once('error', (e) => {
            clearTimeout(timer);
            fail(e);
        });
    });
}

test('large offsets: ticks and grid lines end, ranges never collapse', async () => {
    const big = [
        [6e15, 6000000000000004],
        [1e16, 1.0000000000000004e16],
        [1e17, 100000000000000064],
        [1e17, 100000000000000016],
        [2 ** 60, 2 ** 60 + 256],
        [-100000000000000064, -1e17]
    ];
    for (const r of big) {
        const out = await inWorker(`const r = ${JSON.stringify(r)}; return { t: niceTicks(r), g: niceGrid(r) };`);
        for (const list of [out.t, out.g]) {
            assert.ok(list.length >= 2 && list.length <= 201, JSON.stringify([r, list]));
            assert.equal(list[0] >= r[0], true, JSON.stringify([r, list]));
            assert.equal(list.at(-1) <= r[1], true, JSON.stringify([r, list]));
            for (let i = 1; i < list.length; i++) assert.ok(list[i] > list[i - 1], JSON.stringify([r, list]));
        }
    }
    // A point at a large magnitude widens to a non-empty range (niceRange([1e16, 1e16]) was
    // [1e16, 1e16]), and its grid ends too.
    for (const x of [3e15, 1e16, 1e17, -1e17]) {
        const out = await inWorker(`const r = niceRange([${x}, ${x}]); return { r, g: niceGrid(r), t: niceTicks(r) };`);
        assert.ok(out.r[0] < x && x < out.r[1], JSON.stringify(out.r));
        assert.ok(out.g.length >= 2 && out.t.length >= 2, JSON.stringify(out));
    }
    const near = await inWorker('return niceRange([1e17, 100000000000000064]);');
    assert.ok(near[0] <= 1e17 && near[1] >= 100000000000000064 && near[1] > near[0], JSON.stringify(near));
    // Ordinary ranges are unchanged.
    assert.deepEqual(niceRange([2, 2]), [1, 3]);
    assert.deepEqual(niceGrid([-3, 3]), [-3, -2, -1, 0, 1, 2, 3]);
});

test('GEO-6: documented tick examples include the 2.5 step at both scales', async () => {
    const { readFile } = await import('node:fs/promises');
    const doc = await readFile(new URL('../gl3d/README.md', import.meta.url), 'utf8');
    const examples = [...doc.matchAll(/niceTicks\((\[[\d, ]+\])\)\s*→\s*(\[[\d., ]+\])/g)];
    assert.deepEqual(examples.map((m) => JSON.parse(m[1])), [[0, 10], [0, 1]]);
    for (const [, range, ticks] of examples) assert.deepEqual(niceTicks(JSON.parse(range)), JSON.parse(ticks));
});
