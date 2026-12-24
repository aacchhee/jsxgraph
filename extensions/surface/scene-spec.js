// Pure scene spec validation and compilation for SurfaceScene (C12, FEATURES §2). Owner SCENE_CORE.
//
// normalizeSpec(spec, {parse, values}) checks a JSON scene spec, fills in the defaults and compiles every
// expression with the restricted parser of math.js (injected, so this module stays pure). It
// never throws for a bad spec: the answer is {ok, spec, errors: [{path, message}]}, and `spec` is
// null unless `ok`. Paths read like `objects[2].z`.
//
// Scene-level settings are validated here; each object is validated by the `normalize` of its
// type in scene-objects/ (the registry), with the validators `v` built below.
import { OBJECT_TYPES, KIND_NAMES, objectType, provides, kindsOf } from './scene-objects/index.js';
import { BOX_ASPECT } from './scene-shared.js';
import { normalizeParams, snapValue } from './params.js';

export { OBJECT_TYPES };
export const CONTROLS = ['resolution', 'zclip', 'opacity', 'projection'];
export const MAX_RESOLUTION = 250;
export const MAX_OBJECTS = 32;
// An explicit box range stays within ±MAX_BOX (larger values overflow View3D's grid and the ticks).
export const MAX_BOX = 1e12;
// The cost budget of a whole spec (SEC-2). Each object's own limits do not bound the sum, and a
// shared link mounts its spec on page load (scene.html). Each type's `cost` hook gives the most
// work its object can cause (scene-objects/index.js): `vertices` of its mesh, counted at full
// resolution for every surface but a plane (the resolution control and shared links can raise
// them to MAX_RESOLUTION), and `contour`, the grid cells contoured (a level curve on a full-
// resolution surface 250² cells per position, an intersection 8·resolution²). The shipped scenes
// use about a quarter of `vertices` at most and under a third of `contour`; at the limits a scene
// loads in under 10 s in software WebGL (it took 34 s and 3 GB with eight 64-level objects).
// Curves have a fixed sample count (361), so MAX_OBJECTS bounds them.
export const BUDGET = Object.freeze({ vertices: 1000000, contour: 4000000 });
const CAMERA = { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true };
const ID = /^[A-Za-z][\w-]{0,63}$/;
// Ids that a plain object cannot hold as a key, or that share.js drops (SEC-6).
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
// CSS colours: names, hex, rgb()/hsl() forms. No url(), no expressions.
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|rgba|hsl|hsla)\([\d\s.,%/+-]{1,60}\))$/i;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (names) => names.slice(0, -1).join(', ') + ' or ' + names.at(-1);

// Greek variable names print as letters in messages (FEATURES §5.4).
const GREEK = { theta: 'θ', phi: 'φ', rho: 'ρ' };

