// gl3d/depth.js (C5): GPU format, CPU rasteriser, occlusion, uv identity and picking.
// Ground truth comes from analytic surfaces and ray marching along the exact sight lines of
// the recorded View3D cameras (test/fixtures/views.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glMatrix, toScreen, applyMat } from '../gl3d/projection.js';
import { sampleGraph, sampleParametric, clipZ } from '../gl3d/mesh.js';
import {
    packDepth,
    unpackDepth,
    quantizeDepth,
    packUnit16,
    quantizeUnit16,
    unpackGPU,
    rasterize,
    occludedAt,
    onSurfaceAt,
    pickAt,
    reduceUV,
    uvCopies
} from '../gl3d/depth.js';

const VIEWS = JSON.parse(readFileSync(new URL('./fixtures/views.json', import.meta.url), 'utf8'));
const view = (name) => VIEWS.find((v) => v.name === name).state;
const LSB = 1 / 16777215;

function rng(seed) {
    let s = seed >>> 0;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

// Column-major matrix mapping world (x, y) = buffer px (y down) and z = NDC z.
function screenMatrix(W, H) {
    const m = new Float64Array(16);
    m[0] = 2 / W;
    m[5] = -2 / H;
    m[10] = 1;
    m[12] = -1;
    m[13] = 1;
    m[15] = 1;
    return m;
}
const tri = (id, pts, z = 0) => ({
    id,
    positions: pts.flatMap((p) => [p[0], p[1], p[2] ?? z]),
    params: null,
    indices: [0, 1, 2]
});
const covered = (buf) => buf.id.reduce((s, x) => s + (x ? 1 : 0), 0);

// 4×4 inverse of a column-major matrix (Gauss-Jordan, Float64).
function inv4(m) {
    const a = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => m[c * 4 + r])),
        b = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => (r === c ? 1 : 0)));
    for (let c = 0; c < 4; c++) {
        let p = c;
        for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
        [a[c], a[p]] = [a[p], a[c]];
        [b[c], b[p]] = [b[p], b[c]];
        const d = a[c][c];
        for (let k = 0; k < 4; k++) {
            a[c][k] /= d;
            b[c][k] /= d;
        }
        for (let r = 0; r < 4; r++)
            if (r !== c) {
                const f = a[r][c];
                for (let k = 0; k < 4; k++) {
                    a[r][k] -= f * a[c][k];
                    b[r][k] -= f * b[c][k];
                }
            }
    }
    const out = new Float64Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = b[r][c];
    return out;
}
function unproject(mi, x, y, z) {
    const v = [0, 1, 2, 3].map((r) => mi[r] * x + mi[4 + r] * y + mi[8 + r] * z + mi[12 + r]);
    return [v[0] / v[3], v[1] / v[3], v[2] / v[3]];
}
// The sight line of CSS position (sx, sy): from the far plane (λ = 0) to the near plane (λ = 1).
function sightLine(state, mi, sx, sy) {
    const x = (2 * sx) / state.W - 1,
        y = 1 - (2 * sy) / state.H;
    return [unproject(mi, x, y, 1), unproject(mi, x, y, -1)];
}
const along = ([F, N], l) => F.map((f, k) => f + l * (N[k] - f));

// --------------------------------------------------------------------------- GPU format

test('packDepth / unpackGPU round trip within 1 LSB, rows flipped', () => {
    assert.deepEqual(packDepth(0), [0, 0, 0]);
    assert.deepEqual(packDepth(1), [255, 255, 255]);
    assert.deepEqual(packDepth(-3), [0, 0, 0]);
    assert.deepEqual(packDepth(7), [255, 255, 255]);
    assert.deepEqual(packDepth(0.5), [127, 255, 255]); // floor(0.5·(2^24−1)) = 8388607
    const r = rng(1),
        width = 9,
        height = 6,
        depthId = new Uint8Array(4 * width * height),
        uv = new Uint8Array(4 * width * height),
        truth = [];
    for (let g = 0; g < height; g++)
        for (let i = 0; i < width; i++) {
            const s = 4 * (g * width + i),
                empty = (g + 2 * i) % 7 === 0,
                wz = r(),
                u = r(),
                v = r(),
                id = 1 + ((g * width + i) % 254);
            truth.push({ g, i, empty, wz, u, v, id });
            if (empty) continue; // cleared to (0, 0, 0, 0)
            depthId.set([...packDepth(wz), id], s);
            uv.set([...packUnit16(u), ...packUnit16(v)], s);
            // GLSL computes floor(z·16777215.) in float32: at most 1 LSB below.
            const d32 = Math.floor(Math.fround(Math.fround(wz) * 16777215)),
                d64 = Math.floor(wz * 16777215);
            assert.ok(Math.abs(d32 - d64) <= 1);
        }
    const buf = unpackGPU(depthId, uv, width, height, 1, 'k');
    assert.equal(buf.source, 'gpu');
    assert.equal(buf.key, 'k');
    assert.deepEqual([buf.width, buf.height, buf.scale, buf.W, buf.H], [width, height, 1, width, height]);
    for (const t of truth) {
        const k = (height - 1 - t.g) * width + t.i; // GL row 0 is the bottom row
        if (t.empty) {
            assert.equal(buf.depth[k], Infinity);
            assert.equal(buf.id[k], 0);
            assert.ok(Number.isNaN(buf.u[k]) && Number.isNaN(buf.v[k]));
            continue;
        }
        // floor in 24 bit, then stored as float32 (half a float32 ulp ≤ 3e-8 either way)
        assert.ok(buf.depth[k] <= t.wz + 3e-8 && t.wz - buf.depth[k] <= LSB + 3e-8);
        assert.equal(buf.depth[k], quantizeDepth(t.wz));
        assert.equal(buf.id[k], t.id);
        assert.ok(Math.abs(buf.u[k] - t.u) <= 0.5 / 65535 + 1e-7);
        assert.equal(buf.u[k], quantizeUnit16(t.u));
        assert.equal(buf.v[k], quantizeUnit16(t.v));
    }
    // Without the uv pass, u and v are null; W/H can be given for a rounded backing store.
    const noUV = unpackGPU(depthId, null, width, height, 0.5, 'k', { W: 17.6, H: 12.2 });
    assert.equal(noUV.u, null);
    assert.equal(noUV.v, null);
    assert.deepEqual([noUV.W, noUV.H], [17.6, 12.2]);
    // Distinct 24-bit values stay distinct after decoding.
    for (const d of [0, 1, 8388607, 8388608, 16777214, 16777215])
        assert.equal(Math.round(unpackDepth(d >> 16, (d >> 8) & 255, d & 255) * 16777215), d);
});

test('the CPU twin is bit-compatible with the GPU format', () => {
    const state = view('central az=1.0 el=0.5 bank=0.6'),
        m = glMatrix(state),
        mesh = sampleGraph((x, y) => Math.sin(1.5 * x) * Math.cos(y) + 2, [-2, 2], [-3, 3], {
            nu: 40
        }),
        items = [{ id: 7, positions: mesh.positions, params: mesh.params, indices: mesh.indices }],
        cpu = rasterize(items, m, state.W, state.H, 1, 'key');
    assert.equal(cpu.source, 'cpu');
    assert.ok(covered(cpu) > 10000);
    // Encode the CPU buffer the way the GPU passes write it, read it back like readPixels.
    const { width, height } = cpu,
        a = new Uint8Array(4 * width * height),
        b = new Uint8Array(4 * width * height);
    for (let row = 0; row < height; row++)
        for (let i = 0; i < width; i++) {
            const k = row * width + i,
                s = 4 * ((height - 1 - row) * width + i);
            if (!cpu.id[k]) continue;
            a.set([...packDepth(cpu.depth[k]), cpu.id[k]], s);
            b.set([...packUnit16(cpu.u[k]), ...packUnit16(cpu.v[k])], s);
        }
    const gpu = unpackGPU(a, b, width, height, 1, 'key');
    assert.deepEqual(gpu.id, cpu.id);
    assert.deepEqual(gpu.depth, cpu.depth);
    assert.deepEqual(gpu.u, cpu.u);
    assert.deepEqual(gpu.v, cpu.v);
});

