// Pure explorer state (C9). Ports every behavioural assertion of linked.py
// exercise() and authoring() that does not need a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveOptions,
    formatter,
    translator,
    createState,
    applyFormula,
    validPoint,
    selectPoint,
    beginDraft,
    setAngle,
    setParameter,
    toggleOverlay,
    restoreAnswer,
    answer,
    derive
} from '../state.js';

const ALL = ['x', 'y', 'plane', 'gradient', 'direction'];
const fixed = { editable: false, movable: false, controls: [] };
const angleSlider = { label: 'θ', min: 0, max: 360, step: 1, unit: '°', angle: true };
const xSlider = { label: 'x', min: 0, max: 2, step: 0.05 };
// Copies of the preset scenes the tests need (presets.js belongs to WP7).
const scenes = {
    road: {
        ...fixed,
        expression: 'x^2+y^2',
        domain: [
            [-2.2, 2.2],
            [-2.2, 2.2]
        ],
        slider: { ...xSlider, value: 0.8, unit: ' km' },
        path: (x) => [x, 2 - x],
        level: ({ z }) => z,
        units: 'km²',
        describe: ({ p, z, fmt }) =>
            'Road  y = 2 − x    Distance = ' +
            fmt(Math.sqrt(z)) +
            ' km    Squared distance = ' +
            fmt(z) +
            ' km²' +
            (p[0] === 1 ? '    The circle touches the road.' : '')
    },
    slope: {
        ...fixed,
        expression: 'sin(x*y)',
        domain: [
            [-3, 3],
            [-3, 3]
        ],
        point: [2, -1],
        camera: { azimuth: 1.2, elevation: 0.8 },
        slider: { ...angleSlider, value: 45 },
        overlays: ['direction'],
        linked: 'profile',
        profileRange: [-1, 1]
    },
    plane: {
        ...fixed,
        expression: 'sqrt(9-x^2-y^2)',
        domain: [
            [-3, 3],
            [-3, 3]
        ],
        slider: { ...xSlider, label: 'a', value: 1 },
        path: (a) => [a, a],
        angle: 45,
        linked: 'profile',
        profileRange: [-4, 3],
        overlays: ['plane', 'direction'],
        describe: ({ gradient, fmt }) =>
            'Diagonal parameter slope ≈ ' +
            fmt(gradient[0] + gradient[1]) +
            '    Unit slope ≈ ' +
            fmt((gradient[0] + gradient[1]) / Math.SQRT2)
    },
    level: {
        ...fixed,
        expression: 'x^2+y^2',
        point: null,
        slider: { ...xSlider, label: 'c', value: 1 },
        level: ({ parameter }) => parameter,
        levelPoint: (h) => (h === 0 ? [0, 0] : null),
        describe: ({ parameter, fmt }) => 'Radius = ' + fmt(Math.sqrt(parameter))
    }
};

// A DOM-free driver that calls the reducers the way explorer.js does.
function explorer(options = {}) {
    const opts = resolveOptions(options);
    const { fmt, pair } = formatter(opts);
    const tr = translator(opts.labels);
    let state = createState(opts);
    let notifications = 0;
    const apply = (result) => {
        state = result.state;
        if (result.notify) notifications++;
        return result;
    };
    const d = {
        opts,
        fmt,
        get state() {
            return state;
        },
        get notifications() {
            return notifications;
        },
        plot: (source) => apply(applyFormula(state, opts, source)),
        select: (p, draft = false) => apply(selectPoint(state, opts, p, { draft })),
        draft: () => apply(beginDraft(state, opts)),
        restore: (data) => apply(restoreAnswer(state, opts, data)),
        slide(v) {
            const result = setParameter(state, opts, v);
            state = result.state;
            return result.select ? d.select(result.select) : result;
        },
        angle(deg) {
            state = setAngle(state, deg);
        },
        toggle(key, on = true) {
            state = toggleOverlay(state, key, on);
        },
        check(keys = ALL) {
            for (const key of keys) d.toggle(key, true);
        },
        answer: () => answer(state),
        scene: () => derive(state, opts, { fmt, pair, tr }),
        get live() {
            return d.scene().live;
        }
    };
    if (opts.slider) d.slide(opts.slider.value);
    d.plot(opts.expression);
    notifications = 0;
    return d;
}

