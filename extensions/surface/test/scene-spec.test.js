// SurfaceScene spec validation and compilation (C12, scene-spec.js). Pure: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpec, OBJECT_TYPES, CONTROLS, MAX_RESOLUTION } from '../scene-spec.js';
import { parse } from '../math.js';
import { lessonOptions } from '../presets.js';

const norm = (spec) => normalizeSpec(spec, { parse });
const graph = { id: 'S', type: 'graph', z: 'x^2+y^2', x: [-1.5, 1.5], y: [-1.5, 1.5] };
const paths = (r) => r.errors.map((e) => e.path);

test('normalizeSpec needs the injected parser', () => {
    assert.throws(() => normalizeSpec({ objects: [graph] }), /parser/);
});

test('defaults: box auto, boxAspect box = [1, 1, 0.74], camera, resolution auto, no z clip, no controls', () => {
    const r = norm({ objects: [graph] });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.deepEqual(r.errors, []);
    const s = r.spec;
    assert.equal(s.box, 'auto');
    assert.deepEqual(s.boxAspect, [1, 1, 0.74]);
    assert.deepEqual(s.camera, { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true });
    assert.equal(s.resolution, 'auto');
    assert.equal(s.zClip, false);
    assert.deepEqual(s.controls, []);
    assert.equal(s.locale, 'en');
    assert.deepEqual(s.labels, {});
    const [S] = s.objects;
    assert.equal(S.id, 'S');
    assert.equal(S.type, 'graph');
    assert.deepEqual([S.x, S.y], [
        [-1.5, 1.5],
        [-1.5, 1.5]
    ]);
    assert.equal(S.opacity, 1);
    assert.equal(S.color, 'ramp');
    assert.equal(S.resolution, null);
    assert.equal(S.z.f(1, 2), 5, 'compiled with variables x, y');
    // Graph ranges default to the explorer's domain.
    assert.deepEqual(norm({ objects: [{ type: 'graph', z: 'x' }] }).spec.objects[0].x, [-2, 2]);
});

test('every object type compiles with its variables and defaults; ids default to type + position', () => {
    const r = norm({
        objects: [
            graph,
            { id: 'T', type: 'parametric', x: 'cos(u)*sin(v)', y: 'sin(u)*sin(v)', z: 'cos(v)', u: [0, '2pi'], v: [0, 'pi'] },
            { type: 'curve', x: 'cos(t)', y: 'sin(t)', z: '1+t/6', t: [0, '2pi'] },
            { type: 'vector', v: [0, 0, 1] },
            { type: 'point', at: [1, 0, 1], name: 'A' },
            { type: 'point', at: { on: 'T', uv: ['pi/2', 'pi/2'] } },
            { type: 'levels', of: 'S', levels: 5, on: 'both' },
            { type: 'levels', of: 'S', levels: [1, '1/2', 0.25] }
        ],
        controls: ['resolution', 'zClip', 'opacity', 'projection']
    });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    const o = r.spec.objects;
    assert.deepEqual(
        o.map((x) => x.id),
        ['S', 'T', 'curve3', 'vector4', 'point5', 'point6', 'levels7', 'levels8']
    );
    assert.deepEqual(o.map((x) => x.type), ['graph', 'parametric', 'curve', 'vector', 'point', 'point', 'levels', 'levels']);
    assert.ok(Math.abs(o[1].z.f(0, Math.PI) + 1) < 1e-12, 'parametric in u, v');
    assert.deepEqual(o[1].v, [0, Math.PI]);
    assert.ok(Math.abs(o[2].z.f(Math.PI) - (1 + Math.PI / 6)) < 1e-12, 'curve in t');
    assert.equal(o[2].color, '#a10e48');
    assert.equal(o[2].width, 2);
    assert.equal(o[2].dash, 0);
    assert.deepEqual(o[3].at, [0, 0, 0], 'vectors start at the origin by default');
    assert.equal(o[3].color, '#16304f');
    assert.deepEqual(o[4].at, [1, 0, 1]);
    assert.equal(o[4].name, 'A');
    assert.equal(o[5].on, 'T');
    assert.deepEqual(o[5].uv, [Math.PI / 2, Math.PI / 2]);
    assert.deepEqual([o[6].levels, o[6].on, o[6].color], [5, 'both', '#14385c']);
    assert.deepEqual(o[7].levels, [0.25, 0.5, 1], 'level lists are sorted');
    assert.equal(o[7].on, 'surface');
    assert.deepEqual(r.spec.controls, CONTROLS, 'control names are case-insensitive');
    assert.deepEqual(OBJECT_TYPES.slice(0, 6), ['graph', 'parametric', 'curve', 'vector', 'point', 'levels'], 'later packages append types');
});

