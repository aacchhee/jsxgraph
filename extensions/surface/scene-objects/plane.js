// Object type `plane`: the plane through `point` with normal `normal`, cut to the scene box
// (FEATURES §5.6), drawn as a glsurface3d over a fan of the convex cut polygon: u ∈ [0, 1] runs
// from the centroid to the boundary, v ∈ [0, n] along the n edges (periodic seam in v).
//   {id, type: 'plane', point: [x, y, z], normal: [a, b, c], size: 'box' | s (the square of
//    half-side s centred at point, also cut to the box), color, opacity, backColor, colorRange,
//    resolution: [nu, nv] (default [2, 8·edges]; the scene resolution control does not apply)}
// A plane that misses the box is an empty element (inspect vertices 0). Kinds: surface, plane.
import { surfaceHooks, surfaceAttrs, surfaceFields, updateSurface, splitMap, boxOf, SURFACE_KEYS } from './common.js';
import { clipPlaneToBox, planeSquare, planeBasis, fanMap, normalize3, polygonArea, dot3 } from '../geom3d.js';

/** The cut polygon of a compiled plane in the box, or null. */
export function planePolygon(o, box) {
    if (!box) return null;
    return o.size === 'box' ? clipPlaneToBox(o.point, o.normal, box) : planeSquare(o.point, o.normal, o.size, box);
}

// At least two steps per edge. For the bilinear fan map the midpoint error
// on a cell diagonal is at most 1/(4·nu·stepsPerEdge) of the coordinate span.
// With nu >= 2 this stays below the mesh sampler's 10% jump threshold.
function fanSteps(resolution, edges) {
    if (typeof resolution === 'number') resolution = [resolution, resolution];
    if (!Array.isArray(resolution)) return [2, 8 * edges];
    return [resolution[0], Math.max(2 * edges, resolution[1])];
}

const EMPTY = () => NaN;

export default {
    type: 'plane',
    provides: ['surface', 'plane'],
    phase: 0,
    keys: ['point', 'normal', 'size', ...SURFACE_KEYS, 'seam'],
    normalize(o, v, ctx) {
        const { path } = ctx,
            point = v.triple(o.point ?? [0, 0, 0], path + '.point'),
            normal = v.triple(o.normal, path + '.normal');
        if (normal && !normalize3(normal)) v.fail(path + '.normal', 'Use a non-zero normal.');
        let size = 'box';
        if (o.size !== undefined && o.size !== 'box') {
            const s = typeof o.size === 'number' || typeof o.size === 'string' ? v.constant(o.size, path + '.size') : undefined;
            if (!(s > 0)) v.fail(path + '.size', "Use 'box' or a positive number.");
            else size = s;
        }
        return { point, normal, size, ...surfaceFields(o, v, ctx, { seam: true }) };
    },
    /** The cut polygon, the fan map and the domain for the scene's box. */
    geometry(o, ctx) {
        const polygon = planePolygon(o, boxOf(ctx));
        return polygon
            ? { polygon, map: fanMap(polygon), domain: [[0, 1], [0, polygon.length]] }
            : { polygon: null, map: () => [NaN, NaN, NaN], domain: [[0, 1], [0, 1]] };
    },
    domain(o, ctx) {
        return this.geometry(o, ctx).domain;
    },
    map(o, ctx) {
        return this.geometry(o, ctx).map;
    },
    uvWrap: () => ({ u: 'none', v: 'periodic' }),
    /**
     * n̂·(p − point), NaN outside the drawn part (the box; with a size, also the square).
     * Without a box (no ctx) the whole plane counts.
     */
    implicit(o, ctx) {
        const n = normalize3(o.normal),
            box = boxOf(ctx),
            basis = o.size === 'box' ? null : planeBasis(o.normal),
            tol = box ? 1e-9 * Math.hypot(...box.map((r) => r[1] - r[0])) : 0,
            p0 = o.point;
        return (x, y, z) => {
            const p = [x, y, z],
                d = [x - p0[0], y - p0[1], z - p0[2]];
            if (box && !p.every((c, k) => c >= box[k][0] - tol && c <= box[k][1] + tol)) return NaN;
            if (basis && (Math.abs(dot3(d, basis[0])) > o.size + tol || Math.abs(dot3(d, basis[1])) > o.size + tol)) return NaN;
            return dot3(n, d);
        };
    },
    bounds(o, add) {
        add(o.point);
    },
    parents(o, ctx) {
        const { polygon, map, domain } = this.geometry(o, ctx);
        if (!polygon) return [EMPTY, EMPTY, EMPTY, ...domain];
        const coords = splitMap(map);
        // On an almost axis-aligned cut, rounding can exceed 10% of one
        // coordinate's tiny span. Hold that coordinate constant only if the
        // differences are roundoff-sized and disappear in the Float32 mesh.
        for (const [k, x] of polygon[0].entries()) {
            const tol = 32 * Number.EPSILON * Math.abs(x);
            if (polygon.every((p) => Math.abs(p[k] - x) <= tol && Math.fround(p[k]) === Math.fround(x)))
                coords[k] = () => x;
        }
        return [...coords, ...domain];
    },
    resolution(o, ctx) {
        const polygon = planePolygon(o, boxOf(ctx));
        if (!polygon) return [1, 1];
        const edges = polygon.length, [nu, nv] = fanSteps(o.resolution, edges);
        // Equal whole subdivisions put a sample at every corner. Round down
        // to stay within the requested budget, even at the maximum resolution.
        return [nu, edges * Math.floor(nv / edges)];
    },
    build(o, ctx) {
        return ctx.view.create('glsurface3d', this.parents(o, ctx), {
            ...surfaceAttrs(o, ctx),
            resolution: this.resolution(o, ctx),
            seam: o.seam === 'none' ? 'none' : { u: 'none', v: 'periodic' },
            wire: { visible: false }
        });
    },
    update(el, o, ctx) {
        // setData builds immediately, even while the board is suspended.
        el.setAttribute({ resolution: this.resolution(o, ctx) });
        return updateSurface(el, { ...o, seam: o.seam === 'none' ? 'none' : { u: 'none', v: 'periodic' } }, this.parents(o, ctx));
    },
    ...surfaceHooks,
    // A plane keeps its own resolution (it is flat).
    setResolution() {},
    // The polygon may change with a parameter. Each box face contributes at
    // most one edge. A finite square can contribute another four.
    cost(o) {
        const [nu, nv] = fanSteps(o.resolution, o.size === 'box' ? 6 : 10);
        return { vertices: (nu + 1) * (nv + 1) };
    },
    inspect(el, o, ctx) {
        const polygon = planePolygon(o, boxOf(ctx));
        return {
            ...surfaceHooks.inspect(el),
            vertices: polygon ? el.mesh().positions.length / 3 : 0,
            polygon: polygon ? polygon.map((p) => p.slice()) : null,
            area: polygon ? polygonArea(polygon) : 0
        };
    }
};
