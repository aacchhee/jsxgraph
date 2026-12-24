// Object type `parametric`: (x, y, z)(u, v) over [u0, u1] × [v0, v1], drawn as a glsurface3d.
//   {id, type: 'parametric', x, y, z: 'expr in u, v', u: [a, b], v: [c, d],
//    opacity: 1, color: 'ramp' | css (default by surface index), backColor: null | css,
//    colorRange: null | [lo, hi], resolution: n | [nu, nv] | 'auto', seam: 'auto' | 'none' | {u, v}}
import { surfaceHooks, surfaceAttrs, surfaceFields, updateSurface, sampleSurface, uvWrapOf, SURFACE_KEYS } from './common.js';

const VARIABLES = ['u', 'v'];

export default {
    type: 'parametric',
    provides: ['surface'],
    phase: 0,
    keys: ['x', 'y', 'z', 'u', 'v', ...SURFACE_KEYS, 'seam'],
    normalize(o, v, ctx) {
        const { path } = ctx;
        return {
            x: v.expression(o.x, VARIABLES, path + '.x'),
            y: v.expression(o.y, VARIABLES, path + '.y'),
            z: v.expression(o.z, VARIABLES, path + '.z'),
            u: v.range(o.u, path + '.u'),
            v: v.range(o.v, path + '.v'),
            ...surfaceFields(o, v, ctx, { seam: true })
        };
    },
    domain: (o) => [o.u, o.v],
    map: (o) => (u, v) => [o.x.f(u, v), o.y.f(u, v), o.z.f(u, v)],
    uvWrap(o) {
        return uvWrapOf(this, o);
    },
    bounds(o, add, { N }) {
        sampleSurface(this.map(o), o.u, o.v, add, N);
    },
    parents: (o) => [(u, v) => o.x.f(u, v), (u, v) => o.y.f(u, v), (u, v) => o.z.f(u, v), o.u, o.v],
    build(o, ctx) {
        return ctx.view.create('glsurface3d', this.parents(o), surfaceAttrs(o, ctx));
    },
    update(el, o) {
        return updateSurface(el, o, this.parents(o));
    },
    ...surfaceHooks
};
