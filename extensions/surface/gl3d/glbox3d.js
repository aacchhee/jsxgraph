// glbox3d (C8): back walls, floor and their grid lines, drawn by the view's GLLayer with
// depth test (a `lines` drawable with a wall fill). Owner WP3.
//
//   view.create('glbox3d', [], {walls: 'auto', floor: true, grid: 8, fillColor: '#f6f9fb',
//                               fillOpacity: 1, strokeColor: '#d7e1ea', strokeWidth: 0.85,
//                               gridLines: null | [xs, ys, zs]})
//
// walls 'auto': the two walls whose outward normal points away from the camera: x = x0 when the
// view axis toward the viewer (matrix3DRot[3]) has a positive x component, else x = x1; the same
// for y. In central projection the camera sits at c + r·Rot3 with r > 0, which gives the same
// signs. The floor is the same kind of far face: z = z0 when eye z ≥ 0, else z = z1 (a camera
// below the box sees the ceiling as the back face). walls: false draws no wall; ['x', 'y'] (or
// ['x']) restricts the auto walls to those axes.
// gridLines (SurfaceScene, FEATURES §7a): explicit grid positions per axis in place of the `grid`
// equal intervals; the box edges are always drawn. It is not an occluder. In layer modes 'cpu' and 'lost' it is drawn as one SVG curve on the layer of the view, behind the wireframe.
import { meshOrigin } from './projection.js';
import { GLLayer } from './layer.js';
import {
    viewContext,
    screenOf,
    userOf,
    ensureOptions,
    defineElement,
    constructDrawable,
    child2D
} from './view-ext.js';
import { rgb01 } from './glsurface3d.js';

export const GLBOX_DEFAULTS = {
    walls: 'auto',
    floor: true,
    grid: 8,
    gridLines: null,
    fillColor: '#f6f9fb',
    fillOpacity: 1,
    strokeColor: '#d7e1ea',
    strokeWidth: 0.85, // SVG width. WebGL clamps it to the supported device range.
    visible: true,
    layer: null,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

// The hook derives its colours and widths from the box and shares its visibility.
const OWN_KEYS = [
    'visible',
    'walls',
    'floor',
    'grid',
    'gridlines',
    'strokecolor',
    'strokewidth',
    'fillcolor',
    'fillopacity'
];

/** The far walls of a view: {x: X | null, y: Y | null, floor: z0 (z1 from below) | null, ix, iy}. */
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
        // The horizontal face away from the camera: the floor z0 from above, the ceiling z1 from
        // below (an opaque z0 face would cover everything seen from below, V3D-1).
        floor: floor ? (eye[2] >= 0 ? b[2][0] : b[2][1]) : null,
        ix,
        iy,
        eye
    };
}

// Grid positions of one axis: the n + 1 equal steps, or the explicit values inside (lo, hi)
// plus both ends.
function axisLines(lo, hi, n, values) {
    if (!Array.isArray(values)) return Array.from({ length: n + 1 }, (_, k) => lo + ((hi - lo) * k) / n);
    const eps = 1e-9 * (hi - lo);
    const inner = values.filter((x) => Number.isFinite(x) && x > lo + eps && x < hi - eps).sort((a, b) => a - b);
    return [lo, ...inner, hi];
}

