import { buildTriangles } from './triangles.js';
import { GLLayer } from './layer.js';
import { rgb01 } from './glsurface3d.js';
import { child2D, constructDrawable, defineElement, ensureOptions } from './view-ext.js';

export const GLMESH_DEFAULTS = {
    fit: false,
    up: 'z',
    scale: 1,
    shift: [0, 0, 0],
    fillColor: '#4385ad',
    fillColorArray: [],
    fillOpacity: 1,
    shading: 'flat',
    angle: 40,
    edges: false,
    strokeColor: '#183448',
    lighting: true,
    visible: true,
    layer: null,
    fixed: true,
    highlight: false,
    needsRegularUpdate: true
};
const SVG_LIMIT = 300,
    NO_COLORS = [];
const world = (m, i) => m.origin.map((x, k) => x + m.positions[3 * i + k]);

// The two packed parameter channels store one discrete triangle number.
// Sample a pixel, never interpolate numbers from neighbouring triangles.
function pick(el, ctx, sx, sy) {
    const { buf, W, H, m64 } = ctx,
        m = el.mesh();
    const dx = W / buf.width,
        dy = H / buf.height,
        x = Math.floor(sx / dx),
        y = Math.floor(sy / dy);
    let best = Infinity,
        pixel,
        px,
        py;
    for (let j = Math.max(0, y - 1); j <= Math.min(y + 1, buf.height - 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(x + 1, buf.width - 1); i++) {
            const k = j * buf.width + i,
                u = (i + 0.5) * dx,
                v = (j + 0.5) * dy;
            if (buf.id[k] !== el.drawable.id) continue;
            const d = i === x && j === y ? 0 : (u - sx) ** 2 + (v - sy) ** 2;
            if (d < best) {
                best = d;
                pixel = k;
                px = u;
                py = v;
            }
        }
    }
    if (pixel === undefined) return null;
    const t = Math.round(buf.u[pixel] * 65535) + 65536 * Math.round(buf.v[pixel] * 65535);
    if (!(t >= 0 && t < m.triangle.length)) return null;
    const points = [0, 1, 2].map((i) => world(m, 3 * t + i));
    // Intersect the screen ray with this triangle in homogeneous space.
    function weights(u, v) {
        const row = (r, q) =>
            points.map(
                ([a, b, c]) =>
                    (m64[r] - q * m64[3]) * a +
                    (m64[r + 4] - q * m64[7]) * b +
                    (m64[r + 8] - q * m64[11]) * c +
                    (m64[r + 12] - q * m64[15])
            );
        const a = row(0, (2 * u) / W - 1),
            b = row(1, 1 - (2 * v) / H);
        const w = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        return w.map((z) => z / (w[0] + w[1] + w[2]));
    }
    let w = weights(sx, sy);
    if (w.some((z) => z < 0)) w = weights(px, py).map((z) => Math.max(0, z));
    const xyz = [0, 1, 2].map(
        (i) => (points[0][i] * w[0] + points[1][i] * w[1] + points[2][i] * w[2]) / (w[0] + w[1] + w[2])
    );
    if (!xyz.every(Number.isFinite)) return null;
    return {
        element: el,
        xyz,
        triangle: m.triangle[t],
        face: m.face[t],
        uv: null,
        screen: [sx, sy],
        depth: buf.depth[pixel]
    };
}

function outline(view, box, curve) {
    const corners = Array.from({ length: 8 }, (_, i) => view.project3DTo2D(box.map((r, k) => r[(i >> k) & 1])));
    for (let i = 0; i < 8; i++)
        for (const step of [1, 2, 4]) {
            if (i & step) continue;
            curve.dataX.push(corners[i][1], corners[i + step][1], NaN);
            curve.dataY.push(corners[i][2], corners[i + step][2], NaN);
        }
}

// A fixed light in world coordinates keeps the SVG colours stable as the
// camera turns. Use the geometric face normal and light either winding.
function faceLight(a, b, c) {
    const u = b.map((x, k) => x - a[k]),
        v = c.map((x, k) => x - a[k]);
    const x = u[1] * v[2] - u[2] * v[1],
        y = u[2] * v[0] - u[0] * v[2],
        z = u[0] * v[1] - u[1] * v[0];
    const diffuse = Math.abs(0.3 * x - 0.65 * y + z) / (Math.hypot(x, y, z) || 1);
    return 0.5 + 0.5 * Math.min(1, diffuse);
}

