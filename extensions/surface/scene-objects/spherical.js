// Object type `spherical`: the graph ρ = f(θ, φ) in spherical coordinates, φ from +z (FEATURES
// §5.4), drawn as a glsurface3d with (u, v) = (θ, φ): (ρ sin φ cos θ, ρ sin φ sin θ, ρ cos φ).
//   {id, type: 'spherical', rho: 'expr in theta, phi', theta: [0, 2pi], phi: [0, pi],
//    opacity, color, backColor, colorRange, resolution, seam: 'auto'}
import { surfaceHooks, surfaceAttrs, surfaceFields, updateSurface, sampleSurface, uvWrapOf, splitMap, SURFACE_KEYS } from './common.js';
import { spherical } from '../geom3d.js';

const VARIABLES = ['theta', 'phi'];

export default {
    type: 'spherical',
    provides: ['surface'],
    phase: 0,
    keys: ['rho', 'theta', 'phi', ...SURFACE_KEYS, 'seam'],
    normalize(o, v, ctx) {
        const { path } = ctx;
        return {
            rho: v.expression(o.rho, VARIABLES, path + '.rho'),
            theta: v.range(o.theta ?? [0, '2pi'], path + '.theta'),
            phi: v.range(o.phi ?? [0, 'pi'], path + '.phi'),
            ...surfaceFields(o, v, ctx, { seam: true })
        };
    },
    domain: (o) => [o.theta, o.phi],
    map: (o) => (t, p) => spherical(o.rho.f(t, p), t, p),
    uvWrap(o) {
        return uvWrapOf(this, o);
    },
    bounds(o, add, { N }) {
        sampleSurface(this.map(o), o.theta, o.phi, add, N);
    },
    parents(o) {
        return [...splitMap(this.map(o)), o.theta, o.phi];
    },
    build(o, ctx) {
        return ctx.view.create('glsurface3d', this.parents(o), surfaceAttrs(o, ctx));
    },
    update(el, o) {
        return updateSurface(el, o, this.parents(o));
    },
    ...surfaceHooks
};