// The validators `v` handed to every type's `normalize` (scene-objects/index.js), with the
// error list, the parameter getters and per-object trackers of the parameters an object uses
// (`uses`) and the ids it references (`refs`).
function validators({ parse, getters, errors }) {
    const fail = (path, message) => {
        errors.push({ path, message });
        return undefined;
    };
    const parameters = getters && Object.keys(getters).length ? getters : null;
    let uses = null,
        refList = null;
    const used = (names) => {
        if (uses) for (const n of names ?? []) uses.add(n);
    };

    // A number, or a constant expression such as '2pi', 'sqrt(2)/2' or (with parameters) '2a',
    // evaluated with the current parameter values.
    function constant(value, path) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : fail(path, 'Use a finite number.');
        if (typeof value === 'string' && value.trim()) {
            let r;
            try {
                r = parse(value, { variables: [], parameters });
            } catch (e) {
                return fail(path, e.message);
            }
            used(r.uses);
            const v = r.f();
            if (Number.isFinite(v)) return v;
            const values = [...(r.uses ?? [])].map((name) => name + ' = ' + parameters[name]());
            return fail(path, 'The expression has no finite real value' + (values.length ? ' for ' + values.join(', ') : '') + '.');
        }
        return fail(path, 'Use a number or a constant expression such as 2pi.');
    }
    function range(value, path) {
        if (!Array.isArray(value) || value.length !== 2) return fail(path, 'Use a range [a, b].');
        const a = constant(value[0], path + '[0]'),
            b = constant(value[1], path + '[1]');
        if (a === undefined || b === undefined) return undefined;
        return a < b ? [a, b] : fail(path, 'Use a range [a, b] with a < b.');
    }
    function triple(value, path) {
        if (!Array.isArray(value) || value.length !== 3) return fail(path, 'Use three numbers [x, y, z].');
        const out = value.map((v, k) => constant(v, path + '[' + k + ']'));
        return out.every((v) => v !== undefined) ? out : undefined;
    }
    // A compiled expression in `variables` whose closure reads the parameters live. A number is its
    // own value: String() prints 5e-7 and 2e+21, which the grammar reads as 5·e − 7 (SCENE-10).
    function expression(value, variables, path) {
        if (typeof value === 'number' && Number.isFinite(value)) return { f: () => value, text: String(value), source: String(value), uses: [] };
        if (typeof value !== 'string' || !value.trim())
            return fail(path, 'Use an expression in ' + variables.map((n) => GREEK[n] ?? n).join(' and ') + '.');
        try {
            const { f, text, uses: u } = parse(value, { variables, parameters });
            used(u);
            return { f, text, source: value, uses: u ?? [] };
        } catch (e) {
            return fail(path, e.message);
        }
    }
    function resolution(value, path, { pair = false } = {}) {
        const one = (v, p) => {
            if (typeof v === 'string' && v.trim()) v = Number(v);
            if (typeof v !== 'number' || !Number.isFinite(v) || v < 2) return fail(p, "Use 'auto' or a number of steps ≥ 2.");
            return Math.min(MAX_RESOLUTION, Math.round(v));
        };
        if (value === 'auto') return 'auto';
        if (pair && Array.isArray(value)) {
            if (value.length !== 2) return fail(path, 'Use [nu, nv].');
            const out = value.map((v, k) => one(v, path + '[' + k + ']'));
            return out.every((v) => v !== undefined) ? out : undefined;
        }
        return one(value, path);
    }
    function opacity(value, path) {
        if (value === undefined) return 1;
        if (typeof value !== 'number' || !(value >= 0 && value <= 1)) return fail(path, 'Use an opacity between 0 and 1.');
        return value;
    }
    function color(value, path, fallback, { ramp = false } = {}) {
        if (value === undefined) return fallback;
        if (ramp && value === 'ramp') return 'ramp';
        if (typeof value === 'string' && COLOR.test(value.trim())) return value.trim();
        return fail(path, ramp ? "Use 'ramp' or a CSS colour." : 'Use a CSS colour.');
    }
    function unknownKeys(object, allowed, path) {
        for (const key of Object.keys(object))
            if (!allowed.includes(key)) fail(path ? path + '.' + key : key, 'Unknown property “' + key + '”.');
    }
    function dash(value, path) {
        if (value === true) return [6, 4];
        if (Array.isArray(value) && value.length === 2 && value.every((x) => Number.isFinite(x) && x > 0)) return value.slice();
        if (value !== undefined && value !== false && value !== 0) fail(path, 'Use true, false or [on, off] in px.');
        return 0;
    }
    // References between objects, checked once every id is known: [id, path, kind].
    const references = [];
    function ref(id, path, kind = 'surface') {
        references.push([id, path, kind]);
        if (refList && typeof id === 'string' && !refList.includes(id)) refList.push(id);
    }
    const v = Object.freeze({
        fail,
        isObject,
        unknownKeys,
        constant,
        range,
        triple,
        expression,
        resolution,
        opacity,
        color,
        dash,
        ref
    });
    return {
        v,
        fail,
        references,
        /** Runs `fn` while tracking the parameters and references of one object. */
        track(fn) {
            uses = new Set();
            refList = [];
            try {
                const out = fn();
                return { out, uses: [...uses].sort(), refs: refList.slice() };
            } finally {
                uses = null;
                refList = null;
            }
        }
    };
}

