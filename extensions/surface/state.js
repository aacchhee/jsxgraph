// Pure explorer state (C9). No DOM, no JXG, no WebGL: every function takes
// plain data and returns new objects, so the whole answer and note logic of the
// explorer is testable in Node (test/state.test.js). explorer.js is the DOM
// shell that writes a derived Scene into the page.
import * as M from './math.js';

export const EXAMPLES = Object.freeze({
    Hills: '7xy/e^(x^2+y^2)',
    Bowl: 'x^2+y^2',
    Saddle: 'x^2-y^2',
    Hemisphere: 'sqrt(1-x^2-y^2)',
    Cone: 'sqrt(x^2+y^2)'
});
export const OVERLAY_KEYS = Object.freeze(['x', 'y', 'plane', 'gradient', 'direction']);

const POINT_ERROR = 'Choose a point in the domain with a finite height.';
const CAMERA = { azimuth: -0.55, elevation: 0.52, zoom: 1, projection: 'parallel', trackball: false };

// EM §1.1 defaults. Function-valued options (path, level, levelPoint,
// describe, formulaLabel) are kept as given.
export function resolveOptions(options = {}) {
    return {
        ...options,
        domain: options.domain ?? [
            [-2, 2],
            [-2, 2]
        ],
        editable: options.editable ?? true,
        movable: options.movable ?? true,
        linked: options.linked ?? 'contour',
        profile: (options.linked ?? 'contour') === 'profile',
        controls: options.controls ?? [...OVERLAY_KEYS],
        overlays: [...(options.overlays || [])],
        labels: options.labels ?? {},
        locale: options.locale ?? 'en',
        units: options.units ?? '',
        profileRange: options.profileRange ?? [-2, 2],
        angle: options.angle ?? 45,
        precision: options.precision ?? 3,
        point: options.point === undefined ? [0.5, 0.25] : (options.point?.slice() ?? null),
        expression: options.expression ?? EXAMPLES.Hills,
        examples: options.examples || EXAMPLES,
        camera: { ...CAMERA, ...(options.camera || {}) },
        resolution: options.resolution ?? 96,
        snap: options.snap ?? false
    };
}

// EM §2.2: tiny non-zero values print in scientific notation, −0 prints as 0,
// no digit grouping, the locale decides the decimal separator.
export function formatter({ locale = 'en', precision = 3 } = {}) {
    const fmt = (n, k = precision) => {
        if (!Number.isFinite(n)) return '—';
        const digits = Math.min(k, 12);
        const rounded = +n.toFixed(digits);
        // A small signed slope must not read “0 · Downhill”.
        if (rounded === 0 && Math.abs(n) > 1e-12)
            return n.toLocaleString(locale, { notation: 'scientific', maximumFractionDigits: 2 });
        return (rounded || 0).toLocaleString(locale, {
            maximumFractionDigits: digits,
            useGrouping: false
        });
    };
    const pair = (v) => '(' + v.map((n) => fmt(n)).join(', ') + ')';
    return { fmt, pair };
}

export function translator(labels = {}) {
    return (s) => (labels && labels[s]) || s;
}

export function createState(opts) {
    return {
        point: opts.point?.slice() ?? null,
        angle: opts.angle,
        parameter: opts.slider?.value,
        overlays: new Set(opts.overlays || []),
        editing: false,
        f: null,
        grid: null,
        // text is an untranslated message key; kind 'formula' makes it sticky.
        error: { kind: '', text: '' }
    };
}

// Parse and sample a formula. On failure the old surface stays and the error
// becomes sticky. A point that is no longer valid is dropped and notifies.
export function applyFormula(state, opts, source) {
    let parsed, grid;
    try {
        parsed = M.parse(source);
        grid = M.sample(parsed.f, opts.domain, opts.resolution ?? 96);
    } catch (e) {
        return {
            state: { ...state, error: { kind: 'formula', text: e.message } },
            ok: false,
            error: e.message,
            lostPoint: false,
            notify: false
        };
    }
    let next = { ...state, f: parsed.f, grid };
    const lostPoint = next.point !== null && !validPoint(next, opts, next.point);
    if (lostPoint) next.point = null;
    next.error = { kind: '', text: lostPoint ? POINT_ERROR : '' };
    return { state: next, ok: true, parsedText: parsed.text, lostPoint, notify: lostPoint };
}

