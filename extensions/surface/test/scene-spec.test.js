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
    assert.deepEqual(OBJECT_TYPES, ['graph', 'parametric', 'curve', 'vector', 'point', 'levels']);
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
    assert.match(byPath['objects[1].type'], /Unknown object type “cone”\. Use graph, parametric, curve, vector, point or levels\./);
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
