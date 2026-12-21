// SurfaceScene object types of SCENE_OBJECTS (FEATURES §5): normalize of every new type
// (defaults, messages, kinds), default surface colours, curve forms, intersection pair rules,
// seams, and the pure geometry hooks (map, implicit, uvWrap). Pure: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpec } from '../scene-spec.js';
import { parse } from '../math.js';
import { TYPES, OBJECT_TYPES, objectType, kindsOf } from '../scene-objects/index.js';
import { SURFACE_PALETTE, defaultSurfaceColor, splitMap } from '../scene-objects/common.js';
import { planePolygon } from '../scene-objects/plane.js';
import { surfaceNormal } from '../scene-objects/normal.js';
import { frameReadout, FRAME_COLORS } from '../scene-objects/frame.js';
import { lineRange } from '../scene-objects/line.js';
import { polygonArea } from '../geom3d.js';
import { sampleParametric, MAX_STEPS } from '../gl3d/mesh.js';

const norm = (objects, extra = {}) => normalizeSpec({ objects, ...extra }, { parse });
const ok = (objects) => {
    const r = norm(objects);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    return r.spec.objects;
};
const errors = (objects) => norm(objects).errors.map((e) => e.path + ': ' + e.message);
const G = { id: 'S', type: 'graph', z: 'x^2+y^2', x: [-1.5, 1.5], y: [-1.5, 1.5] };
const near = (a, b, tol = 1e-12) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, `${a} vs ${b}`));

// The real validators `v` of normalizeSpec, captured through a probe type, with fail/ref
// recorded here: for rules that depend on the normalize context (typeOf, object).
function validators() {
    let v = null;
    TYPES.set('probe__', { type: 'probe__', provides: [], phase: 1, keys: [], normalize: (o, val) => ((v = val), {}) });
    try {
        normalizeSpec({ objects: [{ type: 'probe__' }] }, { parse });
    } finally {
        TYPES.delete('probe__');
    }
    const failed = [];
    return {
        failed,
        v: { ...v, fail: (path, message) => (failed.push(path + ': ' + message), undefined), ref: () => {} }
    };
}

test('the registry lists the new types once, in order, with their phases', () => {
    assert.deepEqual(OBJECT_TYPES, [
        'graph',
        'parametric',
        'curve',
        'vector',
        'point',
        'levels',
        'cylindrical',
        'spherical',
        'plane',
        'line',
        'intersection',
        'gradient',
        'normal',
        'frame'
    ]);
    const phase = (t) => objectType(t).phase;
    for (const t of ['graph', 'parametric', 'cylindrical', 'spherical', 'plane']) assert.equal(phase(t), 0, t);
    for (const t of ['curve', 'point', 'vector', 'levels', 'line']) assert.equal(phase(t), 1, t);
    for (const t of ['intersection', 'gradient', 'normal', 'frame']) assert.equal(phase(t), 2, t);
    // Every type whose fields can use a parameter has `update` (FEATURES §2).
    for (const t of OBJECT_TYPES) assert.equal(typeof objectType(t).update, 'function', t);
    assert.match(errors([{ type: 'cone' }])[0], /Use graph, parametric, curve, vector, point, levels, cylindrical, spherical, plane, line, intersection, gradient, normal or frame\./);
});

test('kinds: graph axis z is a surface and a field; other axes, cylindrical, spherical are surfaces; plane is a plane', () => {
    const [z, x, y, c, s, p] = ok([
        G,
        { id: 'X', type: 'graph', axis: 'x', x: 'y+z' },
        { id: 'Y', type: 'graph', axis: 'y', y: 'x*z' },
        { id: 'C', type: 'cylindrical', z: 'r' },
        { id: 'Sp', type: 'spherical', rho: '1' },
        { id: 'P', type: 'plane', normal: [0, 0, 1] }
    ]);
    assert.deepEqual(kindsOf('graph', z), ['surface', 'field']);
    assert.deepEqual(kindsOf('graph', x), ['surface']);
    assert.deepEqual(kindsOf('graph', y), ['surface']);
    assert.deepEqual(kindsOf('cylindrical', c), ['surface']);
    assert.deepEqual(kindsOf('spherical', s), ['surface']);
    assert.deepEqual(kindsOf('plane', p), ['surface', 'plane']);
    // A gradient needs a graph z = f(x, y).
    assert.deepEqual(errors([{ id: 'X', type: 'graph', axis: 'x', x: 'y+z' }, { type: 'gradient', of: 'X', at: [0, 0] }]), [
        'objects[1].of: The object “X” is not a graph z = f(x, y).'
    ]);
    assert.deepEqual(errors([G, { type: 'graph', axis: 'w', z: 'x' }]), ["objects[1].axis: Use 'x', 'y' or 'z'."]);
});

