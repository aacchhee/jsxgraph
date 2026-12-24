import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { lessonOptions, sceneNames } from '../presets.js';
import { normalizeSpec } from '../scene-spec.js';
import { parse } from '../math.js';
import { resolveOptions, createState, formatter, CONTROL_LABELS, EXAMPLES, NUMBER_ERROR } from '../state.js';
import data from '../scenes.json' with { type: 'json' };

const here = (file) => new URL('../' + file, import.meta.url);
const scenes = data.scenes;
const timeScenes = Object.keys(scenes).filter((name) => scenes[name].module === 'time');
const sample = {
    expression: 'x+y',
    overlays: 'x,y',
    spec: '{"objects":[]}',
    angle: '30'
};
const value = (key) => sample[key] ?? '1';
// The CalcPlot3D windows of FEATURES §8.2 (scene specs) and §8.3 (explorer presets).
const SCENE_WINDOWS = ['mobius', 'intersect', 'vectors', 'wave', 'coordinates', 'planes', 'frenet'];
const EXPLORER_WINDOWS = ['critical', 'lagrange'];
const NEW_SCENES = [...SCENE_WINDOWS, ...EXPLORER_WINDOWS];
const specNames = sceneNames.filter((name) => lessonOptions(name).kind === 'scene');

test('scene keys are the surface presets plus the time scenes', () => {
    assert.deepEqual(Object.keys(scenes).sort(), [...sceneNames, ...timeScenes].sort());
    for (const name of sceneNames) assert.equal(scenes[name].module, 'surface', name);
    assert.deepEqual(timeScenes.sort(), ['circuit', 'clock']);
    for (const name of ['plot3d', 'parametric', ...NEW_SCENES]) assert.ok(sceneNames.includes(name), name);
});

test('A9: Norwegian descriptions and live readouts cover the original explorer lessons', () => {
    const describe = (name, lang, values) => {
        const options = lessonOptions(name, { lang }).options;
        return options.describe({ ...values, fmt: formatter(options).fmt });
    };
    const tangent = { p: [1, 1], z: 2 };
    assert.equal(describe('road', 'nb', tangent),
        'Vei  y = 2 − x    Avstand = 1,414 km    Kvadrert avstand = 2 km²    Sirkelen tangerer veien.');
    assert.doesNotMatch(describe('road', 'nb', { p: [2, 0], z: 4 }), /tangerer/);
    assert.match(describe('road', 'en', tangent), /Distance = 1\.414 km.*The circle touches the road\./);
    assert.equal(describe('plane', 'nb', { gradient: [-2, -2] }),
        'Stigning per parameterenhet ≈ −4    Stigning per lengdeenhet ≈ −2,828');
    assert.equal(describe('level', 'nb', { parameter: 2 }), 'Radius = 1,414');
    for (const name of ['explorer', 'road', 'slope', 'saddle', 'plane', 'level'])
        assert.ok(scenes[name].i18n?.nb?.description, name);
    const translated = scenes.explorer.i18n.nb;
    for (const key of ['expression', 'x', 'y']) assert.ok(translated.descriptionTemplate.includes('{' + key + '}'));
    assert.deepEqual(translated.defaults, { x: '0,5', y: '0,25' });
});

test('every attrs key is accepted by lessonOptions', () => {
    for (const name of sceneNames) {
        const { attrs } = scenes[name];
        assert.ok(Array.isArray(attrs), name);
        const all = Object.fromEntries(attrs.map((key) => [key, value(key)]));
        assert.doesNotThrow(() => lessonOptions(name, all), name);
        for (const key of attrs) {
            // x and y are only valid as a pair
            const one = key === 'x' || key === 'y' ? { x: '1', y: '1' } : { [key]: value(key) };
            const result = lessonOptions(name, one);
            assert.ok(['explorer', 'scene'].includes(result.kind), name + '.' + key);
            assert.equal(typeof result.options, 'object');
        }
    }
});

test('attributes take effect', () => {
    assert.equal(lessonOptions('slope', { angle: '-45' }).options.slider.value, 315);
    assert.equal(lessonOptions('road', { x: '0.83' }).options.slider.value, 0.83);
    assert.equal(lessonOptions('plane', { a: '2' }).options.slider.value, 2);
    assert.equal(lessonOptions('level', { c: '4' }).options.slider.value, 4);
    const e = lessonOptions('explorer', { expression: 'x*y', overlays: 'x, y', angle: '400', x: '1', y: '-1' });
    assert.equal(e.kind, 'explorer');
    assert.equal(e.options.expression, 'x*y');
    assert.deepEqual(e.options.overlays, ['x', 'y']);
    assert.equal(e.options.angle, 40);
    assert.deepEqual(e.options.point, [1, -1]);
});

