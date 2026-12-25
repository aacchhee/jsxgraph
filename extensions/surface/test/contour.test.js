/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// gl3d/contour.js: marching triangles chained into polylines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contourLines, contourLinesForLevels, toNaNSeparated, niceStep, levelsFor } from '../gl3d/contour.js';
import { sampleParametric } from '../gl3d/mesh.js';

test('single and batched contours include a circle lying along a torus seam', () => {
    const range = [0, 2 * Math.PI],
        mesh = sampleParametric(
            (u, v) => (1.5 + 0.6 * Math.cos(v)) * Math.cos(u),
            (u, v) => (1.5 + 0.6 * Math.cos(v)) * Math.sin(u),
            (u, v) => 0.6 * Math.sin(v), range, range
        ),
        original = mesh.positions.slice();
    for (const lines of [contourLines(mesh, 0), contourLinesForLevels(mesh, [-0.2, 0, 0.2])[1]]) {
        assert.equal(lines.length, 2);
        assert.ok(lines.every((line) => line.closed));
        const radii = lines.map(({ points: [[x, y]] }) => Math.hypot(x, y)).sort((a, b) => a - b);
        assert.ok(Math.abs(radii[0] - 0.9) < 1e-3 && Math.abs(radii[1] - 2.1) < 1e-3);
    }
    assert.deepEqual(mesh.positions, original);
});

// A regular grid as a Float64 mesh: (n+1)² vertices row by row, two triangles per
// cell (p, p+1, p+n+1) and (p+1, p+n+2, p+n+1). `keep(i, j, k)` can drop triangles.
function gridMesh(f, [[a, b], [c, d]], n, keep = () => true) {
    const positions = new Float64Array(3 * (n + 1) ** 2),
        indices = [];
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const k = j * (n + 1) + i,
                x = a + ((b - a) * i) / n,
                y = c + ((d - c) * j) / n;
            positions.set([x, y, f(x, y)], 3 * k);
        }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * (n + 1) + i;
            for (const t of [
                [p, p + 1, p + n + 1],
                [p + 1, p + n + 2, p + n + 1]
            ])
                if (keep(...t)) indices.push(...t);
        }
    return { kind: 'graph', positions, indices, uRange: [a, b], vRange: [c, d] };
}

const bowl = gridMesh((x, y) => x * x + y * y, [[-2, 2], [-2, 2]], 96);
const saddle = gridMesh((x, y) => x * x - y * y, [[-2, 2], [-2, 2]], 96);

// Reference: one segment per crossed triangle, ordering shared edges by vertex index.
function triangleSegments(mesh, level, oriented = false) {
    const P = mesh.positions,
        I = mesh.indices,
        segs = [];
    const cross = (i, j) => {
        if (!oriented && i > j) [i, j] = [j, i];
        const t = (level - P[3 * i + 2]) / (P[3 * j + 2] - P[3 * i + 2]);
        return [P[3 * i] + t * (P[3 * j] - P[3 * i]), P[3 * i + 1] + t * (P[3 * j + 1] - P[3 * i + 1])];
    };
    for (let t = 0; t < I.length; t += 3) {
        const tri = [I[t], I[t + 1], I[t + 2]],
            pts = [];
        for (let e = 0; e < 3; e++) {
            const p = tri[e],
                q = tri[(e + 1) % 3];
            // `p[2] < level === q[2] < level` → no crossing
            if (P[3 * p + 2] < level === P[3 * q + 2] < level) continue;
            pts.push(cross(p, q));
        }
        if (pts.length) segs.push(pts);
    }
    return segs;
}
const key = (p) => p[0] + ',' + p[1];
const segKey = ([p, q]) => [key(p), key(q)].sort().join('|');
function chainedSegments(lines) {
    const out = [];
    for (const l of lines) for (let i = 1; i < l.points.length; i++) out.push([l.points[i - 1], l.points[i]]);
    return out;
}

test('bowl x²+y² at level 1 is exactly one closed loop (through grid vertices on the level)', () => {
    // n = 96 on [−2, 2]: the vertices (±1, 0) and (0, ±1) lie exactly on the level.
    const P = bowl.positions;
    let onLevel = 0;
    for (let k = 2; k < P.length; k += 3) if (P[k] === 1) onLevel++;
    assert.ok(onLevel >= 4);
    const lines = contourLines(bowl, 1);
    assert.equal(lines.length, 1);
    const [loop] = lines;
    assert.equal(loop.closed, true);
    assert.deepEqual(loop.points[0], loop.points[loop.points.length - 1]);
    for (const p of loop.points) {
        assert.equal(p.length, 5);
        assert.equal(p[2], 1); // z = level exactly
        assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 1) < 1e-3);
        assert.equal(p[3], p[0]); // graph: (u, v) = (x, y)
        assert.equal(p[4], p[1]);
    }
    // A level between vertex heights gives one loop too.
    const other = contourLines(bowl, 2.1);
    assert.equal(other.length, 1);
    assert.equal(other[0].closed, true);
});