test('graph axes: compiled under the value axis, default domain ranges, map and implicit', () => {
    const [X, Y] = ok([
        { id: 'X', type: 'graph', axis: 'x', x: '2+y*z' },
        { id: 'Y', type: 'graph', axis: 'y', y: 'x-z', x: [0, 1] }
    ]);
    assert.equal(X.axis, 'x');
    assert.deepEqual([X.y, X.z], [
        [-2, 2],
        [-2, 2]
    ]);
    assert.equal(X.x.f(2, 3), 8);
    assert.deepEqual(objectType('graph').map(X)(2, 3), [8, 2, 3]);
    assert.deepEqual(objectType('graph').map(Y)(0.5, 3), [0.5, -2.5, 3]);
    assert.deepEqual(objectType('graph').domain(Y), [
        [0, 1],
        [-2, 2]
    ]);
    const g = objectType('graph').implicit(X);
    assert.equal(g(8, 2, 3), NaN); // z = 3 is outside [−2, 2]
    assert.equal(g(8, 2, 1), 4);
    assert.equal(objectType('graph').implicit(X)(4, 2, 1), 0);
    assert.deepEqual(objectType('graph').paramsOf(Y, [0.5, 7, 3]), [0.5, 3]);
    assert.deepEqual(errors([{ type: 'graph', axis: 'x', z: 'x' }]), ['objects[0].x: Use an expression in y and z.', 'objects[0].z: Use a range [a, b].']);
});

test('default surface colours by surface index; an explicit colour wins; non-surfaces do not count', () => {
    assert.equal(defaultSurfaceColor(0), 'ramp');
    assert.equal(defaultSurfaceColor(1), '#e08a3c');
    assert.equal(defaultSurfaceColor(7), SURFACE_PALETTE[0]);
    const objs = ok([
        G,
        { type: 'curve', x: 't', y: 't', z: 't', t: [0, 1] },
        { type: 'parametric', x: 'u', y: 'v', z: '0', u: [0, 1], v: [0, 1] },
        { type: 'cylindrical', z: 'r' },
        { type: 'spherical', rho: '1', color: 'teal' },
        { type: 'plane', normal: [1, 0, 0] },
        { type: 'graph', axis: 'y', y: 'x' }
    ]);
    assert.deepEqual(
        objs.map((o) => o.color),
        ['ramp', '#a10e48', '#e08a3c', '#9467bd', 'teal', '#4aa36c', '#4f7cc4']
    );
});

test('surface keys: backColor, colorRange, seam and their messages', () => {
    const [P] = ok([
        { type: 'parametric', x: 'u', y: 'v', z: '0', u: [0, 1], v: [0, 1], backColor: '#e08a3c', colorRange: [-2, '2'], seam: { u: 'periodic' } }
    ]);
    assert.equal(P.backColor, '#e08a3c');
    assert.deepEqual(P.colorRange, [-2, 2]);
    assert.deepEqual(P.seam, { u: 'periodic', v: 'none' });
    const [D] = ok([{ type: 'cylindrical', z: 'r' }]);
    assert.equal(D.backColor, null);
    assert.equal(D.colorRange, null);
    assert.equal(D.seam, 'auto');
    assert.equal(ok([{ ...G, backColor: null }])[0].backColor, null);
    assert.deepEqual(errors([{ type: 'parametric', x: 'u', y: 'v', z: '0', u: [0, 1], v: [0, 1], seam: 'wrap', backColor: 'url(x)', colorRange: [2, 1] }]), [
        'objects[0].backColor: Use a CSS colour.',
        'objects[0].colorRange: Use a range [a, b] with a < b.',
        "objects[0].seam: Use 'auto', 'none' or {u, v} with 'none', 'periodic' or 'flip'."
    ]);
    assert.deepEqual(errors([{ type: 'spherical', rho: '1', seam: { u: 'twist' } }]), [
        "objects[0].seam: Use 'auto', 'none' or {u, v} with 'none', 'periodic' or 'flip'."
    ]);
    // Graphs have no seam key.
    assert.deepEqual(errors([{ ...G, seam: 'auto' }]), ['objects[0].seam: Unknown property “seam”.']);
});