test("range ends and numbers accept constant expressions such as '2pi'", () => {
    const r = norm({
        objects: [{ type: 'curve', x: 't', y: '0', z: '0', t: ['-pi', '2pi'] }, { type: 'vector', at: ['1/2', 0, 'sqrt(2)'], v: [1, 'e', 0] }],
        zClip: ['-1/2', 'pi'],
        camera: { azimuth: 'pi/4' }
    });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.deepEqual(r.spec.objects[0].t, [-Math.PI, 2 * Math.PI]);
    assert.deepEqual(r.spec.objects[1].at, [0.5, 0, Math.SQRT2]);
    assert.deepEqual(r.spec.objects[1].v, [1, Math.E, 0]);
    assert.deepEqual(r.spec.zClip, [-0.5, Math.PI]);
    assert.equal(r.spec.camera.azimuth, Math.PI / 4);
    // A variable in a constant is an error with its path.
    const bad = norm({ objects: [{ type: 'curve', x: 't', y: '0', z: '0', t: [0, '2t'] }] });
    assert.equal(bad.ok, false);
    assert.deepEqual(paths(bad), ['objects[0].t[1]']);
});

test('resolution: auto, numbers rounded and capped at 250, pairs for surfaces', () => {
    assert.equal(MAX_RESOLUTION, 250);
    assert.equal(norm({ objects: [graph], resolution: 999 }).spec.resolution, 250);
    assert.equal(norm({ objects: [graph], resolution: 47.6 }).spec.resolution, 48);
    assert.equal(norm({ objects: [graph], resolution: 'auto' }).spec.resolution, 'auto');
    assert.deepEqual(norm({ objects: [{ ...graph, resolution: [300, 20] }] }).spec.objects[0].resolution, [250, 20]);
    const bad = norm({ objects: [{ ...graph, resolution: 1 }], resolution: 'fine' });
    assert.equal(bad.ok, false);
    assert.deepEqual(paths(bad).sort(), ['objects[0].resolution', 'resolution']);
});

test('boxAspect, box and camera forms', () => {
    assert.equal(norm({ objects: [graph], boxAspect: 'equal' }).spec.boxAspect, 'equal');
    assert.deepEqual(norm({ objects: [graph], boxAspect: [2, 1, 1] }).spec.boxAspect, [2, 1, 1]);
    const box = [
        [-1, 1],
        [0, 2],
        [-3, '3']
    ];
    assert.deepEqual(norm({ objects: [graph], box }).spec.box, [
        [-1, 1],
        [0, 2],
        [-3, 3]
    ]);
    const c = norm({ objects: [graph], camera: { projection: 'central', trackball: false, elevation: 9, zoom: 5 } }).spec.camera;
    assert.deepEqual(c, { azimuth: -0.55, elevation: Math.PI / 2, projection: 'central', trackball: false, zoom: 2 });
});