// --------------------------------------------------------------------------- rasterize

test('rasterize: the nearer of two overlapping triangles wins, whatever the order', () => {
    const W = 40,
        H = 30,
        m = screenMatrix(W, H),
        back = tri(
            1,
            [
                [2, 2],
                [35, 4],
                [10, 27]
            ],
            0.2
        ),
        front = tri(
            2,
            [
                [8, 1],
                [38, 20],
                [5, 25]
            ],
            -0.3
        );
    for (const items of [
        [back, front],
        [front, back]
    ]) {
        const buf = rasterize(items, m, W, H, 1, 'k');
        const only = (it) => rasterize([it], m, W, H, 1, 'k');
        const A = only(back),
            B = only(front);
        let overlap = 0;
        for (let k = 0; k < W * H; k++) {
            if (A.id[k] && B.id[k]) {
                overlap++;
                assert.equal(buf.id[k], 2);
                assert.equal(buf.depth[k], quantizeDepth((-0.3 + 1) / 2));
            } else if (A.id[k]) assert.equal(buf.id[k], 1);
            else if (B.id[k]) assert.equal(buf.id[k], 2);
            else {
                assert.equal(buf.id[k], 0);
                assert.equal(buf.depth[k], Infinity);
            }
        }
        assert.ok(overlap > 100);
        assert.equal(buf.u, null); // no item has params
    }
    // Equal depth: the earlier item stays (depth test LESS).
    const tie = rasterize(
        [
            tri(4, [
                [0, 0],
                [40, 0],
                [0, 30]
            ]),
            tri(5, [
                [0, 0],
                [40, 0],
                [0, 30]
            ])
        ],
        m,
        W,
        H,
        1,
        'k'
    );
    assert.ok(tie.id.every((x) => x === 0 || x === 4));
});

test('rasterize: depth ties and polygon offsets respect the depth range', () => {
    const pts = [[0, 0], [8, 0], [0, 8]],
        // These window depths pack to the same value, a quarter of a step apart.
        first = tri(1, pts, 0.2 + LSB / 2),
        second = tri(2, pts, 0.2),
        draw = (...items) => rasterize(items, screenMatrix(8, 8), 8, 8, 1, 'k');
    assert.equal(draw(first, second).id[0], 1);
    assert.equal(draw(second, first).id[0], 2);
    assert.equal(draw(first, { ...second, polygonOffset: -1 }).id[0], 2);
    // WebGL clears depth to one. With LESS a positive offset up to that value loses.
    assert.equal(covered(draw({ ...tri(3, pts, 1 - LSB), polygonOffset: 1 })), 0);
});

test('rasterize: top-left rule, no double coverage on shared edges and no cracks', () => {
    const W = 16,
        H = 16,
        m = screenMatrix(W, H);
    // A square whose edges and diagonal run through pixel centres.
    const a = [0.5, 0.5],
        b = [15.5, 0.5],
        c = [15.5, 15.5],
        d = [0.5, 15.5];
    const t1 = tri(1, [a, b, c]),
        t2 = tri(2, [a, c, d]);
    const n1 = covered(rasterize([t1], m, W, H, 1, 'k')),
        n2 = covered(rasterize([t2], m, W, H, 1, 'k')),
        both = covered(rasterize([t1, t2], m, W, H, 1, 'k'));
    assert.equal(n1 + n2, both); // no pixel centre in both
    assert.equal(both, 15 * 15); // top and left edges owned, right and bottom not
    // The opposite winding gives the same pixels.
    assert.equal(covered(rasterize([tri(1, [a, c, b]), tri(2, [d, c, a])], m, W, H, 1, 'k')), 225);

    // Random triangulations of a jittered lattice: Σ single = union, interior never cracked.
    const r = rng(5);
    for (let trial = 0; trial < 20; trial++) {
        const Wd = 48,
            n = 6;
        let pts, tris;
        // Draw until every triangle keeps its orientation (a fold would overlap legitimately).
        do {
            pts = [];
            tris = [];
            for (let j = 0; j <= n; j++)
                for (let i = 0; i <= n; i++) {
                    const edge = i === 0 || j === 0 || i === n || j === n,
                        // snap half of the vertices to pixel centres so that edges run through centres
                        snap = r() < 0.5,
                        at = (c) => (edge ? c : snap ? Math.floor(c + 6 * (r() - 0.5)) + 0.5 : c + 6 * (r() - 0.5));
                    pts.push([at(4.5 + 6.5 * i), at(4.5 + 6.5 * j)]);
                }
            for (let j = 0; j < n; j++)
                for (let i = 0; i < n; i++) {
                    const p = j * (n + 1) + i,
                        q = [p, p + 1, p + n + 2, p + n + 1];
                    if (r() < 0.5) tris.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
                    else tris.push([q[0], q[1], q[3]], [q[1], q[2], q[3]]);
                }
        } while (
            tris.some(([a, b, c]) => {
                const [A, B, C] = [pts[a], pts[b], pts[c]];
                return (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) <= 0;
            })
        );
        const sum = tris.reduce(
            (s, t) =>
                s +
                covered(
                    rasterize(
                        [
                            tri(
                                1,
                                t.map((k) => pts[k])
                            )
                        ],
                        screenMatrix(Wd, Wd),
                        Wd,
                        Wd,
                        1,
                        'k'
                    )
                ),
            0
        );
        const all = {
            id: 1,
            positions: pts.flatMap((p) => [p[0], p[1], 0]),
            params: null,
            indices: tris.flat()
        };
        const buf = rasterize([all], screenMatrix(Wd, Wd), Wd, Wd, 1, 'k');
        assert.equal(sum, covered(buf), `trial ${trial}`);
        // every centre strictly inside the outer square is covered
        const lo = 4.5,
            hi = 4.5 + 6.5 * n;
        for (let j = 0; j < Wd; j++)
            for (let i = 0; i < Wd; i++)
                if (i + 0.5 > lo && i + 0.5 < hi && j + 0.5 > lo && j + 0.5 < hi) assert.ok(buf.id[j * Wd + i], `crack at ${i},${j}`);
    }
});

