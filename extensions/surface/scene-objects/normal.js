// Object type `normal`: the unit normal of a surface at a point (FEATURES §5.7), drawn as an
// occlusion-aware arrow3d of length `length` from the surface point.
//   {id, type: 'normal', of: 'S' (a surface), at: [u, v] | 'P' (a point of the scene),
//    length: 1, color: '#16304f', name: '' (≤ 16 chars)}
// n = F_u × F_v / |F_u × F_v| by central differences (h = 1e-5 · parameter span); planes use
// their normal. A point id: the glider's params when it lies on S, else, for graphs, its domain
// coordinates. Graphs orient n so that its component along the value axis is ≥ 0 (n_z ≥ 0 for
// z = f(x, y)). |F_u × F_v| < 1e-12 hides the arrow.
import { COLORS, ARROW_HIDDEN_OPACITY, nameValue } from './common.js';
import { arrowInfo } from './vector.js';
import { objectType } from './registry.js';
import { cross, norm3, normalize3 } from '../geom3d.js';

const AXIS = { x: 0, y: 1, z: 2 };
const finite3 = (p) => !!p && p.every(Number.isFinite);

/** The unit normal of glsurface3d `el` at world params uv, or null (|F_u × F_v| < 1e-12). */
export function surfaceNormal(el, [u, v]) {
    const [[u0, u1], [v0, v1]] = el.paramRange(),
        hu = 1e-5 * (u1 - u0),
        hv = 1e-5 * (v1 - v0),
        a = el.F(u + hu, v),
        b = el.F(u - hu, v),
        c = el.F(u, v + hv),
        d = el.F(u, v - hv);
    if (![a, b, c, d].every(finite3)) return null;
    const Fu = [0, 1, 2].map((k) => (a[k] - b[k]) / (2 * hu)),
        Fv = [0, 1, 2].map((k) => (c[k] - d[k]) / (2 * hv)),
        n = cross(Fu, Fv);
    return norm3(n) < 1e-12 ? null : normalize3(n);
}

export default {
    type: 'normal',
    provides: [],
    phase: 2,
    keys: ['of', 'at', 'length', 'color', 'name'],
    normalize(o, v, ctx) {
        const { path } = ctx;
        if (typeof o.of !== 'string') v.fail(path + '.of', 'Name the surface whose normal is drawn.');
        else v.ref(o.of, path + '.of', 'surface');
        let at;
        if (typeof o.at === 'string') {
            v.ref(o.at, path + '.at', 'point');
            at = o.at;
            // A point must lie on S (a glider on S), unless S is a graph. Needs the author's
            // objects (ctx.object, SCENE_CORE); else checked when the scene is built.
            const P = typeof ctx.object === 'function' ? ctx.object(o.at) : undefined,
                S = typeof ctx.object === 'function' && typeof o.of === 'string' ? ctx.object(o.of) : undefined;
            if (P && S && P.type === 'point' && S.type !== 'graph' && !(P.at && P.at.on === o.of))
                v.fail(path + '.at', 'The point does not lie on ' + o.of + '.');
        } else if (Array.isArray(o.at) && o.at.length === 2) at = o.at.map((x, k) => v.constant(x, path + '.at[' + k + ']'));
        else v.fail(path + '.at', 'Use [u, v] or the id of a point.');
        return {
            of: o.of,
            at,
            length: o.length === undefined ? 1 : v.constant(o.length, path + '.length'),
            color: v.color(o.color, path + '.color', COLORS.normal),
            name: nameValue(o.name, v, path + '.name', 16) ?? ''
        };
    },
    build(o, ctx) {
        const state = { o, key: null, value: null, error: null };
        // {base, n, uv} | null, memoised per params and compiled object.
        const current = () => {
            const S = ctx.element(state.o.of),
                spec = ctx.spec(state.o.of),
                def = spec && objectType(spec.type);
            if (!S || !def) return null;
            let uv = null;
            const P = typeof state.o.at === 'string' ? ctx.element(state.o.at) : null;
            if (P) {
                if (P.slide === S && P.position && P.position.length === 2) uv = P.position.slice();
                else if (spec.type === 'graph') {
                    const c = P.coords;
                    uv = def.paramsOf(spec, [c[1] / c[0], c[2] / c[0], c[3] / c[0]]);
                } else state.error = 'The point does not lie on ' + state.o.of + '.';
            } else uv = state.o.at;
            if (!uv) return null;
            const key = uv.join(',') + '|' + S.version;
            if (state.value && state.key === key && state.lastO === state.o) return state.value;
            const base = S.F(uv[0], uv[1]);
            let n = spec.type === 'plane' ? normalize3(spec.normal) : surfaceNormal(S, uv);
            if (n && spec.type === 'graph' && n[AXIS[spec.axis]] < 0) n = n.map((x) => -x);
            Object.assign(state, { key, lastO: state.o });
            state.value = finite3(base) && n ? { base, n, uv, on: S } : null;
            return state.value;
        };
        const el = ctx.view.create(
            'arrow3d',
            [
                () => current()?.base ?? null,
                () => {
                    const c = current();
                    return c ? c.base.map((x, k) => x + state.o.length * c.n[k]) : null;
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
        current();
        if (state.error) globalThis.console?.warn?.('SurfaceScene: ' + o.id + ': ' + state.error);
        return el;
    },
    update(el, o) {
        el.__sx.state.o = o;
        el.setAttribute({ strokeColor: o.color });
        return el;
    },
    inspect(el) {
        const c = el.__sx.current();
        return {
            ...arrowInfo(el, c ? { on: c.on, uv: c.uv } : {}),
            normal: c ? c.n.slice() : null,
            uv: c ? c.uv.slice() : null,
            ...(el.__sx.state.error ? { error: el.__sx.state.error } : {})
        };
    }
};
