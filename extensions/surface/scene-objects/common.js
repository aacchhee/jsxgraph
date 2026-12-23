// Shared pieces of the SurfaceScene object types (scene-objects/index.js). Import-safe and pure
// except where a function receives the view.
import { detectWrap, MAX_STEPS } from '../gl3d/mesh.js';

/** Sample count per axis of the auto box (scene.js autoBox). */
export const BOUNDS_N = 48;

/** Default colours of the 2nd, 3rd, … surface of a scene with several surfaces (FEATURES §5.1). */
export const SURFACE_PALETTE = Object.freeze(['#e08a3c', '#9467bd', '#c9534f', '#4aa36c', '#4f7cc4', '#8c8c3a']);

/** Default colours of the non-surface types. */
export const COLORS = {
    curve: '#a10e48',
    vector: '#16304f',
    point: '#db285d',
    levels: '#14385c',
    line: '#16304f',
    intersection: '#a10e48',
    gradient: '#c9534f',
    normal: '#16304f'
};

/** Opacity of hidden arrow parts (vectors, gradients, normals, frames): ≤ 0.35 (FEATURES §9). */
export const ARROW_HIDDEN_OPACITY = 0.3;

/**
 * The default colour of the surface with index `surfaceIndex` (0-based, spec order, every type
 * that provides 'surface'): 'ramp' for the first, then SURFACE_PALETTE in turn (FEATURES §5.1).
 */
export function defaultSurfaceColor(surfaceIndex) {
    const k = Number(surfaceIndex) || 0;
    return k < 1 ? 'ramp' : SURFACE_PALETTE[(k - 1) % SURFACE_PALETTE.length];
}

/** add() every finite sample of a parametric map (u, v) → [x, y, z] on an (N+1)² grid. */
export function sampleSurface(map, [u0, u1], [v0, v1], add, N = BOUNDS_N) {
    for (let i = 0; i <= N; i++)
        for (let j = 0; j <= N; j++) {
            const u = u0 + ((u1 - u0) * i) / N,
                v = v0 + ((v1 - v0) * j) / N;
            add(map(u, v));
        }
}

const SEAMS = ['none', 'periodic', 'flip'];

/** `seam`: 'auto' | 'none' | {u, v} with 'none' | 'periodic' | 'flip' (FEATURES §5.3). */
export function seamValue(value, v, path, fallback = 'auto') {
    if (value === undefined) return fallback;
    if (value === 'auto' || value === 'none') return value;
    if (v.isObject(value)) {
        const keys = Object.keys(value);
        if (keys.every((k) => k === 'u' || k === 'v') && keys.every((k) => SEAMS.includes(value[k])))
            return { u: value.u ?? 'none', v: value.v ?? 'none' };
    }
    return v.fail(path, "Use 'auto', 'none' or {u, v} with 'none', 'periodic' or 'flip'.");
}

/**
 * The keys and compiled fields every surface type shares: opacity, color (default by
 * surfaceIndex), backColor (null), colorRange (null = the surface's own z range), resolution
 * (null = the scene's) and, with `seam`, the seam ('auto' by default).
 */
export const SURFACE_KEYS = ['opacity', 'color', 'backColor', 'colorRange', 'resolution'];
export function surfaceFields(o, v, { path, surfaceIndex }, { seam = false } = {}) {
    const out = {
        opacity: v.opacity(o.opacity, path + '.opacity'),
        color: v.color(o.color, path + '.color', defaultSurfaceColor(surfaceIndex), { ramp: true }),
        backColor: o.backColor === undefined || o.backColor === null ? null : v.color(o.backColor, path + '.backColor', null),
        colorRange: o.colorRange === undefined || o.colorRange === null ? null : v.range(o.colorRange, path + '.colorRange'),
        resolution: o.resolution === undefined ? null : v.resolution(o.resolution, path + '.resolution', { pair: true })
    };
    if (seam) out.seam = seamValue(o.seam, v, path + '.seam');
    return out;
}