/** Lines mesh of the walls: {positions, indices, triangles, outlines, segments}. */
export function boxMesh(view, sel, n, lines3 = null) {
    const b = view.bbox3D,
        [x0, x1] = b[0],
        [y0, y1] = b[1],
        [z0, z1] = b[2],
        origin = meshOrigin(b),
        pos = [],
        lines = [],
        tris = [],
        outlines = [],
        segments = [];
    const v = (x, y, z) => {
        if (origin) pos.push(x - origin[0], y - origin[1], z - origin[2]);
        else pos.push(x, y, z);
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
    const L = [0, 1, 2].map((k) => axisLines(b[k][0], b[k][1], n, lines3 ? lines3[k] : null));
    if (sel.floor !== null) {
        const z = sel.floor;
        wall([
            [x0, y0, z],
            [x1, y0, z],
            [x1, y1, z],
            [x0, y1, z]
        ]);
        for (const x of L[0]) seg([x, y0, z], [x, y1, z]);
        for (const y of L[1]) seg([x0, y, z], [x1, y, z]);
    }
    if (sel.x !== null) {
        const X = sel.x;
        wall([
            [X, y0, z0],
            [X, y1, z0],
            [X, y1, z1],
            [X, y0, z1]
        ]);
        for (const y of L[1]) seg([X, y, z0], [X, y, z1]);
        for (const z of L[2]) seg([X, y0, z], [X, y1, z]);
    }
    if (sel.y !== null) {
        const Y = sel.y;
        wall([
            [x0, Y, z0],
            [x1, Y, z0],
            [x1, Y, z1],
            [x0, Y, z1]
        ]);
        for (const x of L[0]) seg([x, Y, z0], [x, Y, z1]);
        for (const z of L[2]) seg([x0, Y, z], [x1, Y, z]);
    }
    // Uint16 indices when they fit: WebGL 1 needs OES_element_index_uint for Uint32 (GLRT-6).
    const Index = pos.length / 3 <= 65536 ? Uint16Array : Uint32Array;
    return {
        positions: Float32Array.from(pos),
        indices: Index.from(lines),
        triangles: Index.from(tris),
        outlines,
        segments
    };
}

/** Registers glbox3d (idempotent). */
export function registerGLBox(JXG) {
    if (JXG.elements.glbox3d?.__gl3dCreator) return;

    const GLBox3D = function () {
        this.version = 0;
        this._key = null;
        this._mesh = null;
        this._sel = null;
        this._style = null;
        this._sig = null;
        this.layer = null;
        this.drawable = null;
    };

    defineElement(JXG, GLBox3D, OWN_KEYS, {
        _gridLines() {
            const g = this.evalVisProp('gridlines');
            return Array.isArray(g) && g.length === 3 && g.every((a) => !a || Array.isArray(a)) ? g : null;
        },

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
                lines3 = this._gridLines(),
                key = [JSON.stringify(this.view.bbox3D), sel.x, sel.y, sel.floor, n, JSON.stringify(lines3)].join('|');
            if (key !== this._key || !this._mesh) {
                this._key = key;
                this._sel = sel;
                this._mesh = boxMesh(this.view, sel, n, lines3);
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
        let outline, outlineSource;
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
                let m = el.mesh();
                if (m.positions.length > 3 * 65536 && el.layer.renderer?.caps.uint32 === false) {
                    if (!outline) JXG.warn('glbox3d: more than 65536 vertices require WebGL 2 or OES_element_index_uint. Drawing walls and edges only.');
                    if (outlineSource !== m) {
                        outlineSource = m;
                        outline = boxMesh(el.view, el._sel, 1);
                    }
                    m = outline;
                }
                return el._fill() ? m : { positions: m.positions, indices: m.indices };
            },
            style: () => el.style()
        };
    }

    function create(board, parents, attributes) {
        ensureOptions(JXG, board, 'glbox3d');
        const view = parents[0],
            attr = JXG.copyAttributes(attributes, board.options, 'glbox3d');
        return constructDrawable(JXG, new GLBox3D(), view, attr, 'glbox3d', setup);
    }

    function setup(el) {
        const view = el.view;
        el.layer = GLLayer.of(view);
        el.drawable = drawableOf(el);
        el._refresh();
        el.layer.add(el.drawable);
        // Hook (element3d): keeps the walls in step while the view rotates; SVG in cpu/lost mode.
        el.element2D = child2D(view, el, 'curve', [[], []], {
            layer: el.visProp.layer ?? 0,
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
            if (el.visProp.layer == null && this.board.renderer.svgRoot) {
                const level = layer.layerIndex(),
                    node = this.rendNode;
                if (this.visProp.layer !== level) {
                    this.visProp.layer = level;
                    this.board.renderer.setLayer(this, level);
                }
                // The surface wireframe shares this SVG group. Keep the filled walls behind it.
                if (node.previousSibling) node.parentNode.insertBefore(node, node.parentNode.firstChild);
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
    }
    create.__gl3dCreator = true;
    JXG.registerElement('glbox3d', create);
}