// A point is valid inside the closed domain box with a finite height. It does
// not need to lie inside the displayed height range.
export function validPoint(state, opts, p) {
    const { domain } = opts;
    return (
        Array.isArray(p) &&
        p.length === 2 &&
        [0, 1].every(
            (i) => Number.isFinite(p[i]) && p[i] >= domain[i][0] && p[i] <= domain[i][1]
        ) &&
        typeof state.f === 'function' &&
        Number.isFinite(state.f(...p))
    );
}

export function selectPoint(state, opts, p, { draft = false } = {}) {
    const fail = (reason, next = state) => ({
        state: next,
        ok: false,
        reason,
        changed: false,
        notify: false
    });
    if (!state.grid) return fail('no-grid');
    if (p !== null && opts.path && opts.path(state.parameter).some((v, i) => v !== p?.[i]))
        return fail('off-path');
    // The error kind is kept: a formula error stays sticky under a point error.
    if (p !== null && !validPoint(state, opts, p))
        return fail('invalid', { ...state, error: { kind: state.error.kind, text: POINT_ERROR } });
    const error = state.error.kind === 'formula' ? state.error : { kind: state.error.kind, text: '' };
    const changed = JSON.stringify(state.point) !== JSON.stringify(p);
    const next = { ...state, point: p?.slice() ?? null, editing: draft, error };
    return { state: next, ok: true, changed, notify: changed || draft };
}

// The first keystroke in the coordinate fields clears the answer once.
export function beginDraft(state, opts) {
    if (state.editing) return { state, ok: true, changed: false, notify: false };
    return selectPoint(state, opts, null, { draft: true });
}

// Raw degrees: −45 and 525 stay as typed; math.unit reduces them.
export function setAngle(state, deg) {
    return { ...state, angle: deg };
}

// Slider input. Path scenes return the candidate point to select; before the
// first plot the path point is taken directly.
export function setParameter(state, opts, v) {
    const { slider, path } = opts;
    const next = { ...state, parameter: v };
    if (slider?.angle) next.angle = v;
    if (path && !state.grid) {
        next.point = path(v);
        return { state: next };
    }
    if (path) return { state: next, select: path(v) };
    return { state: next };
}

export function toggleOverlay(state, key, on) {
    const overlays = new Set(state.overlays);
    overlays[on ? 'add' : 'delete'](key);
    return { ...state, overlays };
}

// Strict: no coercion. {point:null} clears, anything invalid is refused.
export function restoreAnswer(state, opts, data) {
    if (!data) return { state, ok: false, changed: false, notify: false };
    return selectPoint(state, opts, data.point);
}

export function answer(state) {
    return { point: state.grid ? (state.point?.slice() ?? null) : null };
}

const SECTIONS = [
    ['x', [1, 0], '#ad3913'],
    ['y', [0, 1], '#56209b'],
    ['direction', null, '#a10e48']
];

