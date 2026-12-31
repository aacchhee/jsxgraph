// Points next to the outline of a surface (gl3d/outline.js), where two sheets share their pixels.
// Exact visibility comes from the implicit equation along the line of sight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMat } from '../gl3d/projection.js';
import { sampleParametric } from '../gl3d/mesh.js';
import { rasterize, onSurfaceAt } from '../gl3d/depth.js';
import { depthPixels, surfaceAt } from '../gl3d/outline.js';
import { classify } from '../gl3d/view-ext.js';

const T = 2 * Math.PI,
    SIZE = 460,
    none = { u: 'none', v: 'none' };

// Parallel projection of a box with half size R, z stretched on screen by the factor `stretch`.
function camera(az, el, R, stretch = 1) {
    const e = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)],
        right = [-Math.sin(az), Math.cos(az), 0],
        up = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)],
        k = 0.9 / R,
        m = new Float64Array(16);
    for (let i = 0; i < 3; i++) {
        const s = i === 2 ? stretch : 1;
        m[4 * i] = k * s * right[i];
        m[4 * i + 1] = k * s * up[i];
        m[4 * i + 2] = -0.5 * k * s * e[i];
    }
    m[15] = 1;
    return { m, sight: e.map((x, i) => (i === 2 ? x / stretch : x)), scale: [1, 1, stretch], R };
}

function surface(id, F, range, { wrap = none, clip = null, covers = () => true, steps = 72 } = {}) {
    const mesh = sampleParametric(...[0, 1, 2].map((i) => (u, v) => F(u, v)[i]), ...range, { nu: steps, nv: steps });
    const el = {
        kind: 'parametric', calls: 0, covers, mesh,
        paramRange: () => range,
        uvWrap: () => wrap,
        F: (u, v) => (el.calls++, F(u, v)),
        style: () => ({ clip }),
        drawable: { id, kind: 'surface', occluder: true, opacity: 1, visible: true, style: () => ({}), mesh: () => mesh },
        item: () => ({ id, positions: mesh.positions, indices: mesh.indices, params: mesh.params, clip })
    };
    return el;
}

function context(cam, surfaces, scale = 1) {
    const state = { bbox3D: [0, 1, 2].map(() => [-cam.R, cam.R]), displayScale: cam.scale },
        m32 = Float32Array.from(cam.m),
        buf = rasterize(surfaces.map((s) => s.item()), m32, SIZE, SIZE, scale, 'test');
    return { hasOccluders: true, buf, W: SIZE, H: SIZE, m64: cam.m, m32, state, depthPx: depthPixels(state, cam.m, buf.width) };
}

// Is the root of g at p the nearest one on the line of sight? The root at p itself is divided out.
function hidden(g, p, e, length) {
    const h = (t) => g(p[0] + t * e[0], p[1] + t * e[1], p[2] + t * e[2]) / t;
    let last = h(1e-5);
    for (let t = 1e-3; t < length; t = t * 1.03 + 0.002) {
        const next = h(t);
        if (last * next < 0) return true;
        last = next;
    }
    return false;
}

const torus = surface(1, (u, v) => {
    const r = 2.2 + 0.8 * Math.cos(v);
    return [r * Math.cos(u), r * Math.sin(u), 0.8 * Math.sin(v)];
}, [[0, T], [0, T]], { wrap: { u: 'periodic', v: 'periodic' } });
const torusEquation = (x, y, z) => (Math.hypot(x, y) - 2.2) ** 2 + z * z - 0.64;

const sphere = (options) => surface(1, (u, v) => [2 * Math.sin(v) * Math.cos(u), 2 * Math.sin(v) * Math.sin(u), 2 * Math.cos(v)],
    [[0, T], [0, Math.PI]], { wrap: { u: 'periodic', v: 'none' }, ...options });
const sphereEquation = (x, y, z) => x * x + y * y + z * z - 4;

