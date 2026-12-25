// Parameters of scenes and of the explorer formula (U1, FEATURES §3.2). Owner SCENE_CORE. Pure.
//
// Authored form (scene spec `params`, explorer option `params`):
//   {name: 'a', min: 0, max: 2, value?: min, step?: (max − min)/100, label?: name,
//    animate?: false | true | {mode: 'bounce' | 'loop' | 'once', period: 6, autoplay: false}}
// normalizeParams validates a list of them (never throws), createParams turns the result into a
// live ParamSet whose `getters` feed math.parse, and advance() is one animation step.
import { parse as mathParse, PARAM_NAMES } from './math.js';

export { PARAM_NAMES };
/** At most this many parameters per scene or explorer. */
export const MAX_PARAMS = 6;
const KEYS = ['name', 'min', 'max', 'value', 'step', 'label', 'animate'];
const ANIMATE_KEYS = ['mode', 'period', 'autoplay'];
const MODES = ['bounce', 'loop', 'once'];
const DEFAULT_PERIOD = 6;
const r12 = (x) => +x.toPrecision(12) || 0;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** The value on the step grid from `min` nearest to `v`, clamped to [min, max]. */
export function snapValue(def, v) {
    const k = Math.round((v - def.min) / def.step);
    return clamp(r12(def.min + k * def.step), def.min, def.max);
}

/**
 * Validates the authored parameter list.
 * @param {*} list  the author's `params`
 * @param {{parse?: Function, path?: string}} [options]  math.parse (default the module's own)
 * @returns {{ok: boolean, params: object[], errors: Array<{path: string, message: string}>}}
 *   params: frozen ParamDefs {name, min, max, value, step, label, animate: null | {mode, period, autoplay}}
 */
export function normalizeParams(list, { parse = mathParse, path = 'params' } = {}) {
    const errors = [],
        params = [];
    const fail = (p, message) => {
        errors.push({ path: p, message });
        return undefined;
    };
    if (list === undefined) return { ok: true, params, errors };
    if (!Array.isArray(list)) {
        fail(path, 'Use a list of parameters.');
        return { ok: false, params, errors };
    }
    if (list.length > MAX_PARAMS) {
        fail(path, 'Use at most ' + MAX_PARAMS + ' parameters.');
        return { ok: false, params, errors };
    }
    // A number, or a constant expression such as '4pi' (no variables, no parameters).
    const constant = (value, p) => {
        if (typeof value === 'number') return Number.isFinite(value) ? value : fail(p, 'Use a finite number.');
        if (typeof value === 'string' && value.trim()) {
            let v;
            try {
                v = parse(value, { variables: [] }).f();
            } catch (e) {
                return fail(p, e.message);
            }
            return Number.isFinite(v) ? v : fail(p, 'Use a number or a constant expression such as 2pi.');
        }
        return fail(p, 'Use a number or a constant expression such as 2pi.');
    };
    const seen = new Set();
    list.forEach((raw, i) => {
        const at = path + '[' + i + ']',
            before = errors.length;
        if (!isObject(raw)) return fail(at, 'Use an object {name, min, max}.');
        for (const key of Object.keys(raw)) if (!KEYS.includes(key)) fail(at + '.' + key, 'Unknown property “' + key + '”.');
        const name = raw.name;
        if (typeof name !== 'string' || !PARAM_NAMES.includes(name) || seen.has(name))
            fail(at + '.name', 'Use one of the letters a–d, f–q, s or w, each once.');
        else seen.add(name);
        const min = constant(raw.min, at + '.min'),
            max = constant(raw.max, at + '.max');
        if (min !== undefined && max !== undefined && !(min < max)) fail(at, 'Use min < max.');
        let step;
        if (raw.step === undefined) step = min !== undefined && max !== undefined ? (max - min) / 100 : 1;
        else {
            step = constant(raw.step, at + '.step');
            if (step !== undefined && !(step > 0)) step = fail(at + '.step', 'Use a step > 0.');
        }
        let value = raw.value === undefined ? min : constant(raw.value, at + '.value');
        let label = name;
        if (raw.label !== undefined) {
            if (typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > 32)
                fail(at + '.label', 'Use a label of at most 32 characters.');
            else label = raw.label;
        }
        let animate = null;
        if (raw.animate === true) animate = { mode: 'bounce', period: DEFAULT_PERIOD, autoplay: false };
        else if (isObject(raw.animate)) {
            const a = raw.animate;
            for (const key of Object.keys(a))
                if (!ANIMATE_KEYS.includes(key)) fail(at + '.animate.' + key, 'Unknown property “' + key + '”.');
            animate = { mode: 'bounce', period: DEFAULT_PERIOD, autoplay: false };
            if (a.mode !== undefined) {
                if (!MODES.includes(a.mode)) fail(at + '.animate.mode', "Use 'bounce', 'loop' or 'once'.");
                else animate.mode = a.mode;
            }
            if (a.period !== undefined) {
                const period = constant(a.period, at + '.animate.period');
                if (period !== undefined && !(period >= 0.5 && period <= 120))
                    fail(at + '.animate.period', 'Use a period between 0.5 and 120 seconds.');
                else if (period !== undefined) animate.period = period;
            }
            if (a.autoplay !== undefined) {
                if (typeof a.autoplay !== 'boolean') fail(at + '.animate.autoplay', 'Use true or false.');
                else animate.autoplay = a.autoplay;
            }
        } else if (raw.animate !== undefined && raw.animate !== false)
            fail(at + '.animate', 'Use true, false or {mode, period, autoplay}.');
        if (errors.length > before) return;
        const def = { name, min, max, step, label, animate: animate && Object.freeze(animate) };
        def.value = snapValue(def, clamp(value, min, max));
        params.push(Object.freeze(def));
    });
    return { ok: !errors.length, params: errors.length ? [] : params, errors };
}