// Validates and compiles object `o` at `index` through its type definition. `ids` (Map id →
// type, or null) receives the id. Returns the compiled object or undefined.
// `lookup` ({typeOf, object}): the types and the author's objects of the other ids, for rules
// that look at the objects they reference (intersection, normal; FEATURES §5.6/§5.7).
function compileObject(o, index, { v, track, fail }, { ids, surfaceIndex, lookup = {} }) {
    const path = 'objects[' + index + ']';
    if (!isObject(o)) return fail(path, 'Each object must be an object.');
    const def = objectType(o.type);
    if (!def) return fail(path + '.type', 'Unknown object type “' + o.type + '”. Use ' + list(OBJECT_TYPES) + '.');
    let id = o.id;
    if (id === undefined) {
        id = o.type + (index + 1);
        // A default id is reserved like an explicit one (an earlier object may be named so).
        if (ids && ids.has(id)) {
            fail(path + '.id', 'The id “' + id + '” is used twice. Give this object its own id.');
            id = undefined;
        }
    } else if (typeof id !== 'string' || !ID.test(id)) {
        fail(path + '.id', 'Use an id of letters, digits, _ and -, starting with a letter.');
        id = undefined;
    } else if (RESERVED_IDS.has(id)) {
        fail(path + '.id', 'The id “' + id + '” is reserved. Use another id.');
        id = undefined;
    } else if (ids && ids.has(id)) {
        fail(path + '.id', 'The id “' + id + '” is used twice.');
        id = undefined;
    }
    if (id !== undefined && ids) ids.set(id, o.type);
    v.unknownKeys(o, ['id', 'type', ...def.keys], path);
    // surfaceIndex: how many surfaces come before this object (default colours, FEATURES §5.1).
    const { out, uses, refs } = track(() => def.normalize(o, v, { path, index, surfaceIndex, ...lookup }));
    if (!out || id === undefined) return undefined;
    const object = { id, type: o.type, ...out };
    // Not enumerable: the parameters the object reads and the ids it references (FEATURES §2).
    Object.defineProperty(object, 'uses', { value: Object.freeze(uses) });
    Object.defineProperty(object, 'refs', { value: Object.freeze(refs) });
    return object;
}

// The reference checks of one validator run against the known objects.
function checkReferences(references, kindOf, fail) {
    for (const [id, path, kind] of references) {
        const known = kindOf(id);
        if (known === undefined) fail(path, 'No object with id “' + id + '”.');
        else if (!known.includes(kind)) fail(path, 'The object “' + id + '” is not ' + (KIND_NAMES[kind] ?? 'a ' + kind) + '.');
    }
}

// The summed `cost` of the compiled objects (BUDGET).
function specCost(objects, fail) {
    const total = { vertices: 0, contour: 0 };
    for (const o of objects) {
        const c = objectType(o.type).cost?.(o) ?? {};
        for (const k of Object.keys(total)) {
            if (!Object.hasOwn(c, k)) continue;
            if (!Number.isSafeInteger(c[k]) || c[k] < 0) fail('objects', 'Cannot determine the sampling cost of ' + o.id + '.');
            else total[k] += c[k];
        }
    }
    return total;
}

function validLocale(tag) {
    try {
        return Intl.getCanonicalLocales(tag).length === 1;
    } catch {
        return false;
    }
}

// Getters over a scope object: closures compiled with them read the scope live.
function scopeGetters(scope) {
    return Object.fromEntries(Object.keys(scope).map((n) => [n, () => scope[n]]));
}

/**
 * Validates and compiles one author's object again (a parameter changed, FEATURES §2/§3.3).
 * @param {object} raw  the author's object
 * @param {number} index  its position in spec.objects (for paths and default ids)
 * @param {{parse: Function, scope?: object, ids?: Map, surfaceIndex?: number}} options
 *   scope: the spec's parameter scope (spec.scope); ids: Map id → compiled object (or type name)
 *   of the other objects, for the reference checks.
 * @returns {{ok: boolean, object: object|null, errors: Array<{path: string, message: string}>}}
 */
export function normalizeObject(raw, index, { parse, scope = {}, ids = new Map(), surfaceIndex = 0 } = {}) {
    if (typeof parse !== 'function') throw Error('normalizeObject needs the expression parser.');
    const errors = [],
        run = validators({ parse, getters: scopeGetters(scope), errors });
    const typeOf = (id) => {
        const other = ids.get(id);
        return typeof other === 'string' ? other : other?.type;
    };
    const object = compileObject(raw, index, run, { ids: null, surfaceIndex, lookup: { typeOf } });
    checkReferences(
        run.references,
        (id) => {
            if (!ids.has(id)) return undefined;
            const other = ids.get(id);
            return typeof other === 'string' ? kindsOf(other) : kindsOf(other.type, other);
        },
        run.fail
    );
    if (errors.length || !object) return { ok: false, object: null, errors };
    return { ok: true, object, errors };
}

