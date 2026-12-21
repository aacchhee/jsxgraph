// CPU depth work in a rotating scene. The end-to-end budget is in interaction.mjs.
import assert from 'node:assert/strict';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2], 'extensions/surface/') + '/')
    : new URL('../', import.meta.url);
const { rasterize } = await import(new URL('gl3d/depth.js', root));
const { sampleGraph, motionMesh } = await import(new URL('gl3d/mesh.js', root));
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const graph = (f) => sampleGraph(f, [-1, 1], [-1, 1], { nu: 250, nv: 250 });
const hole = graph((x, y) => x === 0 && y === 0 ? NaN : x * y);
const cases = [
    ['full mesh with one hole', hole],
    ['motion with one hole', motionMesh(hole)],
    ['motion without holes', motionMesh(graph((x, y) => x * y))]
].map(([name, mesh]) => ({ name, mesh: { ...mesh, id: 1 }, times: [] }));

console.log(process.version, '576 × 576 at pickScale 0.25, 12 warm-ups, 51 interleaved measurements');
for (let i = -12; i < 51; i++) {
    for (let j = 0; j < cases.length; j++) {
        const item = cases[(j + i + 12) % cases.length];
        const start = performance.now();
        const frame = rasterize([item.mesh], matrix, 576, 576, 0.25, 'bench');
        const elapsed = performance.now() - start;
        assert.ok(frame.id.some(Boolean));
        if (i >= 0) item.times.push(elapsed);
    }
}
for (const { name, mesh, times } of cases) {
    times.sort((a, b) => a - b);
    console.log(name, mesh.indices.length / 3, 'triangles, median', times[25].toFixed(3), 'ms');
}
