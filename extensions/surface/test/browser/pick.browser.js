// Fix h (FEATURES §7h): view.pick precision on small boards. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/pick.browser.js'
/* global SurfaceScene, JXG, scene */ // page globals, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    if (skipUnlessPlaywright({ skip() {} })) return;
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

const html = (size) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:0} #scene{width:${size}px} #scene .sx-view{aspect-ratio:1}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>`;

// plot3d's graph and the parametric preset's torus (opaque, so it occludes and can be picked).
const SPECS = {
    graph: { objects: [{ id: 'S', type: 'graph', z: 'sin(x)*cos(y)', x: [-3, 3], y: [-3, 3] }] },
    torus: {
        objects: [
            { id: 'S', type: 'parametric', x: '(2+cos(v))*cos(u)', y: '(2+cos(v))*sin(u)', z: 'sin(v)', u: [0, '2pi'], v: [0, '2pi'], resolution: [96, 48] }
        ]
    }
};

let pages = 0;
async function open(t, size, spec) {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    const name = '/__pick_' + ++pages + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: html(size) }));
    await p.goto(server.url + name);
    await p.evaluate((s) => (window.scene = SurfaceScene.mount(document.querySelector('#scene'), s)), spec);
    await p.waitForFunction(() => scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    return p;
}

// In the page: 3 camera rotations, then picks at 20 seeded random visible targets (at pick
// scales 1 and 0.25) and at occluded ones.
function measure({ periodic }) {
    const view = scene.view,
        board = scene.board,
        S = scene.object('S'),
        layer = view.glLayer(),
        G = JXG.GL3D;
    for (const [da, de] of [
        [0.4, 0.1],
        [0.9, -0.15],
        [-0.35, 0.2]
    ]) {
        const c = scene.camera();
        scene.setCamera({ azimuth: c.azimuth + da, elevation: c.elevation + de });
    }
    let seed = 12345;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const [[u0, u1], [v0, v1]] = S.paramRange();
    const W = board.canvasWidth,
        H = board.canvasHeight;
    const depth = (p) => G.projection.toScreen(G.projection.glMatrixFromView(view), p, W, H)[2];
    const diff = (a, b, span) => {
        let d = Math.abs(a - b);
        if (periodic) d = Math.min(d, Math.abs(span - d));
        return d;
    };
    const visible = [],
        hidden = [];
    for (let k = 0; k < 4000 && (visible.length < 20 || hidden.length < 10); k++) {
        const u = u0 + (u1 - u0) * random(),
            v = v0 + (v1 - v0) * random(),
            p = S.F(u, v),
            [sx, sy] = scene.inspect().project(p);
        if (!(sx > 4 && sy > 4 && sx < W - 4 && sy < H - 4)) continue;
        // Visible / occluded: the uv test on S and the plain depth test agree, and the drawn depth
        // at the pixel confirms it. Silhouette and grazing targets, where the two tests may
        // disagree within a pixel, are no fair targets either way.
        const byUV = view.isOccluded(p, { on: S, uv: [u, v] }),
            info = view.occlusionInfo(p),
            dp = depth(p);
        if (byUV !== info.occluded || info.depth === null) continue;
        if (byUV) {
            if (hidden.length < 10 && info.depth < dp - 2e-3) hidden.push({ uv: [u, v], p, s: [sx, sy] });
        } else if (visible.length < 20 && Math.abs(info.depth - dp) <= 2e-3) visible.push({ uv: [u, v], p, s: [sx, sy] });
    }
    const errors = (scale) => {
        layer.pickScale = scale;
        return visible.map((t) => {
            const hit = view.pick(t.s, { element: S });
            if (!hit || !hit.uv) return Infinity;
            return Math.max(diff(hit.uv[0], t.uv[0], u1 - u0), diff(hit.uv[1], t.uv[1], v1 - v0));
        });
    };
    const full = errors(1),
        quarter = errors(0.25);
    layer.pickScale = 1;
    const nearer = hidden.map((t) => {
        const hit = view.pick(t.s);
        return hit && hit.xyz ? depth(hit.xyz) < depth(t.p) : false;
    });
    return { W, H, mode: layer.mode, count: visible.length, hiddenCount: hidden.length, full, quarter, nearer };
}

for (const size of [300, 460])
    for (const [name, spec] of Object.entries(SPECS))
        test(`${name} on a ${size} px board: visible picks within 1e-3 (pick scale 1 and 0.25), occluded picks nearer`, async (t) => {
            if (skipUnlessPlaywright(t)) return;
            const p = await open(t, size, spec);
            const r = await p.evaluate(measure, { periodic: name === 'torus' });
            assert.equal(r.mode, 'webgl2');
            assert.deepEqual([r.W, r.H], [size, size]);
            assert.equal(r.count, 20, 'twenty visible targets');
            const worst = (a) => Math.max(...a);
            t.diagnostic(`worst |Δuv|∞: ${worst(r.full).toExponential(2)} (scale 1), ${worst(r.quarter).toExponential(2)} (scale 0.25); occluded targets ${r.hiddenCount}`);
            assert.ok(worst(r.full) <= 1e-3, 'scale 1: ' + worst(r.full));
            assert.ok(worst(r.quarter) <= 1e-3, 'scale 0.25: ' + worst(r.quarter));
            if (name === 'torus') assert.ok(r.hiddenCount >= 5, 'occluded targets on the torus');
            assert.ok(r.nearer.every(Boolean), JSON.stringify(r.nearer));
            assert.deepEqual(p.errors, []);
        });