// Length on screen that is drawn wrongly, and the changes between visible and hidden.
function compare(ctx, el, equation, cam, path, n = 1500) {
    const out = { wrong: 0, length: 0, changes: 0, exact: 0 };
    let last;
    for (let i = 0; i <= n; i++) {
        const uv = path(i / n), p = el.F(...uv), q = applyMat(ctx.m64, p),
            now = { q, a: classify(ctx, p, { on: el, uv }).occluded, b: hidden(equation, p, cam.sight, 4 * cam.R) };
        if (last) {
            const l = (SIZE / 2) * Math.hypot(q[0] - last.q[0], q[1] - last.q[1]);
            out.length += l;
            if (now.a !== now.b) out.wrong += l;
            out.changes += now.a !== last.a;
            out.exact += now.b !== last.b;
        }
        last = now;
    }
    return out;
}

test('threads around a torus and circles on a sphere change between solid and dashed only where they pass the outline', () => {
    const windings = [[1, 1], [2, 3], [3, 5]].map(([p, q]) => (t) => [T * p * t, T * q * t]),
        circles = [0.3, 1, 2.6].map((c) => (t) => [T * t, c]);
    const cases = [[torus, torusEquation, windings, 3], [sphere(), sphereEquation, circles, 2]];
    for (const scale of [1, 0.5]) for (const stretch of [1, 0.4]) for (const [el, equation, paths, R] of cases) {
        const sum = { wrong: 0, length: 0, changes: 0, exact: 0 };
        for (const [az, elevation] of [[0.8, 0.58], [2, 0.35], [4.1, 0.9]]) {
            const cam = camera(az, elevation, R, stretch), ctx = context(cam, [el], scale);
            for (const path of paths) {
                const one = compare(ctx, el, equation, cam, path);
                for (const k in sum) sum[k] += one[k];
            }
        }
        const message = JSON.stringify({ scale, stretch, R, ...sum });
        assert.ok(sum.wrong < 0.005 * sum.length, message);
        assert.ok(sum.changes <= 1.35 * sum.exact, message);
    }
});

// Points 1 px inside the outline of the sphere seen along x, on both sides of it.
const cam = camera(0, 0, 2),
    lateral = 2 - 1 / ((SIZE / 2) * cam.m[4]),
    angle = Math.acos(lateral / 2),
    rim = (side) => ({ uv: [Math.PI / 2 - side * angle, Math.PI / 2], p: [side * 2 * Math.sin(angle), lateral, 0] });

const ask = (ctx, el, { p, uv }) => classify(ctx, p, { on: el, uv }).occluded;

test('the two sides of an outline are told apart one pixel away from it', () => {
    const el = sphere(), ctx = context(cam, [el]);
    assert.equal(ask(ctx, el, rim(1)), false);
    assert.equal(ask(ctx, el, rim(-1)), true);
});

test('another surface in front still hides a point at the outline', () => {
    const el = sphere(),
        sheet = (x) => surface(2, (u, v) => [x, u, v], [[1, 2.2], [-1, 1]]);
    assert.equal(ask(context(cam, [el, sheet(1.8)]), el, rim(1)), true);
    assert.equal(ask(context(cam, [el, sheet(-1.8)]), el, rim(1)), false);
});

test('a point that only refers to the surface keeps the uv test', () => {
    const el = sphere(), ctx = context(cam, [el]), { p, uv } = rim(-1), px = 1 / ((SIZE / 2) * cam.m[4]),
        [[u0, u1], [v0, v1]] = el.paramRange(), normalised = [(uv[0] - u0) / (u1 - u0), (uv[1] - v0) / (v1 - v0)];
    for (const beside of [2, 3, 4]) {
        const q = [p[0], p[1] - beside * px, 0];
        assert.equal(ask(ctx, el, { p: q, uv }), !onSurfaceAt(ctx.buf, ctx.m32, q, { id: 1, uv: normalised, wrap: el.uvWrap() }));
    }
});

