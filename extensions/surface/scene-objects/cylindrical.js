// Object type `cylindrical`: the graph z = f(r, θ) in cylindrical coordinates (FEATURES §5.4),
// drawn as a glsurface3d with (u, v) = (r, θ): (r cos θ, r sin θ, f(r, θ)).
//   {id, type: 'cylindrical', z: 'expr in r, theta', r: [0, 2], theta: [0, 2pi],
//    opacity, color, backColor, colorRange, resolution, seam: 'auto'}
import { surfaceHooks, surfaceAttrs, surfaceFields, updateSurface, sampleSurface, uvWrapOf, splitMap, SURFACE_KEYS } from './common.js';
import { cylindrical } from '../geom3d.js';

const VARIABLES = ['r', 'theta'];

export default {
    type: 'cylindrical',
    provides: ['surface'],
    phase: 0,
    keys: ['z', 'r', 'theta', ...SURFACE_KEYS, 'seam'],
    normalize(o, v, ctx) {
        const { path } = ctx;
        return {
            z: v.expression(o.z, VARIABLES, path + '.z'),
            r: v.range(o.r ?? [0, 2], path + '.r'),
            theta: v.range(o.theta ?? [0, '2pi'], path + '.theta'),
            ...surfaceFields(o, v, ctx, { seam: true })
        };
    },
    domain: (o) => [o.r, o.theta],
    map: (o) => (r, t) => cylindrical(r, t, o.z.f(r, t)),
    uvWrap(o) {
        return uvWrapOf(this, o);
    },
    bounds(o, add, { N }) {
        sampleSurface(this.map(o), o.r, o.theta, add, N);
    },
    parents(o) {
        return [...splitMap(this.map(o)), o.r, o.theta];
    },
    build(o, ctx) {
        return ctx.view.create('glsurface3d', this.parents(o), surfaceAttrs(o, ctx));
    },
    update(el, o) {
        return updateSurface(el, o, this.parents(o));
    },
    ...surfaceHooks
};