test('resolveOptions fills the EM §1.1 defaults without touching the input', () => {
    const input = { overlays: ['x'], camera: { azimuth: 1 } };
    const opts = resolveOptions(input);
    assert.deepEqual(opts.domain, [
        [-2, 2],
        [-2, 2]
    ]);
    assert.equal(opts.editable, true);
    assert.equal(opts.movable, true);
    assert.equal(opts.linked, 'contour');
    assert.deepEqual(opts.controls, ALL);
    assert.deepEqual(opts.point, [0.5, 0.25]);
    assert.equal(opts.angle, 45);
    assert.equal(opts.precision, 3);
    assert.equal(opts.locale, 'en');
    assert.deepEqual(opts.profileRange, [-2, 2]);
    assert.equal(opts.expression, '7xy/e^(x^2+y^2)');
    assert.equal(opts.resolution, 96);
    assert.equal(opts.snap, false);
    assert.deepEqual(opts.camera, {
        azimuth: 1,
        elevation: 0.52,
        zoom: 1,
        projection: 'parallel',
        trackball: false
    });
    assert.deepEqual(resolveOptions({}).camera.azimuth, -0.55);
    assert.deepEqual(input, { overlays: ['x'], camera: { azimuth: 1 } });
    assert.equal(resolveOptions({ point: null }).point, null);
    const point = [1, 2];
    assert.notEqual(resolveOptions({ point }).point, point);
    assert.equal(resolveOptions({ linked: 'profile' }).profile, true);
    assert.deepEqual(resolveOptions({ controls: [] }).controls, []);
});

test('fmt: −0, no grouping, scientific tiny values, nb decimal comma', () => {
    const { fmt, pair } = formatter({ locale: 'en', precision: 3 });
    assert.equal(fmt(-0), '0');
    assert.equal(fmt(-1e-13), '0');
    assert.equal(fmt(-0.0001), '-1E-4');
    assert.equal(fmt(2.83e-4), '2.83E-4');
    assert.match(fmt(-3e-9), /E-9$/);
    assert.equal(fmt(1234.56789), '1234.568');
    assert.equal(fmt(2), '2');
    assert.equal(fmt(NaN), '—');
    assert.equal(fmt(Infinity), '—');
    assert.equal(fmt(1 / 3, 20), '0.333333333333');
    assert.equal(pair([-0.9659258, 0.2588190]), '(-0.966, 0.259)');
    const nb = formatter({ locale: 'nb', precision: 3 });
    assert.equal(nb.fmt(0.5), '0,5');
    assert.equal(nb.fmt(-1.25), '−1,25');
    assert.equal(nb.fmt(12345), '12345');
    assert.equal(formatter({ precision: 1 }).fmt(0.25), '0.3');
    const tr = translator({ Height: 'Høyde' });
    assert.equal(tr('Height'), 'Høyde');
    assert.equal(tr('Surface'), 'Surface');
    assert.equal(translator()('x'), 'x');
});

test('initial state and the default explorer', () => {
    const e = explorer();
    assert.deepEqual(e.answer(), { point: [0.5, 0.25] });
    assert.equal(JSON.stringify(e.answer()), '{"point":[0.5,0.25]}');
    assert.equal(e.state.editing, false);
    assert.equal(e.state.angle, 45);
    assert.ok(e.state.overlays instanceof Set);
    const scene = e.scene();
    assert.deepEqual(scene.fieldValues, ['0.5', '0.25']);
    assert.equal(scene.tipKey, 'Drag or tap to select');
    assert.equal(scene.zText, 'f(P) = 0.64');
    assert.equal(scene.zAria, 'P = (0.5, 0.25)  f(P) = 0.64');
    assert.deepEqual(scene.view.point.slice(0, 2), [0.5, 0.25]);
    assert.equal(scene.live, '');
    assert.equal(scene.profile, null);
    assert.equal(scene.angleFieldVisible, false);
    // The answer is a fresh copy.
    e.answer().point[0] = 9;
    assert.deepEqual(e.answer().point, [0.5, 0.25]);
});

