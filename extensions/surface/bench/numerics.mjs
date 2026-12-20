// CPU-only diagnostics. Pass a second checkout's root to measure the same
// workloads there. Use interaction.mjs --check for the release budgets.
import assert from 'node:assert/strict';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.argv[2]
    ? pathToFileURL(resolve(process.argv[2], 'extensions/surface') + '/')
    : new URL('../', import.meta.url);
const { parse, sample } = await import(new URL('math.js', root));
const { contourLevels } = await import(new URL('map-geometry.js', root));
const { sampleGraph, sampleParametric } = await import(new URL('gl3d/mesh.js', root));
const { criticalPoints, constrainedExtrema } = await import(new URL('analysis.js', root));

function measure(name, run) {
    const times = [];
    for (let i = -3; i < 11; i++) {
        const start = performance.now();
        const result = run();
        const ms = performance.now() - start;
        assert.ok(result);
        if (i >= 0) times.push(ms);
    }
    times.sort((a, b) => a - b);
    console.log(name, 'median ms', times[5].toFixed(2), 'max', times[10].toFixed(2));
}

const domain = [[-2, 2], [-2, 2]], hills = parse('7xy/e^(x^2+y^2)').f;
const torus = ['(2+cos(v))*cos(u)', '(2+cos(v))*sin(u)', 'sin(v)'].map(
    (source) => parse(source, { variables: ['u', 'v'] }).f
);
const circle = [0, 2 * Math.PI];
console.log(process.version, root.href, 'Three warm-ups and eleven measured calls.');
measure('Hills grid and mesh 250', () => sample(hills, domain, 250).mesh());
measure('Hills graph 250', () => sampleGraph(hills, ...domain, { nu: 250 }));
measure('Torus 250', () => sampleParametric(...torus, circle, circle, { nu: 250 }));
for (const n of [32, 96, 250]) {
    const grid = sample(hills, domain, n), levels = contourLevels(grid.lo, grid.hi);
    const cuts = () => grid.contours ? grid.contours(levels) : levels.map(grid.contour);
    assert.deepEqual(cuts(), levels.map(grid.contour));
    measure('Hills map ' + n + ', ' + levels.length + ' levels', cuts);
}
const fold = parse('x^3-3a*x+y^2', { parameters: { a: () => -0.5 } }).f;
const objective = parse('xy').f, constraint = parse('x^2+y^2').f;
measure('Hills critical points', () => criticalPoints(hills, domain));
measure('Fold without roots', () => criticalPoints(fold, domain));
measure('Lagrange on circle', () => constrainedExtrema(objective, constraint, 1, [[-1.6, 1.6], [-1.6, 1.6]]));