/** A stroke width: default 2, (0, 20]. */
export function widthValue(value, v, path, fallback = 2) {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !(value > 0 && value <= 20)) return v.fail(path, 'Use a width between 0 and 20.');
    return value;
}

/** A label: '' by default, a string of at most `max` characters. */
export function nameValue(value, v, path, max = 32) {
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.length > max) return v.fail(path, 'Use a short name.');
    return value;
}

/**
 * The seams of a compiled surface whose type has `map` and `domain` (FEATURES §5.3): its
 * `seam` value, with 'auto' detected from the map (gl3d/mesh.js detectWrap).
 */
export function uvWrapOf(def, o, ctx) {
    const seam = o.seam ?? 'none';
    if (seam === 'none') return { u: 'none', v: 'none' };
    if (typeof seam === 'object') return { u: seam.u, v: seam.v };
    const [ur, vr] = def.domain(o, ctx);
    return detectWrap(def.map(o, ctx), ur, vr);
}

/** Cells of a full-resolution surface grid (MAX_STEPS² cells, (MAX_STEPS + 1)² vertices). */
export const FULL_CELLS = MAX_STEPS * MAX_STEPS;

/** Surface hooks shared by every glsurface3d-backed type (graph, parametric, …). */
export const surfaceHooks = {
    // At full resolution, which the resolution control and shared links can set (scene-spec.js BUDGET).
    cost: () => ({ vertices: (MAX_STEPS + 1) ** 2 }),
    setResolution(el, o, n) {
        el.setAttribute({ resolution: n });
    },
    setZClip(el, o, zClip) {
        el.setAttribute({ zClip });
    },
    setOpacity(el, o, a) {
        el.setAttribute({ fillOpacity: a });
    },
    inspect(el) {
        const m = el.mesh();
        return {
            vertices: m.positions.length / 3,
            opacity: Number(el.evalVisProp('fillopacity')),
            zClip: el.evalVisProp('zclip'),
            color: el.visProp.colormap,
            backColor: el.evalVisProp('backcolor') ?? null,
            colorRange: el.style().colorRange.slice(),
            wrap: { ...el.uvWrap() }
        };
    }
};

/** glsurface3d attributes of a compiled surface object in the scene's current state. */
export function surfaceAttrs(o, ctx) {
    return {
        name: o.id,
        resolution: o.resolution ?? ctx.resolution,
        colorMap: o.color,
        colorRange: o.colorRange ?? 'auto',
        backColor: o.backColor ?? null,
        seam: o.seam ?? 'none',
        fillOpacity: o.opacity,
        zClip: ctx.zClip
    };
}

/** Brings a glsurface3d up to date with a re-compiled object: data and colour attributes. */
export function updateSurface(el, o, parents) {
    el.setAttribute({
        colorMap: o.color,
        colorRange: o.colorRange ?? 'auto',
        backColor: o.backColor ?? null,
        seam: o.seam ?? 'none'
    });
    el.setData(parents);
    return el;
}

/** The scene box: ctx.box() (SCENE_CORE) or the view's bbox3D. */
export function boxOf(ctx) {
    const b = typeof ctx?.box === 'function' ? ctx.box() : ctx?.view?.bbox3D;
    return b ? b.map((r) => [Number(r[0]), Number(r[1])]) : null;
}

/** [X, Y, Z] of a map (u, v) → [x, y, z], sharing one evaluation per (u, v) (glsurface3d parents). */
export function splitMap(map) {
    let lu = NaN,
        lv = NaN,
        last = null;
    const at = (u, v) => {
        if (u !== lu || v !== lv || !last) {
            lu = u;
            lv = v;
            last = map(u, v) || [NaN, NaN, NaN];
        }
        return last;
    };
    return [(u, v) => at(u, v)[0], (u, v) => at(u, v)[1], (u, v) => at(u, v)[2]];
}

/** A function that never throws (a throw counts as NaN). */
export function safe(f) {
    return (...args) => {
        try {
            return f(...args);
        } catch (e) {
            return NaN;
        }
    };
}
