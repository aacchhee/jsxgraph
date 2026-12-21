// Object type `curve`: a space curve, drawn as an occlusion-aware polyline3d (hidden parts fade).
//   free form:       {id, type: 'curve', x, y, z: 'expr in t', t: [a, b], color, width: 2, dash}
//   on a surface S:  {id, type: 'curve', on: 'S', u, v: 'expr in t', t: [a, b], color, width, dash}
//                    r(t) = S(u(t), v(t)); hidden parts by the seam-aware uv test on S (FEATURES §5.5)
// dash: false | true | [on, off] px. Exactly one of the two forms.
import { COLORS, BOUNDS_N, widthValue } from './common.js';

const VARIABLES = ['t'];
/** Samples of a curve path. */
export const CURVE_SAMPLES = 361;

/**
 * The polyline3d path of a compiled curve: `samples` points [x, y, z] (free form) or
 * [x, y, z, u, v] (on a surface, with its world params), null where not finite. `at(t)` gives
 * the point (and params) of one t; see curveAt.
 */
export function curvePath(o, samples = CURVE_SAMPLES, at = (t) => [o.x.f(t), o.y.f(t), o.z.f(t)]) {
    const out = [];
    for (let i = 0; i < samples; i++) {
        const t = o.t[0] + ((o.t[1] - o.t[0]) * i) / (samples - 1),
            p = at(t);
        out.push(p && p.every(Number.isFinite) ? p : null);
    }
    return out;
}

// The surface map of a curve's `on` surface: the built element (live, so it follows updates).
function surfaceMap(o, ctx) {
    const el = ctx?.element?.(o.on);
    return el && typeof el.F === 'function' ? (u, v) => el.F(u, v) : () => [NaN, NaN, NaN];
}

/** t → [x, y, z, u, v] (on a surface) or [x, y, z] (free) of a compiled curve. */
export function curveAt(o, ctx) {
    if (!o.on) return (t) => [o.x.f(t), o.y.f(t), o.z.f(t)];
    const F = surfaceMap(o, ctx);
    return (t) => {
        const u = o.u.f(t),
            v = o.v.f(t),
            p = F(u, v);
        return p ? [p[0], p[1], p[2], u, v] : null;
    };
}

export default {
    type: 'curve',
    provides: ['curve'],
    phase: 1,
    keys: ['x', 'y', 'z', 'on', 'u', 'v', 't', 'color', 'width', 'dash'],
    normalize(o, v, { path }) {
        const free = ['x', 'y', 'z'].some((k) => o[k] !== undefined),
            onForm = ['on', 'u', 'v'].some((k) => o[k] !== undefined);
        if (free === onForm) return v.fail(path, 'Use x, y and z, or on, u and v.');
        const common = {
            t: v.range(o.t, path + '.t'),
            color: v.color(o.color, path + '.color', COLORS.curve),
            width: widthValue(o.width, v, path + '.width') ?? 2,
            dash: v.dash(o.dash, path + '.dash')
        };
        if (free)
            return {
                x: v.expression(o.x, VARIABLES, path + '.x'),
                y: v.expression(o.y, VARIABLES, path + '.y'),
                z: v.expression(o.z, VARIABLES, path + '.z'),
                ...common
            };
        if (typeof o.on !== 'string') v.fail(path + '.on', 'Name the surface the curve lies on.');
        else v.ref(o.on, path + '.on', 'surface');
        return {
            on: o.on,
            u: v.expression(o.u, VARIABLES, path + '.u'),
            v: v.expression(o.v, VARIABLES, path + '.v'),
            ...common
        };
    },
    /** r(t) (FEATURES §2 `path`); a curve on a surface needs ctx (the surface). */
    path(o, ctx) {
        const at = curveAt(o, ctx);
        return (t) => {
            const p = at(t);
            return p ? [p[0], p[1], p[2]] : [NaN, NaN, NaN];
        };
    },
    range: (o) => o.t.slice(),
    bounds(o, add, { N = BOUNDS_N } = {}) {
        // A curve on a surface lies on it: the surface gives the box.
        if (o.on) return;
        for (let i = 0; i <= 4 * N; i++) {
            const t = o.t[0] + ((o.t[1] - o.t[0]) * i) / (4 * N);
            add([o.x.f(t), o.y.f(t), o.z.f(t)]);
        }
    },
    build(o, ctx) {
        const on = o.on ? ctx.element(o.on) : null;
        return ctx.view.create('polyline3d', [curvePath(o, CURVE_SAMPLES, curveAt(o, ctx))], {
            strokeColor: o.color,
            strokeWidth: o.width,
            dash: o.dash || 0,
            lineCap: 'round',
            zClip: ctx.curveClip(),
            occlusion: on ? { on } : true,
            tag: o.id
        });
    },
    update(el, o, ctx) {
        el.setPath(curvePath(o, CURVE_SAMPLES, curveAt(o, ctx)));
        return el;
    },
    setZClip(el, o, zClip, ctx) {
        el.setAttribute({ zClip: ctx.curveClip() });
    },
    inspect(el) {
        return { stats: { ...(el.occlusionStats || {}) } };
    }
};
