// Pure explorer state (C9). No DOM, no JXG, no WebGL: every function takes
// plain data and returns new objects, so the whole answer and note logic of the
// explorer is testable in Node (test/state.test.js). explorer.js is the DOM
// shell that writes a derived Scene into the page.
import * as M from './explorer-math.js';
import { lagrangeAt, projectToConstraint, levelSet } from './analysis.js';
import { toNaNSeparated } from './gl3d/contour.js';

export { BOX_ASPECT, translator } from './scene-shared.js';

export const EXAMPLES = Object.freeze({
    Hills: '7xy/e^(x^2+y^2)',
    Bowl: 'x^2+y^2',
    Saddle: 'x^2-y^2',
    Hemisphere: 'sqrt(1-x^2-y^2)',
    Cone: 'sqrt(x^2+y^2)'
});
export const OVERLAY_KEYS = Object.freeze(['x', 'y', 'plane', 'gradient', 'direction']);
// Analysis overlays (FEATURES §6.2): valid in `controls` and `overlays`, never on by default.
// The last three need the `constraint` option and are dropped without it.
export const ANALYSIS_KEYS = Object.freeze(['critical', 'levelf', 'constraint', 'gradients', 'extrema']);
const CONSTRAINT_KEYS = ['constraint', 'gradients', 'extrema'];
// Checkbox labels of every control key (translated with tr).
export const CONTROL_LABELS = Object.freeze({
    x: 'x tangent',
    y: 'y tangent',
    plane: 'Tangent plane',
    gradient: 'Gradient',
    direction: 'Directional derivative',
    critical: 'Critical points',
    levelf: 'Level curve of f',
    constraint: 'Constraint',
    gradients: '∇f and ∇g',
    extrema: 'Extrema'
});
// Automatic parameters (FEATURES §3.5): letters the formula uses that the author did not declare.
const AUTO_PARAM = { min: 0, max: 2, value: 1, step: 0.01, animate: null };
const MAX_AUTO_PARAMS = 4;
const MAX_PARAMETERS = 6;
const POINT_ERROR = 'Choose a point in the domain with a finite height.';
export const NUMBER_ERROR = 'Type a number such as 0.5 or 0,5.';

/**
 * A number typed into a coordinate or angle field (A11Y-3): a decimal point or a decimal comma
 * (as nb pages print them), an optional sign (also −) and exponent; spaces around are ignored.
 * Anything else (an empty field, '1,2,3', '0.1,5', 'x') gives NaN, so it is rejected rather than
 * read as another number.
 */
export function parseDecimal(text) {
    const s = String(text ?? '')
        .trim()
        .replace(/^[\u2212\u2013]/, '-');
    if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i.test(s)) return NaN;
    return Number(s.replace(',', '.'));
}

/** The field text of a number in the decimal style of `fmt` (a comma when it prints 0,5). */
export function decimalText(value, fmt) {
    const text = String(value);
    return fmt && fmt(0.5).includes(',') ? text.replace('.', ',') : text;
}

/** An unreadable number in the coordinate fields: the error line says so, nothing else changes. */
export function rejectNumber(state) {
    return { ...state, error: { kind: state.error.kind, text: NUMBER_ERROR } };
}
const CAMERA = { azimuth: -0.55, elevation: 0.52, zoom: 1, projection: 'parallel', trackball: false };

