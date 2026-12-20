// SCENE_OBJECTS browser tests (FEATURES §5, §9): several surfaces, two-sided colour, seams,
// coordinate graphs, planes, lines, intersections, gradients, normals and Frenet frames in
// SurfaceScene. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/objects.browser.js'
/* global SurfaceScene, JXG, scene, H */ // page globals, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';
import { clipPlaneToBox, polygonArea } from '../../geom3d.js';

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

const HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #scene{width:640px}</style>
<div id="scene"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>
<script>
// Test helpers in the page.
window.H = {
    settle: () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))),
    // View3D elevations run over [0, 2π): camera() elevations below 0 go through setCamera.
    camera: (c) => { scene.setCamera(c); scene.board.update(); return H.settle(); },
    pixel(sx, sy) {
        const layer = scene.view.glLayer();
        layer.render();
        const gl = layer.gl, px = new Uint8Array(4), s = layer.canvas.width / layer.board.canvasWidth;
        gl.readPixels(Math.floor(sx * s), layer.canvas.height - 1 - Math.floor(sy * s), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return Array.from(px);
    },
    // Window depth of a world point (smaller is nearer), as the GPU computes it.
    depth(p) {
        const P = JXG.GL3D.projection, q = P.applyMat(P.glMatrixFromView(scene.view), p);
        return q[2];
    }
};
</script>`;

let pages = 0;
async function open(t, spec) {
    const p = await page(browser, null);
    t.after(() => p.context().close());
    const name = '/__objects_' + ++pages + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
    await p.goto(server.url + name);
    await p.evaluate((s) => (window.scene = SurfaceScene.mount(document.querySelector('#scene'), s)), spec);
    await p.waitForFunction(() => !scene.view || scene.inspect().mode !== 'pending', null, { timeout: 15000 });
    await p.evaluate(() => H.settle());
    return p;
}
const inspect = (p) => p.evaluate(() => JSON.parse(JSON.stringify(scene.inspect())));
const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');

// --------------------------------------------------------------------------------- specs (FEATURES §8.2)

const MOBIUS = {
    box: 'auto',
    boxAspect: 'equal',
    camera: { azimuth: -0.9, elevation: 0.62 },
    objects: [
        { id: 'M', type: 'parametric', x: '(2+v*cos(u/2))*cos(u)', y: '(2+v*cos(u/2))*sin(u)', z: 'v*sin(u/2)', u: [0, '2pi'], v: [-0.8, 0.8], resolution: [144, 24], color: '#4f7cc4', backColor: '#e08a3c', seam: 'auto' },
        { id: 'edge', type: 'curve', on: 'M', u: 't', v: '0.8', t: [0, '4pi'], color: '#a10e48', width: 2.5 },
        { id: 'mid', type: 'curve', on: 'M', u: 't', v: '0', t: [0, '2pi'], color: '#16304f', width: 2, dash: true },
        { id: 'P', type: 'point', at: { on: 'M', uv: [1, 0.4] }, name: 'P' }
    ]
};
const INTERSECT = {
    box: [[-1.6, 1.6], [-1.6, 1.6], [0, 2.6]],
    boxAspect: 'box',
    zClip: [0, 2.6],
    objects: [
        { id: 'A', type: 'graph', z: 'x^2+y^2', x: [-1.6, 1.6], y: [-1.6, 1.6], color: '#4f7cc4' },
        { id: 'B', type: 'graph', z: '1+x/2', x: [-1.6, 1.6], y: [-1.6, 1.6], color: '#e08a3c', opacity: 0.85 },
        { id: 'AB', type: 'intersection', of: ['A', 'B'], color: '#a10e48', width: 3 },
        { id: 'P', type: 'point', at: { on: 'A', uv: [0.5, -0.8] }, name: 'P' }
    ]
};
const VECTORS = {
    box: 'auto',
    boxAspect: 'box',
    objects: [
        { id: 'S', type: 'graph', z: '1.5exp(-(x^2+y^2)/2)', x: [-2, 2], y: [-2, 2] },
        { id: 'P', type: 'point', at: { on: 'S', uv: [0.6, -0.4] }, name: 'P' },
        { id: 'g', type: 'gradient', of: 'S', at: 'P', position: 'floor', scale: 0.8, name: '∇f' },
        { id: 'n', type: 'normal', of: 'S', at: 'P', length: 0.8, name: 'n' },
        { id: 'a', type: 'vector', at: [-1.5, -1.5, 0.3], v: [1, 0.5, 0], color: '#4aa36c', name: 'a' },
        { id: 'b', type: 'vector', at: [-1.5, -1.5, 0.3], v: [0.2, 1, 0.4], color: '#9467bd', name: 'b' },
        { id: 'axb', type: 'vector', at: [-1.5, -1.5, 0.3], v: [0.2, -0.4, 0.9], color: '#8c8c3a', name: 'a×b' }
    ]
};
const COORDINATES = {
    box: [[-2.5, 2.5], [-2.5, 2.5], [-1.5, 2]],
    boxAspect: 'equal',
    objects: [
        { id: 'ball', type: 'spherical', rho: '0.9+0.12sin(4theta)sin(3phi)', theta: [0, '2pi'], phi: [0, 'pi'], resolution: [96, 48] },
        { id: 'dish', type: 'cylindrical', z: '-1.4+0.12r^2+0.08r*cos(3theta)', r: [0.3, 2.2], theta: [0, '2pi'] },
        { id: 'wx', type: 'graph', axis: 'x', x: '2.4+0.1sin(2y)cos(2z)', y: [-2.2, 2.2], z: [-1.4, 1.8] },
        { id: 'wy', type: 'graph', axis: 'y', y: '2.4+0.1cos(2x)sin(2z)', x: [-2.2, 2.2], z: [-1.4, 1.8], opacity: 0.7 }
    ]
};
const PLANES = {
    box: [[-2, 2], [-2, 2], [-1, 4]],
    boxAspect: 'box',
    zClip: [-1, 4],
    objects: [
        { id: 'S', type: 'graph', z: '4-x^2-y^2', x: [-2, 2], y: [-2, 2], color: '#4f7cc4' },
        { id: 'Pi', type: 'plane', point: [0, 0, 2], normal: [1, 1, 2], color: '#e08a3c', opacity: 0.6 },
        { id: 'T', type: 'intersection', of: ['S', 'Pi'], color: '#a10e48', width: 3 },
        { id: 'Q', type: 'point', at: [0.5, 0.5, 1.5], name: 'Q' },
        { id: 'nl', type: 'line', point: [0.5, 0.5, 1.5], direction: [1, 1, 2], color: '#16304f', dash: true },
        { id: 'far', type: 'plane', point: [0, 0, 9], normal: [0, 0, 1] },
        { id: 'sq', type: 'plane', point: [0, 0, 0], normal: [0, 0, 1], size: 1, opacity: 0.5 },
        { id: 'H', type: 'plane', point: [0, 0, 3], normal: [0, 0, 1], opacity: 0.5 },
        { id: 'PH', type: 'intersection', of: ['Pi', 'H'] }
    ]
};

// --------------------------------------------------------------------------------- tests

test('two intersecting graphs: pick returns the front-most surface from two cameras; hidden parts of each fade', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, INTERSECT);
    const at = (camera) =>
        p.evaluate(async (c) => {
            await H.camera(c);
            const i = scene.inspect(),
                out = {};
            // Over (0, 0) the plane (z = 1) lies above the paraboloid (z = 0); over (1.4, 0)
            // the paraboloid (1.96) lies above the plane (1.7).
            for (const [x, y] of [[0, 0], [1.4, 0], [0.3, -0.5], [-0.9, 1.1]]) {
                const za = x * x + y * y, zb = 1 + x / 2, top = za > zb ? [x, y, za] : [x, y, zb];
                const hit = i.pick(i.project(top));
                out[x + ',' + y] = hit ? { id: hit.id, upper: za > zb ? 'A' : 'B', xyz: hit.xyz } : null;
            }
            out.P = i.objects.P.occluded;
            out.curve = i.objects.AB.stats;
            return out;
        }, camera);
    const above = await at({ azimuth: -0.55, elevation: Math.PI / 2 - 0.05 }),
        below = await at({ azimuth: -0.55, elevation: -(Math.PI / 2 - 0.05) });
    for (const key of ['0,0', '1.4,0', '0.3,-0.5', '-0.9,1.1']) {
        assert.equal(above[key].id, above[key].upper, 'from above ' + key + ' ' + JSON.stringify(above[key]));
        // From below the other surface is in front at the same (x, y).
        assert.equal(below[key].id === 'A' ? 'B' : 'A', below[key].upper, 'from below ' + key + ' ' + JSON.stringify(below[key]));
    }
    // P lies on A under the plane: hidden from above (the uv test on A fails where B is drawn), visible from below.
    assert.equal(above.P, true);
    assert.equal(below.P, false);
    // The intersection curve: hidden only where it is hidden on both surfaces.
    assert.ok(above.curve.visible > 300 && above.curve.hidden < 5, JSON.stringify(above.curve));
    noErrors(p);
});

test('intersection curves: every vertex lies on both surfaces within 1e-6 (graph–graph, graph–plane, plane–plane)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    let p = await open(t, INTERSECT);
    let i = await inspect(p);
    const AB = i.objects.AB;
    assert.ok(AB.vertices > 200 && AB.pieces === 1, AB.vertices + ' ' + AB.pieces);
    let worst = 0;
    for (const [x, y, z] of AB.points) worst = Math.max(worst, Math.abs(z - (x * x + y * y)), Math.abs(z - (1 + x / 2)));
    assert.ok(worst <= 1e-6, 'graph–graph residual ' + worst);
    // Seen from above it is the circle with centre (1/4, 0) and radius √17/4.
    for (const [x, y] of AB.points) assert.ok(Math.abs(Math.hypot(x - 0.25, y) - Math.sqrt(17) / 4) < 1e-6);
    noErrors(p);
    p = await open(t, PLANES);
    i = await inspect(p);
    worst = 0;
    for (const [x, y, z] of i.objects.T.points) worst = Math.max(worst, Math.abs(z - (4 - x * x - y * y)), Math.abs(x + y + 2 * z - 4));
    assert.ok(i.objects.T.vertices > 200, String(i.objects.T.vertices));
    assert.ok(worst <= 1e-6, 'graph–plane residual ' + worst);
    // Plane ∩ plane: the line x + y = −2 at z = 3, cut to the box.
    const PH = i.objects.PH;
    assert.ok(PH.vertices > 50);
    for (const [x, y, z] of PH.points) {
        assert.ok(Math.abs(z - 3) < 1e-9 && Math.abs(x + y + 2) < 1e-9, String([x, y, z]));
        assert.ok(Math.abs(x) <= 2 + 1e-9 && Math.abs(y) <= 2 + 1e-9);
    }
    noErrors(p);
});

test('planes and lines: polygon area, a plane outside the box is empty, a size square, the line cut to the box', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, PLANES);
    const i = await inspect(p);
    const box = PLANES.box,
        expected = polygonArea(clipPlaneToBox([0, 0, 2], [1, 1, 2], box));
    assert.ok(Math.abs(i.objects.Pi.area - expected) < 1e-9, i.objects.Pi.area + ' vs ' + expected);
    assert.ok(i.objects.Pi.vertices > 0);
    assert.deepEqual(i.objects.Pi.wrap, { u: 'none', v: 'periodic' });
    assert.equal(i.objects.far.vertices, 0);
    assert.equal(i.objects.far.area, 0);
    assert.ok(Math.abs(i.objects.sq.area - 4) < 1e-9);
    // Mesh vertices of the plane lie in the plane and in the box.
    const r = await p.evaluate(() => {
        const m = scene.object('Pi').mesh(), P = m.positions;
        let off = 0, out = 0;
        for (let k = 0; k < P.length; k += 3) {
            if (!Number.isFinite(P[k])) continue;
            off = Math.max(off, Math.abs(P[k] + P[k + 1] + 2 * P[k + 2] - 4));
            if (Math.abs(P[k]) > 2 + 1e-5 || Math.abs(P[k + 1]) > 2 + 1e-5 || P[k + 2] < -1 - 1e-5 || P[k + 2] > 4 + 1e-5) out++;
        }
        return { off, out };
    });
    assert.ok(r.off < 1e-5 && r.out === 0, JSON.stringify(r));
    // The normal line through Q: t ∈ [−1.25, 1.25], both ends on the box faces.
    assert.ok(Math.abs(i.objects.nl.range[0] + 1.25) < 1e-12 && Math.abs(i.objects.nl.range[1] - 1.25) < 1e-12);
    const [e0, e1] = i.objects.nl.ends;
    assert.ok(Math.abs(e0[2] + 1) < 1e-12 && Math.abs(e1[2] - 4) < 1e-12, JSON.stringify(i.objects.nl.ends));
    assert.ok(i.objects.nl.stats.visible > 20 && i.objects.nl.stats.hidden > 20, JSON.stringify(i.objects.nl.stats));
    noErrors(p);
});

test('coordinate graphs: cylindrical, spherical, x = f(y, z) and y = f(x, z) lie in their analytic extent and the box; distinct colours', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, COORDINATES);
    const r = await p.evaluate(() => {
        const box = scene.view.bbox3D, out = {};
        for (const id of ['ball', 'dish', 'wx', 'wy']) {
            const P = scene.object(id).mesh().positions;
            let n = 0, outside = 0, bad = 0;
            for (let k = 0; k < P.length; k += 3) {
                const x = P[k], y = P[k + 1], z = P[k + 2];
                if (!Number.isFinite(x)) continue;
                n++;
                if (x < box[0][0] - 1e-6 || x > box[0][1] + 1e-6 || y < box[1][0] - 1e-6 || y > box[1][1] + 1e-6 || z < box[2][0] - 1e-6 || z > box[2][1] + 1e-6) outside++;
                const rho = Math.hypot(x, y, z), r = Math.hypot(x, y), th = Math.atan2(y, x);
                if (id === 'ball' && !(rho >= 0.78 - 1e-5 && rho <= 1.02 + 1e-5)) bad++;
                if (id === 'dish' && !(r >= 0.3 - 1e-5 && r <= 2.2 + 1e-5 && Math.abs(z - (-1.4 + 0.12 * r * r + 0.08 * r * Math.cos(3 * th))) < 1e-5)) bad++;
                if (id === 'wx' && Math.abs(x - (2.4 + 0.1 * Math.sin(2 * y) * Math.cos(2 * z))) > 1e-5) bad++;
                if (id === 'wy' && Math.abs(y - (2.4 + 0.1 * Math.cos(2 * x) * Math.sin(2 * z))) > 1e-5) bad++;
            }
            out[id] = { n, outside, bad };
        }
        return out;
    });
    for (const id of ['ball', 'dish', 'wx', 'wy']) {
        assert.ok(r[id].n > 500, id + ' ' + JSON.stringify(r[id]));
        assert.equal(r[id].outside, 0, id);
        assert.equal(r[id].bad, 0, id);
    }
    const i = await inspect(p);
    assert.deepEqual(['ball', 'dish', 'wx', 'wy'].map((id) => i.objects[id].color), ['ramp', '#e08a3c', '#9467bd', '#c9534f']);
    assert.deepEqual(i.objects.ball.wrap, { u: 'periodic', v: 'none' });
    assert.deepEqual(i.objects.dish.wrap, { u: 'none', v: 'periodic' });
    noErrors(p);
});

test('Möbius strip: back colour drawn on the far side of each patch; edge classification equal for t and t + 2π with v → −v', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, MOBIUS);
    const r = await p.evaluate(async () => {
        const i = scene.inspect(), M = scene.object('M'), F = (u, v) => M.F(u, v);
        // Colour at visible points: front (blue) where F_u × F_v faces the viewer, else back (orange).
        const out = { front: 0, back: 0, wrong: [], checked: 0 };
        for (let k = 0; k < 80; k++) {
            const u = 0.05 + (2 * Math.PI - 0.1) * ((k * 0.618034) % 1), v = -0.7 + 1.4 * ((k * 0.754878) % 1);
            const p0 = F(u, v);
            if (scene.view.isOccluded(p0, { on: M, uv: [u, v] })) continue;
            const h = 1e-5, a = F(u + h, v), b = F(u - h, v), c = F(u, v + h), d = F(u, v - h);
            const Fu = [0, 1, 2].map((j) => (a[j] - b[j]) / (2 * h)), Fv = [0, 1, 2].map((j) => (c[j] - d[j]) / (2 * h));
            const n = [Fu[1] * Fv[2] - Fu[2] * Fv[1], Fu[2] * Fv[0] - Fu[0] * Fv[2], Fu[0] * Fv[1] - Fu[1] * Fv[0]];
            const len = Math.hypot(...n), q = p0.map((x, j) => x + (1e-3 * n[j]) / len);
            const dz = H.depth(q) - H.depth(p0);
            if (Math.abs(dz) < 1e-7) continue; // edge-on
            const s = i.project(p0), hit = i.pick(s);
            // Only points that are front-most at their own pixel (the occlusion test is
            // tolerant near folds); the pixel hue then tells the side.
            if (!hit || !hit.xyz || Math.hypot(...hit.xyz.map((x, j) => x - p0[j])) > 0.05) continue;
            const px = H.pixel(s[0], s[1]);
            const blue = px[2] > px[0], orange = px[0] > px[2];
            const facing = dz < 0;
            out.checked++;
            if (facing) out.front++;
            else out.back++;
            if ((facing && !blue) || (!facing && !orange)) out.wrong.push([u, v, px, facing]);
        }
        // Edge u = t, v = 0.8 on [0, 4π]: the point at t + 2π is (t, −0.8).
        out.mismatch = 0;
        out.edgeChecked = 0;
        for (let k = 0; k <= 600; k++) {
            const tt = k < 100 ? -0.05 + 0.1 * (k / 100) + (k % 2 ? 2 * Math.PI : 0) : (2 * Math.PI * (k - 100)) / 500;
            const q = F(tt, 0.8);
            const a = scene.view.isOccluded(q, { on: M, uv: [tt + 2 * Math.PI, 0.8] }), b = scene.view.isOccluded(q, { on: M, uv: [tt, -0.8] });
            out.edgeChecked++;
            if (a !== b) out.mismatch++;
        }
        out.wrap = i.objects.M.wrap;
        out.backColor = i.objects.M.backColor;
        out.edge = i.objects.edge.stats;
        // Hidden runs of the edge: in this view the edge passes behind the strip once (at the
        // twist). Where it is the silhouette (top, bottom, left and right of the ring) the rim
        // rule of onSurfaceAt keeps it solid instead of cutting it into short dashes.
        out.hiddenRuns = scene.object('edge')._runs.hidden.map((h) => h.points.length);
        return out;
    });
    assert.deepEqual(r.wrap, { u: 'flip', v: 'none' });
    assert.equal(r.backColor, '#e08a3c');
    assert.ok(r.front >= 5 && r.back >= 5, JSON.stringify(r));
    assert.ok(r.wrong.length <= 1, JSON.stringify(r.wrong));
    assert.equal(r.mismatch, 0, String(r.edgeChecked));
    assert.ok(r.edge.visible > 400 && r.edge.hidden > 25, JSON.stringify(r.edge));
    assert.ok(r.hiddenRuns.length <= 3 && Math.max(...r.hiddenRuns) >= 10, JSON.stringify(r.hiddenRuns));
    noErrors(p);
});

test('vectors: gradient and normal match the analytic values to 1e-6, follow the glider, occluded heads fade (≤ 0.35), labels', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, VECTORS);
    const exact = (x, y) => {
        const f = 1.5 * Math.exp(-(x * x + y * y) / 2),
            fx = -x * f,
            fy = -y * f,
            n = Math.hypot(fx, fy, 1);
        return { f, g: [fx, fy], n: [-fx / n, -fy / n, 1 / n] };
    };
    const check = (i, x, y) => {
        const e = exact(x, y),
            g = i.objects.g,
            n = i.objects.n;
        g.gradient.forEach((v, k) => assert.ok(Math.abs(v - e.g[k]) <= 1e-6, 'gradient ' + g.gradient + ' vs ' + e.g));
        n.normal.forEach((v, k) => assert.ok(Math.abs(v - e.n[k]) <= 1e-6, 'normal ' + n.normal + ' vs ' + e.n));
        // Gradient on the floor, scaled by 0.8; normal of length 0.8 from the surface point.
        const z0 = i.box[2][0];
        [x, y, z0].forEach((v, k) => assert.ok(Math.abs(g.from[k] - v) < 1e-9));
        [x + 0.8 * e.g[0], y + 0.8 * e.g[1], z0].forEach((v, k) => assert.ok(Math.abs(g.to[k] - v) < 1e-6));
        [x, y, e.f].forEach((v, k) => assert.ok(Math.abs(n.from[k] - v) < 1e-9));
        n.to.forEach((v, k) => assert.ok(Math.abs(v - (n.from[k] + 0.8 * e.n[k])) < 1e-6));
    };
    let i = await inspect(p);
    check(i, 0.6, -0.4);
    // The glider moves: both follow (function-valued coordinates).
    await p.evaluate(async () => {
        scene.restore({ points: { P: [-0.5, 0.9, 1.5 * Math.exp(-(0.25 + 0.81) / 2)] } });
        await H.settle();
    });
    i = await inspect(p);
    check(i, -0.5, 0.9);
    // Occluded arrow heads fade: opacity ≤ 0.35 on the rendered head.
    const heads = await p.evaluate(() => {
        const i = scene.inspect(), out = {};
        for (const id of ['a', 'b', 'axb', 'g', 'n']) {
            const node = document.querySelector('[data-sx="' + id + '-head"]'),
                label = document.querySelector('[data-sx="' + id + '-label"]');
            out[id] = { tip: i.objects[id].occluded.tip, opacity: Number(node.getAttribute('fill-opacity')), label: label?.textContent ?? null };
        }
        return out;
    });
    const hidden = Object.values(heads).filter((h) => h.tip);
    assert.ok(hidden.length >= 1, JSON.stringify(heads));
    for (const h of Object.values(heads)) {
        if (h.tip) assert.ok(h.opacity <= 0.35, JSON.stringify(h));
        else assert.equal(h.opacity, 1);
    }
    assert.deepEqual(['a', 'b', 'axb', 'g', 'n'].map((id) => heads[id].label), ['a', 'b', 'a×b', '∇f', 'n']);
    // A gradient where f is not differentiable is hidden.
    const q = await open(t, { objects: [{ id: 'S', type: 'graph', z: 'sqrt(x^2+y^2)' }, { id: 'g', type: 'gradient', of: 'S', at: [0, 0] }, { id: 'h', type: 'gradient', of: 'S', at: [1, 0], position: 'surface' }] });
    const j = await inspect(q);
    assert.equal(j.objects.g.gradient, null);
    assert.equal(j.objects.g.from, null);
    assert.ok(Math.abs(j.objects.h.gradient[0] - 1) < 1e-6 && Math.abs(j.objects.h.from[2] - 1) < 1e-9 && Math.abs(j.objects.h.to[2] - 1) < 1e-9);
    noErrors(p);
    noErrors(q);
});

test('frame on a helix: κ and τ readout, orthonormal frame, osculating circle; degenerate on a line', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        box: [[-2, 2], [-2, 2], [0, 4]],
        boxAspect: 'equal',
        objects: [
            { id: 'C', type: 'curve', x: '1.5cos(t)', y: '1.5sin(t)', z: '0.5t', t: [0, 8] },
            { id: 'F', type: 'frame', of: 'C', at: 1, length: 0.7 },
            { id: 'L', type: 'curve', x: '1+0.1t', y: '2-0.2t', z: '0.5t', t: [0, 2] },
            { id: 'G', type: 'frame', of: 'L', at: 0.7 },
            { id: 'R', type: 'curve', x: 'cos(2000t)', y: 'sin(2000t)', z: '3', t: [0, 0.01] },
            { id: 'K', type: 'frame', of: 'R', at: 0.005 }
        ]
    });
    const i = await inspect(p);
    const F = i.objects.F;
    assert.ok(Math.abs(F.kappa - 0.6) < 1e-6 && Math.abs(F.tau - 0.2) < 1e-4, F.kappa + ' ' + F.tau);
    assert.equal(F.degenerate, false);
    assert.ok(Math.abs(F.radius - 1 / 0.6) < 1e-5);
    assert.deepEqual(F.arrows, { T: { visible: true }, N: { visible: true }, B: { visible: true } });
    for (const v of [F.T, F.N, F.B]) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9);
    assert.equal(F.readout, 'Curvature κ = 0.6, torsion τ = 0.2, t = 1');
    const dom = await p.evaluate(() => [...document.querySelectorAll('.sx-readout')].map((n) => [n.dataset.for, n.textContent]));
    if (dom.length) assert.deepEqual(dom.find((d) => d[0] === 'F'), ['F', 'Curvature κ = 0.6, torsion τ = 0.2, t = 1']);
    const G = i.objects.G;
    assert.equal(G.degenerate, 'straight');
    assert.equal(G.readout, 'Curvature κ = 0, torsion τ = —, t = 0.7');
    assert.deepEqual(G.arrows, { T: { visible: true }, N: { visible: false }, B: { visible: false } });
    assert.equal(G.radius, null);
    assert.ok(Math.abs(i.objects.K.kappa - 1) < 1e-6, 'the frame uses the short parameter range');
    // The circle and arrows are drawn as tagged SVG.
    const tags = await p.evaluate(() => ['F-T-head', 'F-N-head', 'F-B-head', 'F-circle'].map((t) => !!document.querySelector('[data-sx="' + t + '"]')));
    assert.deepEqual(tags, [true, true, true, true]);
    noErrors(p);
});