test('a part removed by a hole or zClip does not cover the other side of the outline', () => {
    const front = (u) => Math.cos(u) > 0, hole = sphere({ covers: (u) => !front(u) }), { mesh } = hole;
    // The front half of the sphere is missing.
    const indices = [];
    for (let i = 0; i < mesh.indices.length; i += 3) {
        const t = [0, 1, 2].map((j) => mesh.indices[i + j]);
        if (t.every((k) => mesh.positions[3 * k] <= 1e-6)) indices.push(...t);
    }
    mesh.indices = Uint32Array.from(indices);
    assert.equal(ask(context(cam, [hole]), hole, rim(-1)), false);
    assert.equal(ask(context(cam, [sphere()]), sphere(), rim(-1)), true);
    // From above, only the upper half can cover a point just below the equator.
    const top = camera(0, Math.PI / 2, 2), below = Math.PI / 2 + angle,
        point = { uv: [0, below], p: [lateral, 0, 2 * Math.cos(below)] };
    for (const [clip, expected] of [[null, true], [[-2, 0], false]]) {
        const el = sphere({ clip });
        assert.equal(ask(context(top, [el]), el, point), expected, JSON.stringify(clip));
    }
});

// Changes between visible and hidden along paths, and whether any point is visible or hidden.
function follow(ctx, el, paths, n = 800) {
    const out = { changes: 0, visible: 0, hidden: 0 };
    for (const path of paths) {
        let last;
        for (let i = 0; i <= n; i++) {
            const uv = path(i / n), now = classify(ctx, el.F(...uv), { on: el, uv }).occluded;
            out[now ? 'hidden' : 'visible']++;
            if (i && now !== last) out.changes++;
            last = now;
        }
    }
    return out;
}
const lines = ([[u0, u1], [v0, v1]]) => [0.13, 0.37, 0.5, 0.81].flatMap((c) => [
    (t) => [u0 + c * (u1 - u0), v0 + t * (v1 - v0)],
    (t) => [u0 + t * (u1 - u0), v0 + c * (v1 - v0)]
]);

test('a surface close around another one hides everything on it, also next to its outline', () => {
    for (const scale of [1, 0.25]) for (const gap of [1, 2, 3]) {
        const cam = camera(0.8, 0.5, 2.2), r = 2 + gap / (scale * (SIZE / 2) * (0.9 / 2.2)), el = sphere(),
            shell = surface(2, (u, v) => [r * Math.sin(v) * Math.cos(u), r * Math.sin(v) * Math.sin(u), r * Math.cos(v)], el.paramRange());
        assert.equal(follow(context(cam, [el, shell], scale), el, lines(el.paramRange())).visible, 0, `${gap} px at scale ${scale}`);
    }
});

test('a curve next to the end of an outline and one along a crease stay visible', () => {
    // The line x = 2.1 passes a place where the surface is about to fold.
    const waves = surface(1, (x, y) => [x, y, 0.45 * Math.sin(2.6 * x) * Math.cos(2.2 * y)], [[-2.4, 2.4], [-2.4, 2.4]], { steps: 96 }),
        equation = (x, y, z) => z - 0.45 * Math.sin(2.6 * x) * Math.cos(2.2 * y),
        view = camera(1.2, 0.78, 3.6), ridge = (t) => [2.1, -2.3 + 4.6 * t], ctx = context(view, [waves]);
    const { wrong, length } = compare(ctx, waves, equation, view, ridge);
    assert.ok(wrong < 0.002 * length, `${wrong} of ${length} px`);
    // |x| + |y| + |z| = 1.8. One tangent vanishes on its edges.
    const power = (x) => Math.sign(x) * x * x, octahedron = surface(1, (u, v) => [
        1.8 * power(Math.cos(v)) * power(Math.cos(u)), 1.8 * power(Math.cos(v)) * power(Math.sin(u)), 1.8 * power(Math.sin(v))
    ], [[0, T], [-T / 4, T / 4]], { wrap: { u: 'periodic', v: 'none' } });
    for (const az of [1, 1.3, 1.7, 2]) for (const elevation of [0.1, 0.3, 0.5]) {
        const { hidden: covered } = follow(context(camera(az, elevation, 1.9), [octahedron]), octahedron, [(t) => [T / 4, 0.02 + 1.4 * t]]);
        assert.ok(covered < 8, `${covered} of 801 points hidden at ${az}, ${elevation}`);
    }
});