// EM §1.1 defaults. Function-valued options (path, level, levelPoint,
// describe, formulaLabel) are kept as given.
export function resolveOptions(options = {}) {
    const domain = options.domain ?? [[-2, 2], [-2, 2]];
    if (!Array.isArray(domain) || domain.length !== 2 || !domain.every((r) =>
        Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[0] < r[1]
    )) throw Error('Use two finite increasing ranges for the domain.');
    const constraint = normalizeConstraint(options.constraint);
    const valid = (k, i, list) =>
        (OVERLAY_KEYS.includes(k) || ANALYSIS_KEYS.includes(k)) &&
        (constraint || !CONSTRAINT_KEYS.includes(k)) &&
        list.indexOf(k) === i;
    return {
        ...options,
        domain,
        editable: options.editable ?? true,
        movable: options.movable ?? true,
        linked: options.linked ?? 'contour',
        profile: (options.linked ?? 'contour') === 'profile',
        controls: (options.controls ?? [...OVERLAY_KEYS]).filter(valid),
        overlays: [...(options.overlays || [])].filter(valid),
        constraint,
        params: options.params ?? [],
        autoParams: options.autoParams === true,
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
    // Axis labels run on every camera update. Reuse the formatting rules,
    // never the text, since the values themselves may change every frame.
    const decimal = new Map(), padded = new Map();
    let scientific;
    const number = (formats, digits) => {
        if (!formats.has(digits)) {
            formats.set(digits, new Intl.NumberFormat(locale, {
                minimumFractionDigits: formats === padded ? digits : 0,
                maximumFractionDigits: digits,
                useGrouping: false
            }));
        }
        return formats.get(digits);
    };
    const fmt = (n, k = precision) => {
        if (!Number.isFinite(n)) return '—';
        const digits = Math.min(k, 12);
        const rounded = +n.toFixed(digits);
        // A small signed slope must not read “0 · Downhill”.
        if (Math.abs(n) < 10 ** -digits && Math.abs(n) > 1e-12) {
            scientific ??= new Intl.NumberFormat(locale, { notation: 'scientific', maximumFractionDigits: 2 });
            return scientific.format(n);
        }
        return number(decimal, digits).format(rounded || 0);
    };
    const separator = fmt(0.5, 1).includes(',') ? '; ' : ', ';
    const pair = (v) => '(' + v.map((n) => fmt(n)).join(separator) + ')';
    // Exactly k decimals (the λ readout: 0.500).
    const fixed = (n, k = precision) =>
        Math.abs(n) > 1e-12 && Math.abs(n) < 10 ** -k ? fmt(n, k) :
            Number.isFinite(n) ? number(padded, k).format(+n.toFixed(k) || 0) : '—';
    return { fmt, pair, fixed };
}

/**
 * The `constraint` option (FEATURES §6.3) → {g, c, cRange, label, snap} or null. Throws for a
 * malformed option (an authoring error, like a bad lesson attribute).
 */
export function normalizeConstraint(o) {
    if (o === undefined || o === null || o === false) return null;
    const bad = () => {
        throw Error('Use a constraint {g, c} with a formula g and a number c.');
    };
    if (typeof o !== 'object' || Array.isArray(o)) bad();
    if (typeof o.g !== 'string' || !o.g.trim() || o.g.length > 256) bad();
    let c = Number(o.c);
    if (o.c === undefined || o.c === null || o.c === '' || !Number.isFinite(c)) bad();
    let cRange = null;
    if (o.cRange !== undefined && o.cRange !== null) {
        const r = o.cRange;
        if (!Array.isArray(r) || r.length !== 2 || !r.every(Number.isFinite) || !(r[0] < r[1]))
            throw Error('Use cRange [min, max] with min < max.');
        cRange = [r[0], r[1]];
        c = Math.min(r[1], Math.max(r[0], c));
    }
    if (o.label !== undefined && typeof o.label !== 'string') throw Error('Use a text label for the constraint.');
    return { g: o.g, c, cRange, label: o.label ?? null, snap: o.snap !== false };
}

export function createState(opts) {
    return {
        point: opts.point?.slice() ?? null,
        angle: opts.angle,
        parameter: opts.slider?.value,
        overlays: new Set(opts.overlays || []),
        editing: false,
        source: null,
        f: null,
        grid: null,
        uses: [],
        // Constraint g(x, y) = c (FEATURES §6.3): the closure, the level c and the derived paths.
        g: null,
        c: opts.constraint?.c ?? null,
        constraint: null,
        // Analysis results (FEATURES §6.2/§6.3), null until computed for the current surface.
        analysis: { critical: null, extrema: null },
        // text is an untranslated message key; kind 'formula' makes it sticky.
        error: { kind: '', text: '' }
    };
}

/**
 * The parameter definitions a formula needs (FEATURES §3.5): the author's `declared` ParamDefs
 * plus, with `autoParams`, one automatic parameter ([0, 2], value 1, step 0.01) for every other
 * free letter of the formula and of the constraint g. {defs} or {error}.
 */
export function formulaParameters(opts, source, declared = []) {
    const names = new Set(declared.map((d) => d.name));
    const free = new Set([...M.freeParameters(source), ...(opts.constraint ? M.freeParameters(opts.constraint.g) : [])]);
    const auto = opts.autoParams ? [...free].filter((n) => !names.has(n)).sort() : [];
    if (auto.length > MAX_AUTO_PARAMS || declared.length + auto.length > MAX_PARAMETERS)
        return { error: 'Use at most ' + MAX_PARAMETERS + ' parameters.' };
    return { defs: [...declared, ...auto.map((name) => Object.freeze({ name, label: name, ...AUTO_PARAM }))] };
}

// Parse and sample a formula. On failure the old surface stays and the error
// becomes sticky. A point that is no longer valid is dropped and notifies.
// `parameters` ({name: () => value}, live) go to the parser together with the constraint g.
export function applyFormula(state, opts, source, { parameters = null, resolution } = {}) {
    let parsed, grid, g = null;
    try {
        parsed = M.parseFormula(source, { parameters }, opts.editable);
        grid = M.sample(parsed.f, opts.domain, resolution ?? opts.resolution ?? 96);
        if (opts.constraint) {
            try {
                g = M.parse(opts.constraint.g, parameters ? { parameters } : undefined).f;
            } catch (e) {
                throw Error('Constraint: ' + e.message);
            }
        }
    } catch (e) {
        return {
            state: { ...state, error: { kind: 'formula', text: e.message } },
            ok: false,
            error: e.message,
            lostPoint: false,
            notify: false
        };
    }
    let next = {
        ...state,
        source,
        f: parsed.f,
        grid,
        uses: parsed.uses ?? [],
        g,
        analysis: { critical: null, extrema: null }
    };
    const lostPoint = next.point !== null && !validPoint(next, opts, next.point);
    if (lostPoint) next.point = null;
    next.error = { kind: '', text: lostPoint ? POINT_ERROR : '' };
    next = refreshConstraint(next, opts);
    return { state: next, ok: true, parsedText: parsed.text, parsedTree: parsed.tree, lostPoint, notify: lostPoint };
}

/**
 * Resample the current formula after a parameter change (FEATURES §3.5): grid, constraint paths,
 * no analysis until it is recomputed. P stays, even where its height is no longer finite, and
 * nothing notifies. A failure keeps the old surface and shows a non-sticky error.
 */
export function replot(state, opts, { resolution } = {}) {
    if (!state.f) return { state, ok: false };
    let grid;
    try {
        grid = M.sample(state.f, opts.domain, resolution ?? opts.resolution ?? 96);
    } catch (e) {
        return { state: { ...state, error: { kind: 'parameter', text: e.message } }, ok: false, error: e.message };
    }
    let next = { ...state, grid, analysis: { critical: null, extrema: null } };
    if (next.error.kind === 'parameter') next.error = { kind: '', text: '' };
    return { state: refreshConstraint(next, opts), ok: true };
}

/** Store analysis results {critical?, extrema?} (results of analysis.js) for the current surface. */
export function setAnalysis(state, part) {
    return { ...state, analysis: { ...state.analysis, ...part } };
}

/** The constraint level c from the slider, clamped to cRange; the extrema wait for a recompute. */
export function setConstraintLevel(state, opts, c) {
    const r = opts.constraint?.cRange;
    if (!r || !Number.isFinite(c)) return state;
    const next = { ...state, c: Math.min(r[1], Math.max(r[0], c)), analysis: { ...state.analysis, extrema: null } };
    return refreshConstraint(next, opts);
}

// The constraint curve g = c on the map (x, y with null breaks) and lifted onto the surface as
// (x, y, f(x, y)), broken where the height is invalid or jumps (as math.section).
function refreshConstraint(state, opts) {
    if (!state.g || !state.grid) return { ...state, constraint: null };
    const lines = levelSet(state.g, state.c, opts.domain),
        { f, grid } = state,
        lifted = [];
    for (const { points } of lines) {
        let last = null;
        for (const p of points) {
            const q = [p[0], p[1], f(p[0], p[1])];
            if (!grid.valid(q[2])) {
                if (last) lifted.push(null);
                last = null;
                continue;
            }
            if (last && !grid.connected(last, q)) lifted.push(null);
            lifted.push(q);
            last = q;
        }
        if (last) lifted.push(null);
    }
    return { ...state, constraint: { map: toNaNSeparated(lines, { dims: 2 }), lifted } };
}

/**
 * P projected onto g = c when the constraint snaps (option `snap`, overlay `constraint` on); p
 * itself otherwise; null when the projection fails or leaves the domain (P then stays).
 */
export function snapToConstraint(state, opts, p) {
    if (!p || !opts.constraint?.snap || !state.g || !state.overlays.has('constraint')) return p;
    const q = projectToConstraint(state.g, state.c, p);
    return q && validPoint(state, opts, q) ? q : null;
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
    if (p !== null && opts.path) {
        const q = opts.path(state.parameter);
        if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) ||
            q.some((v, i) => !(Math.abs(v - p[i]) <= 1e-5 * Math.abs(v) + 1e-12))) return fail('off-path');
        p = q;
    }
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
// Analysis markers: map glyphs, 3D point faces, readout labels and fallback colours (the
// explorer passes the CSS variables --max, --min, --saddle, --flat, --star when it can read them).
export const MARK_COLORS = Object.freeze({
    max: '#b0302c',
    min: '#1f5fa8',
    saddle: '#6b3fa0',
    degenerate: '#54697d',
    extremum: '#a5660b'
});
const MARK = {
    max: { glyph: '▲', face: '^', label: 'max' },
    min: { glyph: '▼', face: 'v', label: 'min' },
    saddle: { glyph: '✕', face: 'x', label: 'saddle' },
    degenerate: { glyph: '○', face: 'o', label: 'inconclusive' }
};
const CRITICAL_ORDER = ['max', 'min', 'saddle', 'degenerate'];
const EXTREMA_ORDER = ['max', 'min', 'degenerate'];
const CONSTRAINT_COLOR = '#0b6e4f',
    LEVEL_COLOR = '#16304f';

