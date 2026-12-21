// Object type `intersection`: the curve where two surfaces of the scene meet (FEATURES §5.6),
// drawn as an occlusion-aware polyline3d.
//   {id, type: 'intersection', of: ['A', 'B'], color, width: 2, dash, resolution: 160}
// One side G must have `implicit` (a graph or a plane); the other side F is contoured in its own
// parameters: g(u, v) = G(F(u, v)) = 0 by marching triangles (gl3d/contour.js) on a resolution²
// grid, each vertex refined by Newton steps on g so that it lies on both surfaces. Two graphs of
// the same axis use the overlap of their domains; two planes give their line cut to the box.
// A point is hidden iff it is hidden on both surfaces (uv test on F; on G the uv test when G
// has params there, else the depth test). Recomputed when either surface's mesh version changes.
import { COLORS, widthValue, boxOf } from './common.js';
import { objectType } from './registry.js';
import { sampleGraph } from '../gl3d/mesh.js';
import { contourLines } from '../gl3d/contour.js';
import { cross, dot3, normalize3, clipLineToBox } from '../geom3d.js';

const DEFAULT_RESOLUTION = 160;
// Types with `implicit`: needed at validation time, where only the author's types are known.
const IMPLICIT = (type) => !!objectType(type)?.implicit;

function side(id, ctx) {
    const spec = ctx.spec(id),
        def = spec && objectType(spec.type),
        el = ctx.element(id);
    return spec && def && el ? { id, spec, def, el } : null;
}

// Newton steps on g along its gradient: (u, v) ← (u, v) − g ∇g / |∇g|².
function refine(g, u, v, hu, hv) {
    let gv = g(u, v);
    for (let k = 0; k < 8 && Number.isFinite(gv) && Math.abs(gv) > 1e-14; k++) {
        const gu = (g(u + hu, v) - g(u - hu, v)) / (2 * hu),
            gw = (g(u, v + hv) - g(u, v - hv)) / (2 * hv),
            n2 = gu * gu + gw * gw;
        if (!(n2 > 0) || !Number.isFinite(n2)) break;
        const nu = u - (gv * gu) / n2,
            nv = v - (gv * gw) / n2,
            next = g(nu, nv);
        if (!(Math.abs(next) < Math.abs(gv))) break;
        u = nu;
        v = nv;
        gv = next;
    }
    return [u, v, gv];
}

/**
 * The intersection path ([x, y, z, u, v] or [x, y, z] entries, null between pieces) and the
 * hidden test, for the current state of the two surfaces.
 */
export function intersect(a, b, { resolution = DEFAULT_RESOLUTION, box = null, ctx = null } = {}) {
    // Plane ∩ plane: the line, cut to the box.
    if (a.spec.type === 'plane' && b.spec.type === 'plane') {
        const n1 = a.spec.normal,
            n2 = b.spec.normal,
            d = cross(n1, n2),
            dd = dot3(d, d);
        if (!(normalize3(d) && box)) return { path: [], F: null, G: null };
        const c1 = dot3(n1, a.spec.point),
            c2 = dot3(n2, b.spec.point),
            k1 = (c1 * dot3(n2, n2) - c2 * dot3(n1, n2)) / dd,
            k2 = (c2 * dot3(n1, n1) - c1 * dot3(n1, n2)) / dd,
            p = [0, 1, 2].map((i) => k1 * n1[i] + k2 * n2[i]),
            r = clipLineToBox(p, d, box);
        if (!r) return { path: [], F: null, G: null };
        const ga = a.def.implicit(a.spec, ctx),
            gb = b.def.implicit(b.spec, ctx),
            path = [];
        for (let i = 0; i <= 200; i++) {
            const t = r[0] + ((r[1] - r[0]) * i) / 200,
                q = p.map((x, k) => x + t * d[k]);
            path.push(Number.isFinite(ga(...q)) && Number.isFinite(gb(...q)) ? q : null);
        }
        return { path, F: null, G: null };
    }
    // G: the side with `implicit` (a plane before a graph; b before a); F: the other one.
    let F = a,
        G = b;
    if (!(b.def.implicit && (b.spec.type === 'plane' || a.spec.type !== 'plane'))) [F, G] = [b, a];
    if (!G.def.implicit) return { path: [], F, G };
    const imp = G.def.implicit(G.spec, ctx),
        el = F.el;
    let [ur, vr] = el.paramRange();
    if (F.spec.type === 'graph' && G.spec.type === 'graph' && F.spec.axis === G.spec.axis) {
        const [gu, gv] = G.def.domain(G.spec);
        ur = [Math.max(ur[0], gu[0]), Math.min(ur[1], gu[1])];
        vr = [Math.max(vr[0], gv[0]), Math.min(vr[1], gv[1])];
        if (!(ur[0] < ur[1] && vr[0] < vr[1])) return { path: [], F, G };
    }
    const g = (u, v) => {
        const p = el.F(u, v);
        return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) ? imp(p[0], p[1], p[2]) : NaN;
    };
    const n = Math.max(8, Math.min(250, Math.round(resolution))),
        mesh = sampleGraph(g, ur, vr, { nu: n, nv: n, jumps: false }),
        lines = contourLines(mesh, 0),
        hu = 1e-7 * (ur[1] - ur[0]),
        hv = 1e-7 * (vr[1] - vr[0]),
        cu = (ur[1] - ur[0]) / n,
        cv = (vr[1] - vr[0]) / n,
        path = [];
    for (const line of lines) {
        if (path.length) path.push(null);
        for (const q of line.points) {
            const u0 = q[3],
                v0 = q[4];
            let [u, v, gv] = refine(g, u0, v0, hu, hv);
            // A refinement that leaves the cell (a near-tangent cut) keeps the contour point.
            if (!(Math.abs(u - u0) <= 2 * cu && Math.abs(v - v0) <= 2 * cv) || !Number.isFinite(gv)) [u, v] = [u0, v0];
            const p = el.F(u, v);
            path.push(p && p.every(Number.isFinite) ? [p[0], p[1], p[2], u, v] : null);
        }
    }
    return { path, F, G };
}

