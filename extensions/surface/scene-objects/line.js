// Object type `line`: the line p + t·d (FEATURES §5.6), drawn as an occlusion-aware polyline3d
// (depth test). Without `range` it is cut to the scene box; outside the box nothing is drawn.
//   {id, type: 'line', point: [x, y, z], direction: [a, b, c], range?: [t0, t1], color, width: 2, dash}
import { COLORS, widthValue, boxOf } from './common.js';
import { clipLineToBox, normalize3 } from '../geom3d.js';

const SAMPLES = 129;

/** [t0, t1] of a compiled line in the box (its own range, else the box cut), or null. */
export function lineRange(o, box) {
    if (o.range) return o.range.slice();
    return box ? clipLineToBox(o.point, o.direction, box) : null;
}

function path(o, ctx) {
    const r = lineRange(o, boxOf(ctx));
    if (!r) return [];
    const out = [];
    for (let i = 0; i < SAMPLES; i++) {
        const t = r[0] + ((r[1] - r[0]) * i) / (SAMPLES - 1);
        out.push([0, 1, 2].map((k) => o.point[k] + t * o.direction[k]));
    }
    return out;
}

export default {
    type: 'line',
    provides: [],
    phase: 1,
    keys: ['point', 'direction', 'range', 'color', 'width', 'dash'],
    normalize(o, v, { path: at }) {
        const point = v.triple(o.point ?? [0, 0, 0], at + '.point'),
            direction = v.triple(o.direction, at + '.direction');
        if (direction && !normalize3(direction)) v.fail(at + '.direction', 'Use a non-zero direction.');
        return {
            point,
            direction,
            range: o.range === undefined ? null : v.range(o.range, at + '.range'),
            color: v.color(o.color, at + '.color', COLORS.line),
            width: widthValue(o.width, v, at + '.width') ?? 2,
            dash: v.dash(o.dash, at + '.dash')
        };
    },
    bounds(o, add) {
        add(o.point);
        if (o.range) for (const t of o.range) add(o.point.map((p, k) => p + t * o.direction[k]));
    },
    build(o, ctx) {
        return ctx.view.create('polyline3d', [path(o, ctx)], {
            strokeColor: o.color,
            strokeWidth: o.width,
            dash: o.dash || 0,
            lineCap: 'round',
            zClip: ctx.curveClip(),
            occlusion: true,
            tag: o.id
        });
    },
    update(el, o, ctx) {
        el.setPath(path(o, ctx));
        return el;
    },
    setZClip(el, o, zClip, ctx) {
        el.setAttribute({ zClip: ctx.curveClip() });
    },
    inspect(el, o, ctx) {
        const r = lineRange(o, boxOf(ctx));
        return {
            range: r,
            ends: r ? r.map((t) => o.point.map((p, k) => p + t * o.direction[k])) : null,
            stats: { ...(el.occlusionStats || {}) }
        };
    }
};
