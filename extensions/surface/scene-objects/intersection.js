// Object type `intersection`: the curve where two surfaces of the scene meet (FEATURES §5.6),
// drawn as an occlusion-aware polyline3d.
//   {id, type: 'intersection', of: ['A', 'B'], color, width: 2, dash, resolution: 160}
// One side G must have `implicit` (a graph or a plane); the other side F is contoured in its own
// parameters: g(u, v) = G(F(u, v)) = 0 by marching triangles on a resolution² grid, with each
// crossing solved on its grid edge and checked against both surfaces. Two graphs of
// the same axis use the overlap of their domains; two planes give their line cut to the box.
// A point is hidden iff it is hidden on both surfaces (uv test on F; on G the uv test when G
// has params there, else the depth test). Recomputed when either surface's mesh version changes.
import { COLORS, widthValue, boxOf } from './common.js';
import { objectType } from './registry.js';
import { cross, dot3, normalize3, planeBasis, clipLineToBox } from '../geom3d.js';

const DEFAULT_RESOLUTION = 160;
const RESIDUAL = 1e-9;
// Coordinate subtraction and interpolation lose absolute precision away from the origin.
const roundoffAt = (...xs) => 32 * Number.EPSILON * Math.max(1, ...xs.map(Math.abs));
// Types with `implicit`: needed at validation time, where only the author's types are known.
const IMPLICIT = (type) => !!objectType(type)?.implicit;

function side(id, ctx) {
    const spec = ctx.spec(id),
        def = spec && objectType(spec.type),
        el = ctx.element(id);
    return spec && def && el ? { id, spec, def, el } : null;
}

function dominantAxis(vector) {
    const magnitudes = vector.map(Math.abs);
    return magnitudes.indexOf(Math.max(...magnitudes));
}

function planeLine(a, b, box, n) {
    const n1 = normalize3(a.spec.normal), n2 = normalize3(b.spec.normal);
    if (!box || !n1 || !n2) return [];
    // Subtract a multiple of n1 before crossing. This keeps the direction
    // perpendicular to n1 even when the normals nearly coincide. Ignore
    // roundoff from proportional normals relative to each component.
    const pivot = dominantAxis(n1),
        factor = n2[pivot] / n1[pivot],
        reduced = n2.map((x, i) => {
            const y = factor * n1[i];
            return Math.abs(x - y) <= 4 * Number.EPSILON * (Math.abs(x) + Math.abs(y)) ? 0 : x - y;
        }),
        d = cross(n1, reduced),
        direction = normalize3(d);
    if (!direction) return [];

    // Keep coordinate k of a point on the first plane. The other two coordinates
    // solve a 2 × 2 system whose largest available determinant is d[k].
    const k = dominantAxis(d),
        i = (k + 1) % 3, j = (k + 2) % 3,
        p = a.spec.point.slice(),
        delta = dot3(n2, b.spec.point.map((x, m) => x - p[m])) / d[k];
    p[i] -= n1[j] * delta;
    p[j] += n1[i] * delta;
    let range = clipLineToBox(p, direction, box);
    // Clip in the local square coordinates, using t as the third coordinate
    // to retain the interval already cut out by the box and the other plane.
    for (const { point, normal, size } of [a.spec, b.spec]) {
        if (!range || size === 'box') continue;
        const basis = planeBasis(normal),
            offset = p.map((x, m) => x - point[m]);
        range = clipLineToBox(
            [...basis.map((axis) => dot3(offset, axis)), 0],
            [...basis.map((axis) => dot3(direction, axis)), 1],
            [[-size, size], [-size, size], range]
        );
    }
    if (!range) return [];
    const path = [];
    for (let m = 0; m <= n; m++) {
        const t = range[0] + ((range[1] - range[0]) * m) / n,
            q = p.map((x, c) => x + t * direction[c]),
            da = dot3(n1, q.map((x, c) => x - a.spec.point[c])),
            db = dot3(n2, q.map((x, c) => x - b.spec.point[c]));
        const limit = RESIDUAL + roundoffAt(...q, ...a.spec.point, ...b.spec.point);
        if (!(Math.abs(da) <= limit && Math.abs(db) <= limit)) return [];
        path.push(q);
    }
    return path;
}