test('saddle x²−y²: level 0 and level 0.3 give open chains that end on the boundary', () => {
    const atBoundary = (p) => Math.abs(Math.abs(p[0]) - 2) < 1e-12 || Math.abs(Math.abs(p[1]) - 2) < 1e-12;
    for (const level of [0, 0.3, -0.7]) {
        const lines = contourLines(saddle, level);
        assert.ok(lines.length >= 2, `level ${level}: ${lines.length}`);
        for (const l of lines) {
            assert.equal(l.closed, false);
            assert.ok(atBoundary(l.points[0]) && atBoundary(l.points[l.points.length - 1]));
        }
    }
    // Off the degenerate level: exactly the two hyperbola branches.
    assert.equal(contourLines(saddle, 0.3).length, 2);
    assert.equal(contourLines(saddle, -0.7).length, 2);
});

test('every per-triangle crossing is used exactly once', () => {
    const cases = [
        [bowl, 1],
        [bowl, 0.37],
        [saddle, 0],
        [saddle, 0.3],
        [gridMesh((x, y) => Math.sin(3 * x) * Math.cos(2 * y), [[-2, 2], [-2, 2]], 40), 0.2],
        [gridMesh((x, y) => Math.round(x + y), [[-2, 2], [-2, 2]], 17), 0.5] // flat terraces
    ];
    for (const [mesh, level] of cases) {
        const ref = triangleSegments(mesh, level).map(segKey).sort(),
            got = chainedSegments(contourLines(mesh, level)).map(segKey).sort();
        assert.deepEqual(got, ref, `level ${level}`);
        // Preserving edge orientation must yield the same intersections.
        const oriented = triangleSegments(mesh, level, true).flat(),
            exact = triangleSegments(mesh, level).flat();
        oriented.forEach((p, i) =>
            p.forEach((v, k) => assert.ok(Math.abs(v - exact[i][k]) <= 1e-12 * (1 + Math.abs(v))))
        );
    }
});

test('chains stop at missing (invalid) triangles', () => {
    // A hole in the middle of the bowl's level-1 loop cuts it into one open chain.
    const holed = gridMesh(
        (x, y) => x * x + y * y,
        [[-2, 2], [-2, 2]],
        48,
        (i) => {
            const n = 49,
                col = i % n,
                row = Math.floor(i / n);
            return !(col >= 34 && col <= 38 && row >= 22 && row <= 26);
        }
    );
    const lines = contourLines(holed, 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].closed, false);
    const ref = triangleSegments(holed, 1).map(segKey).sort();
    assert.deepEqual(chainedSegments(lines).map(segKey).sort(), ref);
    // Non-finite heights never produce crossings.
    const nan = gridMesh((x, y) => (x > 0.5 ? NaN : x * x + y * y), [[-2, 2], [-2, 2]], 32);
    for (const l of contourLines(nan, 1)) for (const p of l.points) assert.ok(p.every(Number.isFinite));
});

test('floor copies: z option, parameters unchanged', () => {
    const top = contourLines(bowl, 1.5),
        floor = contourLines(bowl, 1.5, { z: -3 });
    assert.equal(floor.length, top.length);
    floor[0].points.forEach((p, i) => {
        assert.equal(p[2], -3);
        assert.deepEqual([p[0], p[1], p[3], p[4]], [top[0].points[i][0], top[0].points[i][1], top[0].points[i][3], top[0].points[i][4]]);
    });
});

test('batched contours preserve level order and skip triangles with non-finite heights', () => {
    const mesh = {
            positions: new Float64Array([0, 0, -1, 1, 0, 0, 0, 1, 1, 1, 1, NaN]),
            indices: new Uint16Array([0, 1, 2, 1, 3, 2])
        },
        levels = [0.5, NaN, 0, Infinity, -0, 0.5, -1, 1, -2],
        lines = contourLinesForLevels(mesh, levels);
    assert.deepEqual(lines, levels.map((level) => contourLines(mesh, level)));
    assert.notEqual(lines[0][0].points[0], lines[5][0].points[0]);
});

