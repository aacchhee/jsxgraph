// Object type `gradient`: the gradient ∇f of a graph z = f(x, y) at a point (FEATURES §5.7),
// drawn as an occlusion-aware arrow3d from (x, y) to (x, y) + scale·∇f, on the floor of the box
// (position 'floor', default) or at the height f(x, y) of the point (position 'surface').
//   {id, type: 'gradient', of: 'S' (a graph z = f(x, y)), at: [x, y] | 'P' (a point of the scene),
//    scale: 1, position: 'floor' | 'surface', color: '#c9534f', name: '' (≤ 16 chars)}
// ∇f comes from math.at (with its differentiability check); where it fails the arrow is hidden.
// With a point id the arrow follows the point (function-valued coordinates).
import { COLORS, ARROW_HIDDEN_OPACITY, nameValue, boxOf } from './common.js';
import { arrowInfo } from './vector.js';
import { at as gradientAt } from '../math.js';

const xyOf = (el) => {
    const c = el.coords;
    return [c[1] / c[0], c[2] / c[0]];
};

export default {
    type: 'gradient',
    provides: [],
    phase: 2,
    keys: ['of', 'at', 'scale', 'position', 'color', 'name'],
    normalize(o, v, { path }) {
        if (typeof o.of !== 'string') v.fail(path + '.of', 'Name the graph whose gradient is drawn.');
        else v.ref(o.of, path + '.of', 'field');
        let at;
        if (typeof o.at === 'string') {
            v.ref(o.at, path + '.at', 'point');
            at = o.at;
        } else if (Array.isArray(o.at) && o.at.length === 2) at = o.at.map((x, k) => v.constant(x, path + '.at[' + k + ']'));
        else v.fail(path + '.at', 'Use [x, y] or the id of a point.');
        let position = 'floor';
        if (o.position !== undefined) {
            if (o.position !== 'floor' && o.position !== 'surface') v.fail(path + '.position', "Use 'floor' or 'surface'.");
            else position = o.position;
        }
        return {
            of: o.of,
            at,
            scale: o.scale === undefined ? 1 : v.constant(o.scale, path + '.scale'),
            position,
            color: v.color(o.color, path + '.color', COLORS.gradient),
            name: nameValue(o.name, v, path + '.name', 16) ?? ''
        };
    },
    build(o, ctx) {
        const state = { o, key: null, value: null };
        const f = (x, y) => {
            const s = ctx.spec(state.o.of);
            return s ? s.z.f(x, y) : NaN;
        };
        // {x, y, z0, g: [fx, fy] | null}, memoised per position and compiled object.
        const current = () => {
            const P = typeof state.o.at === 'string' ? ctx.element(state.o.at) : null,
                [x, y] = P ? xyOf(P) : state.o.at,
                spec = ctx.spec(state.o.of),
                surface = state.o.position === 'surface',
                floor = surface ? null : boxOf(ctx)?.[2]?.[0] ?? 0,
                key = x + '|' + y + '|' + floor;
            if (state.value && state.key === key && state.lastO === state.o && state.spec === spec) return state.value;
            const g = Number.isFinite(x) && Number.isFinite(y) ? gradientAt(f, [x, y], [spec.x, spec.y]).gradient : null,
                z0 = surface ? f(x, y) : floor;
            Object.assign(state, { key, lastO: state.o, spec });
            state.value = { x, y, z0, g: g && Number.isFinite(z0) ? g : null };
            return state.value;
        };
        const el = ctx.view.create(
            'arrow3d',
            [
                () => {
                    const c = current();
                    return c.g ? [c.x, c.y, c.z0] : null;
                },
                () => {
                    const c = current(),
                        s = state.o.scale;
                    return c.g ? [c.x + s * c.g[0], c.y + s * c.g[1], c.z0] : null;
                }
            ],
            {
                mode: 'points',
                strokeColor: o.color,
                strokeWidth: 2.5,
                occlusion: { opacity: ARROW_HIDDEN_OPACITY },
                name: o.name,
                tag: o.id
            }
        );
        el.__sx = { state, current };
        return el;
    },
    update(el, o) {
        el.__sx.state.o = o;
        el.setAttribute({ strokeColor: o.color });
        return el;
    },
    inspect(el) {
        const c = el.__sx.current();
        return { ...arrowInfo(el), gradient: c.g ? c.g.slice() : null };
    }
};
