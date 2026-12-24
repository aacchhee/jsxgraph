// Object type `point`: a fixed point3d at [x, y, z], or a glider on a surface of the scene
// ({on: surfaceId, uv: [u, v]}; uv defaults to the middle of the surface's parameter range).
// Points are the scene's answer: answer().points[id] = [x, y, z].
//   {id, type: 'point', at: [x, y, z] | {on: 'surfaceId', uv: [u, v]}, name: '', color}
import { COLORS } from './common.js';

function boundedUV(surface, uv) {
    return surface.paramRange().map(([lo, hi], i) =>
        uv ? Math.min(hi, Math.max(lo, uv[i])) : (lo + hi) / 2
    );
}

// Older answers contain only XYZ. Start the core's local search near the saved
// point in space, since the current glider may be on an entirely different sheet.
function recoverUV(surface, p) {
    if (surface.kind !== 'parametric') return p.slice(0, 2);
    const { positions, params } = surface.mesh();
    let nearest = -1, distance = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
        const d = (positions[i] - p[0]) ** 2 + (positions[i + 1] - p[1]) ** 2 + (positions[i + 2] - p[2]) ** 2;
        if (d < distance) {
            nearest = i / 3;
            distance = d;
        }
    }
    if (nearest < 0) return null;
    const uv = surface.paramRange().map(([lo, hi], i) => lo + (hi - lo) * params[2 * nearest + i]);
    surface.projectCoords(p, uv);
    return boundedUV(surface, uv);
}

function place(el, uv, xyz) {
    // Point3D passes these parameters to projectCoords on the next board update.
    el.position = uv.slice();
    el.setPosition(xyz, true);
}

export default {
    type: 'point',
    provides: ['point'],
    phase: 1,
    keys: ['at', 'name', 'color'],
    normalize(o, v, { path }) {
        let name = '';
        if (o.name !== undefined) {
            if (typeof o.name !== 'string' || o.name.length > 32) v.fail(path + '.name', 'Use a short name.');
            else name = o.name;
        }
        const c = v.color(o.color, path + '.color', COLORS.point);
        if (v.isObject(o.at)) {
            v.unknownKeys(o.at, ['on', 'uv'], path + '.at');
            if (typeof o.at.on !== 'string') return v.fail(path + '.at.on', 'Name the surface the point lies on.');
            let uv = null;
            if (o.at.uv !== undefined) {
                if (!Array.isArray(o.at.uv) || o.at.uv.length !== 2) v.fail(path + '.at.uv', 'Use [u, v].');
                else uv = o.at.uv.map((x, k) => v.constant(x, path + '.at.uv[' + k + ']'));
            }
            v.ref(o.at.on, path + '.at.on', 'surface');
            return { on: o.at.on, uv, name, color: c };
        }
        return { at: v.triple(o.at, path + '.at'), name, color: c };
    },
    bounds(o, add) {
        if (o.at) add(o.at);
    },
    build(o, ctx) {
        const surface = o.on ? ctx.element(o.on) : null,
            uv = surface && boundedUV(surface, o.uv),
            xyz = surface ? surface.F(...uv) : o.at;
        const el = ctx.view.create('point3d', surface ? [...xyz, surface] : xyz, {
            name: o.name,
            withLabel: !!o.name,
            label: { display: 'internal', parse: false, fontSize: 14, strokeColor: '#1d2733', offset: [8, 8] },
            size: 4,
            face: 'o',
            gradient: null,
            fillColor: o.color,
            strokeColor: '#ffffff',
            strokeWidth: 2,
            highlight: false,
            fixed: !surface,
            layer: 9
        });
        ctx.G.occlude(el, { hiddenFill: 'none', hiddenStroke: o.color, hiddenStrokeWidth: 1.5, tag: o.id });
        if (surface) place(el, uv, xyz);
        return el;
    },
    update(el, o, ctx) {
        // The authored uv is an initial value. Keep the user's parameters as
        // the surface changes, clamped to its new domain.
        if (!o.on) el.setPosition(o.at, true);
        else {
            const uv = boundedUV(el.slide, el.position);
            place(el, uv, el.slide.F(...uv));
        }
        return el;
    },
    inspect(el, o) {
        return { xyz: this.answer(el, o), occluded: !!el.occluded, glider: !!el.slide };
    },
    answer(el) {
        const c = el.coords;
        return [c[1] / c[0], c[2] / c[0], c[3] / c[0]];
    },
    restore(el, o, p, savedUV) {
        if (!el.slide || el.visProp.fixed || !Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return false;
        const uv = savedUV === undefined ? recoverUV(el.slide, p) : savedUV;
        if (!Array.isArray(uv) || uv.length !== 2 || !uv.every(Number.isFinite)) return false;
        if (boundedUV(el.slide, uv).some((value, i) => value !== uv[i])) return false;
        // A local minimum, an off-surface XYZ or an inconsistent UV is not a restore.
        const xyz = el.slide.F(...uv);
        if (!xyz.every((value, i) => Math.abs(value - p[i]) <= 1e-6)) return false;
        place(el, uv, xyz);
        return true;
    }
};