test('lessonOptions errors', () => {
    assert.throws(() => lessonOptions('road', { x: 'abc' }), /finite number for x/);
    assert.throws(() => lessonOptions('slope', { angle: '' }), /finite number for angle/);
    assert.throws(() => lessonOptions('explorer', { x: '1' }), /both x and y/);
    assert.throws(() => lessonOptions('plot3d', { spec: '{' }), /valid JSON/);
    assert.throws(() => lessonOptions('plot3d', { spec: '[]' }), /JSON object/);
    assert.throws(() => lessonOptions('plot3d', { spec: JSON.stringify({ pad: 'x'.repeat(9000) }) }), /8 KB/);
});

test('unknown names fall back to the default explorer', () => {
    for (const name of ['nonexistent', 'constructor', '__proto__']) {
        const r = lessonOptions(name, { x: '1' });
        assert.equal(r.kind, 'explorer');
        assert.deepEqual(r.options, {});
    }
});

test('lessonOptions is pure', () => {
    const a = lessonOptions('plot3d');
    a.options.objects.length = 0;
    assert.ok(lessonOptions('plot3d').options.objects.length >= 4);
    const types = lessonOptions('plot3d').options.objects.map((o) => o.type).sort();
    assert.deepEqual([...new Set(types)], ['curve', 'graph', 'levels', 'vector']);
    const p = lessonOptions('parametric').options.objects;
    assert.ok(p.some((o) => o.type === 'parametric' && o.opacity < 1));
    assert.ok(p.some((o) => o.type === 'curve') && p.some((o) => o.type === 'vector'));
    const custom = { objects: [{ id: 'P', type: 'point', at: [0, 0, 0] }] };
    assert.deepEqual(lessonOptions('plot3d', { spec: JSON.stringify(custom) }).options, custom);
});

test('every lang has messages, with the English load error', () => {
    for (const [name, scene] of Object.entries(scenes)) {
        assert.ok(data.messages[scene.lang], name + ' lang ' + scene.lang);
        for (const key of ['loadError', 'displayError']) {
            assert.ok(data.messages[scene.lang][key], scene.lang + '.' + key);
            if (scene.messages) assert.equal(typeof (scene.messages[key] ?? ''), 'string');
        }
    }
    assert.match(data.messages.en.loadError, /local files/);
    assert.ok(data.messages.nb.loadError.startsWith('Figuren'));
});