function fallback(el, curve, JXG) {
    curve.dataX = [];
    curve.dataY = [];
    if (!el.layer) return;
    const m = el.mesh(),
        off = ['cpu', 'lost'].includes(el.layer.mode) && el.drawable.visible;
    const small = off && m.triangle.length > 0 && m.triangle.length <= SVG_LIMIT;
    if (off && m.triangle.length > SVG_LIMIT) {
        if (!el._warnedBox) {
            el._warnedBox = true;
            JXG.warn('glmesh3d: WebGL unavailable. Showing bounds above ' + SVG_LIMIT + ' triangles.');
        }
        outline(el.view, m.bounds, curve);
    }
    const key = small ? el._style : null;
    if (el._fallbackKey === key) return;
    el._fallbackKey = key;
    // Native polyhedron construction unsuspends the board. Let the current
    // update finish first and discard superseded requests.
    queueMicrotask(() => {
        if (!el.layer || el.layer.destroyed || el._fallbackKey !== key || !el.board.renderer) return;
        if (el._poly) el.view.removeObject(el._poly);
        el._poly = null;
        if (key === null || el._style !== key) return;
        const vertices = Array.from(m.indices, (i) => world(m, i));
        const faces = Array.from(m.face, (_, i) => [3 * i, 3 * i + 1, 3 * i + 2]);
        const { color, colors: palette, lighting } = el._style;
        const colors = Array.from(m.face, (_, i) => {
            const rgb = palette ? palette.subarray(i * 9, i * 9 + 3) : color;
            const light = lighting ? faceLight(vertices[3 * i], vertices[3 * i + 1], vertices[3 * i + 2]) : 1;
            return 'rgb(' + Array.from(rgb, (x) => Math.round(255 * x * light)).join(',') + ')';
        });
        el._poly = el.view.create('polyhedron3d', [vertices, faces], {
            fillColorArray: colors,
            fillOpacity: 1,
            strokeWidth: 0,
            highlight: false,
            name: ''
        });
    });
}

// Evaluate point references once on input. Keeping the snapshot avoids a
// walk through all parents every time the camera moves.
function snapshot(view, [vertices, faces]) {
    const value = (x) => (typeof x === 'function' ? x() : x);
    function point(row) {
        let p = value(row);
        if (typeof p === 'string') p = view.select(p);
        if (p?.is3D && p.coords) p = p.coords;
        if (p?.length === 4) return [1, 2, 3].map((k) => value(p[k]) / value(p[0]));
        if (Array.isArray(p) && p.some((x) => typeof x === 'function')) return p.map(value);
        return p;
    }
    if (vertices && typeof vertices === 'object' && !Array.isArray(vertices) && !ArrayBuffer.isView(vertices)) {
        const keys = Object.keys(vertices),
            ids = new Map(keys.map((key, i) => [key, i]));
        vertices = keys.map((key) => point(vertices[key]));
        faces = Array.from(faces, (row) => Array.from(row, (id) => ids.get(String(id))));
    } else if (Array.isArray(vertices) && typeof vertices[0] !== 'number') {
        vertices = vertices.map(point);
    }
    return [vertices, faces];
}

