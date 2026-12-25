/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { projected, setProjected, setValue } from './port.js';
// polyline3d: a 3D polyline drawn in SVG with depth-aware runs.
//
//   view.create('polyline3d', [path], attrs)
//   path: Array<[x,y,z] | [x,y,z,t] | [x,y,z,u,v] | null> or () => that array (re-read on every update)
//   attrs: curve attributes + {occlusion, zClip: false | [lo, hi] | (el) => [lo, hi] | null,
//          dash: [on, off] (px, continuous phase via runs.dashify) | 0 | n (a JSXGraph dash style),
//          halo: null | true | {strokeColor, strokeWidth, hiddenWidth}, tag}
//
// element2D is the curve of the visible runs; with `occlusion`, `hiddenCurve` draws the hidden
// runs; `haloCurves` lie underneath. All of them carry `element3d`, so they re-run while the
// view rotates.
import { clipSamples } from './runs.js';
import { attachRuns, batchCurves, normalizeOcclusion, sampleOf, attrValue, withoutKeys } from './occlusion.js';
import { ensureOptions, defineElement, construct3D, updateTick } from './view-ext.js';

export const POLYLINE_DEFAULTS = {
    strokeColor: '#14385c',
    strokeWidth: 2,
    strokeOpacity: 1,
    lineCap: 'round',
    dash: 0,
    zClip: false,
    occlusion: false,
    halo: null,
    tag: null,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

// Attribute keys of polyline3d that are not curve attributes.
const OWN = ['occlusion', 'zclip', 'dash', 'halo', 'tag', 'label', 'id', 'name', 'element3d'];
// Keys that setAttribute keeps on the 3D element (a px dash pattern too, see setAttribute).
const OWN_SET = ['occlusion', 'zclip', 'halo', 'tag'];

const isPattern = (d) => Array.isArray(d) && d.length >= 2 && Number(d[0]) > 0 && Number(d[1]) > 0;

/** Registers polyline3d (idempotent). */
export function registerPolyline(JXG) {
    if (JXG.elements.polyline3d?.__gl3dCreator) return;

    const Polyline3D = function (view, path, attr) {
        construct3D(JXG, this, view, attr, JXG.OBJECT_TYPE_CURVE3D ?? 0, 'polyline3d');
        this.path = path;
        /** Bumps on setPath and on every update of a function path. */
        this.pathVersion = 0;
        this._samples = null;
        this._samplesKey = null;
        this.hiddenCurve = null;
        this.haloCurves = [];
        this.occlusionStats = { visible: 0, hidden: 0, anyHidden: false };
    };

    defineElement(JXG, Polyline3D, [...OWN_SET, 'dash'], {
        /** Replaces the path (array or function); the caller updates the board. */
        setPath(path) {
            this.path = path;
            this.pathVersion++;
            this._samples = null;
            return this;
        },

        /** The current path entries (the function result for a function path). */
        points3D() {
            let p = this.path;
            if (typeof p === 'function') {
                try {
                    p = p(this);
                } catch (e) {
                    p = [];
                }
            }
            return Array.isArray(p) ? p : p && typeof p.length === 'number' ? Array.from(p) : [];
        },

        _zClip() {
            const z = this.evalVisProp('zclip');
            if (!Array.isArray(z) || z.length < 2) return null;
            const lo = Number(z[0]),
                hi = Number(z[1]);
            return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
        },

        /** Clip each unbroken path in world coordinates before projection and occlusion. */
        samples() {
            // A function path is re-read once per board update (it may follow the camera).
            const clip = this._zClip(),
                tick = typeof this.path === 'function' ? updateTick(this.board) : '',
                key = this.pathVersion + '|' + tick + '|' + (clip ? clip.join(',') : '');
            if (this._samples && this._samplesKey === key) return this._samples;
            const samples = this.points3D().map(sampleOf);
            this._samples = clip ? clipSamples(samples, clip) : samples;
            this._samplesKey = key;
            return this._samples;
        },

        update() {
            if (this.needsUpdate && typeof this.path === 'function') {
                this.pathVersion++;
                this._samples = null;
            }
            return this;
        },

        updateRenderer() {
            this.needsUpdate = false;
            return this;
        },

        projectCoords(p, params) {
            return p.length === 4 ? p.slice() : [1, p[0], p[1], p[2]];
        },

        /**
         * As GeometryElement3D.setAttribute, but the polyline3d keys (occlusion, zClip, halo, tag
         * and a px dash pattern) stay on the 3D element: a curve has no such attributes, and its
         * `dash` is a JSXGraph dash style number.
         */
        setAttribute(...args) {
            const own = {},
                rest = {};
            for (const arg of args) {
                let entries = [];
                if (typeof arg === 'string') {
                    const i = arg.indexOf(':');
                    entries = [[arg.slice(0, i).trim(), arg.slice(i + 1).trim()]];
                } else if (Array.isArray(arg)) entries = [arg];
                else if (arg && typeof arg === 'object') entries = Object.entries(arg);
                for (const [k, v] of entries) {
                    const key = String(k).replace(/\s+/g, '').toLowerCase();
                    if (OWN_SET.includes(key) || (key === 'dash' && isPattern(v))) own[key] = v;
                    else rest[k] = v;
                }
            }
            const keys = Object.keys(own), forwarded = Object.keys(rest).length;
            if (!keys.length && !forwarded) return this;
            for (const key of keys) setValue(this, key, own[key]);
            this.pathVersion++;
            this._samples = null;
            // A clip-only change has no SVG setter to trigger a redraw. Batch style changes
            // with any helper rebuild so a mixed edit also produces a single board update.
            if (keys.length === 1 && 'zclip' in own && !forwarded) this.board.update();
            else batchCurves(this.board, () => {
                if ('dash' in own && projected(this)) projected(this).setAttribute({ dash: 0 });
                if (forwarded) JXG.GeometryElement3D.prototype.setAttribute.call(this, rest);
                if ('occlusion' in own || 'halo' in own || 'tag' in own) {
                    const old = [this.hiddenCurve, ...this.haloCurves].filter(Boolean);
                    if (old.length) {
                        this.inherits = this.inherits.filter((e) => !old.includes(e));
                        this.board.removeObject(old);
                    }
                    const occl = 'occlusion' in own ? normalizeOcclusion(own.occlusion) : this.occlusion;
                    this._paint(occl, this.visProp.halo, this.visProp.tag);
                }
            });
            return this;
        },

        remove() {
            return this;
        }
    });

    function create(board, parents, attributes) {
        ensureOptions(JXG, board, 'polyline3d');
        const view = parents[0],
            path = parents[1] ?? [],
            raw = attributes || {},
            attr = JXG.copyAttributes(raw, board.options, 'polyline3d'),
            el = new Polyline3D(view, path, attr);
        const occl = normalizeOcclusion(attrValue(raw, 'occlusion') ?? attr.occlusion),
            dash = attrValue(raw, 'dash') ?? attr.dash ?? 0,
            // The px pattern is read on every compute, so setAttribute({dash: [on, off]}) works.
            pattern = () => {
                const d = el.visProp.dash;
                return isPattern(d) ? d.map(Number) : 0;
            },
            haloRaw = attrValue(raw, 'halo') ?? attr.halo,
            tag = attrValue(raw, 'tag') ?? attr.tag ?? null,
            base = withoutKeys(attr, OWN);
        base.name = '';
        base.dash = isPattern(dash) ? 0 : Number(dash) || 0;
        el.visProp.dash = isPattern(dash) ? dash.map(Number) : base.dash;
        el._paint = (occlusion, halo, tag) => {
            const painter = attachRuns(view, el, {
                samples: () => el.samples(),
                occlusion,
                dash: pattern,
                halo: halo === true ? {} : halo && typeof halo === 'object' ? halo : null,
                tag,
                base,
                visibleCurve: projected(el)
            });
            // Preserve references to the visible curve and its current styles. New helpers
            // belong underneath it, in the same paint order as at creation.
            const node = projected(el)?.rendNode;
            if (node?.parentNode) {
                const [visibleHalo, hiddenHalo] = painter.halos.slice().reverse();
                for (const c of [hiddenHalo, painter.hidden, visibleHalo]) {
                    if (c?.rendNode?.parentNode === node.parentNode) node.parentNode.insertBefore(c.rendNode, node);
                }
            }
            setProjected(el, painter.visible);
            el.hiddenCurve = painter.hidden;
            el.haloCurves = painter.halos;
            el.runs = painter.runs;
        };
        el._paint(occl, haloRaw, tag);
        return el;
    }
    create.__gl3dCreator = true;
    JXG.registerElement('polyline3d', create);
}
