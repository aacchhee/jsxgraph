// Motion can reduce SVG and depth work without changing the source samples.
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachRuns, computeRuns } from '../gl3d/occlusion.js';
import { createBoxAxes } from '../gl3d/axes3d.js';
import { classify, viewContext } from '../gl3d/view-ext.js';

// One world unit projects to one CSS pixel. Keep both scales low throughout to
// distinguish a drag from an application choosing a smaller backing store.
function fixture() {
    return {
        board: { canvasWidth: 256, canvasHeight: 256, origin: { scrCoords: [1, 0, 0] }, unitX: 1, unitY: 1, on() {} },
        _glLayer: { renderScale: 0.5, pickScale: 0.25, drawables: [] },
        matrix3D: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, -1, 0]],
        matrix3DRotShift: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]],
        bbox3D: [[0, 256], [0, 256], [-1, 1]]
    };
}

test('projecting the box axes reuses the camera without inspecting surface bounds at each label', () => {
    let bounds = 0;
    const view = fixture();
    view._glLayer.dataBounds = () => { bounds++; return null; };
    view.board.update = () => {};
    view.create = (type, parents) => ({ parents });
    const axes = createBoxAxes(view);
    const initial = viewContext(view);
    bounds = 0;
    const xs = () => axes.labels.x.map((label) => label.parents[0]());
    const before = xs();
    axes.edges.updateDataArray();
    assert.equal(bounds, 0);
    view.matrix3D = view.matrix3D.map((row) => row.slice());
    view.matrix3D[1][0] += 12;
    assert.deepEqual(xs(), before.map((x) => x + 12));
    assert.notEqual(viewContext(view), initial);
    const previous = viewContext(view);
    view._glLayer.motion = true;
    xs();
    assert.notEqual(viewContext(view), previous, 'depth still tracks drawable changes');
});

test('motion probes follow screen distance across dense vertices and restore all runs at the same camera', () => {
    const view = fixture(), samples = [];
    // Duplicate the seam point, with a different parameter on either side.
    for (const start of [0, 48])
        for (let i = 0; i <= 192; i++) samples.push({ p: [start + i / 4, 0, 0], uv: [i / 192, 0] });
    samples.push(null, { p: [0, 10, 0] }, { p: [96, 10, 0] });
    const probes = [];
    const painter = attachRuns(view, {}, {
        visibleCurve: { board: view.board },
        samples: () => samples,
        occlusion: {
            hide: true,
            test(ctx, s) {
                probes.push(s);
                return s.p[0] >= 64;
            }
        }
    });
    const full = painter.runs();
    assert.ok(full.visible[0].points.length > 250);
    const original = probes.splice(0);
    view._glLayer.motion = true;
    const preview = painter.runs();
    assert.ok(probes.length > 0 && probes.length < original.length / 4, `${probes.length} of ${original.length} probes`);
    for (const { p: [x], uv } of probes) {
        if (uv) assert.ok(Math.abs(uv[0] - (x % 48) / 48) < 1e-12);
    }
    assert.equal(preview.visible.length, 2);
    assert.equal(preview.hidden.length, 2);
    for (const [i, run] of preview.hidden.entries()) {
        assert.ok(Math.abs(run.start - 64) <= 1);
        assert.deepEqual(run.points[0], preview.visible[i].points.at(-1));
        assert.deepEqual(run.points.at(-1), [96, i * 10]);
    }
    assert.equal(preview.stats.visible + preview.stats.hidden, 192);
    assert.ok(preview.user.visible.X.length < full.user.visible.X.length / 4);
    probes.length = 0;
    view._glLayer.motion = false;
    const restored = painter.runs();
    assert.deepEqual(probes, original);
    assert.deepEqual(restored.user, full.user);
    assert.deepEqual(restored.stats, full.stats);
});

test('motion simplifies the interior of a dash while preserving corners, breaks and dash phase', () => {
    const view = fixture(), samples = [];
    for (let i = 0; i <= 96; i++) samples.push({ p: [Math.min(12, i / 4), Math.max(0, i / 4 - 12), 0] });
    samples.push(null, { p: [8, 40, 0] }, { p: [16, 40, 0] });
    const get = () => computeRuns(view, samples, { dash: [16, 4] }).visible;
    const full = get();
    view._glLayer.motion = true;
    assert.deepEqual(get().map((r) => r.points), [
        [[0, 0], [12, 0], [12, 4]],
        [[12, 8], [12, 12]],
        [[8, 40], [16, 40]]
    ]);
    view._glLayer.motion = false;
    assert.deepEqual(get(), full);
});

