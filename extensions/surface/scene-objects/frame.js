// Object type `frame`: the moving Frenet frame of a curve of the scene (FEATURES §5.8): the
// point r(t), the unit tangent T, principal normal N and binormal B as arrows of `length`, and
// the osculating circle (96 segments, occlusion-aware), with a curvature/torsion readout.
//   {id, type: 'frame', of: 'C' (a curve), at: t (a constant or a parameter expression, e.g. 's'),
//    show: ['point', 'T', 'N', 'B', 'circle'], length: 0.8,
//    colors: {T: '#c9534f', N: '#4aa36c', B: '#4f7cc4', circle: '#9467bd', point: '#db285d'}}
// Speed < 1e-12 hides T, N, B and the circle (κ = —, τ = —). Unresolvable curvature hides
// N, B and the circle (κ = 0, τ = —). A radius above 10 box diagonals hides the circle.
import { ARROW_HIDDEN_OPACITY, boxOf } from './common.js';
import { objectType } from './registry.js';
import { frenetFrame, osculatingCircle } from '../curves.js';

export const FRAME_PARTS = ['point', 'T', 'N', 'B', 'circle'];
export const FRAME_COLORS = Object.freeze({ T: '#c9534f', N: '#4aa36c', B: '#4f7cc4', circle: '#9467bd', point: '#db285d' });

const DASH = '—';

/** The readout text of a frame result (tr and fmt of the scene). */
export function frameReadout(f, t, { tr = (s) => s, fmt = (x) => String(x), fmtIn = fmt } = {}, range = undefined) {
    const k = f.degenerate === 'speed' ? DASH : f.degenerate === 'straight' ? fmt(0) : fmt(f.kappa),
        s = f.degenerate || f.tau === null ? DASH : fmt(f.tau);
    return tr('Curvature') + ' κ = ' + k + ', ' + tr('torsion') + ' τ = ' + s + ', t = ' + (range ? fmtIn(t, range) : fmt(t));
}

const tRangeOf = (ctx, id) => { const c = ctx.spec(id); return c && objectType(c.type).range?.(c); };

export default {
    type: 'frame',
    provides: [],
    phase: 2,
    keys: ['of', 'at', 'show', 'length', 'colors'],
    normalize(o, v, { path }) {
        if (typeof o.of !== 'string') v.fail(path + '.of', 'Name the curve the frame moves on.');
        else v.ref(o.of, path + '.of', 'curve');
        const at = v.constant(o.at, path + '.at');
        let show = FRAME_PARTS.slice();
        if (o.show !== undefined) {
            if (!Array.isArray(o.show) || !o.show.every((s) => FRAME_PARTS.includes(s)))
                v.fail(path + '.show', 'Use a list of point, T, N, B and circle.');
            else show = FRAME_PARTS.filter((s) => o.show.includes(s));
        }
        const colors = { ...FRAME_COLORS };
        if (o.colors !== undefined) {
            if (!v.isObject(o.colors)) v.fail(path + '.colors', 'Use an object of colours {T, N, B, circle, point}.');
            else {
                v.unknownKeys(o.colors, FRAME_PARTS, path + '.colors');
                for (const k of FRAME_PARTS)
                    if (o.colors[k] !== undefined) colors[k] = v.color(o.colors[k], path + '.colors.' + k, FRAME_COLORS[k]);
            }
        }
        return {
            of: o.of,
            at,
            show,
            length: o.length === undefined ? 0.8 : v.constant(o.length, path + '.length'),
            colors
        };
    },
    build(o, ctx) {
        const state = { o, t: o.at, key: null, value: null };
        // {frame, circle}, memoised per t and compiled object (the curve's spec object too).
        const current = () => {
            const spec = ctx.spec(state.o.of);
            if (state.value && state.key === state.t && state.lastO === state.o && state.spec === spec) return state.value;
            const def = spec && objectType(spec.type),
                r = def?.path?.(spec, ctx),
                frame = r
                    ? frenetFrame(r, state.t, { range: def.range?.(spec) })
                    : { p: [NaN, NaN, NaN], T: null, N: null, B: null, kappa: null, tau: null, degenerate: 'speed' };
            let circle = osculatingCircle(frame);
            const box = boxOf(ctx);
            if (circle && box && circle.radius > 10 * Math.hypot(...box.map((b) => b[1] - b[0]))) circle = null;
            Object.assign(state, { key: state.t, lastO: state.o, spec });
            state.value = { frame, circle };
            return state.value;
        };
        const shown = (part) => state.o.show.includes(part);
        const main = ctx.view.create(
            'point3d',
            [0, 1, 2].map((k) => () => current().frame.p[k]),
            {
                name: '',
                withLabel: false,
                size: 4,
                face: 'o',
                gradient: null,
                fillColor: () => state.o.colors.point,
                strokeColor: '#ffffff',
                strokeWidth: 2,
                fillOpacity: () => (shown('point') ? 1 : 0),
                strokeOpacity: () => (shown('point') ? 1 : 0),
                highlight: false,
                fixed: true,
                layer: 9
            }
        );
        ctx.G.occlude(main, { hiddenFill: 'none', hiddenStroke: o.colors.point, hiddenStrokeWidth: 1.5, tag: o.id });
        const on = () => main.evalVisProp('visible') !== false;
        const parts = {};
        for (const key of ['T', 'N', 'B']) {
            parts[key] = ctx.view.create(
                'arrow3d',
                [
                    () => {
                        const f = current().frame;
                        return f[key] ? f.p : null;
                    },
                    () => {
                        const f = current().frame;
                        return f[key] ? f.p.map((x, k) => x + state.o.length * f[key][k]) : null;
                    }
                ],
                {
                    mode: 'points',
                    strokeColor: () => state.o.colors[key],
                    strokeWidth: 2.5,
                    occlusion: { opacity: ARROW_HIDDEN_OPACITY },
                    name: key,
                    visible: () => on() && shown(key),
                    tag: o.id + '-' + key
                }
            );
        }
        parts.circle = ctx.view.create('polyline3d', [() => current().circle?.points ?? []], {
            strokeColor: () => state.o.colors.circle,
            strokeWidth: 1.5,
            lineCap: 'round',
            occlusion: true,
            visible: () => on() && shown('circle'),
            tag: o.id + '-circle'
        });
        main.__sx = { state, current, parts };
        this.readout(main, ctx);
        return main;
    },
    readout(el, ctx) {
        const { state, current } = el.__sx;
        ctx.readout?.(state.o.id, frameReadout(current().frame, state.t, ctx, tRangeOf(ctx, state.o.of)));
    },
    update(el, o, ctx) {
        const { state } = el.__sx;
        state.o = o;
        state.t = o.at;
        this.readout(el, ctx);
        return el;
    },
    inspect(el, o, ctx) {
        const { state, current, parts } = el.__sx,
            { frame, circle } = current(),
            copy = (v) => (v ? v.slice() : null);
        return {
            t: state.t,
            p: copy(frame.p),
            T: copy(frame.T),
            N: copy(frame.N),
            B: copy(frame.B),
            kappa: frame.kappa,
            tau: frame.tau,
            degenerate: frame.degenerate,
            radius: circle ? circle.radius : null,
            readout: frameReadout(frame, state.t, ctx, tRangeOf(ctx, state.o.of)),
            arrows: Object.fromEntries(['T', 'N', 'B'].map((k) => [k, { visible: parts[k].evalVisProp('visible') !== false && !!parts[k].tip() }]))
        };
    },
    dispose(el, o, ctx) {
        ctx.readout?.(o.id, null);
    }
};