test('rasterize: perspective-correct uv in central projection', () => {
    const state = view('central az=1.0 el=0.5 bank=0.6'),
        m = glMatrix(state, { float64: true }),
        mi = inv4(m);
    // A tilted planar quad over the whole box: p(u, v) = o + u·e1 + v·e2.
    const o = [-2, -3, -1],
        e1 = [4, 0, 2],
        e2 = [0, 6, 3.5],
        P = (u, v) => o.map((x, k) => x + u * e1[k] + v * e2[k]),
        prm = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1]
        ],
        corners = prm.map(([u, v]) => P(u, v));
    const mesh = {
        id: 9,
        positions: corners.flat(),
        params: prm.flat(),
        indices: [0, 1, 2, 0, 2, 3]
    };
    const buf = rasterize([mesh], m, state.W, state.H, 1, 'k');
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // Screen position (buffer px), 1/w of the corners, exact and snapped to 1/256 px as
    // GPUs with 8 sub-pixel bits (and the CPU twin) do.
    const exact = corners.map((c) => {
            const q = applyMat(m, c);
            return [((q[0] + 1) / 2) * buf.width, ((1 - q[1]) / 2) * buf.height, 1 / q[3]]; // applyMat gives NDC and w
        }),
        snapped = exact.map(([x, y, iw]) => [Math.round(x * 256) / 256, Math.round(y * 256) / 256, iw]);
    // Interpolation in triangle t at (x, y): perspective-correct (1/w weights) or affine.
    const interp = (S, t, x, y, perspective) => {
        const [A, B, C] = t.map((k) => S[k]),
            den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]),
            la = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / den,
            lb = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / den,
            L = [la, lb, 1 - la - lb],
            w = L.map((l, k) => l * (perspective ? S[t[k]][2] : 1)),
            q = w[0] + w[1] + w[2];
        return {
            inside: L.every((l) => l >= -1e-9),
            uv: [0, 1].map((d) => w.reduce((s, x, k) => s + x * prm[t[k]][d], 0) / q)
        };
    };
    // The exact params of the plane point on each pixel's sight line.
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]],
        a11 = dot(e1, e1),
        a12 = dot(e1, e2),
        a22 = dot(e2, e2),
        det = a11 * a22 - a12 * a12;
    let geometric = 0,
        formula = 0,
        affine = 0,
        count = 0;
    for (let j = 0; j < buf.height; j++)
        for (let i = 0; i < buf.width; i++) {
            const k = j * buf.width + i;
            if (!buf.id[k]) continue;
            count++;
            const [F, N] = sightLine(state, mi, i + 0.5, j + 0.5),
                dir = N.map((x, c) => x - F[c]),
                l =
                    dot(
                        n,
                        o.map((x, c) => x - F[c])
                    ) / dot(n, dir),
                rel = F.map((x, c) => x + l * dir[c] - o[c]),
                b1 = dot(rel, e1),
                b2 = dot(rel, e2),
                uu = (b1 * a22 - b2 * a12) / det,
                vv = (a11 * b2 - a12 * b1) / det;
            geometric = Math.max(geometric, Math.abs(buf.u[k] - uu), Math.abs(buf.v[k] - vv));
            for (const t of [
                [0, 1, 2],
                [0, 2, 3]
            ]) {
                const s = interp(snapped, t, i + 0.5, j + 0.5, true);
                if (!s.inside) continue;
                // the formula is exact up to the 16-bit quantisation (and rounding)
                formula = Math.max(formula, Math.abs(buf.u[k] - s.uv[0]), Math.abs(buf.v[k] - s.uv[1]));
                const a = interp(exact, t, i + 0.5, j + 0.5, false);
                affine = Math.max(affine, Math.abs(a.uv[0] - uu), Math.abs(a.uv[1] - vv));
                break;
            }
        }
    assert.ok(count > 5000, String(count));
    assert.ok(formula <= 0.5 / 65535 + 1e-6, `uv vs snapped perspective interpolation ${formula}`);
    // Sub-pixel snapping (≤ 1/512 px) is the only geometric error: a few 16-bit steps.
    assert.ok(geometric <= 3e-4, `uv vs sight line ${geometric}`);
    // Screen-linear (affine) interpolation would be far off.
    assert.ok(affine > 100 * geometric, `affine error ${affine} would not be caught`);
});

test('rasterize: the z-clip discards pixels outside [zlo, zhi] (twin of clipZ)', () => {
    const state = view('parallel az=2.5 el=0.9'),
        m = glMatrix(state),
        mesh = sampleGraph((x, y) => x + 0.3 * y, [-2, 2], [-3, 3], { nu: 30 }),
        clip = [-0.5, 1.2],
        item = {
            id: 2,
            positions: mesh.positions,
            params: mesh.params,
            indices: mesh.indices,
            clip
        },
        buf = rasterize([item], m, state.W, state.H, 1, 'k'),
        full = rasterize([{ ...item, clip: null }], m, state.W, state.H, 1, 'k');
    let inside = 0;
    for (let k = 0; k < buf.id.length; k++) {
        if (!buf.id[k]) continue;
        inside++;
        const x = -2 + 4 * buf.u[k],
            y = -3 + 6 * buf.v[k],
            z = x + 0.3 * y;
        assert.ok(z >= clip[0] - 1e-3 && z <= clip[1] + 1e-3, String(z));
    }
    assert.ok(inside > 1000 && inside < covered(full) * 0.7);
    // The same pixels as the geometrically clipped mesh, up to pixels on the two cut lines.
    const cut = clipZ(mesh, clip[0], clip[1]),
        viaMesh = rasterize([{ id: 2, positions: cut.positions, params: cut.params, indices: cut.indices }], m, state.W, state.H, 1, 'k');
    let diff = 0;
    for (let k = 0; k < buf.id.length; k++) if (!buf.id[k] !== !viaMesh.id[k]) diff++;
    assert.ok(diff <= 0.01 * inside, `${diff} of ${inside}`);
});

test('rasterize and clipZ include decimal faces exactly at Float32 precision', () => {
    const m = glMatrix(view('central default')),
        draw = (mesh, clip) => rasterize([{ id: 1, ...mesh, clip }], m, 91, 83, 1, 'decimal');
    for (const z of [-0.1, 0.1]) {
        // Move one Float32 step away from zero, outside the slab.
        const outside = new Float32Array([z]);
        new Uint32Array(outside.buffer)[0]++;
        const plane = (height) => sampleGraph(() => height, [-1, 1], [-1, 1], { nu: 7 }),
            face = plane(z),
            beyond = plane(outside[0]),
            doubles = { ...face, positions: Float64Array.from(face.positions) },
            strip = sampleGraph((x) => (x === 0 ? z : outside[0]), [0, 8], [0, 8], { nu: 1, jumps: false }),
            full = draw(face, null);
        assert.ok(covered(full) > 0);
        for (const clip of [[-0.1, 0.1], face.zRange]) {
            assert.equal(covered(draw(face, clip)), covered(full));
            assert.equal(covered(draw(beyond, clip)), 0);
            assert.equal(clipZ(face, ...clip).indices.length, face.indices.length);
            assert.equal(clipZ(beyond, ...clip).indices.length, 0);
            // Only the left edge lies on the face. Rounding the interpolated z
            // back to Float32 would incorrectly admit half of this strip.
            assert.equal(covered(rasterize([{ id: 1, ...strip, clip }], screenMatrix(8, 8), 8, 8, 1, 'strip')), 0);
            // The geometric clipper also accepts true double-precision meshes.
            assert.equal(clipZ(doubles, ...clip).indices.length, 0);
        }
    }
});

test('rasterize: triangles crossing the near plane are clipped, no NaN', () => {
    const state = view('central default'),
        m = glMatrix(state, { float64: true }),
        mi = inv4(m),
        // a triangle from the box centre to points far behind the camera
        cam = unproject(mi, 0, 0, -1).map((x, k, near) => x + 50 * (near[k] - unproject(mi, 0, 0, 1)[k]));
    const item = {
        id: 3,
        positions: [0, 0, 2, ...cam, cam[0] + 30, cam[1] - 20, cam[2] + 5],
        params: [0, 0, 1, 0, 0, 1],
        indices: [0, 1, 2]
    };
    const buf = rasterize([item], m, state.W, state.H, 1, 'k');
    let n = 0;
    for (let k = 0; k < buf.id.length; k++)
        if (buf.id[k]) {
            n++;
            assert.ok(buf.depth[k] >= 0 && buf.depth[k] <= 1);
            assert.ok(buf.u[k] >= 0 && buf.u[k] <= 1);
        }
    assert.ok(n > 0);
});