// Memos keyed by immutable inputs, so a drag frame that changes nothing a path depends on hands
// the map and the panel the same arrays (they then skip work by identity).
const contourMemo = new WeakMap(), // grid → {height, path}
    roadMemo = new WeakMap(), // grid → {road, lifted}
    marksMemo = new WeakMap(); // analysis → Map(key → {map, view})
function contourAt(grid, height) {
    const hit = contourMemo.get(grid);
    if (hit && Object.is(hit.height, height)) return hit.path;
    const path = grid.contour(height);
    contourMemo.set(grid, { height, path });
    return path;
}

/** The marks of the analysis results for the map and the 3D panel (memoised per result). */
function analysisMarks(state, has, { pair, fmt, tr, colors }) {
    const a = state.analysis,
        critical = has('critical') && a.critical ? a.critical.points : null,
        extrema = has('extrema') && state.g && a.extrema ? a.extrema.points : null,
        key = (critical ? 'c' : '') + (extrema ? 'e' : '');
    if (!key) return null;
    let byKey = marksMemo.get(a);
    if (!byKey) marksMemo.set(a, (byKey = new Map()));
    if (byKey.has(key)) return byKey.get(key);
    const map = [],
        view = [],
        { grid } = state;
    for (const q of critical || []) {
        const m = MARK[q.type];
        map.push({ x: q.x, y: q.y, type: q.type, glyph: m.glyph, title: tr(m.label) + ' ' + pair([q.x, q.y]), color: colors[q.type] });
        if (grid.valid(q.z)) view.push({ xyz: [q.x, q.y, q.z], type: q.type, face: m.face, color: colors[q.type] });
    }
    for (const q of extrema || []) {
        const title =
            (q.type === 'degenerate' ? tr('inconclusive') : tr(q.type === 'max' ? 'Constrained max' : 'Constrained min')) +
            ' ' +
            pair([q.x, q.y]) +
            ', λ = ' +
            fmt(q.lambda);
        map.push({ x: q.x, y: q.y, type: 'constrained-' + q.type, glyph: '★', title, color: colors.extremum });
        if (grid.valid(q.z)) view.push({ xyz: [q.x, q.y, q.z], type: 'constrained-' + q.type, face: '<>', color: colors.extremum });
    }
    const out = { map, view };
    byKey.set(key, out);
    return out;
}