test('a formula error at mount leaves no answer and rejects selection', () => {
    const e = explorer({ expression: 'sin(' });
    assert.equal(e.answer().point, null);
    assert.equal(e.state.error.kind, 'formula');
    assert.ok(e.state.error.text);
    assert.equal(e.scene(), null);
    e.toggle('direction');
    const r = e.select([0, 0]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-grid');
    assert.equal(e.answer().point, null);
    assert.equal(restoreAnswer(e.state, e.opts, { point: [0, 0] }).ok, false);
    assert.equal(e.notifications, 0);
});

test('draft: the first keystroke clears and notifies once; a failed apply keeps editing', () => {
    const e = explorer();
    let r = e.draft();
    assert.ok(r.ok && r.notify);
    assert.equal(e.answer().point, null);
    assert.equal(e.state.editing, true);
    assert.equal(e.scene().fieldValues, null, 'fields keep the draft');
    assert.equal(e.scene().notes[0], 'Press Enter or Set point to apply these coordinates.');
    r = e.draft();
    assert.ok(r.ok && !r.notify);
    assert.equal(e.notifications, 1);
    r = e.select([NaN, 1]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'invalid');
    assert.equal(e.state.editing, true);
    assert.equal(e.state.error.text, 'Choose a point in the domain with a finite height.');
    assert.equal(e.notifications, 1);
    r = e.select([1, 1]);
    assert.ok(r.ok && r.changed && r.notify);
    assert.equal(e.state.editing, false);
    assert.equal(e.state.error.text, '');
    assert.deepEqual(e.answer(), { point: [1, 1] });
    assert.deepEqual(e.scene().fieldValues, ['1', '1']);
    // Re-selecting the same point does not notify.
    assert.equal(e.select([1, 1]).notify, false);
    assert.equal(e.notifications, 2);
    // Clearing notifies; a draft without a grid does nothing.
    assert.ok(e.select(null).notify);
    assert.equal(e.scene().notes[0], 'Choose a point in either plot or enter coordinates.');
    assert.equal(e.scene().zText, '');
    assert.deepEqual(e.scene().fieldValues, ['', '']);
});

test('restore is strict and never coerces', () => {
    const e = explorer();
    for (const data of [
        { point: ['1', '1'] },
        { point: [9, 0] },
        { point: [1] },
        { point: [1, 1, 1] },
        { point: [1, Infinity] },
        { point: '1,1' },
        {}
    ]) {
        const r = e.restore(data);
        assert.equal(r.ok, false, JSON.stringify(data));
        assert.deepEqual(e.answer(), { point: [0.5, 0.25] });
    }
    assert.equal(e.restore(null).ok, false);
    assert.equal(e.restore(undefined).ok, false);
    assert.ok(e.restore({ point: [-2, 2] }).ok);
    assert.deepEqual(e.answer(), { point: [-2, 2] });
    assert.ok(e.restore({ point: null }).ok);
    assert.equal(e.answer().point, null);
    // A point with a finite height outside the drawn range is still valid.
    const h = explorer({ expression: '1/(x-y)' });
    assert.ok(validPoint(h.state, h.opts, [0.5, 0.49]));
    assert.equal(validPoint(h.state, h.opts, [0.5, 0.5]), false);
    h.select([0.5, 0.49]);
    const scene = h.scene();
    assert.equal(scene.validPoint, false);
    assert.equal(scene.notes[0], 'P is outside the displayed height range.');
    assert.equal(scene.view.point, undefined);
    assert.ok(scene.notes.includes('Extreme heights are clipped. Gaps are left at detected breaks.'));
});

test('path scenes accept only the current path point (road)', () => {
    const e = explorer(scenes.road);
    assert.deepEqual(e.answer().point, [0.8, 2 - 0.8]);
    let r = e.select([1, 1]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'off-path');
    assert.equal(e.state.error.text, '', 'off-path is silent');
    assert.equal(e.restore({ point: [0.5, 1.5] }).ok, false);
    r = e.slide(0.85);
    assert.ok(r.ok && r.notify);
    assert.equal(e.answer().point[0], 0.85);
    assert.ok(e.restore({ point: [0.85, 2 - 0.85] }).ok);
    e.slide(1);
    const scene = e.scene();
    assert.ok(scene.live.endsWith('    The circle touches the road.'), scene.live);
    assert.ok(scene.live.includes('Distance = 1.414 km    Squared distance = 2 km²'));
    assert.equal(scene.zText, 'P = (1, 1)   f(P) = 2 km²');
    assert.deepEqual(
        scene.view.lines.map((l) => l.key),
        ['road', 'rim']
    );
    assert.equal(scene.map.road.length, 101);
    assert.deepEqual(scene.map.road[0], [0, 2]);
    assert.equal(scene.view.lines[0].color, '#16304f');
    assert.equal(scene.view.lines[1].color, '#a60f51');
    assert.ok(scene.map.rim.includes(null));
    assert.ok(e.select(null).ok);
    assert.equal(e.answer().point, null);
});

test('a formula change that loses P clears the answer and notifies', () => {
    const e = explorer();
    e.select([2, 2]);
    e.check(['direction']);
    const r = e.plot('sqrt(1-x^2-y^2)');
    assert.ok(r.ok && r.lostPoint && r.notify);
    assert.equal(e.answer().point, null);
    assert.equal(e.state.error.kind, '');
    assert.equal(e.state.error.text, 'Choose a point in the domain with a finite height.');
    assert.ok(!e.scene().tipKey.includes('handle'));
    assert.equal(e.notifications, 2);
    // A formula that keeps P does not notify; parsedText is the printed form.
    const keep = explorer();
    const ok = keep.plot('7xy/exp(x^2+y^2)');
    assert.equal(ok.parsedText, '7·x·y/exp(x^2+y^2)');
    assert.equal(ok.notify, false);
    // Drafts survive a plot.
    keep.draft();
    keep.plot('x^2+y^2');
    assert.equal(keep.state.editing, true);
});

test('formula errors are sticky until a successful plot', () => {
    const e = explorer();
    const r = e.plot('sin(');
    assert.equal(r.ok, false);
    assert.equal(r.error, 'Expected a number, variable or function.');
    assert.deepEqual(e.state.error, { kind: 'formula', text: r.error });
    // The old surface stays.
    assert.ok(e.state.grid);
    assert.deepEqual(e.answer(), { point: [0.5, 0.25] });
    e.select([1, 1]);
    assert.equal(e.state.error.text, r.error, 'a point does not clear a formula error');
    e.select([5, 5]);
    assert.deepEqual(e.state.error, {
        kind: 'formula',
        text: 'Choose a point in the domain with a finite height.'
    });
    e.select([1, 0]);
    assert.equal(e.state.error.kind, 'formula');
    assert.ok(e.state.error.text);
    e.plot('x^2+y^2');
    assert.deepEqual(e.state.error, { kind: '', text: '' });
    // A point error without a formula error is cleared by the next point.
    e.select([5, 5]);
    assert.equal(e.state.error.kind, '');
    e.select([1, 1]);
    assert.equal(e.state.error.text, '');
});

test('bowl at (1,1): notes, slope snapping and note order (exercise)', () => {
    const e = explorer();
    e.plot('x^2+y^2');
    e.select([1, 1]);
    assert.deepEqual(e.answer(), { point: [1, 1] });
    assert.equal(e.scene().zText, 'f(P) = 2');
    e.check();
    let scene = e.scene();
    assert.ok(scene.live.includes('2.828') && scene.live.includes('Uphill'), scene.live);
    assert.ok(scene.live.includes('(2, 2)'));
    assert.deepEqual(scene.notes, [
        '∇f ≈ (2, 2)',
        'Plane  z ≈ 2x + 2y − 2',
        'fₓ ≈ 2',
        'fᵧ ≈ 2',
        'u = (0.707, 0.707)',
        'Dᵤf ≈ +2.828 · Uphill · height increases',
        'Solid section · Dashed tangent'
    ]);
    assert.equal(scene.live, scene.notes.join('    '));
    assert.equal(scene.tipKey, 'Drag the direction handle');
    assert.equal(scene.angleFieldVisible, true);
    assert.deepEqual(
        scene.view.lines.map((l) => l.key),
        ['x', 'tangent-x', 'y', 'tangent-y', 'direction', 'tangent-direction']
    );
    assert.deepEqual(
        scene.view.lines.map((l) => l.color),
        ['#ad3913', '#ad3913', '#56209b', '#56209b', '#a10e48', '#a10e48']
    );
    assert.ok(scene.view.lines.filter((l) => l.key.startsWith('tangent')).every((l) => l.dash.join() === '6,4'));
    assert.equal(scene.view.lines.find((l) => l.key === 'direction').directed, true);
    assert.deepEqual(scene.map.g, scene.gradient);
    assert.deepEqual(scene.map.u, scene.u);
    assert.ok(scene.map.rim.length > 0, 'gradient draws the level curve through P on the map');
    // The angle is a camera-like change: no notification.
    e.angle(225);
    assert.ok(e.live.includes('Downhill'));
    e.angle(135);
    scene = e.scene();
    const note = scene.notes.find((n) => n.startsWith('Dᵤf'));
    assert.equal(note, 'Dᵤf ≈ 0 · Level to first order');
    assert.ok(scene.live.includes('Level'));
    // A level direction has no finite tangent reach limit from the height.
    const tangent = scene.view.lines.find((l) => l.key === 'tangent-direction');
    assert.ok(tangent.path.every((q) => q[2] === 2));
    e.toggle('plane', false);
    assert.equal(e.scene().view.plane, undefined);
    assert.deepEqual(e.answer(), { point: [1, 1] });
    assert.equal(e.notifications, 1);
});

test('tangent plane radius and tangent reach stay inside the box', () => {
    const e = explorer({ expression: 'x^2+y^2', point: [1, 1], overlays: ALL });
    const { grid } = e.state;
    const scene = e.scene();
    const step = 4;
    const r = Math.min(step * 0.16, ((grid.hi - grid.lo) * 0.35) / 4);
    const plane = scene.view.plane;
    assert.equal(plane.length, 5);
    assert.deepEqual(plane[0], plane[4]);
    for (const [i, [dx, dy]] of [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r]
    ].entries()) {
        assert.ok(Math.abs(plane[i][0] - (1 + dx)) < 1e-12);
        assert.ok(Math.abs(plane[i][1] - (1 + dy)) < 1e-12);
        assert.ok(Math.abs(plane[i][2] - (2 + 2 * dx + 2 * dy)) < 1e-6);
    }
    assert.ok(r <= step * 0.16);
    for (const line of scene.view.lines.filter((l) => l.key.startsWith('tangent'))) {
        const [a, b] = line.path;
        const reach = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
        assert.ok(reach <= step * 0.19 + 1e-12);
        assert.ok(Math.abs(b[2] - a[2]) / 2 <= (grid.hi - grid.lo) * 0.37 + 1e-9);
    }
    // A flat gradient: the plane radius is bounded by the domain only.
    const flat = explorer({ expression: 'x^2+y^2', point: [0, 0], overlays: ['plane'] });
    const quad = flat.scene().view.plane;
    assert.ok(Math.abs(quad[2][0] - 0.64) < 1e-12);
    assert.ok(flat.scene().notes.includes('Plane  z ≈ 0x + 0y + 0'));
});