// --------------------------------------------------------------------------- occludedAt

test('occludedAt: the 3×3 max keeps points on a steep slope visible', () => {
    const state = view('parallel az=0.3 el=0.2'),
        m = glMatrix(state),
        m64 = glMatrix(state, { float64: true }),
        mi = inv4(m64),
        f = (x, y) => 2.2 * x + 2,
        mesh = sampleGraph(f, [-2, 2], [-3, 3], { nu: 8 }),
        buf = rasterize([{ id: 1, positions: mesh.positions, params: null, indices: mesh.indices }], m, state.W, state.H, 1, 'k');
    // Depth step between neighbouring pixels of the plane.
    let step = 0;
    for (let k = 0; k + buf.width + 1 < buf.id.length; k++)
        if (buf.id[k] && buf.id[k + 1] && buf.id[k + buf.width])
            step = Math.max(step, Math.abs(buf.depth[k + 1] - buf.depth[k]), Math.abs(buf.depth[k + buf.width] - buf.depth[k]));
    assert.ok(step > 1000 * LSB, `slope too flat for this test: ${step}`);
    // The point of the sight line with window depth wz (wz falls from the far to the near end).
    const atDepth = (line, wz) => {
        let lo = 0,
            hi = 1;
        for (let i = 0; i < 60; i++) {
            const mid = (lo + hi) / 2;
            if ((applyMat(m64, along(line, mid))[2] + 1) / 2 > wz) lo = mid;
            else hi = mid;
        }
        return along(line, (lo + hi) / 2);
    };
    const r = rng(3);
    let centreOnlyHidden = 0,
        tested = 0;
    for (let n = 0; n < 2000; n++) {
        const x = -1.9 + 3.8 * r(),
            y = -2.9 + 5.8 * r(),
            p = [x, y, f(x, y)];
        assert.equal(occludedAt(buf, m, p), false, `on-slope point ${p}`);
        const [sx, sy, wz] = toScreen(m, p, state.W, state.H),
            k = Math.floor(sy) * buf.width + Math.floor(sx);
        if (!buf.id[k]) continue;
        tested++;
        // The rule matters: the pixel centre alone would hide some of these points.
        if (wz > buf.depth[k] + 4 * LSB) centreOnlyHidden++;
        // Behind the plane by more than the depth range of the 3×3 neighbourhood: hidden.
        const behind = atDepth(sightLine(state, mi, sx, sy), wz + 5 * step);
        assert.ok(Math.abs(toScreen(m64, behind, state.W, state.H)[0] - sx) < 1e-6);
        assert.equal(occludedAt(buf, m, behind), true, `behind ${p}`);
        // In front of it: visible.
        assert.equal(occludedAt(buf, m, atDepth(sightLine(state, mi, sx, sy), wz - 5 * step)), false);
    }
    assert.ok(tested > 1500, String(tested));
    assert.ok(centreOnlyHidden > 0.2 * tested, `${centreOnlyHidden} of ${tested}`);
    // Outside the buffer, behind the camera or with nothing drawn around: not occluded.
    assert.equal(occludedAt(buf, m, [40, 40, 40]), false);
    const empty = rasterize([], m, state.W, state.H, 1, 'k');
    assert.equal(occludedAt(empty, m, [0, 0, 2]), false);
    // bias: a point 2 LSB behind a flat patch is visible, 6 LSB behind is not
    const flat = {
        width: 3,
        height: 3,
        scale: 1,
        W: 3,
        H: 3,
        depth: new Float32Array(9).fill(0.5),
        id: new Uint8Array(9).fill(1),
        u: null,
        v: null
    };
    const id = new Float64Array([2 / 3, 0, 0, 0, 0, -2 / 3, 0, 0, 0, 0, 1, 0, -1, 1, 0, 1]); // screenMatrix(3, 3)
    assert.equal(occludedAt(flat, id, [1.5, 1.5, 2 * (0.5 + 2 * LSB) - 1]), false);
    assert.equal(occludedAt(flat, id, [1.5, 1.5, 2 * (0.5 + 6 * LSB) - 1]), true);
    assert.equal(occludedAt(flat, id, [1.5, 1.5, 2 * (0.5 + 6 * LSB) - 1], { bias: 10 * LSB }), false);
});

// --------------------------------------------------------------------------- onSurfaceAt

const hills = (x, y) => (7 * x * y) / Math.exp(x * x + y * y);

// Ground truth for a point p on the graph of f over [−2, 2]²: march the sight line from p to
// the near plane and count clear crossings of the surface (|z − f| > 0.03 on both sides).
function graphTruth(f, state, mi, p) {
    const m64 = glMatrix(state, { float64: true }),
        [sx, sy] = toScreen(m64, p, state.W, state.H),
        line = sightLine(state, mi, sx, sy),
        dir = line[1].map((x, k) => x - line[0][k]),
        Lw = Math.hypot(...dir),
        lp = dir.reduce((s, d, k) => s + d * (p[k] - line[0][k]), 0) / (Lw * Lw);
    return { sx, sy, line, Lw, lp, ...march(f, line, lp, 1, Lw) };
}
function march(f, line, from, to, Lw) {
    const step = 0.002 / Lw;
    let side = 0,
        crossings = 0,
        clear = Infinity;
    for (let l = from + step; l <= to; l += step) {
        const q = along(line, l);
        if (Math.abs(q[0]) > 2 || Math.abs(q[1]) > 2) {
            side = 0;
            continue;
        }
        const g = q[2] - f(q[0], q[1]);
        clear = Math.min(clear, Math.abs(g) / Math.min((l - from) * Lw, 0.2));
        const s = g > 0.03 ? 1 : g < -0.03 ? -1 : 0;
        if (s && side && s !== side) crossings++;
        if (s) side = s;
    }
    return { crossings, clear };
}
// A hidden point is robustly hidden if no line through its 3×3 pixel neighbourhood shows the
// surface near it (the rule accepts points up to about a pixel behind a silhouette).
function robustlyHidden(f, state, mi, p, t, uvOf) {
    const uv = uvOf(p);
    for (const dx of [-1.75, -0.875, 0, 0.875, 1.75])
        for (const dy of [-1.75, -0.875, 0, 0.875, 1.75]) {
            const line = sightLine(state, mi, t.sx + dx, t.sy + dy);
            const win = 0.3 / t.Lw,
                step = 0.002 / t.Lw;
            let prev = null;
            for (let l = t.lp - win; l <= t.lp + win; l += step) {
                const q = along(line, l);
                if (Math.abs(q[0]) > 2 || Math.abs(q[1]) > 2) {
                    prev = null;
                    continue;
                }
                const g = q[2] - f(q[0], q[1]);
                if (prev && Math.sign(g) !== Math.sign(prev.g)) {
                    const s = [prev.q, q].map(uvOf);
                    if (Math.max(Math.abs(s[0][0] - uv[0]), Math.abs(s[0][1] - uv[1])) < 0.03) {
                        if (march(f, line, l, 1, t.Lw).crossings === 0) return false;
                    }
                }
                prev = { g, q };
            }
        }
    return true;
}