// Readout lines (FEATURES §6.2, §6.3).
function criticalText({ points, complete }, { pair, tr }) {
    let text = tr('Critical points') + ': ';
    if (!points.length) text += tr('none') + '.';
    else
        text +=
            CRITICAL_ORDER.filter((t) => points.some((q) => q.type === t))
                .map(
                    (t) =>
                        tr(MARK[t].label) +
                        ' ' +
                        points
                            .filter((q) => q.type === t)
                            .map((q) => pair([q.x, q.y]))
                            .join(', ')
                )
                .join('; ') + '.';
    return complete ? text : text + ' ' + tr('Not all critical points are shown.');
}
function extremaText({ points, complete, constant }, { pair, fmt, tr }) {
    if (constant) return tr('Constrained extrema') + ': ' + tr('f is constant on the constraint: every point of it is a constrained extremum.');
    const groups = EXTREMA_ORDER.filter((t) => points.some((q) => q.type === t));
    let text;
    if (!points.length) text = tr('Constrained extrema') + ': ' + tr('none') + '.';
    else
        text =
            // The heading when the list does not start with a typed group (only inconclusive).
            (groups[0] === 'degenerate' ? tr('Constrained extrema') + ': ' : '') +
            groups
                .map((t, i) => {
                    const label =
                        t === 'degenerate'
                            ? tr('inconclusive')
                            : i === 0
                              ? tr(t === 'max' ? 'Constrained max' : 'Constrained min')
                              : tr(t);
                    return (
                        label +
                        ' ' +
                        points
                            .filter((q) => q.type === t)
                            .map((q) => pair([q.x, q.y]) + ', λ = ' + fmt(q.lambda))
                            .join(', ')
                    );
                })
                .join('; ') + '.';
    return complete ? text : text + ' ' + tr('Not all constrained extrema are shown.');
}