test('a curve along a crease or a jump on a grid line stays visible', () => {
    const range = [[-2.4, 2.4], [-2.4, 2.4]], along = [(t) => [0, -2.3 + 4.6 * t]],
        shapes = { valley: Math.abs, bend: (x) => Math.max(0, x), step: (x) => (x < 0 ? 0 : 0.5), small: (x) => (x < 0 ? 0 : 0.1) };
    for (const [name, f] of Object.entries(shapes)) {
        const el = surface(1, (x, y) => [x, y, f(x) - 1], range, { steps: 96 });
        for (const az of [-0.8, 0.3, 0.6, 1, 1.2, 1.5]) for (const elevation of [0.3, 0.52, 0.9]) for (const scale of [1, 0.25]) {
            const { hidden: covered } = follow(context(camera(az, elevation, 3.5), [el], scale), el, along);
            assert.ok(covered < 8, `${name}: ${covered} of 801 points hidden at ${az}, ${elevation}, scale ${scale}`);
        }
    }
});

test('along a crease between two grid lines the depth buffer decides alone', () => {
    for (const [f, a, b] of [[(x) => Math.abs(x) / 2, -1, 4], [Math.abs, -2, 3], [(x) => Math.max(0, x), -2, 3], [Math.abs, -1, 1.5]]) {
        const range = [[a, b], [-2, 2]], el = surface(1, (x, y) => [x, y, f(x)], range, { steps: 96 });
        for (let az = 0; az < 3; az += 0.35) for (const elevation of [0.15, 0.25, 0.45, 0.6]) for (const scale of [1, 0.25]) {
            const ctx = context(camera(az, elevation, 4.5), [el], scale);
            for (let y = -1.9; y < 2; y += 0.05) {
                const seen = onSurfaceAt(ctx.buf, ctx.m32, el.F(0, y), { id: 1, uv: [-a / (b - a), (y + 2) / 4], wrap: none });
                if (seen !== null) assert.equal(classify(ctx, el.F(0, y), { on: el, uv: [0, y] }).occluded, !seen, `${f} at ${az}, ${elevation}, scale ${scale}, y = ${y}`);
            }
        }
    }
});

test('a line on the outline itself does not switch in an exact front view', () => {
    const cylinder = surface(1, (u, v) => [Math.cos(u), Math.sin(u), v], [[0, T], [-1.5, 1.5]], { wrap: { u: 'periodic', v: 'none' }, steps: 96 });
    for (const az of [0, T / 4, T / 2]) for (const elevation of [0.3, T / 8]) for (const c of [0, 0.25, 0.5, 0.75]) {
        const { changes } = follow(context(camera(az, elevation, 2.6), [cylinder]), cylinder, [(t) => [T * c, -1.5 + 3 * t]]);
        assert.ok(changes < 6, `${changes} changes at ${az}, ${elevation}, line ${c}`);
    }
});

test('a line on a nearly flat part behind a hill stays hidden', () => {
    const f = (x) => 0.2 * Math.exp(x), el = surface(1, (x, y) => [x, y, f(x)], [[-2.4, 2.4], [-2.4, 2.4]], { steps: 96 });
    for (const [az, elevation, x] of [[0.05, 0.1, -2.4], [0.05, 0.12, -2.2], [0.3, 0.15, -1.9]]) {
        // Further along, the line of sight leaves the surface before it reaches the hill.
        const view = camera(az, elevation, 3.5), { wrong, length } = compare(context(view, [el], 0.25), el, (x, y, z) => z - f(x), view, (t) => [x, -2.3 + 3 * t]);
        assert.ok(wrong < 0.02 * length, `${wrong} of ${length} px at ${az}, ${elevation}`);
    }
});

test('mesh and style are read once for a picture', () => {
    let read = 0;
    const el = surface(1, torus.F, torus.paramRange(), { wrap: torus.uvWrap() }), { mesh, style } = el;
    el.drawable.mesh = () => (read++, mesh);
    el.style = () => (read++, style());
    follow(context(camera(0.8, 0.58, 3), [el]), el, [(t) => [T * t, 2 * T * t]]);
    assert.equal(read, 2);
});