test('cylindrical and spherical: Greek variables, default ranges, maps and seams', () => {
    const [C, S] = ok([
        { id: 'C', type: 'cylindrical', z: 'r*cos(θ)' },
        { id: 'B', type: 'spherical', rho: '1+0.1sin(theta)cos(phi)' }
    ]);
    near(C.r, [0, 2]);
    near(C.theta, [0, 2 * Math.PI]);
    near(S.theta, [0, 2 * Math.PI]);
    near(S.phi, [0, Math.PI]);
    near(objectType('cylindrical').map(C)(2, Math.PI / 2), [0, 2, 0], 1e-12);
    near(objectType('spherical').map(S)(0, Math.PI / 2), [1, 0, 0], 1e-12);
    assert.deepEqual(objectType('cylindrical').uvWrap(C), { u: 'none', v: 'periodic' });
    assert.deepEqual(objectType('spherical').uvWrap(S), { u: 'periodic', v: 'none' });
    assert.deepEqual(objectType('cylindrical').uvWrap({ ...C, seam: 'none' }), { u: 'none', v: 'none' });
    const e = errors([{ type: 'cylindrical' }, { type: 'spherical', rho: 'x' }]);
    assert.equal(e[0], 'objects[0].z: Use an expression in r and θ.');
    assert.match(e[1], /^objects\[1\]\.rho: Unknown symbol “x”/);
    // A bounds sample stays within the analytic extent.
    const pts = [];
    objectType('spherical').bounds(S, (p) => pts.push(p), { N: 12 });
    assert.ok(pts.every((p) => Math.hypot(...p) <= 1.1 + 1e-12));
});

test('parametric: seam auto detects the Möbius flip and the torus', () => {
    const [M, T] = ok([
        { type: 'parametric', x: '(2+v*cos(u/2))*cos(u)', y: '(2+v*cos(u/2))*sin(u)', z: 'v*sin(u/2)', u: [0, '2pi'], v: [-0.8, 0.8] },
        { type: 'parametric', x: '(2+cos(v))cos(u)', y: '(2+cos(v))sin(u)', z: 'sin(v)', u: [0, '2pi'], v: [0, '2pi'] }
    ]);
    assert.deepEqual(objectType('parametric').uvWrap(M), { u: 'flip', v: 'none' });
    assert.deepEqual(objectType('parametric').uvWrap(T), { u: 'periodic', v: 'periodic' });
});

test('curve forms: x/y/z or on/u/v, exactly one', () => {
    const [, free, on] = ok([
        { id: 'M', type: 'parametric', x: 'u', y: 'v', z: '0', u: [0, 1], v: [0, 1] },
        { type: 'curve', x: 't', y: '2t', z: '0', t: [0, 1] },
        { type: 'curve', on: 'M', u: 't', v: '0.5', t: [0, '4pi'], dash: true, width: 3 }
    ]);
    assert.equal(free.on, undefined);
    assert.equal(on.on, 'M');
    assert.equal(on.u.f(2), 2);
    assert.deepEqual(on.dash, [6, 4]);
    assert.equal(on.width, 3);
    assert.deepEqual(objectType('curve').range(on), [0, 4 * Math.PI]);
    const msg = 'Use x, y and z, or on, u and v.';
    assert.deepEqual(errors([G, { type: 'curve', x: 't', y: 't', z: 't', on: 'S', u: 't', v: 't', t: [0, 1] }]), ['objects[1]: ' + msg]);
    assert.deepEqual(errors([G, { type: 'curve', t: [0, 1] }]), ['objects[1]: ' + msg]);
    assert.deepEqual(errors([G, { type: 'curve', on: 'S', u: 't', t: [0, 1] }]), ['objects[1].v: Use an expression in t.']);
    assert.deepEqual(errors([G, { type: 'curve', on: 'nope', u: 't', v: 't', t: [0, 1] }]), ['objects[1].on: No object with id “nope”.']);
    assert.deepEqual(errors([G, { id: 'C', type: 'curve', x: 't', y: 't', z: 't', t: [0, 1] }, { type: 'curve', on: 'C', u: 't', v: 't', t: [0, 1] }]), [
        'objects[2].on: The object “C” is not a surface.'
    ]);
    // path(o) of the free form; a curve on a surface reads the surface element through ctx.
    near(objectType('curve').path(free)(0.5), [0.5, 1, 0]);
    const ctx = { element: (id) => (id === 'M' ? { F: (u, v) => [u, v, 7] } : null) };
    near(objectType('curve').path(on, ctx)(0.25), [0.25, 0.5, 7]);
});

