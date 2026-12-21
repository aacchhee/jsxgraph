// Object type `point`: a fixed point3d at [x, y, z], or a glider on a surface of the scene
// ({on: surfaceId, uv: [u, v]}; uv defaults to the middle of the surface's parameter range).
// Points are the scene's answer: answer().points[id] = [x, y, z].
//   {id, type: 'point', at: [x, y, z] | {on: 'surfaceId', uv: [u, v]}, name: '', color}
import { COLORS } from './common.js';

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
    position(o, surface) {
        if (!surface) return o.at;
        const [[u0, u1], [v0, v1]] = surface.paramRange(),
            uv = o.uv ?? [(u0 + u1) / 2, (v0 + v1) / 2];
        return surface.F(uv[0], uv[1]);
    },
    build(o, ctx) {
        const surface = o.on ? ctx.element(o.on) : null,
            xyz = this.position(o, surface);
        return ctx.view.create('point3d', surface ? [...xyz, surface] : xyz, {
            name: o.name,
            withLabel: !!o.name,
            label: { display: 'internal', fontSize: 14, strokeColor: '#1d2733', offset: [8, 8] },
            size: 4,
            face: 'o',
            gradient: null,
            fillColor: o.color,
            strokeColor: '#ffffff',
            strokeWidth: 2,
            highlight: false,
            fixed: !surface,
            layer: 9,
            occlusion: { hiddenFill: 'none', hiddenStroke: o.color, hiddenStrokeWidth: 1.5, tag: o.id }
        });
    },
    update(el, o, ctx) {
        // A fixed point moves to its new position; a glider keeps the position the user chose.
        if (!o.on) el.setPosition(o.at, true);
        return el;
    },
    inspect(el, o) {
        return { xyz: this.answer(el, o), occluded: !!el.occluded, glider: !!el.slide };
    },
    answer(el) {
        const c = el.coords;
        return [c[1] / c[0], c[2] / c[0], c[3] / c[0]];
    },
    restore(el, o, p) {
        if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || el.visProp.fixed) return false;
        el.setPosition(p, true);
        return true;
    }
};