test('onSurfaceAt: Hills section samples agree with ray-cast visibility (parallel and central)', () => {
    const uvOf = (q) => [(q[0] + 2) / 4, (q[1] + 2) / 4];
    const mesh = sampleGraph(hills, [-2, 2], [-2, 2], { nu: 96 });
    for (const name of ['explorer parallel', 'explorer central']) {
        const state = view(name),
            m = glMatrix(state),
            mi = inv4(glMatrix(state, { float64: true })),
            buf = rasterize(
                [
                    {
                        id: 3,
                        positions: mesh.positions,
                        params: mesh.params,
                        indices: mesh.indices
                    }
                ],
                m,
                state.W,
                state.H,
                1,
                name
            );
        const stats = { visible: 0, hidden: 0, skipped: 0, depthOnlyWrong: 0 },
            fullyVisible = [];
        // Sections through five points in six directions, and nine on the near flank.
        const dir = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)],
            sections = [];
        for (const P of [
            [1, 0.5],
            [-0.6, 0.3],
            [0.2, -1.1],
            [-1.3, -0.9],
            [0.9, -0.7]
        ])
            for (const deg of [0, 45, 90, 135, 200, 300]) sections.push([P, dir(deg)]);
        for (const deg of [120, 135, 150])
            for (const c of [1.4, 1.5, 1.6]) {
                const d = dir(deg);
                sections.push([[-c * d[1], c * d[0]], d]);
            }
        for (const [P, u] of sections) {
            let allVisible = true;
            const samples = [];
            for (let i = 0; i <= 120; i++) {
                const t = -3 + (6 * i) / 120,
                    x = P[0] + t * u[0],
                    y = P[1] + t * u[1];
                if (Math.abs(x) > 1.98 || Math.abs(y) > 1.98) continue;
                const p = [x, y, hills(x, y)],
                    T = graphTruth(hills, state, mi, p),
                    got = onSurfaceAt(buf, m, p, { id: 3, uv: uvOf(p) });
                samples.push(got);
                if (T.crossings > 0 || T.clear <= 0.05) allVisible = false;
                if (T.crossings === 0 && T.clear > 0.05) {
                    stats.visible++;
                    assert.equal(got, true, `${name}: visible ${p}`);
                    if (occludedAt(buf, m, p)) stats.depthOnlyWrong++;
                } else if (T.crossings > 0 && robustlyHidden(hills, state, mi, p, T, uvOf)) {
                    stats.hidden++;
                    assert.equal(got, false, `${name}: hidden ${p}`);
                } else stats.skipped++;
            }
            if (allVisible && samples.length > 50) fullyVisible.push(samples);
        }
        // Both classes are exercised, and whole sections are visible sample by sample.
        assert.ok(stats.visible > 1000, JSON.stringify(stats));
        assert.ok(stats.hidden > 150, JSON.stringify(stats));
        assert.ok(stats.skipped < 0.25 * (stats.visible + stats.hidden), JSON.stringify(stats));
        assert.ok(fullyVisible.length >= 5, String(fullyVisible.length));
        for (const s of fullyVisible) assert.ok(s.every((x) => x === true));
        // A depth test with a 4-LSB bias misreads some truly visible analytic samples
        // (they lie behind the chords of the mesh); the uv test does not.
        assert.ok(stats.depthOnlyWrong > 0, JSON.stringify(stats));
    }
});

test('onSurfaceAt: back-sheet samples of a folded parametric surface are hidden', () => {
    // A sphere: its front and back sheets cover the same pixels with the same id.
    const c = [0, 0, 2],
        R = 1.5,
        X = (u, v) => c[0] + R * Math.sin(v) * Math.cos(u),
        Y = (u, v) => c[1] + R * Math.sin(v) * Math.sin(u),
        Z = (u, v) => c[2] + R * Math.cos(v),
        mesh = sampleParametric(X, Y, Z, [0, 2 * Math.PI], [0, Math.PI], { nu: 120, nv: 60 });
    const r = rng(9);
    let checked = 0;
    for (const v of VIEWS.filter((e) => !e.params.boxAspect)) {
        const state = v.state,
            m = glMatrix(state),
            mi = inv4(glMatrix(state, { float64: true })),
            buf = rasterize(
                [
                    {
                        id: 5,
                        positions: mesh.positions,
                        params: mesh.params,
                        indices: mesh.indices
                    }
                ],
                m,
                state.W,
                state.H,
                1,
                v.name
            );
        for (let n = 0; n < 150; n++) {
            const un = 0.05 + 0.9 * r(),
                vn = 0.12 + 0.76 * r(),
                p = [X(2 * Math.PI * un, Math.PI * vn), Y(2 * Math.PI * un, Math.PI * vn), Z(2 * Math.PI * un, Math.PI * vn)];
            const [sx, sy] = toScreen(m, p, state.W, state.H),
                [F, N] = sightLine(state, mi, sx, sy),
                toward = N.map((x, k) => x - F[k]),
                normal = p.map((x, k) => (x - c[k]) / R),
                cos = normal.reduce((s, x, k) => s + x * toward[k], 0) / Math.hypot(...toward);
            if (Math.abs(cos) < 0.25) continue; // near the silhouette
            const got = onSurfaceAt(buf, m, p, { id: 5, uv: [un, vn] });
            assert.equal(got, cos > 0, `${v.name}: ${un} ${vn} cos ${cos}`);
            // another element's id never counts as this surface
            if (cos > 0) assert.equal(onSurfaceAt(buf, m, p, { id: 6, uv: [un, vn] }), false);
            checked++;
        }
    }
    assert.ok(checked > 1000, String(checked));
});

test('onSurfaceAt: no depth tolerance, points off the mesh by any epsilon keep their class', () => {
    const state = view('explorer parallel'),
        m = glMatrix(state),
        m64 = glMatrix(state, { float64: true }),
        mi = inv4(m64),
        mesh = sampleGraph(hills, [-2, 2], [-2, 2], { nu: 96 }),
        buf = rasterize([{ id: 3, positions: mesh.positions, params: mesh.params, indices: mesh.indices }], m, state.W, state.H, 1, 'k'),
        uvOf = (q) => [(q[0] + 2) / 4, (q[1] + 2) / 4];
    let visible = 0,
        hidden = 0,
        depthHides = 0;
    for (let i = 0; i < 400; i++) {
        const x = -1.9 + 3.8 * ((i * 0.618034) % 1),
            y = -1.9 + 3.8 * ((i * 0.754878) % 1),
            p = [x, y, hills(x, y)],
            T = graphTruth(hills, state, mi, p);
        let expected = null;
        if (T.crossings === 0 && T.clear > 0.05) expected = true;
        else if (T.crossings > 0 && robustlyHidden(hills, state, mi, p, T, uvOf)) expected = false;
        if (expected === null) continue;
        expected ? visible++ : hidden++;
        // Slide p along its sight line: behind (λ smaller) and in front (λ larger), from 1e-12
        // of the line up to 1 %: the pixel and the params do not change, so neither does the class.
        for (const eps of [1e-12, 1e-9, 1e-6, 1e-4, 1e-2])
            for (const sgn of [-1, 1]) {
                const q = along(T.line, T.lp + sgn * eps);
                assert.equal(onSurfaceAt(buf, m, q, { id: 3, uv: uvOf(p) }), expected, `${p} ${sgn * eps}`);
            }
        // The depth test, in contrast, hides most visible points pushed 1 % behind (not on
        // grazing slopes or next to a silhouette, where the 3×3 depth range is larger).
        if (expected && occludedAt(buf, m, along(T.line, T.lp - 1e-2))) depthHides++;
    }
    assert.ok(visible > 150 && hidden > 30, `${visible} ${hidden}`);
    assert.ok(depthHides > 0.75 * visible, `${depthHides} of ${visible}`);
});