test('plane: defaults, size, non-zero normal, polygon in the box, implicit and auto-box contribution', () => {
    const [P, Q] = ok([
        { id: 'P', type: 'plane', point: [0, 0, 2], normal: [1, 1, 2] },
        { id: 'Q', type: 'plane', normal: [0, 0, 1], size: '1/2' }
    ]);
    assert.equal(P.size, 'box');
    assert.deepEqual(Q.point, [0, 0, 0]);
    assert.equal(Q.size, 0.5);
    assert.equal(P.color, 'ramp');
    assert.equal(P.seam, 'auto');
    const box = [
        [-2, 2],
        [-2, 2],
        [-1, 4]
    ];
    const poly = planePolygon(P, box);
    assert.ok(poly.length >= 3 && poly.every((p) => Math.abs(p[0] + p[1] + 2 * p[2] - 4) < 1e-12));
    assert.ok(Math.abs(polygonArea(planePolygon(Q, box)) - 1) < 1e-12);
    assert.equal(planePolygon({ ...P, point: [0, 0, 9], normal: [0, 0, 1] }, box), null);
    const ctx = { box: () => box };
    const g = objectType('plane').implicit(P, ctx);
    assert.ok(Math.abs(g(0, 0, 2)) < 1e-15);
    assert.ok(Math.abs(g(0, 0, 3) - 2 / Math.sqrt(6)) < 1e-12);
    assert.equal(g(0, 0, 9), NaN);
    const gq = objectType('plane').implicit(Q, ctx);
    assert.equal(gq(0.4, 0.4, 0), 0);
    assert.equal(gq(0.6, 0, 0), NaN);
    assert.deepEqual(objectType('plane').uvWrap(P), { u: 'none', v: 'periodic' });
    const pts = [];
    objectType('plane').bounds(P, (p) => pts.push(p));
    assert.deepEqual(pts, [[0, 0, 2]]);
    assert.deepEqual(errors([{ type: 'plane', normal: [0, 0, 0] }]), ['objects[0].normal: Use a non-zero normal.']);
    assert.deepEqual(errors([{ type: 'plane', normal: [0, 0, 1], size: -1 }]), ["objects[0].size: Use 'box' or a positive number."]);
    assert.deepEqual(errors([{ type: 'plane' }]), ['objects[0].normal: Use three numbers [x, y, z].']);
});

test('a plane mesh covers every corner and the area of its cut polygon within its vertex budget', () => {
    const plane = objectType('plane'),
        ctx = { box: () => [[-1, 1], [-1, 1], [-1, 1]] };
    for (const shape of [
        { normal: [0, 0, 1] },
        { normal: [1e-16, 0, 1], point: [0, 0, 0.5], size: 1.1 },
        { normal: [1, 1, 1], point: [0.6, 0.7, 1] },
        { normal: [1, 1, 1] },
        { normal: [1, 1, 1], point: [0, 0, 0.5], size: 0.9 },
        { normal: [1, 1, 1], size: 0.9 }
    ]) {
        for (const resolution of [2, 3, 5, [2, 11], [8, MAX_STEPS], 'auto']) {
            const [o] = ok([{ type: 'plane', ...shape, resolution }]),
                { polygon } = plane.geometry(o, ctx),
                [nu, nv] = plane.resolution(o, ctx),
                mesh = sampleParametric(...plane.parents(o, ctx), { nu, nv }),
                xyz = (i) => mesh.positions.subarray(3 * i, 3 * i + 3),
                detail = JSON.stringify({ shape, resolution, nu, nv });
            let area = 0;
            for (let k = 0; k < mesh.indices.length; k += 3) {
                const [a, b, c] = mesh.indices.subarray(k, k + 3);
                area += polygonArea([xyz(a), xyz(b), xyz(c)]);
            }
            assert.ok(Math.abs(area - polygonArea(polygon)) < 1e-6, detail + ': area ' + area);
            for (const p of polygon)
                assert.ok(mesh.indices.some((i) => p.every((x, k) => Math.abs(x - xyz(i)[k]) < 1e-6)), detail);
            assert.ok(nu <= MAX_STEPS && nv <= MAX_STEPS, detail);
            assert.ok(mesh.positions.length / 3 <= plane.cost(o).vertices, detail);
        }
    }
});