test('signed angles, E-4 slopes and the 525° direction (authoring)', () => {
    const e = explorer({ angle: -45, overlays: ['direction', 'gradient'] });
    assert.equal(e.state.angle, -45);
    assert.equal(e.scene().angleValue, -45);
    e.angle(164.06);
    let live = e.live;
    assert.ok(live.includes('E-4') && live.includes('Downhill'), live);
    e.angle(525);
    assert.equal(e.state.angle, 525, 'raw angle kept');
    assert.ok(e.live.includes('(-0.966, 0.259)'));
    // Switching to a tiny scale keeps P and the downhill direction.
    e.plot('x/1000000000');
    assert.match(e.fmt(e.state.grid.lo), /E-9/);
    assert.match(e.fmt(e.state.grid.hi), /E-9/);
    assert.ok(e.live.includes('Downhill'));
    assert.equal(e.notifications, 0);
});

test('a cusp has no derivative: Cone at (0,0)', () => {
    const e = explorer();
    e.check();
    e.plot('sqrt(x^2+y^2)');
    e.select([0, 0]);
    const scene = e.scene();
    assert.ok(scene.live.includes('unavailable'));
    assert.equal(scene.gradient, null);
    assert.equal(scene.view.plane, undefined);
    assert.ok(!scene.view.lines.some((l) => l.key.startsWith('tangent')));
    assert.ok(scene.view.lines.some((l) => l.key === 'direction'), 'sections are still drawn');
    assert.equal(scene.notes.filter((n) => n.startsWith('Dᵤf')).length, 0);
});