test('onSurfaceAt: null outside the buffer, without params or with nothing drawn', () => {
    const state = view('explorer parallel'),
        m = glMatrix(state),
        mesh = sampleGraph(hills, [-2, 2], [-2, 2], { nu: 24 }),
        item = { id: 3, positions: mesh.positions, params: mesh.params, indices: mesh.indices },
        buf = rasterize([item], m, state.W, state.H, 1, 'k');
    assert.equal(onSurfaceAt(buf, m, [50, 50, 0], { id: 3, uv: [0.5, 0.5] }), null);
    const noParams = rasterize([{ ...item, params: null }], m, state.W, state.H, 1, 'k');
    assert.equal(onSurfaceAt(noParams, m, [0, 0, 0], { id: 3, uv: [0.5, 0.5] }), null);
    const empty = rasterize([{ ...item, indices: [] }], m, state.W, state.H, 1, 'k');
    assert.equal(empty.u, empty.u); // params exist (an item has them) ...
    assert.equal(onSurfaceAt(empty, m, [0, 0, 0], { id: 3, uv: [0.5, 0.5] }), null); // ... but nothing is drawn
    // In a buffer where only another item has params, the param-less surface gets null.
    const mixed = rasterize([{ ...item, params: null }, { id: 4, positions: [], params: [], indices: [] }], m, state.W, state.H, 1, 'k');
    assert.ok(mixed.u);
    assert.equal(onSurfaceAt(mixed, m, [1, 0.5, hills(1, 0.5)], { id: 3, uv: [0.75, 0.625] }), null);
    // Without an id any non-empty pixel counts.
    assert.equal(onSurfaceAt(buf, m, [1, 0.5, hills(1, 0.5)], { uv: [0.75, 0.625] }), true);
});

// --------------------------------------------------------------------------- seams (FEATURES §5.3)

test('reduceUV and uvCopies: periodic and flipped identifications', () => {
    assert.deepEqual(reduceUV([1.25, 0.3], null), [1.25, 0.3]);
    assert.deepEqual(reduceUV([1.25, 0.3], { u: 'periodic', v: 'none' }), [0.25, 0.3]);
    assert.deepEqual(reduceUV([-0.25, 0.3], { u: 'periodic', v: 'none' }), [0.75, 0.3]);
    const near = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-12, `${a} vs ${b}`));
    // Möbius: one period in u flips v; two periods do not.
    near(reduceUV([1.25, 0.3], { u: 'flip', v: 'none' }), [0.25, 0.7]);
    near(reduceUV([2.25, 0.3], { u: 'flip', v: 'none' }), [0.25, 0.3]);
    near(reduceUV([-0.75, 0.3], { u: 'flip', v: 'none' }), [0.25, 0.7]);
    near(reduceUV([0.4, 1.5], { u: 'none', v: 'flip' }), [0.6, 0.5]);
    near(reduceUV([1, 1], { u: 'periodic', v: 'periodic' }), [0, 0]);
    assert.deepEqual(uvCopies([0.2, 0.3], null), [[0.2, 0.3]]);
    const p = uvCopies([0.2, 0.3], { u: 'periodic', v: 'none' }).map((c) => c.map((x) => +x.toFixed(12)));
    assert.deepEqual(p, [
        [0.2, 0.3],
        [1.2, 0.3],
        [-0.8, 0.3]
    ]);
    const f = uvCopies([0.2, 0.3], { u: 'flip', v: 'none' }).map((c) => c.map((x) => +x.toFixed(12)));
    assert.deepEqual(f, [
        [0.2, 0.3],
        [1.2, 0.7],
        [-0.8, 0.7]
    ]);
    assert.equal(uvCopies([0.2, 0.3], { u: 'periodic', v: 'periodic' }).length, 9);
});

// Sphere with its u seam (u = 0 ≡ 2π) and the Möbius strip of the `mobius` preset.
const SPHERE = { c: [0, 0, 2], R: 1.5 };
const sphereAt = (u, v) => [
    SPHERE.c[0] + SPHERE.R * Math.sin(v) * Math.cos(u),
    SPHERE.c[1] + SPHERE.R * Math.sin(v) * Math.sin(u),
    SPHERE.c[2] + SPHERE.R * Math.cos(v)
];
const mobiusAt = (u, v) => [(2 + v * Math.cos(u / 2)) * Math.cos(u), (2 + v * Math.cos(u / 2)) * Math.sin(u), v * Math.sin(u / 2)];

test('onSurfaceAt with wrap: points on a periodic seam agree with the truth, copies beyond the range too', () => {
    const mesh = sampleParametric(
            (u, v) => sphereAt(u, v)[0],
            (u, v) => sphereAt(u, v)[1],
            (u, v) => sphereAt(u, v)[2],
            [0, 2 * Math.PI],
            [0, Math.PI],
            { nu: 120, nv: 60 }
        ),
        wrap = { u: 'periodic', v: 'none' },
        r = rng(17);
    let checked = 0,
        beyondWithout = 0;
    for (const v of VIEWS.filter((e) => !e.params.boxAspect)) {
        const state = v.state,
            m = glMatrix(state),
            mi = inv4(glMatrix(state, { float64: true })),
            buf = rasterize([{ id: 5, positions: mesh.positions, params: mesh.params, indices: mesh.indices }], m, state.W, state.H, 1, v.name);
        for (let n = 0; n < 120; n++) {
            const un = n < 4 ? [0, 0.0015, 0.9985, 1][n] : r() < 0.5 ? 0.02 * r() : 1 - 0.02 * r(),
                vn = 0.12 + 0.76 * r(),
                p = sphereAt(2 * Math.PI * un, Math.PI * vn);
            const [sx, sy] = toScreen(m, p, state.W, state.H),
                [F, N] = sightLine(state, mi, sx, sy),
                toward = N.map((x, k) => x - F[k]),
                normal = p.map((x, k) => (x - SPHERE.c[k]) / SPHERE.R),
                cos = normal.reduce((s, x, k) => s + x * toward[k], 0) / Math.hypot(...toward);
            if (Math.abs(cos) < 0.25) continue;
            assert.equal(onSurfaceAt(buf, m, p, { id: 5, uv: [un, vn], wrap }), cos > 0, `${v.name}: ${un} ${vn}`);
            // The same point given one period further on (e.g. a curve u = t for t > 2π).
            assert.equal(onSurfaceAt(buf, m, p, { id: 5, uv: [un + 1, vn], wrap }), cos > 0);
            assert.equal(onSurfaceAt(buf, m, p, { id: 5, uv: [un - 2, vn], wrap }), cos > 0);
            if (cos > 0 && onSurfaceAt(buf, m, p, { id: 5, uv: [un + 1, vn] }) === false) beyondWithout++;
            checked++;
        }
    }
    assert.ok(checked > 400, String(checked));
    // Without the wrap those copies are never found on the surface.
    assert.ok(beyondWithout > 100, String(beyondWithout));
});