test('line: direction, range, box cut', () => {
    const [L, R] = ok([
        { type: 'line', point: [0.5, 0.5, 1.5], direction: [1, 1, 2], dash: true },
        { type: 'line', direction: [1, 0, 0], range: [-1, '1/2'], color: 'navy', width: 4 }
    ]);
    assert.equal(L.range, null);
    assert.deepEqual(L.dash, [6, 4]);
    assert.equal(L.color, '#16304f');
    assert.deepEqual(R.point, [0, 0, 0]);
    assert.deepEqual(R.range, [-1, 0.5]);
    const box = [
        [-2, 2],
        [-2, 2],
        [-1, 4]
    ];
    near(lineRange(L, box), [-1.25, 1.25]);
    assert.deepEqual(lineRange(R, box), [-1, 0.5]);
    assert.equal(lineRange({ ...L, point: [5, 5, 5] }, box), null);
    assert.deepEqual(errors([{ type: 'line', direction: [0, 0, 0] }]), ['objects[0].direction: Use a non-zero direction.']);
    assert.deepEqual(errors([{ type: 'line', direction: [1, 0, 0], range: [1, 0] }]), ['objects[0].range: Use a range [a, b] with a < b.']);
});

test('intersection: two different surfaces; the pair needs a graph or a plane; resolution', () => {
    const P1 = { id: 'P1', type: 'parametric', x: 'u', y: 'v', z: '0', u: [0, 1], v: [0, 1] },
        P2 = { id: 'P2', type: 'spherical', rho: '1' };
    const [, , I] = ok([G, { id: 'B', type: 'plane', normal: [0, 0, 1] }, { type: 'intersection', of: ['S', 'B'] }]);
    assert.deepEqual(I.of, ['S', 'B']);
    assert.equal(I.resolution, 160);
    assert.equal(I.color, '#a10e48');
    assert.equal(I.width, 2);
    assert.deepEqual(errors([G, { type: 'intersection', of: ['S', 'S'] }]), ['objects[1].of: Name two different surfaces [A, B].']);
    assert.deepEqual(errors([G, { type: 'intersection', of: 'S' }]), ['objects[1].of: Name two different surfaces [A, B].']);
    assert.deepEqual(errors([G, { id: 'C', type: 'curve', x: 't', y: 't', z: 't', t: [0, 1] }, { type: 'intersection', of: ['S', 'C'] }]), [
        'objects[2].of[1]: The object “C” is not a surface.'
    ]);
    assert.deepEqual(errors([G, P1, { type: 'intersection', of: ['S', 'P1'], resolution: 'auto' }]), [
        'objects[2].resolution: Use a number of steps ≥ 2.'
    ]);
    // The pair rule from the author's types (ctx.typeOf).
    const { v, failed } = validators(),
        def = objectType('intersection'),
        types = { S: 'graph', B: 'plane', P1: 'parametric', P2: 'spherical' },
        ctx = { path: 'objects[2]', index: 2, surfaceIndex: 2, typeOf: (id) => types[id] };
    def.normalize({ type: 'intersection', of: ['P1', 'P2'] }, v, ctx);
    def.normalize({ type: 'intersection', of: ['P1', 'S'] }, v, ctx);
    def.normalize({ type: 'intersection', of: ['B', 'P2'] }, v, ctx);
    assert.deepEqual(failed, ['objects[2].of: Intersect a surface with a graph or a plane.']);
    // Through normalizeSpec, once scene-spec.js passes typeOf (SCENE_CORE).
    const r = norm([P1, P2, { type: 'intersection', of: ['P1', 'P2'] }]);
    if (!r.ok) assert.deepEqual(r.errors.map((e) => e.path + ': ' + e.message), ['objects[2].of: Intersect a surface with a graph or a plane.']);
});