// Everything render() computed, without the DOM (EM §2.5 order). Returns null
// before the first successful plot.
export function derive(state, opts, { fmt, pair, tr, fixed, colors = MARK_COLORS }) {
    fixed ??= (n, k) => (Number.isFinite(n) ? n.toFixed(k) : '—');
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
    const value = p ? M.at(f, p, domain) : {};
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
        fieldValues: editing ? null : [0, 1].map((i) => (p ? String(+p[i].toFixed(5) || p[i]) : '')),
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
        let r = roadMemo.get(grid);
        if (!r) {
            const road = Array.from({ length: 101 }, (_, i) =>
                path(slider.min + ((slider.max - slider.min) * i) / 100)
            );
            r = { road, lifted: road.map((q) => [...q, f(...q)]) };
            roadMemo.set(grid, r);
        }
        map.road = r.road;
        lines.push({ key: 'road', path: r.lifted, color: '#16304f' });
    }
    if ((level && (!path || p)) || (valid && g && has('gradient') && Math.hypot(...g) > 1e-12)) {
        const height = level ? level({ z, parameter }) : z;
        const singleton = levelPoint?.(height);
        if (singleton) {
            map.p = singleton;
            view.point = [...singleton, height];
            view.singleton = true;
        }
        map.rim = contourAt(grid, height);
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

    // Analysis overlays (FEATURES §6.2, §6.3).
    const readout = [];
    scene.lambda = null;
    if (has('critical') && state.analysis.critical) readout.push(criticalText(state.analysis.critical, { pair, tr }));
    if (has('constraint') && state.constraint) {
        map.constraint = state.constraint.map;
        lines.push({ key: 'constraint', path: state.constraint.lifted, color: CONSTRAINT_COLOR });
    }
    if (has('levelf') && valid) {
        map.levelf = contourAt(grid, z);
        lines.push({ key: 'level', path: map.levelf, color: LEVEL_COLOR });
    }
    if (has('gradients') && state.g && valid && g) {
        const L = lagrangeAt(f, state.g, p, g);
        if (L.gradF && L.gradG) {
            // One scale for both arrows: the longer one is 0.19 of the shorter domain side.
            const big = Math.max(Math.hypot(...L.gradF), Math.hypot(...L.gradG)),
                k = big > 1e-12 ? (0.19 * step) / big : 0;
            map.pair = { f: L.gradF.map((v) => v * k), g: L.gradG.map((v) => v * k) };
        }
        if (L.lambda !== null) {
            scene.lambda = L.lambda;
            readout.push(
                L.parallel
                    ? 'λ = ' + fixed(L.lambda, 3) + ' (∇f = λ ∇g)'
                    : tr('∇f and ∇g are not parallel here (least-squares λ ≈ {λ}).').replace('{λ}', fixed(L.lambda, 3))
            );
        }
    }
    if (has('extrema') && state.g && state.analysis.extrema)
        readout.push(extremaText(state.analysis.extrema, { pair, fmt, tr }));
    const marks = analysisMarks(state, has, { pair, fmt, tr, colors });
    map.marks = marks?.map ?? null;
    view.marks = marks?.view ?? null;
    scene.readout = readout.join('\n');
    return scene;
}