// Everything render() computed, without the DOM (EM §2.5 order). Returns null
// before the first successful plot.
export function derive(state, opts, { fmt, pair, tr }) {
    if (!state.grid) return null;
    const { point: p, grid, f, angle, parameter, editing } = state;
    const { domain, controls, path, slider, level, levelPoint, describe, movable, units } = opts;
    const profile = opts.profile ?? opts.linked === 'profile';
    const has = (k) => state.overlays.has(k);
    const u = M.unit(angle),
        lines = [],
        notes = [];
    const view = { lines },
        map = { p };
    let profileData = null;
    const value = p ? M.at(f, p) : {};
    const { z, gradient: g } = value;
    const finite = Number.isFinite(z);
    const valid = !!(p && finite && grid.valid(z));
    const step = Math.min(...domain.map(([a, b]) => b - a));
    const directional = has('direction');
    const scene = {
        u,
        z,
        gradient: g ?? null,
        validPoint: valid,
        directional,
        angleFieldVisible: directional && controls.includes('direction'),
        angleValue: +angle.toFixed(2),
        fieldValues: editing ? null : [0, 1].map((i) => (p ? String(+p[i].toFixed(5)) : '')),
        tipKey: profile
            ? 'Solid curve · Dashed tangent'
            : directional && valid
              ? 'Drag the direction handle'
              : movable
                ? 'Drag or tap to select'
                : '',
        zText: p
            ? (movable ? '' : 'P = ' + pair(p) + '   ') +
              'f(P) = ' +
              fmt(z) +
              (units ? ' ' + units : '')
            : '',
        zAria: p ? 'P = ' + pair(p) + '  f(P) = ' + fmt(z) : '',
        scale: { lo: grid.lo, hi: grid.hi },
        notes,
        describe: null,
        view,
        map,
        profile: null
    };
    scene.tip = tr(scene.tipKey);
    if (editing) notes.push(tr('Press Enter or Set point to apply these coordinates.'));
    else if (!p && !level) notes.push(tr('Choose a point in either plot or enter coordinates.'));
    else if (p && !grid.valid(z)) notes.push(tr('P is outside the displayed height range.'));
    else if (p) view.point = [...p, z];
    if (grid.clipped)
        notes.push(tr('Extreme heights are clipped. Gaps are left at detected breaks.'));
    if (valid && !g && state.overlays.size)
        notes.push(tr('No reliable derivative here. Tangents and the plane are unavailable.'));
    if (path) {
        const road = Array.from({ length: 101 }, (_, i) =>
            path(slider.min + ((slider.max - slider.min) * i) / 100)
        );
        map.road = road;
        lines.push({ key: 'road', path: road.map((q) => [...q, f(...q)]), color: '#16304f' });
    }
    if ((level && (!path || p)) || (valid && g && has('gradient') && Math.hypot(...g) > 1e-12)) {
        const height = level ? level({ z, parameter }) : z;
        const singleton = levelPoint?.(height);
        if (singleton) {
            map.p = singleton;
            view.point = [...singleton, height];
            view.singleton = true;
        }
        map.rim = grid.contour(height);
        if (level) lines.push({ key: 'rim', path: map.rim, color: '#a60f51' });
    }
    if (valid && g && has('gradient')) {
        map.g = g;
        notes.push('∇f ≈ ' + pair(g));
    }
    if (valid && g && has('plane')) {
        const r = Math.min(step * 0.16, ((grid.hi - grid.lo) * 0.35) / (Math.abs(g[0]) + Math.abs(g[1])));
        view.plane = [
            [-r, -r],
            [r, -r],
            [r, r],
            [-r, r],
            [-r, -r]
        ].map(([x, y]) => [p[0] + x, p[1] + y, z + M.dot(g, [x, y])]);
        const term = (v) => (v < 0 ? ' − ' : ' + ') + fmt(Math.abs(v));
        notes.push(tr('Plane') + '  z ≈ ' + fmt(g[0]) + 'x' + term(g[1]) + 'y' + term(value.plane[2]));
    }
    if (valid)
        for (const [key, fixedDir, color] of SECTIONS) {
            if (!has(key)) continue;
            const isDir = key === 'direction';
            const dir = fixedDir || u;
            const section = M.section(f, grid, p, dir, profile ? opts.profileRange : null);
            lines.push({ key, path: section, color, directed: isDir });
            const estimate = g ? M.dot(g, dir) : null;
            // Snap a numerically level direction to exactly 0.
            const slope =
                g && Math.abs(estimate) <= Math.max(1e-12, Math.hypot(...g) * 1e-10) ? 0 : estimate;
            if (isDir) {
                map.u = u;
                if (profile)
                    profileData = {
                        path: section,
                        range: opts.profileRange,
                        lo: grid.lo,
                        hi: grid.hi,
                        z,
                        slope
                    };
                notes.push('u = ' + pair(u));
            }
            if (!g) continue;
            const reach = Math.min(step * 0.19, ((grid.hi - grid.lo) * 0.37) / Math.abs(slope));
            lines.push({
                key: 'tangent-' + key,
                path: [-reach, reach].map((t) => [p[0] + dir[0] * t, p[1] + dir[1] * t, z + slope * t]),
                color,
                dash: [6, 4]
            });
            notes.push(
                (isDir ? 'Dᵤf' : 'f' + (key === 'x' ? 'ₓ' : 'ᵧ')) +
                    ' ≈ ' +
                    (isDir && slope > 0 ? '+' : '') +
                    fmt(slope) +
                    (isDir
                        ? ' · ' +
                          tr(
                              slope === 0
                                  ? 'Level to first order'
                                  : slope > 0
                                    ? 'Uphill · height increases'
                                    : 'Downhill · height decreases'
                          )
                        : '')
            );
        }
    scene.profile = profileData;
    if (controls.length && valid && (has('x') || has('y') || directional))
        notes.push(tr('Solid section · Dashed tangent'));
    if (describe && (p || (level && !path))) {
        scene.describe = describe({ p, z, gradient: g, u, parameter, fmt });
        notes.push(scene.describe);
    }
    scene.live = notes.join('    ');
    return scene;
}
