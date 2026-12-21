// Object type `graph`: a graph over a rectangle, drawn as a glsurface3d (FEATURES §5.4). The
// compiled expression is stored under the value axis (o.z for axis 'z', o.x for axis 'x', …).
//   axis 'z' (default): z = f(x, y) over x × y      (glsurface3d graph kind; kinds surface, field)
//   axis 'x':           x = f(y, z) over y × z      (parametric (u, v) = (y, z); kind surface)
//   axis 'y':           y = f(x, z) over x × z      (parametric (u, v) = (x, z); kind surface)
//   {id, type: 'graph', axis: 'z', z: 'expr in x, y' (resp. x: 'expr in y, z', y: 'expr in x, z'),
//    x/y/z ranges = [-2, 2], opacity: 1, color: 'ramp' | css (default by surface index),
//    backColor: null | css, colorRange: null | [lo, hi], resolution: n | [nu, nv] | 'auto'}
import { surfaceHooks, surfaceAttrs, surfaceFields, updateSurface, sampleSurface, SURFACE_KEYS, safe, splitMap } from './common.js';

// The value axis and the two domain axes, in parameter order (u, v).
const AXES = { z: ['x', 'y'], x: ['y', 'z'], y: ['x', 'z'] };
const INDEX = { x: 0, y: 1, z: 2 };

export default {
    type: 'graph',
    provides: ['surface', 'field'],
    kinds: (o) => (o.axis === 'z' ? ['surface', 'field'] : ['surface']),
    phase: 0,
    keys: ['axis', 'z', 'x', 'y', ...SURFACE_KEYS],
    normalize(o, v, ctx) {
        const { path } = ctx;
        let axis = 'z';
        if (o.axis !== undefined) {
            if (!['x', 'y', 'z'].includes(o.axis)) return v.fail(path + '.axis', "Use 'x', 'y' or 'z'.");
            axis = o.axis;
        }
        const [a, b] = AXES[axis];
        return {
            axis,
            [axis]: v.expression(o[axis], [a, b], path + '.' + axis),
            [a]: v.range(o[a] ?? [-2, 2], path + '.' + a),
            [b]: v.range(o[b] ?? [-2, 2], path + '.' + b),
            ...surfaceFields(o, v, ctx)
        };
    },
    /** [[u0, u1], [v0, v1]]: the ranges of the two domain axes. */
    domain(o) {
        const [a, b] = AXES[o.axis];
        return [o[a], o[b]];
    },
    /** (u, v) → [x, y, z] (FEATURES §2 `map`). */
    map(o) {
        const f = o[o.axis].f;
        if (o.axis === 'x') return (y, z) => [f(y, z), y, z];
        if (o.axis === 'y') return (x, z) => [x, f(x, z), z];
        return (x, y) => [x, y, f(x, y)];
    },
    /** World params of a point on the graph: its two domain coordinates. */
    paramsOf(o, p) {
        const [a, b] = AXES[o.axis];
        return [p[INDEX[a]], p[INDEX[b]]];
    },
    /**
     * Zero set = the graph (FEATURES §5.6): (value axis) − f(domain axes), NaN outside the
     * domain rectangle (relative tolerance 1e-9).
     */
    implicit(o) {
        const f = safe(o[o.axis].f),
            [a, b] = AXES[o.axis],
            ra = o[a],
            rb = o[b],
            ea = 1e-9 * (ra[1] - ra[0]),
            eb = 1e-9 * (rb[1] - rb[0]),
            ia = INDEX[a],
            ib = INDEX[b],
            iz = INDEX[o.axis];
        return (x, y, z) => {
            const p = [x, y, z];
            if (!(p[ia] >= ra[0] - ea && p[ia] <= ra[1] + ea && p[ib] >= rb[0] - eb && p[ib] <= rb[1] + eb)) return NaN;
            return p[iz] - f(p[ia], p[ib]);
        };
    },
    uvWrap: () => ({ u: 'none', v: 'none' }),
    bounds(o, add, { N, extend }) {
        const [a, b] = AXES[o.axis];
        extend(INDEX[a], o[a][0], o[a][1]);
        extend(INDEX[b], o[b][0], o[b][1]);
        sampleSurface(this.map(o), o[a], o[b], add, N);
    },
    parents(o) {
        const f = o[o.axis].f;
        if (o.axis === 'z') return [(x, y) => f(x, y), o.x, o.y];
        const [ur, vr] = this.domain(o);
        return [...splitMap(this.map(o)), ur, vr];
    },
    build(o, ctx) {
        return ctx.view.create('glsurface3d', this.parents(o), surfaceAttrs(o, ctx));
    },
    update(el, o) {
        return updateSurface(el, o, this.parents(o));
    },
    ...surfaceHooks
};
