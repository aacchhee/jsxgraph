// With both builds ready, run BASE=/path/to/base/distrib ENGINE=chromium OUT=out node run.mjs
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { engine, dist, out, launch, page } from './browser.mjs';
import { picture } from './png.mjs';
import * as R from './ref.mjs';

const base = process.env.BASE;
assert.ok(base, 'set BASE to the baseline distrib directory');
const cases = {};
for (const scene of ['planes', 'sheet', 'three', 'wave', 'slab']) {
    const params = scene === 'wave' ? { az: 1.45, el: 0.25 } : {};
    cases[scene] = { scene, ...params };
    cases[scene + '-central'] = { scene, projection: 'central', ...params };
}
Object.assign(cases, {
    mixed: { scene: 'planes', a: 1, b: 0.5 },
    'mixed-central': { scene: 'planes', a: 1, b: 0.5, projection: 'central' },
    opaque: { scene: 'planes', a: 1 },
    'lit-wire': { scene: 'pale', a: 1, light: true, wire: true },
    'ramp-wire': { scene: 'ramp', a: 1, light: true, wire: true },
    gl1: { scene: 'planes', gl1: true },
    nodepth: { scene: 'planes', gl1: 'nodepth' },
    stack: { scene: 'stack' }
});
for (const shape of ['glsphere3d', 'glplane3d', 'glcircle3d', 'glpolygon3d']) {
    cases[shape] = { shape, a: 0.5 };
    cases[shape + '-opaque'] = { shape, a: 1 };
}
const failures = [];
function check(ok, detail) {
    if (!ok) {
        console.log('FAIL', detail);
        failures.push(detail);
    }
}

const br = await launch();
async function capture(build, o, mesh) {
    const { p, close } = await page(br, build, o.gl1);
    await p.addScriptTag({ path: fileURLToPath(new URL('./scenes.js', import.meta.url)) });
    const mode = await p.evaluate(async (options) => {
        mk(options);
        return ready();
    }, o);
    assert.equal(mode, o.gl1 ? 'webgl1' : 'webgl2');
    const result = await p.evaluate((withMesh) => grab(withMesh), mesh);
    await close();
    assert.equal(result.err, 0);
    assert.deepEqual([result.w, result.h], [500, 500]);
    return result;
}
const format = ({ n, bad, pct, max, mean }) => [n, bad, pct?.toFixed(4), max.toFixed(4), mean?.toFixed(4)].join(' ');
console.log(engine, br.version(), 'DPR 1');
console.log(
    'case source mode samples max-layers passes inside(count >16 % max mean) edge(count >48 % max mean) all-interior(count >16 % max mean)'
);
async function measure(name, o) {
    const g = await capture(dist, o, true);
    if (o.shape) assert.ok(g.grid?.triangles.length > 0);
    const before = await capture(base, { ...o, grid: g.grid }, false);
    const L = R.layers(g),
        T = R.compose(g, L),
        N = g.w * g.h,
        e = R.rim(T.key, g.w, g.h, 1);
    const aa = R.smooth(g, e);
    const inside = (i) => L[i]?.length >= 2 && !e[i],
        interior = (i) => L[i] && !e[i],
        edge = (i) => L[i] && e[i];
    const layers = L.reduce((n, l) => Math.max(n, l?.length || 0), 0);
    function row(source, px, info, edgePx = px) {
        const delta = R.diffs(px, T.px, N);
        const a = R.stat(delta, inside, 16),
            b = R.stat(R.diffs(edgePx, aa, N), edge, 48),
            c = R.stat(delta, interior, 16);
        console.log(name, source, info.mode, info.samples, layers, info.passes, format(a), format(b), format(c));
        writeFileSync(out + '/' + engine + '-' + name + '-' + source + '.png', picture(g, px));
        return { a, b, c };
    }
    const prev = R.pixels(before.px),
        now = R.pixels(g.px);
    const B = row('base', prev, before),
        H = row('head', now, g);
    const sorted = R.compose(g, L, 'centroid').px;
    const C = row('centroid', sorted, { mode: 'cpu', samples: 1, passes: 0 });
    writeFileSync(out + '/' + engine + '-' + name + '-exact.png', picture(g, T.px));
    const bytes = prev.reduce((n, v, i) => n + (v !== now[i]), 0);
    const delta = R.stat(R.diffs(prev, now, N), interior, 2);
    console.log(
        name,
        'changed-bytes',
        bytes,
        'inside-v-base(>2)',
        format(delta),
        'warnings',
        JSON.stringify(g.warnings)
    );
    check(B.a.n > 0 && B.b.n > 0, name + ' coverage');
    check(H.b.mean <= B.b.mean && H.b.bad <= B.b.bad, name + ' edges');
    if (o.gl1 === 'nodepth') check(!g.depth, name + ' simulated missing extension');
    else if (o.gl1 && engine !== 'webkit') check(g.depth, name + ' WebGL 1 extension');
    if (o.a === 1 && (o.b ?? 1) === 1) {
        check(bytes === 0 && g.passes === 0, name + ' opaque bytes');
        check(H.c.pct < 0.1, name + ' opaque interior');
    } else if (!g.depth) {
        check(
            !g.passes && bytes === 0 && g.warnings.filter((s) => s.includes('depth texture')).length === 1,
            name + ' fallback'
        );
    } else {
        check(g.passes === 8, name + ' eight passes');
        if (o.a === 1) check(delta.max <= 2 && H.c.max <= 2, name + ' mixed');
        if (name === 'stack')
            check(layers === 9 && g.warnings.filter((s) => s.includes('8 layers')).length === 1, name + ' overflow');
        else check(H.a.bad === 0, name + ' inside');
    }
    if (name === 'sheet') check(C.a.bad === 0, 'fine centroid sort');
    if (name === 'slab') check(Math.round(C.a.pct) === 19, 'coarse centroid sort');
}
try {
    for (const [name, o] of Object.entries(cases)) {
        if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
        await measure(name, o);
    }
} finally {
    await br.close();
}
assert.deepEqual(failures, []);
