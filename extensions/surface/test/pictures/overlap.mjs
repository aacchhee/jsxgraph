// Run against either build with DIST=/path/to/distrib. Each test uses its actual mesh and camera.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, page, engine, dist } from './browser.mjs';
import * as R from './ref.mjs';

function create({ name, az, el, noDepthWrite }) {
    if (noDepthWrite) {
        const ext = WebGLRenderingContext.prototype.getExtension;
        WebGLRenderingContext.prototype.getExtension = function (id) {
            return id === 'EXT_frag_depth' ? null : ext.call(this, id);
        };
    }
    mk({ scene: 'empty', az, el });
    const red = '#d02020', blue = '#2050d0', q = [-2.6, 2.6],
        surface = (args, colorMap = red, fillOpacity = 0.4, resolution = 48) =>
            view.create('glsurface3d', args, { colorMap, fillOpacity, resolution, lighting: false, wire: { visible: false } });
    if (name === 'disc') {
        const style = { fillColor: red, fillOpacity: 0.4 };
        view.create('glplane3d', [[0, 0, 0], [1, 0, 0.3], [0, 1, 0]], style);
        view.create('glcircle3d', [[0, 0, 0], [-0.3, 0, 1], 1.5], style);
    } else if (name === 'tube') {
        surface([(u, v) => 2 * Math.cos(u), (u, v) => 2 * Math.sin(u), (u, v) => v,
            [0, 4 * Math.PI], [-1.5, 1.5]], blue);
    } else if (name === 'back') {
        for (const r of [2.4, 2.1, 1.8, 1.5]) {
            surface([(u, v) => r * Math.cos(u) * Math.sin(v), (u, v) => r * Math.sin(u) * Math.sin(v),
                (u, v) => r * Math.cos(v), [0, 2 * Math.PI], [0, Math.PI]], red, 0.15);
        }
        surface([() => -2.8, [-3, 3], [-3, 3]], '#101010', 1);
    } else {
        const saddle = name.includes('saddle'), opaque = name.includes('opaque'),
            f = saddle ? (x, y) => (x * x - y * y) / 3 : (x) => 0.3 * x,
            outer = saddle ? [-2.4, 2.4] : q, patch = saddle ? [-1.2, 1.2] : [-1, 1];
        surface([f, outer, outer], opaque ? '#f0d060' : red, opaque ? 1 : 0.4);
        surface([f, patch, patch], opaque ? blue : red, opaque ? 0.5 : 0.4, saddle ? 24 : 48);
    }
    return ready();
}

// A two-turn cylinder has two independent sheets. Count shared edges once per turn.
function splitTurns(d) {
    const params = Buffer.from(d.par, 'base64'), triangles = Buffer.from(d.idx, 'base64'),
        turns = [[], []];
    for (let i = 0; i < triangles.length; i += 12) {
        const t = triangles.subarray(i, i + 12);
        const u = (j) => params.readFloatLE(t.readUInt32LE(4 * j) * 8);
        turns[Number(u(0) + u(1) + u(2) > 1.5)].push(t);
    }
    return turns.map((a) => ({ ...d, idx: Buffer.concat(a).toString('base64') }));
}

const br = await launch(), failures = [];
console.log(engine, br.version(), 'scene azimuth mode samples wrong(>16) percent max mean');
try {
    for (const mode of ['webgl2', 'webgl1', 'vertex']) {
        for (const name of ['plane', 'saddle', 'opaque-plane', 'opaque-saddle', 'disc', 'tube', 'back']) {
            for (const [az, el] of [[0.9, 0.55], [2.1, 0.8]]) {
                const { p, close } = await page(br, dist, mode !== 'webgl2');
                let g;
                try {
                    await p.evaluate(() => Object.assign(document.getElementById('box').style, { width: '300px', height: '300px' }));
                    await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
                    await p.evaluate(create, { name, az, el, noDepthWrite: mode === 'vertex' });
                    g = await p.evaluate(() => grab());
                } finally {
                    await close();
                }
                assert.equal(g.mode, mode === 'vertex' ? 'webgl1' : mode);
                assert.equal(g.err, 0);
                if (!g.depth) {
                    assert.equal(g.passes, 0);
                    assert.equal(g.warnings.filter((s) => s.includes('depth texture')).length, 1);
                    console.log(name, az, mode, 'no depth texture, warned');
                    continue;
                }
                assert.equal(g.passes, 8);
                if (name === 'tube') g.d = splitTurns(g.d[0]);
                const lists = R.layers(g);
                // At a depth tie an annotation belongs in front of its opaque support.
                if (name.startsWith('opaque')) {
                    // The saddle can meet the ray a second time. Break only
                    // ties with the matching support, leaving other hits alone.
                    for (const hits of lists) {
                        if (!hits || hits.length < 2) continue;
                        for (const patch of hits) {
                            if (patch.a === 1) continue;
                            const base = hits.find((e) => e.a === 1 && Math.abs(e.z - patch.z) < 1e-7);
                            if (base) patch.z = base.z - Number.EPSILON;
                        }
                    }
                }
                const ref = R.compose(g, lists), rim = R.rim(ref.key, g.w, g.h, 1);
                const result = R.stat(R.diffs(R.pixels(g.px), ref.px, g.w * g.h),
                    (i) => !rim[i] && lists[i]?.length >= 2, 16);
                const { n, bad, pct, max, mean } = result;
                console.log(name, az, mode, n, bad, pct?.toFixed(5), max.toFixed(3), mean?.toFixed(3));
                if (!n || pct > 0.1) failures.push([name, az, mode, result]);
            }
        }
    }
} finally {
    await br.close();
}
assert.deepEqual(failures, []);