test('onSurfaceAt with a flip seam: the Möbius strip classifies (u, v) and (u + 1, 1 − v) alike', () => {
    const vr = [-0.8, 0.8],
        mesh = sampleParametric(
            (u, v) => mobiusAt(u, v)[0],
            (u, v) => mobiusAt(u, v)[1],
            (u, v) => mobiusAt(u, v)[2],
            [0, 2 * Math.PI],
            vr,
            { nu: 144, nv: 24 }
        ),
        wrap = { u: 'flip', v: 'none' },
        r = rng(23);
    let checked = 0,
        visible = 0,
        hidden = 0;
    for (const v of VIEWS.filter((e) => !e.params.boxAspect)) {
        const state = v.state,
            m = glMatrix(state),
            buf = rasterize([{ id: 2, positions: mesh.positions, params: mesh.params, indices: mesh.indices }], m, state.W, state.H, 1, v.name);
        for (let n = 0; n < 200; n++) {
            // Half of the samples within 2 % of the seam.
            const un = n % 2 ? r() : r() < 0.5 ? 0.02 * r() : 1 - 0.02 * r(),
                vn = 0.05 + 0.9 * r(),
                p = mobiusAt(2 * Math.PI * un, vr[0] + (vr[1] - vr[0]) * vn);
            const a = onSurfaceAt(buf, m, p, { id: 2, uv: [un, vn], wrap });
            if (a === null) continue;
            assert.equal(onSurfaceAt(buf, m, p, { id: 2, uv: [un + 1, 1 - vn], wrap }), a, `${v.name} ${un} ${vn}`);
            assert.equal(onSurfaceAt(buf, m, p, { id: 2, uv: [un - 1, 1 - vn], wrap }), a);
            assert.equal(onSurfaceAt(buf, m, p, { id: 2, uv: [un + 2, vn], wrap }), a);
            a ? visible++ : hidden++;
            checked++;
        }
    }
    assert.ok(checked > 500 && visible > 100 && hidden > 50, `${checked} ${visible} ${hidden}`);
});

test('onSurfaceAt with a flip seam: points right at the seam on the front are visible', () => {
    // Seen from above (+z) at the seam u = 0 the strip lies flat (z = v sin(u/2) ≈ 0), so
    // every seam point within the strip is visible; without the wrap the identified copy
    // (u = 1, 1 − v) of the far side of the seam is missed.
    const W = 400,
        H = 400,
        m = new Float64Array([0.3, 0, 0, 0, 0, 0.3, 0, 0, 0, 0, -0.1, 0, -0.6, 0, 0.5, 1]),
        vr = [-0.8, 0.8],
        mesh = sampleParametric(
            (u, v) => mobiusAt(u, v)[0],
            (u, v) => mobiusAt(u, v)[1],
            (u, v) => mobiusAt(u, v)[2],
            [0, 2 * Math.PI],
            vr,
            { nu: 144, nv: 24 }
        ),
        buf = rasterize([{ id: 2, positions: mesh.positions, params: mesh.params, indices: mesh.indices }], m, W, H, 1, 'top');
    let ok = 0;
    for (let k = 1; k < 20; k++) {
        const vn = k / 20,
            p = mobiusAt(0, vr[0] + 1.6 * vn);
        // On the far side of the seam the same point has normalised params (1, 1 − vn).
        assert.equal(onSurfaceAt(buf, m, p, { id: 2, uv: [1, 1 - vn], wrap: { u: 'flip', v: 'none' } }), true, String(vn));
        assert.equal(onSurfaceAt(buf, m, p, { id: 2, uv: [0, vn], wrap: { u: 'flip', v: 'none' } }), true, String(vn));
        // A curve u = t, v = c that runs past 2π (the edge of the `mobius` preset) reaches the
        // same point as (1.03, 1 − vn): found with the wrap only.
        const q = mobiusAt(2 * Math.PI * 1.03, vr[0] + 1.6 * (1 - vn));
        assert.equal(onSurfaceAt(buf, m, q, { id: 2, uv: [1.03, 1 - vn], wrap: { u: 'flip', v: 'none' } }), true);
        if (onSurfaceAt(buf, m, q, { id: 2, uv: [1.03, 1 - vn] }) === false) ok++;
    }
    assert.ok(ok >= 10, String(ok));
});

test('onSurfaceAt at a rim: a curve along a grazing silhouette stays visible, other sheets stay hidden', () => {
    // The numbers of the Möbius edge in the gallery view: below the rim row (row 4) the strip
    // is foreshortened, v falls by 0.0086 per row and u grows by 0.0007 per column. The edge
    // v = 1 lies 1.2 px above the first drawn pixel centre. The 3×3 around it holds pairs in
    // one direction only, whose joint median (the slow u rate) hid it in dashes before.
    const W = 12,
        H = 12,
        buf = {
            width: W,
            height: H,
            scale: 1,
            depth: new Float32Array(W * H).fill(Infinity),
            id: new Uint8Array(W * H),
            u: new Float32Array(W * H).fill(NaN),
            v: new Float32Array(W * H).fill(NaN),
            key: 'rim',
            source: 'cpu'
        },
        m = screenMatrix(W, H);
    for (let j = 4; j < H; j++)
        for (let i = 0; i < W; i++) {
            const k = j * W + i;
            buf.id[k] = 2;
            buf.depth[k] = 0.5;
            buf.u[k] = 0.1 + 0.0007 * (i + 0.5);
            buf.v[k] = 0.9958 - 0.0086 * (j - 4);
        }
    for (const [x, y] of [
        [3.5, 3.3],
        [6.2, 3.6],
        [8.9, 4.1]
    ]) {
        const uv = [0.1 + 0.0007 * x, 1];
        assert.equal(onSurfaceAt(buf, m, [x, y, 0], { id: 2, uv }), true, `rim ${x}, ${y}`);
        // Another sheet (the other edge, or the far side of a fold) stays hidden.
        assert.equal(onSurfaceAt(buf, m, [x, y, 0], { id: 2, uv: [uv[0], 0.9] }), false);
        assert.equal(onSurfaceAt(buf, m, [x, y, 0], { id: 2, uv: [uv[0] + 0.05, 1] }), false);
    }
    // A curve inside the parameter domain that passes just behind a fold (same screen picture,
    // v shifted into the interior) keeps the C5 tolerance and stays hidden.
    for (let k = 0; k < W * H; k++) if (buf.id[k]) buf.v[k] -= 0.4;
    assert.equal(onSurfaceAt(buf, m, [3.5, 3.3, 0], { id: 2, uv: [0.1 + 0.0007 * 3.5, 0.6] }), false);
    for (let k = 0; k < W * H; k++) if (buf.id[k]) buf.v[k] += 0.4;
    // Inside the drawn area (no rim) the C5 tolerance is unchanged: a point 3 rows off in v is hidden.
    assert.equal(onSurfaceAt(buf, m, [5.5, 8.5, 0], { id: 2, uv: [0.1 + 0.0007 * 5.5, 0.9958 - 0.0086 * 7.5] }), false);
    assert.equal(onSurfaceAt(buf, m, [5.5, 8.5, 0], { id: 2, uv: [0.1 + 0.0007 * 5.5, 0.9958 - 0.0086 * 4.5] }), true);
});

// --------------------------------------------------------------------------- pickAt