test('intersection uses the view when an older GL3D bundle calls the two-argument hidden test', () => {
    const [graph, plane, cut] = ok([
        G,
        { id: 'B', type: 'plane', point: [0, 0, 1], normal: [0, 0, 1] },
        { type: 'intersection', of: ['S', 'B'], resolution: 8 }
    ]);
    const surface = { paramRange: () => [graph.x, graph.y], F: objectType('graph').map(graph) };
    const queries = [];
    const view = {
        create: (type, [path], { occlusion }) => ({ path, occlusion }),
        isOccluded(point, options) {
            assert.equal(this, view);
            queries.push([point, options]);
            return true;
        }
    };
    const curve = objectType('intersection').build(cut, {
        view,
        spec: (id) => (id === graph.id ? graph : plane),
        element: (id) => (id === graph.id ? surface : {}),
        curveClip: () => false
    });
    const q = curve.path().find(Boolean);
    const sample = { p: q.slice(0, 3), uv: q.slice(3) };
    assert.equal(curve.occlusion.test({}, sample), true);
    assert.deepEqual(queries, [[sample.p, { on: surface, uv: sample.uv }], [sample.p, undefined]]);
    assert.equal(curve.occlusion.test({}, sample, (p, options) => !!options), false);
    assert.equal(queries.length, 2, 'the pass query takes precedence when supplied');
});

test('gradient: of a field, at a point or [x, y], scale, position, name', () => {
    const [, , g, h] = ok([
        G,
        { id: 'P', type: 'point', at: { on: 'S' } },
        { type: 'gradient', of: 'S', at: 'P', name: '∇f' },
        { type: 'gradient', of: 'S', at: [0.5, '1/2'], scale: '2', position: 'surface', color: 'red' }
    ]);
    assert.deepEqual([g.at, g.scale, g.position, g.color, g.name], ['P', 1, 'floor', '#c9534f', '∇f']);
    assert.deepEqual([h.at, h.scale, h.position, h.color, h.name], [[0.5, 0.5], 2, 'surface', 'red', '']);
    assert.deepEqual(errors([G, { type: 'gradient', of: 'S', at: [1], position: 'up', name: 'x'.repeat(17) }]), [
        'objects[1].at: Use [x, y] or the id of a point.',
        "objects[1].position: Use 'floor' or 'surface'.",
        'objects[1].name: Use a short name.'
    ]);
    assert.deepEqual(errors([G, { type: 'gradient', of: 'S', at: 'S' }]), ['objects[1].at: The object “S” is not a point.']);
});

test('normal: of a surface, at [u, v] or a point on it', () => {
    const [, , n, m] = ok([
        G,
        { id: 'P', type: 'point', at: { on: 'S' } },
        { type: 'normal', of: 'S', at: 'P', name: 'n' },
        { type: 'normal', of: 'S', at: [0, '1/2'], length: 0.5 }
    ]);
    assert.deepEqual([n.at, n.length, n.color, n.name], ['P', 1, '#16304f', 'n']);
    assert.deepEqual([m.at, m.length], [[0, 0.5], 0.5]);
    assert.deepEqual(errors([G, { type: 'normal', of: 'S' }]), ['objects[1].at: Use [u, v] or the id of a point.']);
    // A point that is not on S (S not a graph): from the author's objects (ctx.object).
    const { v, failed } = validators(),
        objects = {
            M: { id: 'M', type: 'parametric' },
            A: { id: 'A', type: 'point', at: [1, 2, 3] },
            B: { id: 'B', type: 'point', at: { on: 'M' } },
            S: { id: 'S', type: 'graph' }
        },
        ctx = { path: 'objects[4]', index: 4, surfaceIndex: 2, object: (id) => objects[id] },
        def = objectType('normal');
    def.normalize({ type: 'normal', of: 'M', at: 'B' }, v, ctx);
    def.normalize({ type: 'normal', of: 'S', at: 'A' }, v, ctx);
    def.normalize({ type: 'normal', of: 'M', at: 'A' }, v, ctx);
    assert.deepEqual(failed, ['objects[4].at: The point does not lie on M.']);
});

