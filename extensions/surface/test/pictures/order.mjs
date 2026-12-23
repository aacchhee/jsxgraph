// Inspect the global centroid order on camera changes. Also count rays at
// the 4 x 4 sample locations, where the folds can be much thinner than a pixel.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sampleGraph, fromGrid } from '../../gl3d/mesh.js';
import { sphereGrid } from '../../gl3d/fill-grid.js';
import { applyMat, glMatrixFromView } from '../../gl3d/projection.js';
import { layers } from './ref.mjs';

const JXG = createRequire(import.meta.url)('../../../../distrib/jsxgraphsrc.js');
const box = [[-3, 3], [-3, 3], [-3, 3]], range = [-2, 2];
const saddle = sampleGraph((x, y) => (x * x - y * y) / 3, range, range);
const sheet = sampleGraph((x, y) => 0.25 * y, range, range);
const slab = sampleGraph((x, y) => 0.25 * y, range, range, { nu: 1 });
const sphere = fromGrid(sphereGrid(box, [0, 0, 0], 1.65));

function camera(projection, az) {
    const board = JXG.JSXGraph.initBoard(null, {
        renderer: 'no', boundingbox: [-5, 5, 5, -5], axis: false, keepaspectratio: true
    });
    const slider = (start) => ({ slider: { visible: false, start } });
    const view = board.create('view3d', [[-4, -4], [8, 8], box], {
        az: slider(az), el: slider(0.55), projection, axesPosition: 'none'
    });
    return glMatrixFromView(view);
}

function order(matrix) {
    const triangles = [];
    for (const [id, { positions, indices }] of [saddle, sheet].entries()) {
        const z = (i) => applyMat(matrix, positions.subarray(3 * i, 3 * i + 3))[2];
        for (let i = 0; i < indices.length; i += 3) {
            triangles.push({ id, index: triangles.length, depth: z(indices[i]) + z(indices[i + 1]) + z(indices[i + 2]) });
        }
    }
    return triangles.sort((a, b) => b.depth - a.depth);
}

function counts(matrix, mesh, scale) {
    const b64 = (t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength).toString('base64');
    const d = [saddle, mesh].map((m) => ({
        opacity: 0.5, color: [1, 0, 0], wire: { visible: false },
        pos: b64(m.positions), par: b64(m.params), idx: b64(Uint32Array.from(m.indices))
    }));
    const hist = [];
    for (const l of layers({ matrix, w: 500, h: 500, d }, scale)) {
        if (l) hist[l.length] = (hist[l.length] || 0) + 1;
    }
    return hist.map((n, i) => i + '=' + n).filter(Boolean).join(',');
}

let previous;
console.log('azimuth triangles switches-between-surfaces changes-of-rank');
for (const az of [0.9, 1, 1.1]) {
    const sorted = order(camera('parallel', az));
    const switches = sorted.filter((t, i) => i && t.id !== sorted[i - 1].id).length;
    const changed = previous ? sorted.filter((t, i) => previous[i].index !== t.index).length : null;
    console.log(az, sorted.length, switches, changed ?? '-');
    assert.ok(switches > 1 && (!previous || changed > 0));
    previous = sorted;
}

console.log('case projection counts at centres and 4x4 samples (layers=rays)');
for (const [name, projection, mesh] of [
    ['sheet', 'central', sheet], ['slab', 'central', slab],
    ['sheet', 'parallel', sheet], ['glsphere3d', 'parallel', sphere]
]) {
    const m = camera(projection, 0.9);
    console.log(name, projection, counts(m, mesh, 1), counts(m, mesh, 4));
}
