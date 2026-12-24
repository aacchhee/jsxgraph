// Use the same covered boundary pixels and 4 by 4 reference as the ordinary size checks.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { engine, dist, launch, page } from './browser.mjs';
import * as R from './ref.mjs';

const base = process.env.BASE, failures = [];
assert.ok(base);
const br = await launch();
async function capture(build, size, scene) {
    const { p, close } = await page(br, build, false, { size, ratio: 2 });
    try {
        await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
        assert.equal(await p.evaluate(() => devicePixelRatio), 2);
        await p.evaluate((o) => { mk(o); return ready(); }, scene);
        const frame = await p.evaluate((mesh) => grab(mesh), build === dist);
        assert.equal(frame.err, 0);
        assert.equal(frame.mode, 'webgl2');
        assert.deepEqual([frame.w, frame.h], [2 * size, 2 * size]);
        return frame;
    } finally {
        await close();
    }
}

console.log(engine, br.version(), 'DPR 2, CSS size, case, projection, steps, counted, base (>48, mean), head (>48, mean)');
try {
    for (const size of [500, 725]) {
        for (const scene of ['planes', 'sheet', 'wave', 'three', 'mixed']) {
            for (const projection of ['parallel', 'central']) {
                for (const n of (scene === 'mixed' || (scene === 'three' && projection === 'parallel') ? [8, 96] : [96])) {
                    const id = [size, scene, projection, n].join(' ');
                    if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) continue;
                    const o = { scene, projection, n };
                    if (scene === 'mixed') Object.assign(o, { scene: 'planes', a: 1, b: 0.5 });
                    if (scene === 'wave') Object.assign(o, { az: 1.45, el: 0.25 });
                    const before = await capture(base, size, o), after = await capture(dist, size, o);
                    assert.equal(after.passes, 8);
                    const L = R.layers(after), T = R.compose(after, L), rim = R.rim(T.key, after.w, after.h, 1);
                    const smooth = R.smooth(after, rim);
                    const edge = (g) => R.stat(R.diffs(R.pixels(g.px), smooth, L.length), (i) => L[i] && rim[i], 48);
                    const a = edge(before), b = edge(after);
                    console.log(id, a.n, a.bad, a.mean.toFixed(5), b.bad, b.mean.toFixed(5));
                    if (!b.n || b.bad > a.bad || b.mean > a.mean) failures.push(id);
                }
            }
        }
    }
} finally {
    await br.close();
}
assert.deepEqual(failures, []);