test('surface normals require a regular differentiable parametrisation', () => {
    const normal = (F, uv = [0, 0]) => surfaceNormal({ F, paramRange: () => [[-2, 2], [-0.25, 0.25]] }, uv);
    // Swapping coordinates moves the crease to the first component of the map.
    assert.equal(normal((u, v) => [Math.abs(v), u, v]), null);
    const narrow = { F: (u, v) => [u, v, Math.abs(u)], paramRange: () => [[-1e-6, 1e-6], [-1, 1]] };
    assert.equal(surfaceNormal(narrow, [0, 0]), null);
    // Both coordinate axes are flat, but there is a cusp along the diagonals.
    assert.equal(normal((u, v) => [u, v, Math.sqrt(Math.abs(u * v))]), null);
    assert.equal(normal((u, v) => [u * u, v, 0]), null);
    near(normal((u, v) => [u, v, u * u + v * v]), [0, 0, 1]);
    const cone = (u, v) => [u, v, Math.hypot(u, v)];
    near(normal(cone, [0.5, 0]), [-Math.SQRT1_2, 0, Math.SQRT1_2], 1e-8);
    const folded = (u, v) => [u * u, v, u / 10];
    for (const u of [-0.7, 0.7]) {
        const length = Math.hypot(0.1, 2 * u);
        near(normal(folded, [u, 0]), [-0.1 / length, 0, 2 * u / length], 1e-8);
    }
});

test('vector: name', () => {
    const [a] = ok([{ type: 'vector', v: [1, 0, 0], name: 'a×b' }]);
    assert.equal(a.name, 'a×b');
    assert.deepEqual(errors([{ type: 'vector', v: [1, 0, 0], name: 5 }]), ['objects[0].name: Use a short name.']);
});

test('frame: of a curve, at, show, length, colours and the readout text', () => {
    const C = { id: 'C', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't', t: [0, 6] };
    const [, F, H] = ok([C, { type: 'frame', of: 'C', at: 'pi/2' }, { type: 'frame', of: 'C', at: 1, show: ['T', 'point'], length: 0.3, colors: { T: 'black' } }]);
    assert.ok(Math.abs(F.at - Math.PI / 2) < 1e-15);
    assert.deepEqual(F.show, ['point', 'T', 'N', 'B', 'circle']);
    assert.equal(F.length, 0.8);
    assert.deepEqual(F.colors, FRAME_COLORS);
    assert.deepEqual(H.show, ['point', 'T']);
    assert.deepEqual(H.colors, { ...FRAME_COLORS, T: 'black' });
    assert.deepEqual(errors([C, { type: 'frame', of: 'C' }]), ['objects[1].at: Use a number or a constant expression such as 2pi.']);
    assert.deepEqual(errors([C, { type: 'frame', of: 'C', at: 0, show: ['X'], colors: { Q: 'red' } }]), [
        'objects[1].show: Use a list of point, T, N, B and circle.',
        'objects[1].colors.Q: Unknown property “Q”.'
    ]);
    assert.deepEqual(errors([G, { type: 'frame', of: 'S', at: 0 }]), ['objects[1].of: The object “S” is not a curve.']);
    const fmt = (x) => new Intl.NumberFormat('en', { maximumSignificantDigits: 3 }).format(x);
    assert.equal(frameReadout({ kappa: 0.6, tau: 0.2, degenerate: false }, 1, { fmt }), 'Curvature κ = 0.6, torsion τ = 0.2, t = 1');
    assert.equal(frameReadout({ kappa: 0, tau: null, degenerate: 'straight' }, 2, { fmt }), 'Curvature κ = 0, torsion τ = —, t = 2');
    assert.equal(frameReadout({ kappa: null, tau: null, degenerate: 'speed' }, 0, { fmt }), 'Curvature κ = —, torsion τ = —, t = 0');
    const tr = (s) => ({ Curvature: 'Krumning', torsion: 'torsjon' })[s] ?? s;
    assert.equal(frameReadout({ kappa: 0.6, tau: 0.2, degenerate: false }, 1, { fmt, tr }), 'Krumning κ = 0.6, torsjon τ = 0.2, t = 1');
});

test('splitMap shares one evaluation per (u, v)', () => {
    let calls = 0;
    const [X, Y, Z] = splitMap((u, v) => (calls++, [u, v, u * v]));
    assert.deepEqual([X(2, 3), Y(2, 3), Z(2, 3)], [2, 3, 6]);
    assert.equal(calls, 1);
    Z(1, 1);
    assert.equal(calls, 2);
});