test('unknown type, bad reference and other errors carry paths', () => {
    const r = norm({
        objects: [
            graph,
            { type: 'cone' },
            { type: 'levels', of: 'Q' },
            { type: 'levels', of: 'C' },
            { id: 'C', type: 'curve', x: 't', y: 't', z: 'w', t: [1, 0] },
            { id: 'S', type: 'vector', v: [1, 2] },
            { type: 'point', at: { on: 'nowhere' } },
            { type: 'graph', z: 'x', color: 'url(#x)', opacity: 2 }
        ],
        boxAspect: 'tall',
        controls: ['zoom'],
        extra: 1
    });
    assert.equal(r.ok, false);
    assert.equal(r.spec, null);
    const byPath = Object.fromEntries(r.errors.map((e) => [e.path, e.message]));
    // The list follows the registry (scene-objects/index.js), which later packages extend.
    const types = OBJECT_TYPES.slice(0, -1).join(', ') + ' or ' + OBJECT_TYPES.at(-1);
    assert.ok(OBJECT_TYPES.slice(0, 6).join() === 'graph,parametric,curve,vector,point,levels', String(OBJECT_TYPES));
    assert.equal(byPath['objects[1].type'], 'Unknown object type “cone”. Use ' + types + '.');
    assert.match(byPath['objects[2].of'], /No object with id “Q”/);
    assert.match(byPath['objects[3].of'], /“C” is not a surface/);
    assert.match(byPath['objects[4].z'], /Unknown symbol “w”\. Use t\./);
    assert.match(byPath['objects[4].t'], /a < b/);
    assert.match(byPath['objects[5].id'], /used twice/);
    assert.match(byPath['objects[5].v'], /three numbers/);
    assert.match(byPath['objects[6].at.on'], /No object with id “nowhere”/);
    assert.match(byPath['objects[7].color'], /CSS colour/);
    assert.match(byPath['objects[7].opacity'], /between 0 and 1/);
    assert.match(byPath.boxAspect, /'box', 'equal'/);
    assert.match(byPath['controls[0]'], /Unknown control “zoom”/);
    assert.match(byPath.extra, /Unknown property “extra”/);
});

test('a spec that is not an object, or has no objects, is an error', () => {
    for (const spec of [null, 'text', [], 3]) {
        const r = norm(spec);
        assert.equal(r.ok, false);
        assert.deepEqual(paths(r), ['']);
    }
    assert.deepEqual(paths(norm({})), ['objects']);
    assert.deepEqual(paths(norm({ objects: [] })), ['objects']);
    assert.deepEqual(paths(norm({ objects: Array(40).fill(graph) })), ['objects']);
});

test('the plot3d and parametric presets and the scene3d example normalise', () => {
    for (const name of ['plot3d', 'parametric']) {
        const { kind, options } = lessonOptions(name);
        assert.equal(kind, 'scene');
        const r = norm(options);
        assert.equal(r.ok, true, name + ' ' + JSON.stringify(r.errors));
    }
    const scene3d = {
        objects: [
            { id: 'bowl', type: 'graph', z: 'x^2+y^2', x: [-1.5, 1.5], y: [-1.5, 1.5] },
            { id: 'rings', type: 'levels', of: 'bowl', levels: 5, on: 'both' },
            { id: 'helix', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: '1+t/6', t: [0, '2pi'] }
        ],
        controls: ['resolution', 'zclip', 'opacity']
    };
    const r = norm(scene3d);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.deepEqual(r.spec.controls, ['resolution', 'zclip', 'opacity']);
    assert.deepEqual(r.spec.objects[2].t, [0, 2 * Math.PI]);
});

// U1 (FEATURES §2, §3.3): parameters in scene specs.
import { normalizeObject } from '../scene-spec.js';
import { TYPES } from '../scene-objects/index.js';

const wave = {
    params: [{ name: 'a', min: 0, max: 2, value: 1, step: 0.05, label: 'a', animate: { mode: 'bounce', period: 4 } }],
    objects: [
        { id: 'S', type: 'graph', z: 'a*sin(x)*cos(y)', x: [-3, 3], y: [-3, 3] },
        { id: 'L', type: 'levels', of: 'S', levels: 9, on: 'floor' },
        { id: 'C', type: 'curve', x: 't', y: '0', z: '0', t: ['-a', 'a+1'] },
        { id: 'V', type: 'vector', at: [0, 0, 0], v: ['a', 0, '2a'] }
    ]
};