test('pickAt: the pixel itself, else the nearest non-empty pixel of the 3×3', () => {
    const W = 5,
        H = 4,
        ids = [0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0],
        buf = {
            width: W,
            height: H,
            scale: 1,
            W,
            H,
            id: Uint8Array.from(ids),
            depth: Float32Array.from(ids, (x, k) => (x ? 0.1 * k : Infinity)),
            u: Float32Array.from(ids, (x, k) => (x ? k / 20 : NaN)),
            v: Float32Array.from(ids, (x) => (x ? 0.5 : NaN)),
            key: 'k',
            source: 'cpu'
        };
    assert.deepEqual(pickAt(buf, 1.5, 1.5), {
        id: 3,
        u: Math.fround(6 / 20),
        v: 0.5,
        depth: Math.fround(0.6)
    });
    // (2.9, 2.2) is empty: neighbours (1,1) → id 3 and (3,2) → id 4; (3,2) is nearer.
    assert.equal(pickAt(buf, 2.9, 2.2).id, 4);
    assert.equal(pickAt(buf, 2.1, 1.9).id, 3);
    assert.equal(pickAt(buf, 4.5, 0.5), null); // all 9 empty
    assert.equal(pickAt(buf, -0.1, 1), null);
    assert.equal(pickAt(buf, 5, 1), null);
    // CSS px to buffer px through width / W.
    const half = { ...buf, scale: 0.5, W: 10, H: 8 };
    assert.equal(pickAt(half, 3, 3).id, 3);
    assert.equal(pickAt({ ...buf, u: null, v: null }, 1.5, 1.5).u, null);
});

test('pickAt: bilinear sub-pixel picks on a plane are exact to 1e-4 (A4)', () => {
    const r = rng(21),
        sub = (a, b) => a.map((x, k) => x - b[k]),
        unit = (a) => a.map((x) => x / Math.hypot(...a));
    for (const name of ['parallel default', 'parallel az=1.0 el=0.5 bank=0.6', 'central default', 'central az=2.5 el=0.9']) {
        const state = view(name),
            m = glMatrix(state),
            mi = inv4(glMatrix(state, { float64: true })),
            // A 4 × 4 square through the box centre, tilted by 50° against the screen plane.
            zc = applyMat(glMatrix(state, { float64: true }), [0, 0, 2])[2],
            C = unproject(mi, 0, 0, zc),
            right = unit(sub(unproject(mi, 0.1, 0, zc), C)),
            up = unit(sub(unproject(mi, 0, 0.1, zc), C)),
            normal = [0, 1, 2].map((k) => right[(k + 1) % 3] * up[(k + 2) % 3] - right[(k + 2) % 3] * up[(k + 1) % 3]),
            a = (50 * Math.PI) / 180,
            e1 = right.map((x, k) => Math.cos(a) * x + Math.sin(a) * normal[k]),
            P = (u, v) => C.map((c, k) => c + 4 * (u - 0.5) * e1[k] + 4 * (v - 0.5) * up[k]),
            mesh = sampleParametric(
                (u, v) => P(u, v)[0],
                (u, v) => P(u, v)[1],
                (u, v) => P(u, v)[2],
                [0, 1],
                [0, 1],
                { nu: 12 }
            );
        for (const scale of [1, 0.75]) {
            const buf = rasterize([{ id: 1, positions: mesh.positions, params: mesh.params, indices: mesh.indices }], m, state.W, state.H, scale, 'k');
            assert.ok(covered(buf) > 10000 * scale * scale);
            let worst = 0;
            for (let n = 0; n < 100; n++) {
                const u = 0.1 + 0.8 * r(),
                    v = 0.1 + 0.8 * r(),
                    [sx, sy, wz] = toScreen(m, P(u, v), state.W, state.H),
                    hit = pickAt(buf, sx, sy);
                assert.equal(hit.id, 1);
                worst = Math.max(worst, Math.abs(hit.u - u), Math.abs(hit.v - v));
                assert.ok(Math.abs(hit.depth - wz) < 1e-5, `${name} scale ${scale}: depth ${hit.depth} vs ${wz}`);
            }
            assert.ok(worst <= 1e-4, `${name} scale ${scale}: ${worst}`);
            // The centre pixel's own value would be up to half a pixel off: far coarser.
            const k = Math.floor(buf.height / 2) * buf.width + Math.floor(buf.width / 2);
            assert.ok(Math.abs(buf.u[k] - buf.u[k + 1]) > 20 * 1e-4);
        }
    }
});

test('pickAt: no interpolation across a fold or another surface', () => {
    // A plane (u = x / 60) partly covered by a nearer strip (u = 0.8) of another surface or of
    // the same one (a fold): picks near the strip's edges return values of a single pixel of
    // one sheet, never a blend.
    const W = 60,
        H = 40,
        m = screenMatrix(W, H),
        back = (id) => ({
            id,
            positions: [0, 0, 0.5, 60, 0, 0.5, 60, 40, 0.5, 0, 40, 0.5],
            params: [0, 0, 1, 0, 1, 1, 0, 1],
            indices: [0, 1, 2, 0, 2, 3]
        }),
        // 0.8·65535 is an integer: the 16-bit value is exact whatever the rounding.
        strip = (id) => ({
            id,
            positions: [20, 0, -0.5, 40, 0, -0.5, 40, 40, -0.5, 20, 40, -0.5],
            params: [0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8],
            indices: [0, 1, 2, 0, 2, 3]
        });
    for (const [a, b] of [
        [1, 2],
        [1, 1]
    ]) {
        const buf = rasterize([back(a), strip(b)], m, W, H, 1, 'k');
        for (const x of [19.6, 19.9, 20.1, 20.4, 20.9, 39.1, 39.6, 39.9, 40.2, 40.6])
            for (const y of [0.7, 20.3, 39.4]) {
                const hit = pickAt(buf, x, y),
                    onStrip = Math.abs(hit.u - 0.8) < 1e-6;
                assert.ok(onStrip || Math.abs(hit.u - x / 60) < 0.02, `${a}/${b} at ${x}, ${y}: u ${hit.u}`);
                if (a !== b) assert.equal(hit.id, onStrip ? 2 : 1);
                // the depth comes from the same sheet
                assert.ok(Math.abs(hit.depth - quantizeDepth(onStrip ? 0.25 : 0.75)) < 1e-9);
            }
        // Inside either sheet the bilinear interpolation still applies.
        assert.ok(Math.abs(pickAt(buf, 10.3, 20.3).u - 10.3 / 60) < 1e-4);
        assert.ok(Math.abs(pickAt(buf, 30.3, 20.3).u - quantizeUnit16(0.8)) < 1e-12);
    }
});

for (const u of ['periodic', 'flip']) {
    test('onSurfaceAt matches a pixel just across a ' + u + ' seam', () => {
        // The visible samples end at u = 0.999. The nearest sample for u = 0.001
        // is one pixel across the seam, with v reversed on a twisted strip.
        const buf = {
            width: 5, height: 5,
            id: new Uint8Array(25).fill(2),
            u: Float32Array.from({ length: 25 }, (_, i) => 0.991 + 0.002 * (i % 5)),
            v: new Float32Array(25).fill(0.25)
        };
        const visible = (v) => onSurfaceAt(buf, screenMatrix(5, 5), [3.5, 2.5, 0], { id: 2, uv: [0.001, v], wrap: { u } });
        assert.equal(visible(0.25), u === 'periodic');
        assert.equal(visible(0.75), u === 'flip');
    });
}

test('pickAt avoids averaging across both periodic seams', () => {
    const buf = {
        width: 2, height: 2, scale: 1, id: Uint8Array.of(7, 7, 7, 7),
        u: [0.99, 0.01, 0.99, 0.01], v: [0.99, 0.99, 0.01, 0.01], depth: [0.5, 0.5, 0.5, 0.5]
    };
    const hit = pickAt(buf, 1, 1, (id) => id === 7 ? { u: 'periodic', v: 'periodic' } : null);
    assert.ok(Math.abs(hit.u - 0.5) > 0.48 && Math.abs(hit.v - 0.5) > 0.48);
});