test('translucent slices need no depth probes until they can hide a trail or point', () => {
    const view = fixture(), layer = view._glLayer;
    const slice = { kind: 'surface', occluder: 'auto', opacity: 0.24, id: 1, style: () => ({}) };
    layer.drawables.push({ kind: 'lines', occluder: true }, slice);
    let reads = 0;
    layer.depth = () => {
        reads++;
        return { width: 64, height: 64, depth: new Float32Array(4096) };
    };
    const point = (x) => ({ p: [x, 32, 0] });
    const path = [point(8), point(24), null, point(40), point(40), null, point(48), point(52)];
    const trail = () => computeRuns(view, path, { occlusion: {}, dash: [6, 4] });
    const plain = trail();
    assert.equal(reads, 0);
    assert.deepEqual(plain.visible.map((r) => r.points), [
        [[8, 32], [14, 32]], [[18, 32], [24, 32]], [[48, 32], [52, 32]]
    ]);
    assert.equal(classify(plain.ctx, point(8).p).occluded, false);
    assert.equal(reads, 0);
    const solid = computeRuns(view, path, { occlusion: {} });
    assert.equal(solid.visible.length, 2, 'the zero-length piece must not produce a dot');
    let calls = 0;
    const on = { drawable: slice, paramRange: () => [[0, 256], [0, 256]] };
    const uv = (s) => { calls++; return s.p.slice(0, 2); };
    computeRuns(view, path, { occlusion: { on, uv } });
    assert.equal(calls, 20, 'custom UV callbacks still run once per probe');
    assert.equal(reads, 0);
    slice.opacity = 0.75;
    assert.equal(trail().stats.anyHidden, true);
    assert.equal(reads, 1);
    slice.visible = false;
    assert.deepEqual(trail().visible, plain.visible);
    slice.visible = true;
    slice.opacity = 0.24;
    slice.occluder = true;
    assert.equal(trail().stats.anyHidden, true);
    assert.equal(reads, 2);
    slice.occluder = false;
    assert.deepEqual(trail().visible, plain.visible);
    assert.equal(reads, 2);
});

test('motion reads surface parameters once per path and refreshes them on the next pass', () => {
    const view = fixture();
    view._glLayer.motion = true;
    // The front sheet is at (u,v)=(0,0), the far edge of a periodic seam is (1,0).
    view._glLayer.depth = () => ({
        width: 64, height: 64, id: new Uint8Array(4096).fill(1), depth: new Float32Array(4096),
        u: new Float32Array(4096), v: new Float32Array(4096)
    });
    let ranges = 0, wraps = 0, hi = 2, seam = 'periodic';
    const on = {
        drawable: { kind: 'surface', occluder: true, id: 1, style: () => ({}) },
        kind: 'parametric',
        paramRange() {
            ranges++;
            return [[0, hi], [0, 1]];
        },
        uvWrap() {
            wraps++;
            return { u: seam, v: 'none' };
        }
    };
    // The layer's drawable list and synthetic depth buffer describe the same surface.
    view._glLayer.drawables.push(on.drawable);
    const path = [10, 200].map((x) => ({ p: [x, 50, 0], uv: [2, 0] }));
    const hidden = () => computeRuns(view, path, { occlusion: { on } }).stats.anyHidden;
    assert.equal(hidden(), false);
    assert.deepEqual([ranges, wraps], [1, 1]);
    hi = 4;
    assert.equal(hidden(), true);
    hi = 2;
    seam = 'none';
    assert.equal(hidden(), true);
    assert.deepEqual([ranges, wraps], [3, 3]);
});

test('custom hidden tests can query the current depth pass without importing renderer internals', () => {
    const view = fixture(), queries = [];
    view._glLayer.depth = () => null;
    computeRuns(view, [{ p: [2, 2, 0] }, { p: [16, 2, 0] }], {
        occlusion: {
            test(ctx, sample, isOccluded) {
                queries.push(isOccluded);
                return isOccluded(sample.p, { bias: 0 });
            }
        }
    });
    assert.ok(queries.length > 1);
    assert.equal(new Set(queries).size, 1, 'one bound query shared by the whole pass');
    assert.equal(queries[0]([10, 2, 0]), false, 'no occlusion without a depth buffer');
});