test('params are validated first and returned as ParamDefs; the scope is not enumerable', () => {
    const r = norm(wave);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.equal(r.spec.params.length, 1);
    assert.deepEqual({ ...r.spec.params[0] }, {
        name: 'a',
        min: 0,
        max: 2,
        step: 0.05,
        label: 'a',
        animate: { mode: 'bounce', period: 4, autoplay: false },
        value: 1
    });
    assert.deepEqual(r.spec.scope, { a: 1 });
    assert.equal(Object.keys(r.spec).includes('scope'), false);
    assert.deepEqual(norm({ objects: [graph] }).spec.params, []);
    // `values` sets the initial values (snapped and clamped).
    assert.deepEqual(normalizeSpec(wave, { parse, values: { a: 1.33 } }).spec.scope, { a: 1.35 });
    assert.deepEqual(normalizeSpec(wave, { parse, values: { a: 7 } }).spec.scope, { a: 2 });
    // Bad params carry their paths.
    const bad = norm({ ...wave, params: [{ name: 'e', min: 0, max: 1 }] });
    assert.equal(bad.ok, false);
    assert.ok(paths(bad).includes('params[0].name'));
});

test('expressions read parameters live; constants evaluate at the current values; uses and refs', () => {
    const r = norm(wave);
    const [S, L, C, V] = r.spec.objects;
    assert.equal(S.z.f(Math.PI / 2, 0), 1);
    assert.deepEqual(S.z.uses, ['a']);
    r.spec.scope.a = 2;
    assert.equal(S.z.f(Math.PI / 2, 0), 2, 'live through the scope');
    assert.deepEqual(C.t, [-1, 2], 'constants were evaluated at a = 1');
    assert.deepEqual(V.v, [1, 0, 2]);
    assert.deepEqual([S.uses, L.uses, C.uses, V.uses], [['a'], [], ['a'], ['a']]);
    assert.deepEqual([S.refs, L.refs, C.refs, V.refs], [[], ['S'], [], []]);
    assert.equal(Object.keys(S).includes('uses') || Object.keys(S).includes('refs'), false, 'not enumerable');
    // Scene-level constants take no parameters.
    const box = norm({ ...wave, box: [[-3, 3], [-3, 3], ['-a', 2]] });
    assert.equal(box.ok, false);
    assert.match(box.errors[0].message, /Unknown symbol “a”/);
    // Without params, a parameter letter is an unknown symbol.
    const none = norm({ objects: [{ type: 'graph', z: 'a x' }] });
    assert.equal(none.errors[0].message, 'Unknown symbol “a”. Use x and y.');
});

test('normalizeObject compiles one object again at new parameter values', () => {
    const r = norm(wave),
        scope = r.spec.scope,
        ids = new Map(r.spec.objects.map((o) => [o.id, o]));
    scope.a = 0.5;
    const c = normalizeObject(wave.objects[2], 2, { parse, scope, ids });
    assert.equal(c.ok, true, JSON.stringify(c.errors));
    assert.deepEqual(c.object.t, [-0.5, 1.5]);
    assert.deepEqual(c.object.uses, ['a']);
    // References are checked against `ids`.
    const l = normalizeObject(wave.objects[1], 1, { parse, scope, ids });
    assert.equal(l.ok, true);
    assert.deepEqual(l.object.refs, ['S']);
    const missing = normalizeObject(wave.objects[1], 1, { parse, scope, ids: new Map() });
    assert.deepEqual(missing.errors, [{ path: 'objects[1].of', message: 'No object with id “S”.' }]);
    const wrong = normalizeObject({ type: 'levels', of: 'C' }, 5, { parse, scope, ids });
    assert.match(wrong.errors[0].message, /not a surface/);
    // A constant that fails at these values: an error, no object.
    scope.a = 1.5;
    const sqrt = normalizeObject({ type: 'vector', v: ['sqrt(1-a)', 0, 0] }, 4, { parse, scope });
    assert.equal(sqrt.ok, false);
    assert.equal(sqrt.object, null);
    assert.deepEqual(paths(sqrt), ['objects[4].v[0]']);
    scope.a = 0.75;
    assert.equal(normalizeObject({ type: 'vector', v: ['sqrt(1-a)', 0, 0] }, 4, { parse, scope }).object.v[0], 0.5);
    assert.throws(() => normalizeObject({}, 0, {}), /parser/);
});