test('parametric meshes: de-normalised (u, v) and loops joined across the parameter seam', () => {
    // Torus R = 2, r = 1 over u, v ∈ [0, 2π]; the seam vertices are distinct indices.
    const n = 48,
        N = (n + 1) ** 2,
        positions = new Float32Array(3 * N),
        params = new Float32Array(2 * N),
        indices = [];
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const k = j * (n + 1) + i,
                u = (2 * Math.PI * i) / n,
                v = (2 * Math.PI * j) / n;
            positions.set([(2 + Math.cos(v)) * Math.cos(u), (2 + Math.cos(v)) * Math.sin(u), Math.sin(v)], 3 * k);
            params.set([i / n, j / n], 2 * k);
        }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * (n + 1) + i;
            indices.push(p, p + 1, p + n + 1, p + 1, p + n + 2, p + n + 1);
        }
    const mesh = {
        kind: 'parametric',
        positions,
        params,
        indices: new Uint16Array(indices),
        uRange: [0, 2 * Math.PI],
        vRange: [0, 2 * Math.PI]
    };
    const lines = contourLines(mesh, 0.5);
    assert.equal(lines.length, 2);
    for (const l of lines) {
        assert.equal(l.closed, true);
        for (const p of l.points) {
            assert.equal(p[2], 0.5);
            assert.ok(p[3] >= 0 && p[3] <= 2 * Math.PI + 1e-5);
            // the parameters describe the same point: Z(u, v) = sin v ≈ 0.5
            assert.ok(Math.abs(Math.sin(p[4]) - 0.5) < 0.01);
            const x = (2 + Math.cos(p[4])) * Math.cos(p[3]);
            assert.ok(Math.abs(x - p[0]) < 0.01);
        }
    }
});

test('toNaNSeparated: one null per line', () => {
    const lines = contourLines(saddle, 0.3);
    const flat = toNaNSeparated(lines);
    assert.equal(flat.filter((p) => p === null).length, lines.length);
    assert.equal(flat[flat.length - 1], null);
    assert.equal(flat.length, lines.reduce((s, l) => s + l.points.length + 1, 0));
    for (const p of flat) if (p) assert.equal(p.length, 3);
    for (const p of toNaNSeparated(lines, { dims: 5 })) if (p) assert.equal(p.length, 5);
    const loop = toNaNSeparated(contourLines(bowl, 1));
    assert.deepEqual(loop[0], loop[loop.length - 2]); // closed loop repeats point 0
    assert.deepEqual(toNaNSeparated([]), []);
});

// Reference levels from twelve equal intervals rounded up to a standard step.
function referenceLevels(lo, hi) {
    const raw = (hi - lo) / 12,
        base = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
    const out = [];
    for (let i = 0; i <= 15; i++) {
        const z = (Math.ceil(lo / step) + i) * step;
        if (z >= hi) break;
        out.push(z);
    }
    return { step, out };
}

test('niceStep and levelsFor choose standard levels within the visible range', () => {
    const ranges = [
        [-1.2876, 1.2876],
        [0, 8],
        [-1, 1],
        [0.001, 0.0023],
        [-50, 1e4],
        [3, 3.5],
        [-8.2, -0.4],
        [0, 1],
        [1e-9, 3e-9],
        [-0.1, 1e-12]
    ];
    for (let s = 0; s < 200; s++) {
        const a = Math.sin(s * 12.9898) * 10 ** ((s % 9) - 4),
            b = a + Math.abs(Math.cos(s * 78.233)) * 10 ** ((s % 7) - 3) + 1e-12;
        ranges.push([a, b]);
    }
    for (const [lo, hi] of ranges) {
        const ref = referenceLevels(lo, hi);
        assert.equal(niceStep(lo, hi), ref.step, `${lo} ${hi}`);
        assert.deepEqual(levelsFor(lo, hi), ref.out, `${lo} ${hi}`);
        assert.deepEqual(levelsFor(lo, hi, 12), ref.out);
    }
    assert.equal(niceStep(0, 12), 1);
    assert.equal(niceStep(0, 24), 2);
    assert.equal(niceStep(0, 30), 2.5);
    assert.equal(niceStep(0, 50), 5);
    assert.equal(niceStep(0, 100, 10), 10);
    assert.equal(niceStep(0, 13), 2);
    assert.deepEqual(levelsFor(0, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.equal(niceStep(1, 1), 0);
    assert.deepEqual(levelsFor(1, 1), []);
    assert.deepEqual(levelsFor(0, 1, 0), []);
    assert.deepEqual(levelsFor(0, 10, 5), [0, 2, 4, 6, 8]);
    assert.deepEqual(levelsFor(0, 1, [0.5, NaN, 0.25]), [0.5, 0.25]);
    assert.deepEqual(
        levelsFor(-1, 1, (lo, hi) => [lo / 2, hi / 2]),
        [-0.5, 0.5]
    );
});

// Two disjoint mesh strips have different vertex IDs at their shared x = 0 seam.
// Traversing both toward (or both away from) the seam requires reversing one chain.
for (const start of [false, true])
    test('join contours meeting ' + (start ? 'start to start' : 'end to end'), () => {
        const positions = [], indices = [];
        for (const outer of [-2, 2]) {
            const [a, b] = start ? [0, outer] : [outer, 0], i = positions.length / 3;
            positions.push(a, -1, -1, b, -1, -1, a, 1, 1, b, 1, 1);
            indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
        }
        const lines = contourLines({ positions, indices }, 0);
        assert.equal(lines.length, 1);
        assert.equal(lines[0].closed, false);
        const xs = lines[0].points.map((p) => p[0]);
        assert.deepEqual(xs[0] > 0 ? xs.reverse() : xs, [-2, -1, 0, 1, 2]);
    });