test('slope profile at θ = −45 (slider 315) and clear', () => {
    const e = explorer({ ...scenes.slope, slider: { ...scenes.slope.slider, value: 315 } });
    assert.equal(e.state.angle, 315);
    const scene = e.scene();
    assert.ok(scene.live.includes('+0.883'), scene.live);
    assert.equal(scene.tipKey, 'Solid curve · Dashed tangent');
    assert.deepEqual(scene.profile.range, [-1, 1]);
    assert.equal(scene.profile.lo, e.state.grid.lo);
    assert.equal(scene.profile.hi, e.state.grid.hi);
    assert.ok(Math.abs(scene.profile.z - Math.sin(-2)) < 1e-12);
    assert.ok(Math.abs(scene.profile.slope - 0.883) < 1e-3);
    assert.ok(scene.profile.path.every((q) => q === null || (q[3] >= -1 && q[3] <= 1)));
    assert.equal(scene.zText, 'P = (2, -1)   f(P) = -0.909');
    assert.ok(e.select(null).ok);
    assert.equal(e.answer().point, null);
    assert.equal(e.scene().profile, null, 'null → clear');
    // The angle slider drives the direction; no path, no selection.
    const r = e.slide(45);
    assert.equal(r.select, undefined);
    assert.equal(e.state.angle, 45);
});