// Bracketed false position with bisection for slow convergence at a flat root.
// Staying on the edge also keeps a boundary crossing on the boundary. A sign
// change alone may be a jump or pole, so require a decrease in residual.
function root(g, u0, v0, u1, v1, a, b) {
    const scale = Math.max(Math.abs(a), Math.abs(b)),
        best = Math.min(Math.abs(a), Math.abs(b)),
        roundoff = roundoffAt(u0, v0, u1, v1, scale),
        target = Math.min(RESIDUAL, 1e-8 * scale, 0.5 * best) + roundoff;
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
        const t = i >= 3 && i % 2 ? (lo + hi) / 2 : lo + (hi - lo) * (a / (a - b)),
            u = u0 + t * (u1 - u0), v = v0 + t * (v1 - v0),
            y = g(u, v);
        if (Math.abs(y) <= target) return [u, v];
        if (!Number.isFinite(y) || !(lo < t && t < hi)) break;
        if ((a < 0) === (y < 0)) {
            lo = t;
            a = y;
        } else {
            hi = t;
            b = y;
        }
    }
    return null;
}

// Consume each undirected segment once. Trace open paths first, then closed loops.
function paths(nodes) {
    const path = [];
    function trace(node) {
        if (path.length) path.push(null);
        path.push(node.point);
        do {
            const next = node.links.values().next().value;
            node.links.delete(next);
            next.links.delete(node);
            node = next;
            path.push(node.point);
        } while (node.links.size === 1);
    }
    for (const node of nodes.values()) if (node?.links.size === 1) trace(node);
    for (const node of nodes.values()) while (node?.links.size) trace(node);
    return path;
}

// Use the same two triangles per cell as the surface mesh, but keep the parameter
// coordinates and residuals in double precision until the roots have been solved.
function section(el, equation, point, ur, vr, n) {
    const w = n + 1,
        axis = ([a, b]) => Float64Array.from({ length: w }, (_, i) => i === n ? b : a + ((b - a) * i) / n),
        U = axis(ur), V = axis(vr),
        z = new Float64Array(w * w),
        lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity],
        residual = (p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])
            ? equation(p[0], p[1], p[2]) : NaN,
        g = (u, v) => residual(el.F(u, v)),
        nodes = new Map();
    for (let j = 0; j < w; j++)
        for (let i = 0; i < w; i++) {
            const p = el.F(U[i], V[j]);
            z[j * w + i] = residual(p);
            if (!p) continue;
            for (let c = 0; c < 3; c++) {
                if (!Number.isFinite(p[c])) continue;
                if (p[c] < lo[c]) lo[c] = p[c];
                if (p[c] > hi[c]) hi[c] = p[c];
            }
        }
    const tolerance = hi.map((x, i) => 0.1 * (x - lo[i]));

    // An exact zero has one identity shared by all incident triangles. Other
    // crossings belong to a single grid edge. Cache failed refinements too.
    function crossing(i, j) {
        if (i > j) [i, j] = [j, i];
        const key = i * z.length + j;
        if (nodes.has(key)) return nodes.get(key);
        const u = U[i % w], v = V[Math.floor(i / w)],
            uv = i === j ? [u, v] : root(g, u, v, U[j % w], V[Math.floor(j / w)], z[i], z[j]),
            p = uv && point(...uv),
            node = p && { point: p, vertex: i === j, links: new Set() };
        nodes.set(key, node);
        return node;
    }
    function triangle(i, j, k) {
        const a = z[i], b = z[j], c = z[k];
        if (!(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c))) return;
        if (Math.min(a, b, c) > 0 || Math.max(a, b, c) < 0 || (a === 0 && b === 0 && c === 0)) return;
        const hits = [];
        function edge(l, r) {
            if (z[l] === 0) hits.push(crossing(l, l));
            else if (z[r] !== 0 && (z[l] < 0) !== (z[r] < 0)) hits.push(crossing(l, r));
        }
        edge(i, j);
        edge(j, k);
        edge(k, i);
        const [p, q] = hits;
        if (!p || !q || p.links.has(q)) return;
        const u = (p.point[3] + q.point[3]) / 2, v = (p.point[4] + q.point[4]) / 2,
            xyz = el.F(u, v),
            mid = residual(xyz);
        if (!Number.isFinite(mid)) return;
        // The implicit residual can be zero on either side of a jump in F.
        // Apply the surface mesh's midpoint test in all three coordinates.
        // On coarse cuts, distinguish smooth curvature from a jump: halving
        // the step should reduce a smooth arc's error by about a factor of 4.
        for (let c = 0; c < 3; c++) {
            const deviation = Math.abs(xyz[c] - (p.point[c] + q.point[c]) / 2);
            if (deviation === 0 || deviation < tolerance[c]) continue;
            for (const end of [p.point, q.point]) {
                const quarter = el.F((u + end[3]) / 2, (v + end[4]) / 2);
                if (!quarter || !(Math.abs(quarter[c] - (xyz[c] + end[c]) / 2) < deviation / 2)) return;
            }
        }
        // Two zero vertices alone can connect unrelated branches, e.g. across a
        // diagonal of x*y = 0. Keep a zero edge or a cut toward the third vertex.
        if (p.vertex && q.vertex && Math.abs(mid) > RESIDUAL && Math.sign(mid) === Math.sign(a + b + c)) return;
        p.links.add(q);
        q.links.add(p);
    }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * w + i;
            triangle(p, p + 1, p + w);
            triangle(p + 1, p + w + 1, p + w);
        }
    return paths(nodes);
}

