// Object type `levels`: level curves of a surface of the scene (contour3d), on the surface, on
// the floor of the box or both. Floor copies fade where the surface hides them.
//   {id, type: 'levels', of: 'surfaceId', levels: 12 | [z1, z2, …], on: 'surface' | 'floor' | 'both',
//    color: 'ramp' | css}
import { COLORS, FULL_CELLS } from './common.js';

// A count keeps its heights while the clip slider moves: they come from the authored clip or the
// surface, and the current clip only removes levels.
const heights = (o, ctx) =>
    Array.isArray(o.levels)
        ? o.levels
        : (lo, hi) => {
              const range = Array.isArray(ctx.authoredClip) ? ctx.authoredClip : ctx.element(o.of).mesh().zRange;
              if (!range) return [];
              return ctx.G.contour.levelsFor(...range, o.levels).filter((z) => z >= lo && z < hi);
          };

export default {
    type: 'levels',
    provides: [],
    phase: 1,
    keys: ['of', 'levels', 'on', 'color'],
    normalize(o, v, { path }) {
        if (typeof o.of !== 'string') v.fail(path + '.of', 'Name the surface whose levels are drawn.');
        else v.ref(o.of, path + '.of', 'surface');
        let levels = 12;
        if (Array.isArray(o.levels)) {
            const z = o.levels.map((x, k) => v.constant(x, path + '.levels[' + k + ']'));
            if (!z.length || z.length > 64) v.fail(path + '.levels', 'Use 1 to 64 levels.');
            else levels = z.slice().sort((a, b) => a - b);
        } else if (o.levels !== undefined) {
            if (typeof o.levels !== 'number' || !(o.levels >= 1 && o.levels <= 64))
                v.fail(path + '.levels', 'Use a number of levels between 1 and 64 or a list of heights.');
            else levels = Math.round(o.levels);
        }
        let on = 'surface';
        if (o.on !== undefined) {
            if (!['surface', 'floor', 'both'].includes(o.on)) v.fail(path + '.on', "Use 'surface', 'floor' or 'both'.");
            else on = o.on;
        }
        return { of: o.of, levels, on, color: v.color(o.color, path + '.color', COLORS.levels, { ramp: true }) };
    },
    // Each level contours its surface's grid, at full resolution at most, once per position drawn.
    cost(o) {
        const count = Array.isArray(o.levels) ? o.levels.length : o.levels;
        return { contour: count * (o.on === 'both' ? 2 : 1) * FULL_CELLS };
    },
    build(o, ctx) {
        return ctx.view.create('contour3d', [ctx.element(o.of)], {
            levels: heights(o, ctx),
            position: o.on,
            colorMap: o.color === 'ramp' ? 'ramp' : null,
            ...(o.color === 'ramp' ? {} : { strokeColor: o.color }),
            tag: o.id
        });
    },
    update(el, o, ctx) {
        // The curves follow the surface's version by themselves; only the levels may change.
        el.setAttribute({ levels: heights(o, ctx) });
        return el;
    },
    inspect(el) {
        const sum = (list, k) => list.reduce((acc, c) => acc + (c.occlusionStats?.[k] || 0), 0);
        return {
            levels: el.levels.slice(),
            surface: { visible: sum(el.curves.surface, 'visible'), hidden: sum(el.curves.surface, 'hidden') },
            floor: { visible: sum(el.curves.floor, 'visible'), hidden: sum(el.curves.floor, 'hidden') }
        };
    }
};
