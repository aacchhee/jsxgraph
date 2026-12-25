/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { setProjected } from './port.js';
// arrow3d: a polyline3d shaft and a filled 2D head at the screen position of the tip.
//
//
//   view.create('arrow3d', [from, to], {mode: 'points'|'vector', headSize: 9, strokeColor,
//                                      strokeWidth: 2, occlusion, halo, tag, name})
//   from / to: [x,y,z] | () => [x,y,z] | point3d; mode 'vector': the tip is from + to.
//
// The head is the arrow polygon (tip, (−14,−6), notch (−11,0), (−14,6) px at headSize 9),
// scaled by headSize/9 and turned along the projected shaft; the shaft ends at the notch. With
// `occlusion` the shaft splits into visible and hidden runs and the head fades (fill and stroke
// opacity × occlusion.opacity) when the tip is hidden. A non-empty `name` is drawn as a 2D
// text (`el.label`, `data-sx = tag + '-label'`) just beyond the tip; it fades with the head.
import { worldFraction } from './runs.js';
import { normalizeOcclusion, attrValue, withoutKeys, guardAttributes, batchCurves } from './occlusion.js';
import {
    viewContext, classify, screenOf, userOf, xyzOf, isGLSurface, setTag,
    ensureOptions, defineElement, construct3D, child2D, setOwnAttributes
} from './view-ext.js';

