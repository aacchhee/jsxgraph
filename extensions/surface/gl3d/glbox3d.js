// glbox3d (C8): back walls, floor and their grid lines, drawn by the view's GLLayer with
// depth test (a `lines` drawable with a wall fill). Owner WP3.
//
//   view.create('glbox3d', [], {walls: 'auto', floor: true, grid: 8, fillColor: '#f6f9fb',
//                               fillOpacity: 1, strokeColor: '#d7e1ea', strokeWidth: 0.85})
//
// walls 'auto': the two walls whose outward normal points away from the camera: x = x0 when the
// view axis toward the viewer (matrix3DRot[3]) has a positive x component, else x = x1; the same
// for y. In central projection the camera sits at c + r·Rot3 with r > 0, which gives the same
// signs. walls: false draws no wall; ['x', 'y'] (or ['x']) restricts the auto walls to those axes.
// It is not an occluder. In layer modes 'cpu' and 'lost' it is drawn as one SVG curve on layer 0.
import { GLLayer } from './layer.js';
import { viewContext, screenOf, userOf, ensureOptions, defineElement, construct3D, child2D } from './view-ext.js';
import { rgb01 } from './glsurface3d.js';

export const GLBOX_DEFAULTS = {
    walls: 'auto',
    floor: true,
    grid: 8,
    fillColor: '#f6f9fb',
    fillOpacity: 1,
    strokeColor: '#d7e1ea',
    strokeWidth: 0.85,
    visible: true,
    layer: 0,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

let GLBox3D = null;

/** The far walls of a view: {x: X | null, y: Y | null, floor: z0 | null, ix, iy}. */
export function boxWalls(view, { walls = 'auto', floor = true } = {}) {
    const b = view.bbox3D,
        R = view.matrix3DRot && view.matrix3DRot[3] ? view.matrix3DRot[3] : [0, 1, 1, 1],
        eye = [R[1], R[2], R[3]];
    if (String(view.projectionType).toLowerCase() === 'central' && typeof view.getCameraDistance === 'function') {
        // Camera position relative to the box centre: r·Rot3 (display space; Q keeps signs).
        const r = Number(view.getCameraDistance()) || 1;
        for (let k = 0; k < 3; k++) eye[k] *= r;
    }
    const ix = eye[0] > 0 ? 1 : 0,
        iy = eye[1] > 0 ? 1 : 0,
        axes = walls === false || walls === 'none' ? [] : Array.isArray(walls) ? walls.map(String) : ['x', 'y'];
    return {
        x: axes.includes('x') ? b[0][1 - ix] : null,
        y: axes.includes('y') ? b[1][1 - iy] : null,
        floor: floor ? b[2][0] : null,
        ix,
        iy,
        eye
    };
}

/** Lines mesh of the walls: {positions, indices, triangles, outlines, segments}. */
export function boxMesh(view, sel, n) {
    const b = view.bbox3D,
        [x0, x1] = b[0],
        [y0, y1] = b[1],
        [z0, z1] = b[2],
        pos = [],
        lines = [],
        tris = [],
        outlines = [],
        segments = [];
    const v = (x, y, z) => {
        pos.push(x, y, z);
        return pos.length / 3 - 1;
    };
    const seg = (a, c) => {
        lines.push(v(...a), v(...c));
        segments.push([a, c]);
    };
    const wall = (corners) => {
        const i = corners.map((c) => v(...c));
        tris.push(i[0], i[1], i[2], i[0], i[2], i[3]);
        outlines.push(corners);
    };
    const at = (lo, hi, k) => lo + ((hi - lo) * k) / n;
    if (sel.floor !== null) {
        const z = sel.floor;
        wall([
            [x0, y0, z],
            [x1, y0, z],
            [x1, y1, z],
            [x0, y1, z]
        ]);
        for (let k = 0; k <= n; k++) {
            seg([at(x0, x1, k), y0, z], [at(x0, x1, k), y1, z]);
            seg([x0, at(y0, y1, k), z], [x1, at(y0, y1, k), z]);
        }
    }
    if (sel.x !== null) {
        const X = sel.x;
        wall([
            [X, y0, z0],
            [X, y1, z0],
            [X, y1, z1],
            [X, y0, z1]
        ]);
        for (let k = 0; k <= n; k++) {
            seg([X, at(y0, y1, k), z0], [X, at(y0, y1, k), z1]);
            seg([X, y0, at(z0, z1, k)], [X, y1, at(z0, z1, k)]);
        }
    }
    if (sel.y !== null) {
        const Y = sel.y;
        wall([
            [x0, Y, z0],
            [x1, Y, z0],
            [x1, Y, z1],
            [x0, Y, z1]
        ]);
        for (let k = 0; k <= n; k++) {
            seg([at(x0, x1, k), Y, z0], [at(x0, x1, k), Y, z1]);
            seg([x0, Y, at(z0, z1, k)], [x1, Y, at(z0, z1, k)]);
        }
    }
    return {
        positions: Float32Array.from(pos),
        indices: Uint32Array.from(lines),
        triangles: Uint32Array.from(tris),
        outlines,
        segments
    };
}

/** Registers glbox3d (idempotent). */
export function registerGLBox(JXG) {
    if (GLBox3D && JXG.elements.glbox3d && JXG.elements.glbox3d.__gl3dCreator) return;

    GLBox3D = function (view, attr) {
        construct3D(JXG, this, view, attr, JXG.OBJECT_TYPE_SURFACE3D ?? 0, 'glbox3d');
        this.version = 0;
        this._key = null;
        this._mesh = null;
        this._sel = null;
        this._style = null;
        this._sig = null;
        this.layer = null;
        this.drawable = null;
    };

    defineElement(JXG, GLBox3D, {
        _grid() {
            const g = Math.round(Number(this.evalVisProp('grid')));
            return Number.isFinite(g) && g >= 1 ? Math.min(64, g) : 8;
        },

        /** The wall selection for the current camera: {x, y, floor, ix, iy}. */
        walls() {
            return boxWalls(this.view, { walls: this.evalVisProp('walls'), floor: this.evalVisProp('floor') !== false });
        },

        // Rebuilds the mesh when the wall selection, the box or the grid changes (bumps version).
        _refresh() {
            const sel = this.walls(),
                n = this._grid(),
                key = [JSON.stringify(this.view.bbox3D), sel.x, sel.y, sel.floor, n].join('|');
            if (key !== this._key || !this._mesh) {
                this._key = key;
                this._sel = sel;
                this._mesh = boxMesh(this.view, sel, n);
                this.version++;
            }
            return this._mesh;
        },

        mesh() {
            return this._mesh || this._refresh();
        },

        _fill() {
            const c = this.evalVisProp('fillcolor'),
                a = Number(this.evalVisProp('fillopacity'));
            return c && c !== 'none' && !(a <= 0) ? rgb01(JXG, c) : null;
        },

        style() {
            const fill = this._fill(),
                line = rgb01(JXG, this.evalVisProp('strokecolor')) || [0.84, 0.88, 0.92],
                width = Number(this.evalVisProp('strokewidth')) || 0.85,
                key = [fill, line, width].join('|');
            if (this._style && this._style.__key === key) return this._style;
            this._style = {
                ramp: null,
                colorRange: [0, 1],
                color: fill || line,
                colors: null,
                clip: null,
                wire: { visible: false, lines: 0, strength: 0 },
                lighting: false,
                polygonOffset: 0,
                lineColor: line,
                lineWidth: width,
                __key: key
            };
            return this._style;
        },

        _sync() {
            const layer = this.layer;
            if (!layer || layer.destroyed || !this.drawable) return;
            this._refresh();
            const d = this.drawable,
                sig = this.version + '|' + d.visible + '|' + d.opacity + '|' + this.style().__key;
            if (sig !== this._sig) {
                this._sig = sig;
                layer.invalidate();
            }
        },

        update() {
            if (this.needsUpdate) this._sync();
            return this;
        },

        updateRenderer() {
            this.needsUpdate = false;
            return this;
        },

        remove() {
            const layer = this.layer;
            if (layer && !layer.destroyed && this.drawable) {
                layer.remove(this.drawable);
                if (layer.count === 0) layer.destroy();
            }
            this.layer = null;
            this.view.__gl3dCtx = null;
            return this;
        }
    });

    function drawableOf(el) {
        // Lines and fill share one uOpacity: with a fill the wall opacity rules, else the stroke's.
        return {
            id: 0,
            element: el,
            kind: 'lines',
            occluder: false,
            get version() {
                return el.version;
            },
            get opacity() {
                const key = el._fill() ? 'fillopacity' : 'strokeopacity',
                    a = Number(el.evalVisProp(key));
                return Number.isFinite(a) ? a : 1;
            },
            get visible() {
                return el.evalVisProp('visible') !== false;
            },
            mesh() {
                const m = el.mesh();
                return el._fill() ? m : { positions: m.positions, indices: m.indices };
            },
            style: () => el.style()
        };
    }

    function create(board, parents, attributes) {
        ensureOptions(JXG, board, 'glbox3d');
        const view = parents[0],
            attr = JXG.copyAttributes(attributes, board.options, 'glbox3d'),
            el = new GLBox3D(view, attr);
        el.layer = GLLayer.of(view);
        el.drawable = drawableOf(el);
        el._refresh();
        el.layer.add(el.drawable);
        // Hook (element3d): keeps the walls in step while the view rotates; SVG in cpu/lost mode.
        el.element2D = child2D(view, el, 'curve', [[], []], {
            layer: 0,
            highlight: false,
            fixed: true,
            withLabel: false,
            strokeColor: () => el.evalVisProp('strokecolor'),
            strokeWidth: () => el.evalVisProp('strokewidth'),
            fillColor: () => (el._fill() ? el.evalVisProp('fillcolor') : 'none'),
            fillOpacity: () => el.evalVisProp('fillopacity'),
            visible: () => el.evalVisProp('visible') !== false
        });
        el.element2D.updateDataArray = function () {
            el._sync();
            const layer = el.layer,
                mode = layer && !layer.destroyed ? layer.mode : null;
            if (mode !== 'cpu' && mode !== 'lost') {
                this.dataX = [];
                this.dataY = [];
                return;
            }
            const ctx = viewContext(view),
                m = el.mesh(),
                X = [],
                Y = [];
            const put = (p) => {
                const s = screenOf(ctx, p),
                    u = userOf(ctx, s[0], s[1]);
                X.push(u[0]);
                Y.push(u[1]);
            };
            for (const poly of m.outlines) {
                for (const p of poly) put(p);
                put(poly[0]);
                X.push(NaN);
                Y.push(NaN);
            }
            for (const [a, b] of m.segments) {
                put(a);
                put(b);
                X.push(NaN);
                Y.push(NaN);
            }
            this.dataX = X;
            this.dataY = Y;
        };
        el._sync();
        return el;
    }
    create.__gl3dCreator = true;
    JXG.registerElement('glbox3d', create);
}
