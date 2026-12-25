// SurfaceScene object types (C12, FEATURES §2): one module per type, registered here.
//
// scene-spec.js validates every object through the `normalize` of its type and scene.js builds,
// updates, inspects and disposes it through the same definition, so a new object type is one new
// module plus one line below. Type modules are import-safe (A1.7): `normalize` and `bounds` are
// pure; `build` and the other hooks receive the view and read JXG only when they run.
//
// ---------------------------------------------------------------------------------- contract
// A type definition is a plain object:
//
//   type: string                  the spec's `type` value (unique)
//   provides: string[]            reference kinds the object satisfies: 'surface' (graph,
//                                 parametric, cylindrical, spherical, plane), 'field' (a graph
//                                 z = f(x, y)), 'curve', 'point', 'plane'
//   phase: number                 build order: all objects of phase 0 are built before phase 1,
//                                 and so on; spec order within a phase (default 1). A type that
//                                 references other objects takes a larger phase than every type
//                                 it may reference (FEATURES §2: 0 surfaces, 1 curves, points,
//                                 vectors, levels, lines, 2 derived objects).
//   Hooks are called as methods of the definition (`this` is the definition).
//   kinds?(o) → string[]          reference kinds of one compiled object when they depend on its
//                                 fields (graph: 'field' only for axis 'z'); default `provides`.
//                                 References to an object that failed to compile use `provides`.
//   keys: string[]                allowed properties besides `id` and `type`
//   normalize(o, v, ctx)          pure. Validates the author's object `o` and returns the compiled
//                                 fields (merged after {id, type}) or undefined. Report problems
//                                 with v.fail(path, message); never throw. `v` (validators, owned by
//                                 scene-spec.js): fail, isObject, unknownKeys(object, allowed, path),
//                                 constant(value, path), range(value, path), triple(value, path),
//                                 expression(value, variables, path) → {f, text, source},
//                                 resolution(value, path, {pair}), opacity(value, path),
//                                 color(value, path, fallback, {ramp}), dash(value, path),
//                                 ref(id, path, kind = 'surface') (checked once every object is
//                                 known). ctx = {path: 'objects[i]', index: i, surfaceIndex: number of
//                                 surface objects before this one in the spec}.
//   bounds?(o, add, ctx)          pure. Calls add([x, y, z]) for samples of the object (the auto
//                                 box); ctx = {N: 48, extend(k, lo, hi)} (extend widens axis k).
//   cost?(o) → {vertices?, contour?}
//                                 pure. The most work the object can cause, summed against the
//                                 spec budget (scene-spec.js BUDGET): mesh vertices (surfaces at
//                                 full resolution, which the resolution control and shared links
//                                 can set) and grid cells contoured (levels, intersections). A type
//                                 whose work grows with its fields must have it; default none.
//   build(o, ctx) → element|null  creates the View3D element(s). ctx (SceneContext):
//                                 {view, board, JXG, G (JXG.GL3D), element(id) → element|null,
//                                  spec(id) → compiled object, zClip (current scene clip),
//                                  resolution (current scene resolution), curveClip() →
//                                  [lo, hi]|false, tr, fmt}
//   update?(el, o, ctx, prev) → element
//                                 the compiled object changed (a parameter it uses moved, U1):
//                                 bring `el` up to date and return it (or a replacement). Without
//                                 update the object is static.
//   setResolution?(el, o, n, ctx) / setZClip?(el, o, zClip, ctx) / setOpacity?(el, o, a, ctx)
//                                 scene controls; a type without the hook ignores the control
//                                 (setOpacity defaults to strokeOpacity + fillOpacity).
//   lower?(el, o, n|null, ctx)     while a parameter the object depends on plays: compute at
//                                 most n steps per axis (null: back to its own resolution).
//                                 Surfaces are lowered through setResolution instead.
//   inspect?(el, o, ctx) → object extra fields of inspect().objects[id] (besides type, visible)
//   answer?(el, o) → [x, y, z]    the object is part of answer().points (points)
//   restore?(el, o, p, uv) → boolean  restore this object's XYZ and optional glider parameters
//   dispose?(el, o, ctx)          scene destroy, before the board is freed
//
//   Geometry hooks (FEATURES §2, §5), read by other types (intersection, normal, frame):
//   domain?(o, ctx) → [[u0, u1], [v0, v1]]   parameter domain of a surface type
//   map?(o, ctx) → (u, v) => [x, y, z]       its parametrisation (planes need ctx for the box)
//   uvWrap?(o, ctx) → {u, v}                 its seams: 'none' | 'periodic' | 'flip' (§5.3)
//   implicit?(o, ctx) → (x, y, z) => number  zero set = the surface, NaN outside its drawn part
//                                            (graph, plane): one side of an `intersection`
//   paramsOf?(o, p) → [u, v]                 world params of a point on the surface (graph)
//   path?(o, ctx) → (t) => [x, y, z]         a curve's r(t) (a curve on a surface needs ctx);
//   range?(o) → [t0, t1]                     its parameter range (`frame`)
//
//   Normalize context (SCENE_CORE may add): typeOf(id) → the author's type of another object,
//   object(id) → its author's object. Types use them when present (intersection pair rule,
//   normal at a point) and check the same rule when the scene is built otherwise.
//
// Default colours: the k-th surface (surfaceIndex k) is 'ramp' for k = 0, else
// SURFACE_PALETTE[(k − 1) % 6] (common.js defaultSurfaceColor); an explicit colour wins.
import graph from './graph.js';
import parametric from './parametric.js';
import cylindrical from './cylindrical.js';
import spherical from './spherical.js';
import plane from './plane.js';
import curve from './curve.js';
import vector from './vector.js';
import point from './point.js';
import levels from './levels.js';
import line from './line.js';
import intersection from './intersection.js';
import gradient from './gradient.js';
import normal from './normal.js';
import frame from './frame.js';
import { TYPES, objectType } from './registry.js';

// The six original types first (their order is part of the error messages), new types after.
const definitions = [graph, parametric, curve, vector, point, levels, cylindrical, spherical, plane, line, intersection, gradient, normal, frame];
for (const d of definitions) if (!TYPES.has(d.type)) TYPES.set(d.type, d);

/** Type name → definition, in registration order. */
export { TYPES, objectType };

/** The registered type names, in registration order (used in error messages). */
export const OBJECT_TYPES = [...TYPES.keys()];

/** Reference kinds as they read in error messages ('The object “S” is not a surface.'). */
export const KIND_NAMES = Object.freeze({
    surface: 'a surface',
    field: 'a graph z = f(x, y)',
    curve: 'a curve',
    point: 'a point',
    plane: 'a plane'
});

/** The reference kinds of an object of type `name`; `compiled` (optional) refines them via `kinds`. */
export function kindsOf(name, compiled) {
    const d = objectType(name);
    if (!d) return [];
    if (compiled && typeof d.kinds === 'function') return d.kinds(compiled);
    return Array.isArray(d.provides) ? d.provides : [];
}

/** Does an object of type `name` satisfy reference kind `kind` (e.g. 'surface')? */
export function provides(name, kind) {
    const d = objectType(name);
    return !!d && Array.isArray(d.provides) && d.provides.includes(kind);
}