export const ARROW_DEFAULTS = {
    mode: 'points',
    headSize: 9,
    strokeColor: '#14385c',
    strokeWidth: 2,
    strokeOpacity: 1,
    occlusion: false,
    halo: null,
    tag: null,
    visible: true,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

// The shaft and head derive their style from the arrow.
const OWN_KEYS = new Set(['mode', 'headsize', 'occlusion', 'halo', 'tag', 'strokecolor', 'strokewidth', 'strokeopacity', 'visible']);

function shaftStyle(el) {
    return {
        occlusion: el.occlusion ? { ...el.occlusion, tag: null } : false,
        halo: el.visProp.halo,
        tag: el.visProp.tag
    };
}

function tagParts(el) {
    const tag = el.visProp.tag,
        tagged = tag !== null && tag !== undefined && tag !== '';
    setTag(el.head, tagged ? tag + '-head' : null);
    setTag(el.label, tagged ? tag + '-label' : null);
}

// The head relative to the tip, x along the shaft (px at headSize 9).
const HEAD = [
    [0, 0],
    [-14, -6],
    [-11, 0],
    [-14, 6],
    [0, 0]
];
const NOTCH = 11;

const finite3 = (p) => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

function pointOf(src) {
    if (!src) return null;
    if (src.is3D && src.coords) return xyzOf(src.coords);
    if (typeof src === 'function') {
        try {
            return xyzOf(src());
        } catch (e) {
            return null;
        }
    }
    return xyzOf(src);
}

/** Registers arrow3d (idempotent). */
export function registerArrow(JXG) {
    if (JXG.elements.arrow3d?.__gl3dCreator) return;

    const Arrow3D = function (view, from, to, attr) {
        construct3D(JXG, this, view, attr, JXG.OBJECT_TYPE_CURVE3D ?? 0, 'arrow3d');
        this.from = from;
        this.to = to;
        this.shaft = null;
        this.head = null;
        this._geo = null;
        this._occ = null;
    };

    defineElement(JXG, Arrow3D, OWN_KEYS, {
        /** [x,y,z] of the start. */
        start() {
            return pointOf(this.from);
        },

        /** [x,y,z] of the tip. */
        tip() {
            const a = this.start(),
                b = pointOf(this.to);
            if (!finite3(a) || !finite3(b)) return null;
            return this.evalVisProp('mode') === 'vector' ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : b;
        },

        _scale() {
            const h = Number(this.evalVisProp('headsize'));
            return (Number.isFinite(h) && h > 0 ? h : 9) / 9;
        },

        /** Screen geometry for the current camera: {a, b, sa, sb, len, dir, shaftEnd} or null. */
        geometry() {
            const ctx = viewContext(this.view),
                a = this.start(),
                b = this.tip(),
                key = a && b ? a.join(',') + '|' + b.join(',') + '|' + this._scale() : '';
            if (this._geo && this._geo.ctx === ctx && this._geo.key === key) return this._geo.value;
            let value = null;
            if (a && b) {
                const sa = screenOf(ctx, a),
                    sb = screenOf(ctx, b),
                    dx = sb[0] - sa[0],
                    dy = sb[1] - sa[1],
                    len = Math.hypot(dx, dy);
                if (Number.isFinite(len)) {
                    const notch = NOTCH * this._scale(),
                        screen = len > 0 ? Math.max(0, 1 - notch / len) : 1,
                        t = ctx.clipW ? worldFraction(screen, ctx.clipW(a), ctx.clipW(b)) : screen,
                        shaftEnd = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
                    value = { ctx, a, b, sa, sb, len, dir: len > 0 ? [dx / len, dy / len] : [1, 0], shaftEnd };
                }
            }
            this._geo = { ctx, key, value };
            return value;
        },

        /** Is the tip hidden (only with occlusion)? */
        tipOccluded() {
            const o = this.occlusion;
            if (!o) return false;
            const g = this.geometry();
            if (!g) return false;
            if (this._occ && this._occ.ctx === g.ctx && this._occ.b === g.b) return this._occ.value;
            const on = o.on && isGLSurface(o.on) ? o.on : null,
                value = classify(g.ctx, g.b, { on, uv: null, bias: o.bias }).occluded;
            this._occ = { ctx: g.ctx, b: g.b, value };
            return value;
        },

        setAttribute(...args) {
            const vp = this.visProp, { occlusion, halo, tag } = vp;
            batchCurves(this.board, () => {
                setOwnAttributes(this, args, OWN_KEYS);
                if (vp.occlusion !== occlusion) {
                    this.occlusion = normalizeOcclusion(vp.occlusion);
                    this._occ = null;
                }
                if (vp.tag !== tag) tagParts(this);
                if (vp.occlusion !== occlusion || vp.halo !== halo || vp.tag !== tag)
                    this.shaft.setAttribute(shaftStyle(this));
            });
            return this;
        },

        update() {
            return this;
        },

        updateRenderer() {
            this.needsUpdate = false;
            return this;
        },

        remove() {
            return this;
        }
    });

    function create(board, parents, attributes) {
        ensureOptions(JXG, board, 'arrow3d');
        const view = parents[0],
            from = parents[1],
            to = parents[2],
            raw = attributes || {},
            attr = JXG.copyAttributes(raw, board.options, 'arrow3d'),
            el = new Arrow3D(view, from, to, attr);
        el.occlusion = normalizeOcclusion(attrValue(raw, 'occlusion') ?? attr.occlusion);
        for (const p of [from, to]) if (p && p.is3D && typeof p.addChild === 'function') {
            p.addChild(el);
            el.addParents(p);
        }
        const style = withoutKeys(raw, ['occlusion', 'tag', 'halo', 'mode', 'headsize', 'id', 'name']);
        el.shaft = view.create(
            'polyline3d',
            [
                () => {
                    const g = el.geometry();
                    return g && g.len > 0 ? [g.a, g.shaftEnd] : [];
                }
            ],
            {
                ...style,
                strokeColor: () => el.evalVisProp('strokecolor'),
                strokeWidth: () => el.evalVisProp('strokewidth'),
                strokeOpacity: () => el.evalVisProp('strokeopacity'),
                visible: () => el.evalVisProp('visible') !== false,
                lineCap: 'butt',
                ...shaftStyle(el)
            }
        );
        el.addChild(el.shaft);
        el.shaft.setParents(el);
        const opacity = () => {
            const v = Number(el.evalVisProp('strokeopacity'));
            const a = Number.isFinite(v) ? v : 1;
            return el.tipOccluded() ? a * el.occlusion.opacity : a;
        };
        el.head = child2D(view, el, 'curve', [[], []], {
            strokeColor: () => el.evalVisProp('strokecolor'),
            fillColor: () => el.evalVisProp('strokecolor'),
            strokeWidth: 1,
            strokeOpacity: opacity,
            fillOpacity: opacity,
            highlight: false,
            fixed: true,
            withLabel: false,
            visible: () => el.evalVisProp('visible') !== false,
            ...(attr.layer !== undefined ? { layer: attr.layer } : {})
        });
        el.head.updateDataArray = function () {
            const g = el.geometry();
            if (!g || !(g.len > 0.5)) {
                this.dataX = [];
                this.dataY = [];
                return;
            }
            const s = el._scale(),
                [dx, dy] = g.dir,
                X = [],
                Y = [];
            for (const [hx, hy] of HEAD) {
                // x along the shaft, y across it (screen px, y down).
                const px = g.sb[0] + s * (hx * dx - hy * dy),
                    py = g.sb[1] + s * (hx * dy + hy * dx),
                    u = userOf(g.ctx, px, py);
                X.push(u[0]);
                Y.push(u[1]);
            }
            this.dataX = X;
            this.dataY = Y;
        };
        setProjected(el, el.head);
        // Keep the functions that derive the head's style when a shortcut or a
        // visibility change reaches the SVG curve.
        const derived = () => {};
        guardAttributes(el.head, {
            strokecolor: derived,
            fillcolor: derived,
            strokeopacity: derived,
            fillopacity: derived,
            highlightstrokeopacity: derived,
            highlightfillopacity: derived,
            strokewidth: derived,
            visible: derived
        });
        const name = attrValue(raw, 'name');
        el.label = null;
        if (typeof name === 'string' && name !== '') {
            // 9 px beyond the tip along the shaft, centred on that point.
            const at = (k) => () => {
                const g = el.geometry();
                if (!g) return NaN;
                const off = 9 * el._scale() + 4;
                return userOf(g.ctx, g.sb[0] + off * g.dir[0], g.sb[1] + off * g.dir[1])[k];
            };
            el.label = child2D(view, el, 'text', [at(0), at(1), name], {
                display: 'internal',
                parse: false,
                anchorX: 'middle',
                anchorY: 'middle',
                fontSize: 14,
                strokeColor: () => el.evalVisProp('strokecolor'),
                strokeOpacity: opacity,
                highlight: false,
                fixed: true,
                visible: () => el.evalVisProp('visible') !== false && !!el.geometry(),
                ...(attr.layer !== undefined ? { layer: attr.layer } : {})
            });
        }
        tagParts(el);
        return el;
    }
    create.__gl3dCreator = true;
    JXG.registerElement('arrow3d', create);
}