export default {
    type: 'intersection',
    provides: [],
    phase: 2,
    keys: ['of', 'color', 'width', 'dash', 'resolution'],
    normalize(o, v, ctx) {
        const { path } = ctx;
        if (!Array.isArray(o.of) || o.of.length !== 2 || !o.of.every((id) => typeof id === 'string') || o.of[0] === o.of[1])
            return v.fail(path + '.of', 'Name two different surfaces [A, B].');
        o.of.forEach((id, k) => v.ref(id, path + '.of[' + k + ']', 'surface'));
        // The pair rule needs the types of the referenced objects (ctx.typeOf, SCENE_CORE); else
        // it is checked when the scene is built.
        const typeOf = typeof ctx.typeOf === 'function' ? ctx.typeOf : null;
        if (typeOf) {
            const types = o.of.map((id) => typeOf(id));
            if (types.every((t) => objectType(t)) && !types.some(IMPLICIT))
                v.fail(path + '.of', 'Intersect a surface with a graph or a plane.');
        }
        let resolution = DEFAULT_RESOLUTION;
        if (o.resolution !== undefined) {
            const r = v.resolution(o.resolution, path + '.resolution');
            if (typeof r === 'number') resolution = r;
            else if (r !== undefined) v.fail(path + '.resolution', 'Use a number of steps ≥ 2.');
        }
        return {
            of: o.of.slice(),
            color: v.color(o.color, path + '.color', COLORS.intersection),
            width: widthValue(o.width, v, path + '.width') ?? 2,
            dash: v.dash(o.dash, path + '.dash'),
            resolution
        };
    },
    // Sampling both surfaces on the resolution² grid, contouring and the Newton steps cost about
    // eight level curves' contouring per cell (measured in Chromium).
    cost: (o) => ({ contour: 8 * o.resolution * o.resolution }),
    build(o, ctx) {
        // cap: the scene's play resolution while a parameter it depends on plays (lower hook).
        const state = { key: null, rev: 0, o, cap: null, value: { path: [], F: null, G: null } };
        const resolution = () => (state.cap ? Math.min(state.o.resolution, state.cap) : state.o.resolution);
        const compute = () => {
            const a = side(o.of[0], ctx),
                b = side(o.of[1], ctx),
                box = boxOf(ctx);
            if (!a || !b) return state.value;
            const key = [a.el.version, b.el.version, box ? box.join(',') : '', state.rev, resolution()].join('|');
            if (state.key !== key) {
                state.key = key;
                state.value = intersect(a, b, { resolution: resolution(), box, ctx });
            }
            return state.value;
        };
        // A standalone GL3D loaded first may still call test(context, sample).
        const viewQuery = (point, options) => ctx.view.isOccluded(point, options);
        const test = (context, s, isOccluded = viewQuery) => {
            const { F, G } = state.value;
            const hiddenOn = (S, uv) => {
                if (!S || S.spec.type === 'plane') return isOccluded(s.p);
                const w = uv ?? (S.def.paramsOf ? S.def.paramsOf(S.spec, s.p) : null);
                return isOccluded(s.p, { on: S.el, uv: w });
            };
            return hiddenOn(F, s.uv) && hiddenOn(G, null);
        };
        const el = ctx.view.create('polyline3d', [() => compute().path], {
            strokeColor: o.color,
            strokeWidth: o.width,
            dash: o.dash || 0,
            lineCap: 'round',
            zClip: ctx.curveClip(),
            occlusion: { test, opacity: 0.38 },
            tag: o.id
        });
        el.__sx = { state, compute, resolution, ids: o.of.slice() };
        // The pair rule when validation could not check it.
        const a = side(o.of[0], ctx),
            b = side(o.of[1], ctx);
        if (a && b && !a.def.implicit && !b.def.implicit) {
            el.__sx.error = 'Intersect a surface with a graph or a plane.';
            globalThis.console?.warn?.('SurfaceScene: ' + o.id + ': ' + el.__sx.error);
        }
        return el;
    },
    update(el, o) {
        el.__sx.state.o = o;
        el.__sx.state.rev++;
        el.setPath(() => el.__sx.compute().path);
        return el;
    },
    setZClip(el, o, zClip, ctx) {
        el.setAttribute({ zClip: ctx.curveClip() });
    },
    // While a parameter plays, at most n steps per axis (null: the object's own resolution).
    lower(el, o, n) {
        el.__sx.state.cap = Number.isFinite(n) && n > 0 ? n : null;
        el.setPath(() => el.__sx.compute().path);
    },
    inspect(el) {
        const { path } = el.__sx.compute(),
            points = path.filter(Boolean).map((q) => [q[0], q[1], q[2]]);
        return {
            resolution: el.__sx.resolution(),
            vertices: points.length,
            pieces: path.length ? path.filter((q) => q === null).length + 1 : 0,
            points,
            stats: { ...(el.occlusionStats || {}) },
            ...(el.__sx.error ? { error: el.__sx.error } : {})
        };
    }
};
