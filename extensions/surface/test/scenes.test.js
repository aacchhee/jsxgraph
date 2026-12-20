import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { lessonOptions, sceneNames } from '../presets.js';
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

test('scene keys are the surface presets plus the time scenes', () => {
    assert.deepEqual(Object.keys(scenes).sort(), [...sceneNames, ...timeScenes].sort());
    for (const name of sceneNames) assert.equal(scenes[name].module, 'surface', name);
    assert.deepEqual(timeScenes.sort(), ['circuit', 'clock']);
    for (const name of ['plot3d', 'parametric']) assert.ok(sceneNames.includes(name));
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

test('titles belong to the time scenes', () => {
    for (const name of timeScenes) assert.equal(scenes[name].titles.length, 2, name);
    for (const name of sceneNames) assert.equal(scenes[name].titles, undefined, name);
});

test('every horizontal label key is a literal of the explorer sources', () => {
    const sources = ['explorer.js', 'state.js', 'panel3d.js', 'surface.js']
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