test('descriptions are non-empty and templates use declared placeholders', () => {
    for (const [name, scene] of Object.entries(scenes)) {
        assert.ok(scene.description.trim().length > 0, name);
        if (scene.descriptionTemplate == null) {
            assert.equal(scene.defaults, undefined, name + ' has defaults without a template');
            continue;
        }
        const used = [...scene.descriptionTemplate.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
        assert.ok(used.length > 0, name);
        for (const key of used) {
            assert.ok(scene.attrs.includes(key), name + ' placeholder ' + key + ' is not an attr');
            assert.equal(typeof scene.defaults?.[key], 'string', name + ' default for ' + key);
        }
        for (const key of Object.keys(scene.defaults)) assert.ok(used.includes(key), name + ' unused default ' + key);
    }
});

test('print and screen-reader descriptions use plain language for powers and subscripts', () => {
    const raw = [];
    for (const [name, scene] of Object.entries(scenes)) {
        const entries = { [scene.lang]: scene, ...scene.i18n };
        for (const [lang, entry] of Object.entries(entries)) {
            if (/\w\^|f_[xy]{1,2}|\\(?:frac|sqrt)/.test(entry.description)) raw.push(name + '/' + lang);
        }
    }
    assert.deepEqual(raw, []);
});

test('titles belong to the time scenes', () => {
    for (const name of timeScenes) assert.equal(scenes[name].titles.length, 2, name);
    for (const name of sceneNames) assert.equal(scenes[name].titles, undefined, name);
});

// CRIT-6: lang="nb" also translates the time scenes: their plot titles and the tr( literals of
// time.js through labels.nb, their fallback through i18n.nb.description.
test('labels.nb and i18n.nb cover the time scenes', () => {
    const nb = data.labels.nb;
    const used = literals(['time.js']);
    assert.ok(used.has('Signals'), 'the scan finds Signals');
    for (const key of [...used, ...timeScenes.flatMap((name) => scenes[name].titles)]) {
        assert.ok(Object.hasOwn(nb, key), 'labels.nb lacks: ' + key);
        assert.ok(nb[key].trim(), 'empty nb label: ' + key);
    }
    assert.equal(nb['Shifted signal · t − a'], 'Forskjøvet signal · t − a');
    for (const name of timeScenes) assert.ok(scenes[name].i18n?.nb?.description?.trim(), name + ' needs i18n.nb.description');
    assert.match(scenes.clock.i18n.nb.description, /^For a ≤ t < 4 er signalene t og t − a\./);
});

test('every horizontal label key is a literal of the explorer sources', () => {
    const sources = ['explorer.js', 'state.js', 'panel3d.js', 'surface.js', 'map.js']
        .filter((file) => existsSync(here(file)))
        .map((file) => readFileSync(here(file), 'utf8'))
        .join('\n');
    const labels = scenes.horizontal.labels;
    assert.ok(Object.keys(labels).length >= 15);
    for (const key of Object.keys(labels)) {
        const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const literal = new RegExp('([\'"`])' + escaped + '\\1|data-label="' + escaped + '"|>' + escaped + '<');
        assert.ok(literal.test(sources), 'No literal for label: ' + key);
        assert.ok(labels[key] && labels[key] !== key, 'No translation for: ' + key);
    }
    assert.equal(scenes.horizontal.locale, 'nb');
    assert.equal(scenes.horizontal.lang, 'nb');
    assert.ok(scenes.horizontal.prompt.length > 0);
});

// ------------------------------------------------------------------ CalcPlot3D windows (FEATURES §8)

test('every scene spec preset normalizes with the real parser, also in nb', () => {
    assert.deepEqual(specNames, ['plot3d', 'parametric', ...SCENE_WINDOWS]);
    for (const name of specNames)
        for (const lang of ['en', 'nb']) {
            const r = normalizeSpec(lessonOptions(name, { lang }).options, { parse });
            assert.equal(r.ok, true, name + ' ' + lang + ': ' + JSON.stringify(r.errors));
        }
    const ids = (name) => lessonOptions(name).options.objects.map((o) => o.id);
    assert.deepEqual(ids('mobius'), ['M', 'edge', 'mid', 'P']);
    assert.deepEqual(ids('intersect'), ['A', 'B', 'AB', 'P']);
    assert.deepEqual(ids('vectors'), ['S', 'P', 'g', 'n', 'a', 'b', 'axb']);
    assert.deepEqual(ids('wave'), ['S', 'L']);
    assert.deepEqual(ids('coordinates'), ['ball', 'dish', 'wx', 'wy']);
    assert.deepEqual(ids('planes'), ['S', 'Pi', 'T', 'Q', 'nl']);
    assert.deepEqual(ids('frenet'), ['C', 'F']);
    for (const name of SCENE_WINDOWS) assert.equal(lessonOptions(name).options.resolution, 'auto', name);
});

test('the explorer presets critical and lagrange resolve and start', () => {
    for (const name of EXPLORER_WINDOWS) {
        const { kind, options } = lessonOptions(name);
        assert.equal(kind, 'explorer', name);
        const opts = resolveOptions(options);
        assert.doesNotThrow(() => createState(opts), name);
    }
    const c = lessonOptions('critical').options;
    assert.deepEqual(c.controls, ['critical', 'gradient', 'plane']);
    assert.equal(c.examples['Fold family'], 'x^3-3a*x+y^2');
    const l = lessonOptions('lagrange').options;
    assert.deepEqual(l.constraint, { g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c' });
    assert.deepEqual(l.overlays, ['constraint', 'levelf', 'gradients']);
});

test('every scene has a description; new scenes have nb descriptions in i18n', () => {
    for (const [name, scene] of Object.entries(scenes)) {
        assert.ok(typeof scene.description === 'string' && scene.description.trim(), name);
        for (const [lang, entry] of Object.entries(scene.i18n ?? {})) {
            assert.ok(data.messages[lang], name + ' i18n lang ' + lang);
            assert.ok(entry.description.trim().length > 0, name + ' i18n ' + lang);
            assert.notEqual(entry.description, scene.description, name + ' i18n ' + lang + ' is translated');
        }
    }
    for (const name of NEW_SCENES) {
        assert.equal(scenes[name].module, 'surface', name);
        assert.ok(scenes[name].i18n?.nb?.description?.trim(), name + ' needs i18n.nb.description');
    }
    assert.match(scenes.intersect.description, /√17\/4/);
    assert.match(scenes.frenet.i18n.nb.description, /krumningen κ og torsjonen τ/);
});

// String literals passed to tr( (and to scene.js's labelled( helper) in the given sources.
function literals(files, calls = ['tr']) {
    const out = new Set();
    for (const file of files) {
        const text = readFileSync(here(file), 'utf8');
        for (const call of calls) {
            const re = new RegExp('\\b' + call + '\\(\\s*([\'"`])((?:(?!\\1)[^\\\\])*)\\1', 'g');
            for (const m of text.matchAll(re)) out.add(m[2]);
        }
    }
    return out;
}

test('labels.nb covers every UI string of the scene sources (fix c)', () => {
    const nb = data.labels.nb;
    const objects = readdirSync(here('scene-objects')).filter((f) => f.endsWith('.js')).map((f) => 'scene-objects/' + f);
    const used = literals(['scene.js', 'param-controls.js', 'share.js', ...objects], ['tr', 'labelled']);
    for (const key of ['Resolution', 'Clip above z', 'Opacity', 'Projection', 'Play', 'Copy link', 'Curvature'])
        assert.ok(used.has(key), 'the scan finds ' + key);
    for (const key of used) {
        assert.ok(Object.hasOwn(nb, key), 'labels.nb lacks: ' + key);
        assert.ok(nb[key].trim(), 'empty nb label: ' + key);
    }
    // The explorer's new analysis strings (U4, U5) and control labels.
    for (const key of [
        'Critical points', 'max', 'min', 'saddle', 'inconclusive', 'Not all critical points are shown.',
        'Constrained max', 'Constrained min', '∇f and ∇g are not parallel here (least-squares λ ≈ {λ}).',
        ...['critical', 'levelf', 'constraint', 'gradients', 'extrema'].map((k) => CONTROL_LABELS[k])
    ])
        assert.ok(nb[key], 'labels.nb lacks: ' + key);
    assert.ok(nb['∇f and ∇g are not parallel here (least-squares λ ≈ {λ}).'].includes('{λ}'));
    assert.equal(nb.Play, 'Spill av');
});

// The explorer shell (explorer.js, state.js, map.js) under lang="nb" (A11Y-4): the tr( and label(
// literals, the data-label keys, and the strings a ternary picks before tr.
test('labels.nb covers every UI string of the explorer, map and state sources', () => {
    const nb = data.labels.nb;
    const used = literals(['explorer.js', 'state.js', 'map.js', 'panel3d.js'], ['tr', 'label']);
    const sources = ['explorer.js', 'state.js'].map((f) => readFileSync(here(f), 'utf8')).join('\n');
    for (const m of sources.matchAll(/data-label="([^"'$+]+)"/g)) used.add(m[1]);
    for (const key of ['Plot', 'Reset view', 'Interpreted as', 'Surface', 'Point P', 'Set point', 'Angle in degrees', 'Plane', 'Contour map'])
        assert.ok(used.has(key), 'the scan finds ' + key);
    const ternary = [
        'Drag to rotate',
        'Drag to rotate · Tap to select',
        'P is hidden · Drag to rotate',
        'Shaded surface needs WebGL. Showing a wireframe.',
        'Drag to rotate · Hidden parts fade',
        'Solid curve · Dashed tangent',
        'Drag the direction handle',
        'Drag or tap to select',
        'Level to first order',
        'Uphill · height increases',
        'Downhill · height decreases',
        'Height profile',
        'Choose a point in the domain with a finite height.'
    ];
    for (const key of ternary) assert.ok(sources.includes("'" + key + "'"), 'the sources still use ' + key);
    const keys = [
        ...used,
        ...ternary,
        ...Object.values(CONTROL_LABELS),
        ...Object.keys(EXAMPLES),
        ...Object.keys(lessonOptions('critical').options.examples),
        NUMBER_ERROR
    ];
    for (const key of keys) {
        assert.ok(Object.hasOwn(nb, key), 'labels.nb lacks: ' + key);
        assert.ok(nb[key].trim(), 'empty nb label: ' + key);
    }
});

test("lessonOptions(name, {lang: 'nb'}) translates the UI and keeps the preset's own labels", () => {
    for (const name of specNames) {
        const o = lessonOptions(name, { lang: 'nb' }).options;
        assert.equal(o.locale, 'nb', name);
        assert.equal(o.labels.Play, 'Spill av', name);
        assert.equal(o.labels.Resolution, 'Oppløsning', name);
        const en = lessonOptions(name, { lang: 'en' }).options;
        assert.equal(en.locale, undefined, name);
        assert.equal(en.labels, undefined, name);
    }
    assert.deepEqual(lessonOptions('wave', { lang: 'xx' }).options, lessonOptions('wave').options);
    const own = lessonOptions('plot3d', { lang: 'nb', spec: JSON.stringify({ labels: { Play: 'Kjør' }, objects: [] }) });
    assert.equal(own.options.labels.Play, 'Kjør');
    assert.equal(own.options.labels.Pause, 'Pause');
    const c = lessonOptions('critical', { lang: 'nb' }).options;
    assert.equal(c.locale, 'nb');
    assert.equal(c.labels['Critical points'], 'Kritiske punkter');
    // horizontal keeps its own locale and labels; nb fills in the rest.
    const h = lessonOptions('horizontal', { lang: 'nb' }).options;
    assert.equal(h.labels.Clear, 'Fjern valg');
    assert.equal(h.labels.Play, 'Spill av');
    assert.equal(h.locale, 'nb');
    // The presets themselves are not changed.
    assert.equal(lessonOptions('wave').options.labels, undefined);
});

test('parameter attributes set the initial value', () => {
    assert.deepEqual(scenes.wave.attrs, ['a']);
    assert.deepEqual(scenes.frenet.attrs, ['s']);
    const wave = lessonOptions('wave', { a: '1.5' }).options;
    assert.equal(wave.params[0].value, 1.5);
    assert.equal(lessonOptions('wave').options.params[0].value, 1, 'pure');
    assert.equal(lessonOptions('frenet', { s: '2' }).options.params[0].value, 2);
    assert.throws(() => lessonOptions('wave', { a: 'x' }), /finite number for a/);
    // Out of range: the scene clamps (normalizeParams).
    const r = normalizeSpec(lessonOptions('wave', { a: '7' }).options, { parse });
    assert.equal(r.ok, true);
    assert.equal(r.spec.params[0].value, 2);
    // A custom plot3d spec with params takes the same attribute.
    const spec = JSON.stringify({ params: [{ name: 'a', min: 0, max: 1 }], objects: [] });
    assert.equal(lessonOptions('plot3d', { spec, a: '0.25' }).options.params[0].value, 0.25);
});

// SITE-2: the wave floor curves are at fixed heights; the text says they move, not that they stay.
test('wave: fixed level heights, and the description says the floor curves move', () => {
    const L = lessonOptions('wave').options.objects.find((o) => o.id === 'L');
    assert.deepEqual(L.levels, [-1.5, -1, -0.5, 0, 0.5, 1, 1.5]);
    const en = data.scenes.wave.description,
        nb = data.scenes.wave.i18n.nb.description;
    assert.doesNotMatch(en, /keep their positions/);
    assert.match(en, /they move as a changes/);
    assert.doesNotMatch(nb, /ligger fast/);
    assert.match(nb, /flytter seg/);
});

test('gallery scenes illustrating perpendicular vectors use the same scale on all axes', () => {
    const normalScenes = specNames.filter((name) => {
        const { objects } = lessonOptions(name).options;
        const planes = objects.filter((o) => o.type === 'plane' && o.normal);
        return objects.some((o) => o.type === 'normal' || (o.type === 'line' &&
            planes.some((plane) => plane.normal.every((v, i) => v === o.direction?.[i]))));
    });
    assert.ok(normalScenes.includes('vectors') && normalScenes.includes('planes'));
    for (const name of normalScenes) assert.equal(lessonOptions(name).options.boxAspect, 'equal', name);
    const corner = lessonOptions('vectors').options.objects.filter((o) => o.type === 'vector');
    assert.equal(corner.length, 3);
    for (const arrow of corner) assert.deepEqual(arrow.at, [-1.5, -1.5, 1]);
});