/**
 * The intersection path ([x, y, z, u, v] or [x, y, z] entries, null between pieces) and the
 * hidden test, for the current state of the two surfaces.
 */
export function intersect(a, b, { resolution = DEFAULT_RESOLUTION, box = null, ctx = null } = {}) {
    const n = Math.max(2, Math.min(250, Math.round(resolution)));
    if (a.spec.type === 'plane' && b.spec.type === 'plane') {
        return { path: planeLine(a, b, box, n), F: null, G: null };
    }
    // G: the side with `implicit` (a plane before a graph; b before a); F: the other one.
    let F = a,
        G = b;
    if (!(b.def.implicit && (b.spec.type === 'plane' || a.spec.type !== 'plane'))) [F, G] = [b, a];
    if (!G.def.implicit) return { path: [], F, G };
    // An edge crossing a box face may have one endpoint beyond the drawn
    // plane. Bracket with the whole plane, then check the finite patch when
    // accepting each root. A plane without a box or size limit is unbounded.
    const imp = G.def.implicit(G.spec, ctx ?? { box: () => box }),
        equation = G.spec.type === 'plane' ? G.def.implicit({ ...G.spec, size: 'box' }) : imp,
        el = F.el;
    let [ur, vr] = el.paramRange();
    if (F.spec.type === 'graph' && G.spec.type === 'graph' && F.spec.axis === G.spec.axis) {
        const [gu, gv] = G.def.domain(G.spec);
        ur = [Math.max(ur[0], gu[0]), Math.min(ur[1], gu[1])];
        vr = [Math.max(vr[0], gv[0]), Math.min(vr[1], gv[1])];
        if (!(ur[0] < ur[1] && vr[0] < vr[1])) return { path: [], F, G };
    }
    const check = F.def.implicit?.(F.spec, ctx);
    const point = (u, v) => {
        const p = el.F(u, v);
        if (!p || !p.every(Number.isFinite)) return null;
        const limit = RESIDUAL + roundoffAt(...p, u, v);
        if (!(Math.abs(imp(...p)) <= limit)) return null;
        if (check && !(Math.abs(check(...p)) <= limit)) return null;
        return [...p, u, v];
    };
    return { path: section(el, equation, point, ur, vr, n), F, G };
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
    // Budget for both surfaces, tracing triangles and refining edge crossings.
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
