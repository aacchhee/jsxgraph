/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { updating } from './port.js';
// contour3d: level curves of a glsurface3d, on the surface, on the floor of the box or
// both. One polyline3d per level and position.
//
//   view.create('contour3d', [surface], {levels: 12, position: 'surface'|'floor'|'both',
//       colorMap: 'ramp'|null, strokeColor: '#14385c', strokeWidth: 1.2, occlusion: true, halo, tag})
//
// levels: a count (contour.levelsFor over the surface's clip range, else its mesh zRange), an
// array, or (lo, hi) => array. The surface and floor paths follow the displayed triangles.
// The full surface sets the level heights and colour range, even while orbiting.
// Occlusion: surface curves use the uv test against their own surface (entries are
// [x,y,z,u,v]); floor copies (z = bbox3D[2][0]) use the depth test.
// colorMap 'ramp' colours each level with the surface ramp over its colour range; on the
// surface the ramp colour is darkened (×0.55) so the line stays visible on the ramp-coloured
// surface. colorMap null (or any non-'ramp' value) uses strokeColor.
import { worldPositions } from './mesh.js';
import { contourLinesForLevels, levelsFor } from './contour.js';
import { rampColor } from './colors.js';
import { batchCurves, normalizeOcclusion } from './occlusion.js';
import { ensureOptions, defineElement, construct3D, isGLSurface, setOwnAttributes } from './view-ext.js';