test('the expression validator accepts Greek variables and prints them in its message', () => {
    // A throwaway type registered for this test only (the registry is a Map).
    let seen = null;
    TYPES.set('probe', {
        type: 'probe',
        provides: [],
        phase: 1,
        keys: ['z'],
        normalize(o, v, { path }) {
            seen = {
                ok: v.expression(o.z, ['r', 'theta'], path + '.z'),
                missing: v.expression(undefined, ['theta', 'phi'], path + '.rho')
            };
            return {};
        }
    });
    try {
        const r = norm({ params: [{ name: 'a', min: 0, max: 1, value: 0.5 }], objects: [{ type: 'probe', z: 'a r^2 cos(θ)' }] });
        assert.equal(seen.ok.text, 'a·r^2·cos(θ)');
        assert.deepEqual(seen.ok.uses, ['a']);
        assert.equal(seen.ok.f(2, Math.PI), -2);
        assert.equal(seen.missing, undefined);
        assert.deepEqual(r.errors, [{ path: 'objects[0].rho', message: 'Use an expression in θ and φ.' }]);
    } finally {
        TYPES.delete('probe');
    }
});

// SCENE-1: a default id (type + position) that an earlier object took explicitly used to pass
// validation, and mount then dropped or mixed up the objects.
test('a default id that collides with an explicit id is an error', () => {
    const point = { id: 'graph2', type: 'point', at: [0, 0, 0] };
    let r = normalizeSpec({ objects: [point, { type: 'graph', z: 'x*y' }] }, { parse });
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors.map((e) => e.path), ['objects[1].id']);
    r = normalizeSpec(
        { objects: [{ id: 'curve2', type: 'curve', x: 't', y: '0', z: '0', t: [0, 1] }, { type: 'curve', x: '0', y: 't', z: '0', t: [0, 1] }] },
        { parse }
    );
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => e.path === 'objects[1].id' && /curve2/.test(e.message)), JSON.stringify(r.errors));
    // The other order was already an error; distinct defaults still work.
    r = normalizeSpec({ objects: [{ type: 'point', at: [0, 0, 0] }, { id: 'point1', type: 'point', at: [1, 0, 0] }] }, { parse });
    assert.equal(r.ok, false);
    r = normalizeSpec({ objects: [{ type: 'point', at: [0, 0, 0] }, { type: 'point', at: [1, 0, 0] }] }, { parse });
    assert.deepEqual(r.spec.objects.map((o) => o.id), ['point1', 'point2']);
});

// SCENE-2 / GEO-2 / SEC-1: an explicit box at a huge magnitude or narrower than the doubles can
// split hung the ticks (and overflowed View3D's grid at 1e200).
test('box ranges: bounded magnitude and a width the ticks can split', () => {
    const objects = [{ type: 'point', at: [0, 0, 0] }];
    for (const bad of [
        [[1e17, 100000000000000064], [-1, 1], [-1, 1]],
        [[6e15, 6000000000000004], [-1, 1], [-1, 1]],
        [[-1, 1], [-1e200, 1e200], [-1, 1]],
        [[-1, 1], [-1, 1], [1, 1 + 1e-12]]
    ]) {
        const r = normalizeSpec({ box: bad, objects }, { parse });
        assert.equal(r.ok, false, JSON.stringify(bad));
        assert.match(r.errors[0].path, /^box\[\d\]$/);
    }
    for (const good of [
        [[-1e12, 1e12], [-1, 1], [-1, 1]],
        [[1000, 1000.001], [-1, 1], [0, 1e-6]]
    ])
        assert.equal(normalizeSpec({ box: good, objects }, { parse }).ok, true, JSON.stringify(good));
});

test('dash: true, false, 0 or two finite positive lengths in px', () => {
    const curve = (dash) => norm({ objects: [{ id: 'c', type: 'curve', x: 't', y: '0', z: '0', t: [0, 1], dash }] });
    assert.deepEqual(curve(true).spec.objects[0].dash, [6, 4]);
    assert.deepEqual(curve([3, 2]).spec.objects[0].dash, [3, 2]);
    for (const off of [false, 0, undefined]) assert.equal(curve(off).spec.objects[0].dash, 0);
    for (const bad of [[Infinity, 2], [3, NaN], [0, 2], [3], 'dashed']) {
        const r = curve(bad);
        assert.equal(r.ok, false, String(bad));
        assert.deepEqual(paths(r), ['objects[0].dash'], String(bad));
    }
});