test('level scene: singleton point, rim and describe without P', () => {
    const e = explorer(scenes.level);
    assert.equal(e.answer().point, null);
    let scene = e.scene();
    assert.ok(!scene.notes.includes('Choose a point in either plot or enter coordinates.'));
    assert.equal(scene.view.point, undefined);
    assert.deepEqual(
        scene.view.lines.map((l) => l.key),
        ['rim']
    );
    assert.equal(scene.live, 'Radius = 1');
    e.slide(0);
    scene = e.scene();
    assert.deepEqual(scene.view.point, [0, 0, 0]);
    assert.equal(scene.view.singleton, true);
    assert.deepEqual(scene.map.p, [0, 0]);
    assert.equal(e.answer().point, null, 'a singleton is not an answer');
    assert.equal(scene.live, 'Radius = 0');
    assert.equal(e.notifications, 0);
});

test('plane scene: path point, tangent plane and the describe text', () => {
    const e = explorer(scenes.plane);
    assert.deepEqual(e.answer().point, [1, 1]);
    let scene = e.scene();
    assert.ok(scene.view.plane);
    assert.ok(scene.profile);
    assert.deepEqual(scene.profile.range, [-4, 3]);
    e.slide(2);
    scene = e.scene();
    assert.deepEqual(e.answer().point, [2, 2]);
    assert.ok(scene.live.replaceAll('-', '−').includes('−4'), scene.live);
    assert.ok(scene.live.includes('Diagonal parameter slope ≈ -4    Unit slope ≈ -2.828'));
});

test('setParameter, toggleOverlay and setAngle are pure', () => {
    const opts = resolveOptions(scenes.road);
    const s0 = createState(opts);
    const r = setParameter(s0, opts, 1.2);
    assert.deepEqual(r.state.point, [1.2, 0.8], 'before the first plot the path point is taken directly');
    assert.equal(r.select, undefined);
    assert.equal(s0.parameter, 0.8);
    const angle = resolveOptions({ slider: { ...angleSlider, value: 10 } });
    assert.equal(setParameter(createState(angle), angle, 30).state.angle, 30);
    const t0 = createState(resolveOptions({ overlays: ['x'] }));
    const t1 = toggleOverlay(t0, 'y', true);
    assert.notEqual(t1.overlays, t0.overlays);
    assert.deepEqual([...t0.overlays], ['x']);
    assert.deepEqual([...t1.overlays], ['x', 'y']);
    assert.deepEqual([...toggleOverlay(t1, 'x', false).overlays], ['y']);
    const a = setAngle(t0, -45);
    assert.equal(a.angle, -45);
    assert.equal(t0.angle, 45);
    // applyFormula and selectPoint return new objects.
    const opts2 = resolveOptions({});
    const s1 = createState(opts2);
    const p = applyFormula(s1, opts2, 'x+y');
    assert.equal(s1.grid, null);
    assert.ok(p.state.grid);
    const q = selectPoint(p.state, opts2, [1, 1]);
    assert.deepEqual(p.state.point, [0.5, 0.25]);
    assert.deepEqual(q.state.point, [1, 1]);
});

test('resolution reaches the grid', () => {
    const e = explorer({ resolution: 40 });
    assert.equal(e.state.grid.n, 40);
});

test('translated notes use the labels', () => {
    const e = explorer({
        point: null,
        labels: { 'Choose a point in either plot or enter coordinates.': 'Velg et punkt for å svare.' },
        locale: 'nb'
    });
    assert.equal(e.live, 'Velg et punkt for å svare.');
    e.select([0.5, 0.25]);
    assert.equal(e.scene().zText, 'f(P) = 0,64');
});
