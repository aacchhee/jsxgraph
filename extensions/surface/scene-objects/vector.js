// Object type `vector`: an arrow from `at` along `v`, drawn as an occlusion-aware arrow3d (the
// shaft's hidden part and the head fade when hidden), with an optional label at the tip.
//   {id, type: 'vector', at: [x, y, z] = [0, 0, 0], v: [a, b, c], color, name: '' (≤ 16 chars)}
import { COLORS, ARROW_HIDDEN_OPACITY, nameValue } from './common.js';

/** inspect() fields of an arrow3d: {from, to, occluded: {tail, tip}}. */
export function arrowInfo(el, tailOptions = {}) {
    const from = el.start(),
        to = el.tip();
    return {
        from: from ? from.slice() : null,
        to: to ? to.slice() : null,
        occluded: {
            tail: !!from && !!el.view.isOccluded(from, tailOptions),
            tip: !!to && !!el.tipOccluded()
        }
    };
}

export default {
    type: 'vector',
    provides: [],
    phase: 1,
    keys: ['at', 'v', 'color', 'name'],
    normalize(o, v, { path }) {
        return {
            at: o.at === undefined ? [0, 0, 0] : v.triple(o.at, path + '.at'),
            v: v.triple(o.v, path + '.v'),
            color: v.color(o.color, path + '.color', COLORS.vector),
            name: nameValue(o.name, v, path + '.name', 16) ?? ''
        };
    },
    bounds(o, add) {
        add(o.at);
        add(o.at.map((a, k) => a + o.v[k]));
    },
    build(o, ctx) {
        return ctx.view.create('arrow3d', [o.at, o.v], {
            mode: 'vector',
            strokeColor: o.color,
            strokeWidth: 2,
            occlusion: { opacity: ARROW_HIDDEN_OPACITY },
            name: o.name,
            tag: o.id
        });
    },
    update(el, o) {
        el.from = o.at;
        el.to = o.v;
        return el;
    },
    inspect(el) {
        return arrowInfo(el);
    }
};