/**
 * A live set of parameter values (FEATURES §3.2).
 * @param {object[]} defs  ParamDefs of normalizeParams
 */
export function createParams(defs) {
    defs = Object.freeze(defs.map((d) => Object.freeze({ ...d })));
    const byName = new Map(defs.map((d) => [d.name, d])),
        names = Object.freeze(defs.map((d) => d.name)),
        current = new Map(defs.map((d) => [d.name, d.value])),
        listeners = new Set();
    const getters = Object.freeze(Object.fromEntries(names.map((n) => [n, () => current.get(n)])));
    const notify = (changed, source) => {
        if (!changed.length) return;
        for (const fn of [...listeners]) fn(changed.slice(), source);
    };
    // The accepted value of `name` for `value`, or undefined when there is nothing to change.
    const accept = (name, value, snap) => {
        const def = byName.get(name);
        value = Number(value);
        if (!def || !Number.isFinite(value)) return undefined;
        value = snap ? snapValue(def, value) : clamp(value, def.min, def.max);
        return value === current.get(name) ? undefined : value;
    };
    return {
        names,
        defs,
        getters,
        get: (name) => (current.has(name) ? current.get(name) : NaN),
        set(name, value, { snap = true, source = 'api' } = {}) {
            const v = accept(name, value, snap);
            if (v !== undefined) {
                current.set(name, v);
                notify([name], source);
            }
            return current.has(name) ? current.get(name) : NaN;
        },
        values: () => Object.fromEntries(current),
        setValues(obj, { snap = true, source = 'api' } = {}) {
            if (!isObject(obj)) return false;
            const changed = [];
            for (const name of names) {
                if (!Object.hasOwn(obj, name)) continue;
                const v = accept(name, obj[name], snap);
                if (v === undefined) continue;
                current.set(name, v);
                changed.push(name);
            }
            notify(changed, source);
            return changed.length > 0;
        },
        subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        }
    };
}

/**
 * One animation step of `def` from `value` moving in `direction` (±1) for `dt` seconds. The speed
 * is (max − min)/period per second; bounce reflects at the ends, loop wraps from max to min,
 * once stops at max with done: true. The value is not snapped.
 * @returns {{value: number, direction: number, done: boolean}}
 */
export function advance(def, value, direction, dt) {
    const { min, max } = def,
        span = max - min,
        mode = def.animate?.mode ?? 'bounce',
        period = def.animate?.period ?? DEFAULT_PERIOD,
        d = (span / period) * Math.max(0, Number(dt) || 0);
    value = clamp(Number.isFinite(value) ? value : min, min, max);
    if (mode === 'once') {
        const v = value + d;
        return v >= max ? { value: max, direction: 1, done: true } : { value: v, direction: 1, done: false };
    }
    if (mode === 'loop') {
        let p = (value - min + d) % span;
        if (p < 0) p += span;
        return { value: min + p, direction: 1, done: false };
    }
    // bounce: position on the unfolded track [0, 2·span), the second half running back.
    const start = direction < 0 ? 2 * span - (value - min) : value - min;
    let p = (start + d) % (2 * span);
    if (p < 0) p += 2 * span;
    if (p < span) return { value: min + p, direction: 1, done: false };
    return { value: min + (2 * span - p), direction: -1, done: false };
}