/**
 * @param {object} spec  the author's spec (JSON)
 * @param {{parse: Function, values?: object}} options  math.parse; `values` sets the initial
 *   parameter values (default: each parameter's `value`), clamped and snapped.
 * @returns {{ok: boolean, spec: object|null, errors: Array<{path: string, message: string}>}}
 *   spec.params: ParamDefs (params.js); spec.scope (not enumerable): {name: value}, read live by
 *   every compiled closure.
 */
export function normalizeSpec(spec, { parse, values } = {}) {
    if (typeof parse !== 'function') throw Error('normalizeSpec needs the expression parser.');
    const errors = [];
    const fail = (path, message) => {
        errors.push({ path, message });
        return undefined;
    };
    // Scene-level settings are constants without parameters: they are evaluated once.
    const fixed = validators({ parse, getters: null, errors });
    const { constant, range, resolution } = fixed.v;

    if (!isObject(spec)) {
        fail('', 'The scene spec must be an object.');
        return { ok: false, spec: null, errors };
    }
    fixed.v.unknownKeys(
        spec,
        ['box', 'boxAspect', 'camera', 'resolution', 'zClip', 'controls', 'locale', 'labels', 'params', 'objects'],
        ''
    );

    // ------------------------------------------------------------------ parameters (first)
    const p = normalizeParams(spec.params, { parse });
    errors.push(...p.errors);
    const params = p.params,
        scope = {};
    for (const def of params) {
        const wanted = values && Object.hasOwn(values, def.name) ? Number(values[def.name]) : def.value;
        scope[def.name] = Number.isFinite(wanted) ? snapValue(def, wanted) : def.value;
    }

    // ------------------------------------------------------------------ scene settings
    let box = 'auto';
    if (spec.box !== undefined && spec.box !== 'auto') {
        if (!Array.isArray(spec.box) || spec.box.length !== 3) fail('box', "Use 'auto' or [[x0, x1], [y0, y1], [z0, z1]].");
        else {
            // Bounded magnitude and a width the doubles can still split into ticks (ticks.js,
            // View3D's grid): |a|, |b| ≤ MAX_BOX and b − a ≥ 1e-9·max(|a|, |b|).
            const r = spec.box.map((v, k) => {
                const ab = range(v, 'box[' + k + ']');
                if (!ab) return undefined;
                const m = Math.max(Math.abs(ab[0]), Math.abs(ab[1]));
                if (m > MAX_BOX) return fail('box[' + k + ']', 'Use box ranges between -1e12 and 1e12.');
                if (ab[1] - ab[0] < 1e-9 * m) return fail('box[' + k + ']', 'Use a box range wider than 1e-9 of its values.');
                return ab;
            });
            box = r.every(Boolean) ? r : undefined;
        }
    }
    let boxAspect = BOX_ASPECT.slice();
    if (spec.boxAspect === 'equal') boxAspect = 'equal';
    else if (Array.isArray(spec.boxAspect)) {
        const a = spec.boxAspect;
        if (a.length !== 3 || !a.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0))
            fail('boxAspect', 'Use three positive numbers [ax, ay, az].');
        else boxAspect = a.slice();
    } else if (spec.boxAspect !== undefined && spec.boxAspect !== 'box')
        fail('boxAspect', "Use 'box', 'equal' or [ax, ay, az].");

    const camera = { ...CAMERA };
    if (spec.camera !== undefined) {
        if (!isObject(spec.camera)) fail('camera', 'Use an object {azimuth, elevation, projection, trackball}.');
        else {
            const c = spec.camera;
            fixed.v.unknownKeys(c, ['azimuth', 'elevation', 'projection', 'trackball', 'zoom'], 'camera');
            for (const key of ['azimuth', 'elevation']) {
                if (c[key] === undefined) continue;
                const v = constant(c[key], 'camera.' + key);
                if (v !== undefined) camera[key] = v;
            }
            camera.elevation = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, camera.elevation));
            if (c.zoom !== undefined) {
                if (typeof c.zoom !== 'number' || !(c.zoom > 0)) fail('camera.zoom', 'Use a positive number.');
                else camera.zoom = Math.max(0.5, Math.min(2, c.zoom));
            }
            if (c.projection !== undefined) {
                if (c.projection !== 'parallel' && c.projection !== 'central')
                    fail('camera.projection', "Use 'parallel' or 'central'.");
                else camera.projection = c.projection;
            }
            if (c.trackball !== undefined) {
                if (typeof c.trackball !== 'boolean') fail('camera.trackball', 'Use true or false.');
                else camera.trackball = c.trackball;
            }
        }
    }
    const sceneResolution = spec.resolution === undefined ? 'auto' : resolution(spec.resolution, 'resolution');

    let zClip = false;
    if (spec.zClip === 'auto') zClip = 'auto';
    else if (Array.isArray(spec.zClip)) zClip = range(spec.zClip, 'zClip');
    else if (spec.zClip !== undefined && spec.zClip !== false) fail('zClip', "Use false, 'auto' or [lo, hi].");

    let controls = [];
    if (spec.controls !== undefined) {
        if (!Array.isArray(spec.controls)) fail('controls', 'Use a list of ' + list(CONTROLS) + '.');
        else
            spec.controls.forEach((c, k) => {
                const name = typeof c === 'string' ? c.toLowerCase() : c;
                if (!CONTROLS.includes(name)) fail('controls[' + k + ']', 'Unknown control “' + c + '”. Use ' + list(CONTROLS) + '.');
                else if (!controls.includes(name)) controls.push(name);
            });
    }
    let locale = 'en';
    if (spec.locale !== undefined) {
        // The tag must also be one Intl accepts (en-US-US is not), or mount's number format throws (SCENE-9).
        if (typeof spec.locale !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(spec.locale) || !validLocale(spec.locale))
            fail('locale', 'Use a language tag such as en or nb.');
        else locale = spec.locale;
    }
    let labels = {};
    if (spec.labels !== undefined) {
        if (!isObject(spec.labels) || !Object.values(spec.labels).every((v) => typeof v === 'string'))
            fail('labels', 'Use an object of strings.');
        else labels = { ...spec.labels };
    }

    // ------------------------------------------------------------------ objects
    const objects = [];
    let cost = { vertices: 0, contour: 0 };
    if (!Array.isArray(spec.objects) || !spec.objects.length) fail('objects', 'Add at least one object.');
    else if (spec.objects.length > MAX_OBJECTS) fail('objects', 'Use at most ' + MAX_OBJECTS + ' objects.');
    else {
        const run = validators({ parse, getters: scopeGetters(scope), errors }),
            ids = new Map(),
            compiled = new Map(),
            raws = new Map();
        // The author's objects by id (first wins), for rules that look at referenced objects.
        spec.objects.forEach((o, i) => {
            if (!isObject(o)) return;
            const id = o.id === undefined ? o.type + (i + 1) : o.id;
            if (typeof id === 'string' && !raws.has(id)) raws.set(id, o);
        });
        const lookup = { typeOf: (id) => raws.get(id)?.type, object: (id) => raws.get(id) };
        let surfaces = 0;
        spec.objects.forEach((o, i) => {
            const object = compileObject(o, i, run, { ids, surfaceIndex: surfaces, lookup });
            if (isObject(o) && provides(o.type, 'surface')) surfaces++;
            if (object) {
                compiled.set(object.id, object);
                objects.push(object);
            }
        });
        // References (levels.of, point.at.on, …) must name an object of the right kind.
        checkReferences(
            run.references,
            (id) => (ids.has(id) ? kindsOf(ids.get(id), compiled.get(id)) : undefined),
            fail
        );
        cost = specCost(objects, fail);
        if (cost.vertices > BUDGET.vertices)
            fail(
                'objects',
                'Use fewer surfaces: at full resolution (' + MAX_RESOLUTION + ' steps, a plane at its own) their meshes have ' +
                    cost.vertices + ' vertices, at most ' + BUDGET.vertices + '.'
            );
        if (cost.contour > BUDGET.contour)
            fail(
                'objects',
                'Use fewer levels or intersections: they contour ' + cost.contour + ' grid cells, at most ' + BUDGET.contour +
                    ' (a level curve counts ' + MAX_RESOLUTION ** 2 + ' per position, an intersection 8 × resolution²).'
            );
    }

    if (errors.length) return { ok: false, spec: null, errors };
    const out = { box, boxAspect, camera, resolution: sceneResolution, zClip, controls, locale, labels, params, objects };
    Object.defineProperty(out, 'scope', { value: scope });
    // Not enumerable: the spec's cost against BUDGET.
    Object.defineProperty(out, 'cost', { value: Object.freeze(cost) });
    return { ok: true, spec: out, errors };
}
