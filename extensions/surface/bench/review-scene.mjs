// Run from a checkout with the core, GL3D and scene bundles built, or pass its path.
// Usage: node extensions/surface/bench/review-scene.mjs [checkout] [--check]
import { join, resolve } from 'node:path';
import process from 'node:process';
import { launch, page } from '../test/browser/helpers.js';

const args = process.argv.slice(2);
const checkout = resolve(args.find((arg) => arg !== '--check') ?? '.');
const tolerance = 1e-6;

function matches(expected, actual) {
    if (typeof expected === 'number') {
        return Number.isFinite(actual) && Math.abs(expected - actual) <= tolerance;
    }
    if (Array.isArray(expected)) {
        return Array.isArray(actual) && expected.length === actual.length &&
            expected.every((value, index) => matches(value, actual[index]));
    }
    if (expected && typeof expected === 'object') {
        return !!actual && Object.entries(expected).every(([key, value]) => matches(value, actual[key]));
    }
    return expected === actual;
}

async function diagnose(p, mode) {
    await p.setContent('<!doctype html><html lang="en"><body><div id="host" style="width: 480px"></div></body></html>');
    if (mode === 'cpu') {
        await p.evaluate(() => {
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                return /webgl/i.test(type) ? null : getContext.call(this, type, ...args);
            };
        });
    }
    for (const file of ['distrib/jsxgraph.css', 'extensions/surface/scene.css']) {
        await p.addStyleTag({ path: join(checkout, file) });
    }
    for (const file of ['jsxgraphcore.js', 'jsxgraph-gl3d.js', 'jsxgraph-scene.js']) {
        await p.addScriptTag({ path: join(checkout, 'distrib', file) });
    }

    const observations = await p.evaluate(async (mode) => {
        const results = [];
        const modes = new Set();
        const record = (name, expected, actual) => results.push({ name, expected, actual });
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        async function mount(objects, options = {}) {
            const scene = JXG.SurfaceScene.mount(document.getElementById('host'), {
                resolution: 16,
                box: [[-1, 1], [-1, 1], [-2, 2]],
                objects,
                ...options
            });
            for (let i = 0; scene.inspect().mode === 'pending' && i < 120; i++) await frame();
            await frame();
            await frame();
            modes.add(scene.inspect().mode);
            return scene;
        }
        const graph = (id, z) => ({ id, type: 'graph', x: [-1, 1], y: [-1, 1], z });
        const point = (uv) => ({ id: 'P', type: 'point', at: { on: 'S', uv } });
        const normal = { id: 'N', type: 'normal', of: 'S', at: 'P' };

        const folded = await mount([
            { id: 'S', type: 'parametric', x: 'u^2', y: 'v', z: 'u*(u^2-0.49)/2', u: [-1, 1], v: [-1, 1] },
            point([-0.7, 0.3]),
            normal
        ]);
        const foldedState = () => ({
            xyz: folded.answer().points.P,
            uv: folded.shareState().pts?.P,
            normalZ: folded.inspect().objects.N.normal?.[2]
        });
        const setFoldedU = (u) => folded.applyShareState({ k: 'scene', v: 1, pts: { P: [u, 0.3] } });
        // The two sheets meet at u = ±0.7, so only the parameters tell them apart.
        const expectedFolded = (u) => ({
            xyz: [u ** 2, 0.3, u * (u ** 2 - 0.49) / 2],
            uv: [u, 0.3],
            normalZ: 2 * u / Math.hypot((3 * u ** 2 - 0.49) / 2, 2 * u)
        });
        record('S1 folded glider creation', expectedFolded(-0.7), foldedState());
        setFoldedU(-0.7);
        const saved = folded.answer();
        setFoldedU(0.7);
        record('S1 opposite sheet before restore', expectedFolded(0.7), foldedState());
        const accepted = folded.restore(saved);
        record('S1 folded glider restore', { ...expectedFolded(-0.7), accepted: true }, { ...foldedState(), accepted });

        async function intersection(zA, zB, order, lineX) {
            const scene = await mount([
                graph('A', zA), graph('B', zB), { id: 'I', type: 'intersection', of: order }
            ]);
            const { points, vertices, pieces, stats } = scene.inspect().objects.I;
            let residual = null;
            let yTraversal = 0;
            for (const [i, [x, y, z]] of points.entries()) {
                const a = scene.object('A').F(x, y)[2];
                const b = scene.object('B').F(x, y)[2];
                residual = Math.max(residual ?? 0, Math.abs(z - a), Math.abs(z - b));
                if (i > 0) yTraversal += Math.abs(y - points[i - 1][1]);
            }
            const actual = { vertices, pieces, visiblePixels: stats.visible, hiddenPixels: stats.hidden, residual };
            if (lineX !== undefined) {
                actual.maxLineError = points.length ? Math.max(...points.map(([x, , z]) => Math.hypot(x - lineX, z))) : null;
                actual.yExtent = points.length ? [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))] : null;
                actual.yTraversal = yTraversal;
            }
            return actual;
        }
        const noIntersection = { vertices: 0, pieces: 0, visiblePixels: 0, hiddenPixels: 0, residual: null };
        const oneVerticalLine = { pieces: 1, hiddenPixels: 0, residual: 0, maxLineError: 0, yExtent: [-1, 1], yTraversal: 2 };
        for (const order of [['A', 'B'], ['B', 'A']]) {
            const direction = order.join(', ');
            record(`S2 disjoint step (${direction})`, noIntersection,
                await intersection(0, '(x-0.123)/abs(x-0.123)', order));
            record(`S2 smooth crossing (${direction})`, oneVerticalLine,
                await intersection(0, 'x-0.123', order, 0.123));
            record(`S3 tangency (${direction})`, oneVerticalLine,
                await intersection('x^2', 0, order, 0));
        }

        const ranged = await mount([
            { ...graph('S', 'a*x'), x: [0, 'a'] },
            point([0.25, -0.25]),
            normal,
            { id: 'C', type: 'curve', on: 'S', u: 't', v: 0, t: [0, 0.25] }
        ], { params: [{ name: 'a', min: -1, max: 1, value: 0.5, step: 0.1 }] });
        const rangeState = () => {
            const surface = ranged.object('S');
            const mesh = surface.mesh();
            const rightEdgeX = surface.paramRange()[0][1];
            const message = document.querySelector('.sx-error').textContent;
            return {
                rightEdgeX,
                meshZ: mesh.positions[3 * mesh.nu + 2],
                functionZ: surface.F(rightEdgeX, 0)[2],
                pointZ: ranged.answer().points.P[2],
                curveZ: ranged.object('C').samples().filter(Boolean).at(-1)?.p[2],
                normalX: ranged.inspect().objects.N.normal?.[0],
                rangeError: message.length > 0,
                message
            };
        };
        const expectedRange = (a, rangeError = false) => ({
            rightEdgeX: a,
            meshZ: a * a,
            functionZ: a * a,
            pointZ: a * 0.25,
            curveZ: a * 0.25,
            normalX: -a / Math.hypot(a, 1),
            rangeError
        });
        record('S4 valid range', expectedRange(0.5), rangeState());
        ranged.params().set('a', -0.5);
        record('S4 rejected range', expectedRange(0.5, true), rangeState());
        ranged.setResolution(20);
        record('S4 resolution after rejection', expectedRange(0.5, true), rangeState());
        ranged.params().set('a', 0.6);
        record('S4 range recovery', expectedRange(0.6), rangeState());

        const cameraScene = await mount([graph('S', 'x*y')], {
            camera: { azimuth: 1.1, elevation: -0.45, trackball: false }
        });
        const pose = () => (({ azimuth, elevation }) => ({ azimuth, elevation }))(cameraScene.camera());
        record('Signed elevation on mount', { azimuth: 1.1, elevation: -0.45 }, pose());
        cameraScene.setCamera({ elevation: -0.3 });
        record('Signed elevation via setCamera', { azimuth: 1.1, elevation: -0.3 }, pose());
        cameraScene.destroy();

        return [{ name: 'Renderer mode', expected: [mode], actual: [...modes] }, ...results];
    }, mode);
    return [...observations, { name: 'Page errors', expected: { count: 0 }, actual: { count: p.errors.length, errors: p.errors } }];
}

const browser = await launch();
let discrepancies = 0;
try {
    console.log('Scene checkout', checkout);
    for (const mode of ['webgl2', 'cpu']) {
        const p = await page(browser);
        for (const { name, expected, actual } of await diagnose(p, mode)) {
            const pass = matches(expected, actual);
            if (!pass) discrepancies++;
            console.log(`${mode} ${pass ? 'PASS' : 'FAIL'} ${name}`);
            console.log('  Expected', JSON.stringify(expected));
            console.log('  Actual  ', JSON.stringify(actual));
        }
        await p.context().close();
    }
} finally {
    await browser.close();
}
console.log(`${discrepancies} discrepancies`);
if (args.includes('--check') && discrepancies > 0) process.exitCode = 1;