export const CONTOUR_DEFAULTS = {
    levels: 12,
    position: 'surface',
    colorMap: 'ramp',
    strokeColor: '#14385c',
    strokeWidth: 1.2,
    strokeOpacity: 1,
    occlusion: true,
    halo: null,
    tag: null,
    visible: true,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

const hex = (c, k = 1) =>
    '#' +
    c
        .map((x) =>
            Math.max(0, Math.min(255, Math.round(x * k)))
                .toString(16)
                .padStart(2, '0')
        )
        .join('');

/** Registers contour3d (idempotent). */
export function registerContour(JXG) {
    if (JXG.elements.contour3d?.__gl3dCreator) return;

    const Contour3D = function (view, surface, attr) {
        construct3D(JXG, this, view, attr, JXG.OBJECT_TYPE_CURVE3D ?? 0, 'contour3d');
        this.surface = surface;
        /** The current levels (ascending as given). */
        this.levels = [];
        this.curves = { surface: [], floor: [] };
        this._key = null;
        this._paths = { surface: [], floor: [] };
        this._colors = [];
        this._growing = false;
    };

    defineElement(JXG, Contour3D, [], {
        positions() {
            const p = String(this.evalVisProp('position') || 'surface').toLowerCase();
            return p === 'both' ? ['surface', 'floor'] : p === 'floor' ? ['floor'] : ['surface'];
        },

        // [lo, hi] of the levels and of the colours.
        _ranges() {
            const s = this.surface,
                m = s.mesh(),
                st = s.style(),
                zr = st.clip || m.zRange || [NaN, NaN],
                cr = st.colorRange || zr;
            return { z: zr, color: cr, clip: st.clip };
        },

        /** Recomputes levels and paths when the surface data, the levels or the floor changed. */
        compute() {
            const s = this.surface,
                spec = this.visProp.levels,
                r = this._ranges(),
                floor = this.view.bbox3D[2][0],
                // A count of one and an explicit level at one describe different paths.
                specKey = Array.isArray(spec) ? '[' + spec.join(',') + ']' : spec,
                key = [s.version, !!r.clip, r.z.join(','), r.color.join(','), floor, String(this.visProp.colormap)].join('|');
            if (this._key !== key || this._spec !== specKey) {
                this._key = key;
                this._spec = specKey;
                this.levels = Number.isFinite(r.z[0]) && Number.isFinite(r.z[1]) ? levelsFor(r.z[0], r.z[1], spec ?? 12) : [];
                this._colors = this.levels.map((level) => {
                    const t = (level - r.color[0]) / (r.color[1] - r.color[0]);
                    return rampColor(Number.isFinite(t) ? t : 0);
                });
                this._byMesh = new WeakMap();
            }
            // A drag can change the drawable without changing the surface version.
            // Reuse the full paths on release and the preview paths on the next drag.
            const mesh = s.drawable.mesh?.() ?? s.mesh();
            let paths = this._byMesh.get(mesh);
            if (paths === this._paths) return this;
            if (!paths) {
                paths = { surface: [], floor: [] };
                const world = { ...mesh, positions: worldPositions(mesh) },
                    z0 = mesh.origin?.[2] ?? 0;
                for (const lines of contourLinesForLevels(world, this.levels)) {
                    const sp = [], fp = [];
                    for (const line of lines) {
                        for (const p of line.points) {
                            sp.push(p);
                            fp.push([p[0], p[1], floor]);
                        }
                        sp.push(null);
                        fp.push(null);
                    }
                    // Keep explicit levels addressable. A floor contour is a
                    // separate projection, even if the surface was cut away.
                    const z = Math.fround(this.levels[paths.surface.length] - z0);
                    paths.surface.push(r.clip && (z < Math.fround(r.clip[0] - z0) || z > Math.fround(r.clip[1] - z0)) ? [] : sp);
                    paths.floor.push(fp);
                }
                this._byMesh.set(mesh, paths);
            }
            this._paths = paths;
            for (const c of [...this.curves.surface, ...this.curves.floor]) c.setPath(c.path);
            this._ensurePool();
            return this;
        },

        /** The path of level i at a position ([] beyond the current levels). */
        path(position, i) {
            this.compute();
            return this._paths[position][i] || [];
        },

        /** Stroke colour of level i at a position. */
        color(position, i) {
            const cm = this.evalVisProp('colormap'),
                base = this.evalVisProp('strokecolor');
            if (cm !== 'ramp' || !this._colors[i]) return base;
            return position === 'surface' ? hex(this._colors[i], 0.55) : hex(this._colors[i]);
        },

        // Creates polylines until every level and position has one. During an update the new
        // elements are created after it (microtask) and a second update draws them.
        _ensurePool() {
            const need = this.levels.length,
                short = this.positions().some((pos) => this.curves[pos].length < need);
            if (!short || this._growing) return;
            if (this._creating || !updating(this.board)) {
                this._grow();
                return;
            }
            this._growing = true;
            Promise.resolve().then(() => {
                this._growing = false;
                if (this.board.objects[this.id] !== this) return;
                this._grow();
                this.board.update();
            });
        },

        _grow() {
            for (const pos of this.positions())
                while (this.curves[pos].length < this.levels.length) this.curves[pos].push(this._make(pos, this.curves[pos].length));
        },

        _paintAttrs(position, i) {
            const { occlusion, tag, halo } = this.visProp,
                o = normalizeOcclusion(occlusion);
            return {
                occlusion: o ? { ...o, on: position === 'surface' ? this.surface : null } : false,
                halo: halo || null,
                tag: tag ? tag + '-' + position + '-' + i : null
            };
        },

        setAttribute(...args) {
            const vp = this.visProp, { occlusion, halo, tag } = vp;
            batchCurves(this.board, () => {
                setOwnAttributes(this, args);
                if (vp.occlusion !== occlusion || vp.halo !== halo || vp.tag !== tag) {
                    for (const c of [...this.curves.surface, ...this.curves.floor])
                        c.setAttribute(this._paintAttrs(c.position, c.level));
                }
                // Grow before the update. Inside an update new curves would have to
                // wait for a second pass, including on a position-only edit.
                this.compute();
                this._ensurePool();
            });
            return this;
        },

        _make(position, i) {
            const el = this,
                view = this.view;
            const p = view.create('polyline3d', [() => el.path(position, i)], {
                strokeColor: () => el.color(position, i),
                strokeWidth: () => el.evalVisProp('strokewidth'),
                strokeOpacity: () => el.evalVisProp('strokeopacity'),
                visible: () => el.evalVisProp('visible') !== false && i < el.levels.length && el.positions().includes(position),
                ...this._paintAttrs(position, i),
                ...(el.visProp.layer !== undefined && el.visProp.layer !== null ? { layer: el.visProp.layer } : {})
            });
            p.level = i;
            p.position = position;
            this.addChild(p);
            p.setParents(this);
            return p;
        },

        update() {
            if (this.needsUpdate) {
                this.compute();
                this._ensurePool();
            }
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
        ensureOptions(JXG, board, 'contour3d');
        const view = parents[0],
            surface = parents[1];
        if (!isGLSurface(surface)) throw Error('contour3d: the parent must be a glsurface3d on an SVG board');
        const attr = JXG.copyAttributes(attributes, board.options, 'contour3d'),
            el = new Contour3D(view, surface, attr);
        surface.addChild(el);
        el.setParents(surface);
        el._creating = true;
        try {
            el.compute();
            el._grow();
        } finally {
            el._creating = false;
        }
        return el;
    }
    create.__gl3dCreator = true;
    JXG.registerElement('contour3d', create);
}