export function registerGLMesh(JXG) {
    const Mesh = function () {
        this.version = 0;
        this._fallbackKey = null;
    };
    defineElement(
        JXG,
        Mesh,
        Object.keys(GLMESH_DEFAULTS).map((k) => k.toLowerCase()),
        {
            mesh() {
                return this._mesh;
            },
            setData(parents) {
                if (!Array.isArray(parents) || parents.length !== 2)
                    throw Error('glmesh3d: expected [vertices, faces]');
                try {
                    this._prepare(snapshot(this.view, parents));
                } finally {
                    this._failedKey = this._failedPalette = null;
                }
                return this;
            },
            _prepare(parents) {
                const read = (k) => this.evalVisProp(k);
                if (read('fillopacity') < 1 && !this._warnedOpacity) {
                    this._warnedOpacity = true;
                    JXG.warn('glmesh3d: fillOpacity below 1 is drawn opaque.');
                }
                const options = {
                    fit: read('fit'),
                    up: read('up'),
                    scale: read('scale'),
                    shift: read('shift'),
                    shading: read('shading'),
                    angle: read('angle'),
                    edges: read('edges')
                };
                const fill = read('fillcolor'),
                    stroke = read('strokecolor'),
                    lighting = read('lighting');
                const palette = this.visProp.fillcolorarray || NO_COLORS;
                const geometryKey = JSON.stringify([options, this.view.bbox3D]),
                    key = JSON.stringify([geometryKey, fill, stroke, lighting]);
                if (!parents && this._key === key && this._palette === palette) return;
                if (!parents && this._failedKey === key && this._failedPalette === palette) return;
                this._failedKey = key;
                this._failedPalette = palette;
                const input = parents || this._input;
                const m = parents || geometryKey !== this._geometryKey
                    ? buildTriangles(input[0], input[1], this.view.bbox3D, options)
                    : this._mesh;
                const style = {
                    lighting,
                    color: rgb01(JXG, fill) || [0, 0, 0],
                    lineColor: rgb01(JXG, stroke) || [0, 0, 0]
                };
                if (palette.length) {
                    if (palette.length !== m.count) throw Error('glmesh3d: expected one colour per face');
                    const cache = new Map();
                    style.colors = new Float32Array(m.positions.length);
                    for (let i = 0; i < m.face.length; i++) {
                        const name = palette[m.face[i]];
                        if (!cache.has(name)) cache.set(name, rgb01(JXG, name) || style.color);
                        for (let k = 0; k < 3; k++) style.colors.set(cache.get(name), 9 * i + 3 * k);
                    }
                }
                this._failedKey = this._failedPalette = null;
                this._input = input;
                this._key = key;
                this._palette = palette;
                // Uniform edits need a redraw only. The renderer tracks palette
                // uploads by reference and releases a cleared palette on upload.
                if (m !== this._mesh || (this._style?.colors && !style.colors)) this.version++;
                this._geometryKey = geometryKey;
                this._mesh = m;
                this._style = style;
                this.layer?.invalidate();
            },
            // Attribute callbacks run inside Board.update. Leave a working
            // mesh in place on invalid edits and retry when the values change.
            _refreshMesh() {
                if (this._refreshing || !this.layer) return;
                this._refreshing = true;
                try {
                    this._prepare();
                } catch (error) {
                    JXG.warn(error.message);
                } finally {
                    this._refreshing = false;
                }
            },
            update() {
                if (this.needsUpdate && this._mesh) this._refreshMesh();
                return this;
            },
            updateRenderer() {
                this.needsUpdate = false;
                return this;
            },
            remove() {
                const layer = this.layer;
                this.layer = null;
                if (layer && !layer.destroyed) {
                    layer.remove(this.drawable);
                    if (!layer.count) layer.destroy();
                }
                this.view.__gl3dCtx = null;
                if (this._poly) this.view.removeObject(this._poly);
                this._poly = this._input = this._mesh = this._style = null;
                return this;
            }
        }
    );
    function create(board, parents, attributes) {
        ensureOptions(JXG, board, 'glmesh3d');
        const view = parents[0],
            attr = JXG.copyAttributes(attributes, board.options, 'glmesh3d');
        return constructDrawable(JXG, new Mesh(), view, attr, 'glmesh3d', (el) => {
            el.setData(parents.slice(1));
            el.layer = GLLayer.of(view);
            el.drawable = {
                element: el,
                kind: 'surface',
                opacity: 1,
                get visible() {
                    return el.evalVisProp('visible') !== false;
                },
                get version() {
                    return el.version;
                },
                get occluder() {
                    // A line created before the mesh can ask for depth before
                    // this element gets its own update on the same frame.
                    el._refreshMesh();
                    return !(['cpu', 'lost'].includes(el.layer?.mode) && el.mesh().triangle.length > SVG_LIMIT);
                },
                mesh: () => el.mesh(),
                bounds: () => el.mesh().bounds,
                style: () => el._style,
                pickTriangle: (ctx, x, y) => pick(el, ctx, x, y)
            };
            el.layer.add(el.drawable);
            el.element2D = child2D(view, el, 'curve', [[], []], {
                name: el.name,
                layer: attr.layer ?? el.layer.layerIndex(),
                fixed: true,
                highlight: false,
                withLabel: false,
                strokeColor: () => el.evalVisProp('strokecolor'),
                strokeWidth: 1,
                visible: () => el.drawable.visible
            });
            el.element2D.updateDataArray = function () {
                if (!el.layer) return;
                el._refreshMesh();
                fallback(el, this, JXG);
            };
            if (el.layer.mode === 'cpu' || el.layer.mode === 'lost') el.element2D.updateDataArray();
        });
    }
    create.__gl3dCreator = true;
    JXG.registerElement('glmesh3d', create);
}