test('a plane seen edge-on does not switch', () => {
    const plane = surface(1, (u, v) => [u, u + 0.2, v], [[-1, 1], [-1, 1]]);
    for (const turn of [0, 1e-15, 1e-9]) for (const elevation of [0, 0.4, 1])
        assert.equal(follow(context(camera(T / 8 + turn, elevation, 2), [plane]), plane, lines(plane.paramRange())).changes, 0);
});

test('the surface is not evaluated, and rounded values give the same answers', () => {
    const cam = camera(0.8, 0.58, 3), round = (x) => Number(x.toFixed(3)),
        coarse = surface(1, (u, v) => torus.F(u, v).map(round), torus.paramRange(), { wrap: torus.uvWrap() }),
        paths = [(t) => [T * t, 2 * T * t]], fine = follow(context(cam, [torus]), torus, paths),
        ctx = context(cam, [coarse]), points = Array.from({ length: 400 }, (_, i) => [(T * i) / 400, (2 * T * i) / 400]).map((uv) => ({ uv, p: coarse.F(...uv) }));
    assert.ok(Math.abs(follow(ctx, coarse, paths).changes - fine.changes) <= 2);
    coarse.calls = 0;
    for (const point of points) ask(ctx, coarse, point);
    assert.equal(coarse.calls, 0);
});

test('position and tangents from the grid points, across seams and at open edges', () => {
    const band = (u, v) => {
        const w = v - 0.5, r = 2 + w * Math.cos(u / 2);
        return [r * Math.cos(u), r * Math.sin(u), w * Math.sin(u / 2)];
    };
    const moebius = surface(1, band, [[0, T], [0, 1]], { wrap: { u: 'flip', v: 'none' } }),
        { m } = camera(0.7, 0.4, 3), buf = { width: 400, height: 400 }, depthPx = 400,
        screen = (u, v) => {
            const q = applyMat(m, band(T * u, v));
            return [200 * (q[0] + 1), 200 * (1 - q[1]), 400 * q[2]];
        };
    for (const [a, b] of [[0.3, 0.5], [0.004, 0.003], [0.996, 0.998], [1.01, 0.4], [-0.02, 1]]) {
        // One turn further on, the band is upside down.
        const got = surfaceAt(moebius.mesh, moebius.uvWrap(), m, buf, depthPx, a, b), h = 1e-5,
            u = (screen(a + h, b).map((x, i) => (x - screen(a - h, b)[i]) / (2 * h))),
            v = (screen(a, b + h).map((x, i) => (x - screen(a, b - h)[i]) / (2 * h)));
        const near = (x, y, limit) => assert.ok(Math.hypot(...x.map((c, i) => c - y[i])) < limit, `${a}, ${b}: ${x} and ${y}`);
        near([got.x, got.y, got.z], screen(a, b), 0.01);
        near([got.ux, got.uy, got.uz], u, 0.01 * Math.hypot(...u));
        near([got.vx, got.vy, got.vz], v, 0.01 * Math.hypot(...v));
    }
});

test('depth is measured in pixels for a stretched box and for a central projection', () => {
    for (const stretch of [1, 0.01, 40]) {
        const { m, scale } = camera(0.3, 1.2, 2, stretch);
        const px = depthPixels({ bbox3D: [[-2, 2], [-2, 2], [-2, 2]], displayScale: scale }, m, 400);
        assert.ok(Math.abs(px - 400) < 1e-6, String(px));
    }
    // Eye at distance 10, near and far planes at 8 and 12: x/w and depth at the centre.
    const near = 8, far = 12, central = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (far + near) / (far - near), 1, 0, 0, 10 * (far + near) / (far - near) - 2 * far * near / (far - near), 10],
        d = 1e-5, at = (p) => applyMat(central, p),
        rate = (at([0, 0, d])[2] - at([0, 0, -d])[2]) / (2 * d),
        across = (at([d, 0, 0])[0] - at([-d, 0, 0])[0]) / (2 * d);
    const px = depthPixels({ bbox3D: [[-2, 2], [-2, 2], [-2, 2]] }, central, 400);
    assert.ok(Math.abs(px / ((200 * across) / rate) - 1) < 1e-6);
});