/** Plain JSON parts of the explorer's share state (FEATURES §4.2) that live in State. */
export function shareStateOf(state, opts, { initialExpression = opts.expression } = {}) {
    const out = { v: 1, k: 'explorer' };
    if (opts.editable && state.source && state.source !== initialExpression) out.f = state.source;
    out.p = state.grid ? (state.point?.slice() ?? null) : null;
    out.a = state.angle;
    out.o = opts.controls.filter((k) => state.overlays.has(k));
    if (opts.constraint?.cRange) out.c = state.c;
    // The lesson slider (EXPL-5): applied before `p`, which a path lesson checks against it.
    if (opts.slider && Number.isFinite(state.parameter)) out.s = state.parameter;
    return out;
}

const TAU = 2 * Math.PI;
/**
 * Field checks of an explorer share state (FEATURES §4.2 apply rules) that need no formula:
 * each present field maps to its accepted value, or to undefined when it is rejected.
 * `f`, `p` and `par` are checked by the explorer (parser, validPoint, ParamSet).
 */
export function checkShare(opts, share) {
    const out = {};
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    if ('a' in share) out.a = num(share.a) ? share.a : undefined;
    if ('o' in share)
        out.o =
            Array.isArray(share.o) && share.o.every((k) => typeof k === 'string' && opts.controls.includes(k))
                ? [...new Set(share.o)]
                : undefined;
    if ('c' in share) {
        const r = opts.constraint?.cRange;
        out.c = r && num(share.c) ? Math.min(r[1], Math.max(r[0], share.c)) : undefined;
    }
    if ('s' in share) {
        const sl = opts.slider;
        out.s = sl && num(share.s) ? Math.min(Number(sl.max), Math.max(Number(sl.min), share.s)) : undefined;
    }
    if ('cam' in share) {
        const c = share.cam,
            ok =
                c &&
                typeof c === 'object' &&
                !Array.isArray(c) &&
                ['azimuth', 'elevation', 'zoom'].every((k) => !(k in c) || num(c[k])) &&
                (!('projection' in c) || c.projection === 'parallel' || c.projection === 'central');
        if (!ok) out.cam = undefined;
        else {
            const cam = {};
            if ('azimuth' in c) cam.azimuth = ((c.azimuth % TAU) + TAU) % TAU;
            if ('elevation' in c) cam.elevation = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, c.elevation));
            if ('zoom' in c) cam.zoom = Math.min(4, Math.max(0.25, c.zoom));
            if ('projection' in c) cam.projection = c.projection;
            out.cam = cam;
        }
    }
    if ('f' in share) out.f = typeof share.f === 'string' && share.f.length <= 256 ? share.f : undefined;
    if ('p' in share)
        out.p =
            share.p === null || (Array.isArray(share.p) && share.p.length === 2 && share.p.every(num))
                ? share.p && share.p.map((v, i) => {
                      const [lo, hi] = opts.domain[i];
                      // Reverse only the outward rounding performed by encodeState.
                      if (v < lo && v === Number(lo.toPrecision(6))) return lo;
                      if (v > hi && v === Number(hi.toPrecision(6))) return hi;
                      return v;
                  })
                : undefined;
    if ('par' in share)
        out.par =
            share.par && typeof share.par === 'object' && !Array.isArray(share.par) && Object.values(share.par).every(num)
                ? { ...share.par }
                : undefined;
    return out;
}
