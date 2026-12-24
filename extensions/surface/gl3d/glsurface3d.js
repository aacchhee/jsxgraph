// glsurface3d (C8): a View3D element drawn by the view's GLLayer. Owner WP3.
//
//   view.create('glsurface3d', [F, [x0,x1], [y0,y1]], attrs)        F(x,y) → z
//   view.create('glsurface3d', [X, Y, Z, [u0,u1], [v0,v1]], attrs)  functions of (u,v)
//   view.create('glsurface3d', [grid], attrs)                        a math.sample Grid; shares its triangles
//   view.create('glsurface3d', [grid, f], attrs)                     ... with the analytic f(x,y) for pick/F
//
// `functiongraph3d` and `parametricsurface3d` with `renderer: 'webgl'` create this element.
// The element is a C7 drawable (`el.drawable`) of the view's GLLayer; its element2D is a hook
// curve (visProp.element3d, so it runs while the view rotates) that keeps the drawable in step
// and, in layer modes 'cpu' and 'lost', draws an SVG hidden-line wireframe.
//
// Attributes beyond the core surface ones: colorMap ('ramp' | css | (x, y, z, u, v) → rgb),
// colorRange ('auto' | [lo, hi], the ramp's z range), backColor (null | css: flat colour of the
// back faces, the side opposite F_u × F_v), seam ('none' | 'auto' | {u, v}: see uvWrap(), used
// by the seam-aware hidden-line tests), zClip, wire, lighting, occluder, polygonOffset.
import { GLLayer } from './layer.js';
import { meshOrigin } from './projection.js';
import { worldPositions, sampleGraph, sampleParametric, fromGrid, gridSize, motionMesh, autoSteps, MAX_STEPS, detectWrap } from './mesh.js';
import { splitRuns } from './runs.js';
import { rampFloat32 } from './colors.js';
import {
    viewContext,
    classify,
    clampParameter,
    screenOf,
    ensureOptions,
    defineElement,
    constructDrawable,
    child2D,
    xyzOf
} from './view-ext.js';
import { attrValue, withoutKeys, runsToUser } from './occlusion.js';

export const GLSURFACE_DEFAULTS = {
    resolution: 96,
    // A stable value that changes when a function's inputs change, e.g. () => slider.Value().
    dataKey: null,
    colorMap: 'ramp',
    colorRange: 'auto',
    // The colour of the back faces (the side opposite F_u × F_v): a CSS colour, or null for the
    // front colouring on both sides (FEATURES §5.2).
    backColor: null,
    // How the parameter edges are glued (FEATURES §5.3): 'none', 'auto' (detected from the data,
    // parametric surfaces only) or {u, v} with 'none' | 'periodic' | 'flip'. See uvWrap().
    seam: 'none',
    fillOpacity: 1,
    zClip: false,
    wire: { visible: true, lines: 24, strength: 0.29 },
    lighting: true,
    occluder: 'auto',
    polygonOffset: 0,
    wireframe: { strokeColor: '#5a7fa8', strokeWidth: 0.8, lines: 24 },
    visible: true,
    // Inherit the view's layer unless the wireframe has its own.
    layer: null,
    highlight: false,
    fixed: true,
    needsRegularUpdate: true
};

// Surface settings live on the 3D element. Visibility is shared with the hook curve.
const OWN_KEYS = [
    'visible',
    'resolution',
    'datakey',
    'colormap',
    'colorrange',
    'backcolor',
    'seam',
    'fillopacity',
    'zclip',
    'wire',
    'lighting',
    'occluder',
    'polygonoffset',
    'wireframe'
];

const finite3 = (p) => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

function checkGrid(grid) {
    for (const key of ['n', 'domain', 'vertices', 'triangles']) {
        if (grid[key] == null) throw TypeError('glsurface3d: missing grid.' + key);
    }
    for (const key of ['domain', 'vertices', 'triangles']) {
        if (!Array.isArray(grid[key])) throw TypeError('glsurface3d: expected an array for grid.' + key);
    }
}

function gridMesh(grid) {
    if (typeof grid.mesh !== 'function') return fromGrid(grid);
    const m = grid.mesh(),
        n = grid.vertices.length;
    if (m?.nu !== grid.n || m.nv !== grid.n ||
        m.positions?.length !== 3 * n || m.params?.length !== 2 * n ||
        m.indices?.length !== 3 * grid.triangles.length)
        throw RangeError('glsurface3d: cached mesh does not match its grid');
    return m;
}

const ordered = (a, b) => a > b ? [b, a] : [a, b];

// Core's minimizers require increasing numeric bounds. Evaluate the original surface
// with its own range order, in particular when interpolating a grid or crossing a seam.
function projectionTarget(el) {
    const [u, v] = el.paramRange();
    return {
        view: el.view,
        range_u: ordered(...u),
        range_v: ordered(...v),
        X: el.X.bind(el),
        Y: el.Y.bind(el),
        Z: el.Z.bind(el)
    };
}

// A user function that never throws (a throw counts as a hole in the surface).
function safe(f) {
    return function (a, b) {
        try {
            return f(a, b);
        } catch (e) {
            return NaN;
        }
    };
}

let colorContext;

function browserColor(color) {
    if (typeof document === 'undefined') return null;
    if (!colorContext) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        colorContext = canvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = colorContext;
    if (!ctx) return null;
    ctx.clearRect(0, 0, 1, 1);
    // An invalid assignment leaves fillStyle unchanged.
    ctx.fillStyle = 'transparent';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const rgba = ctx.getImageData(0, 0, 1, 1).data;
    return rgba[3] ? rgba : null;
}

/** 0..1 RGB of a CSS colour, or null. */
export function rgb01(JXG, color) {
    if (typeof color !== 'string' || color === 'none' || color === 'transparent') return null;
    try {
        let c = JXG.rgbParser(color);
        if (!c || c.length < 3) c = browserColor(color);
        if (!c || c.length < 3) return null;
        const v = [0, 1, 2].map((k) => Number(c[k]) / 255);
        return v.every((x) => Number.isFinite(x)) ? v : null;
    } catch (e) {
        return null;
    }
}

function parseParents(JXG, board, parents, parametric) {
    const fn = (f, vars) => {
        if (typeof f === 'function') return f;
        if (typeof f === 'string' && JXG.createFunction) return JXG.createFunction(f, board, vars);
        if (typeof f === 'number') return () => f;
        throw Error('glsurface3d: expected a function, got ' + typeof f);
    };
    const p = parents;
    if (p.length <= 2 && p[0] && typeof p[0] === 'object' && !p[0].is3D) {
        checkGrid(p[0]);
        return { kind: 'grid', grid: p[0], f: typeof p[1] === 'function' ? p[1] : typeof p[0].f === 'function' ? p[0].f : null };
    }
    if (p.length === 3 && parametric && typeof p[0] === 'function')
        return { kind: 'parametric', vector: safe(p[0]), ranges: [p[1], p[2]] };
    if (p.length === 3) return { kind: 'graph', f: fn(p[0], 'x, y'), ranges: [p[1], p[2]] };
    if (p.length === 5)
        return { kind: 'parametric', X: fn(p[0], 'u, v'), Y: fn(p[1], 'u, v'), Z: fn(p[2], 'u, v'), ranges: [p[3], p[4]] };
    throw Error('glsurface3d: parents are [F, [x0,x1], [y0,y1]], [X, Y, Z, [u0,u1], [v0,v1]] or [grid]');
}

let RAMP32 = null;

/** Registers glsurface3d and wraps functiongraph3d / parametricsurface3d (renderer:'webgl'). */
export function registerGLSurface(JXG) {
    if (JXG.elements.glsurface3d?.__gl3dCreator) return;
    const ev = (v) => (JXG.evaluate ? JXG.evaluate(v) : typeof v === 'function' ? v() : v);

    function checkedSpec(board, parents, parametric) {
        const spec = parseParents(JXG, board, parents, parametric),
            ranges = spec.grid ? spec.grid.domain : spec.ranges;
        if (spec.grid) gridSize(spec.grid);
        // Keep the original ranges so sliders and other function-valued endpoints stay live.
        for (const r of [ranges[0], ranges[1]]) {
            const v = typeof r === 'function' ? r() : r;
            if (!(Array.isArray(v) || ArrayBuffer.isView(v)) || v.length !== 2)
                throw TypeError('glsurface3d: expected a two-element parameter range');
            const a = ev(v[0]), b = ev(v[1]);
            if (!Number.isFinite(a) || !Number.isFinite(b) || a === b)
                throw RangeError('glsurface3d: expected distinct finite parameter endpoints');
        }
        return spec;
    }

    const GLSurface3D = function () {
        /** Bumps whenever the mesh is rebuilt (data, resolution or range change). */
        this.version = 0;
        this._data = 0;
        this._mesh = null;
        this._meshKey = null;
        this._cells = null;
        this._style = null;
        this._colors = null;
        this._sig = null;
        this._wrap = null;
        this._wf = null;
        this._wireOn = false;
        this.layer = null;
        this.drawable = null;
    };

    const methods = {
        _setSpec(spec) {
            this.kind = spec.kind;
            this.grid = spec.grid || null;
            this._f = spec.f ? safe(spec.f) : null;
            this._vector = spec.vector || null;
            this._X = spec.X ? safe(spec.X) : null;
            this._Y = spec.Y ? safe(spec.Y) : null;
            this._Z = spec.Z ? safe(spec.Z) : null;
            if (spec.kind === 'grid') {
                this.range_u = spec.grid.domain[0].slice();
                this.range_v = spec.grid.domain[1].slice();
            } else {
                this.range_u = spec.ranges[0];
                this.range_v = spec.ranges[1];
            }
            this._dataKey = this.evalVisProp('datakey');
        },

        _range(r) {
            const v = typeof r === 'function' ? r() : r;
            return [Number(ev(v[0])), Number(ev(v[1]))];
        },

        /** [[u0, u1], [v0, v1]] (world params; x and y for graphs). */
        paramRange() {
            return [this._range(this.range_u), this._range(this.range_v)];
        },

        /** The surface point of world params (u, v): analytic, or interpolated on a grid without f. */
        F(u, v) {
            if (this._vector) {
                const p = this._vector(u, v);
                return p ? [p[0], p[1], p[2]] : [NaN, NaN, NaN];
            }
            if (this.kind === 'parametric') return [this._X(u, v), this._Y(u, v), this._Z(u, v)];
            if (this._f) return [u, v, this._f(u, v)];
            return this._meshPoint(u, v);
        },
        X(u, v) {
            if (this._vector) return this.F(u, v)[0];
            return this.kind === 'parametric' ? this._X(u, v) : u;
        },
        Y(u, v) {
            if (this._vector) return this.F(u, v)[1];
            return this.kind === 'parametric' ? this._Y(u, v) : v;
        },
        Z(u, v) {
            if (this._vector) return this.F(u, v)[2];
            if (this.kind === 'parametric') return this._Z(u, v);
            return this._f ? this._f(u, v) : this._meshPoint(u, v)[2];
        },

        /**
         * How the parameter edges are glued: {u, v}, each 'none', 'periodic' or 'flip' (FEATURES
         * §5.3). From the `seam` attribute; 'auto' detects it from F (mesh.detectWrap) once per
         * data and range. Graphs and grids are never wrapped.
         */
        uvWrap({ pick = false } = {}) {
            // A pick must avoid averaging distant parameters at coincident edges,
            // even when contours and hidden lines use the unglued domain.
            const configured = this.evalVisProp('seam'),
                seam = pick && configured === 'none' ? 'auto' : configured,
                none = { u: 'none', v: 'none' };
            if (this.kind !== 'parametric' || !seam || seam === 'none') return none;
            const ok = (w) => (w === 'periodic' || w === 'flip' ? w : 'none');
            if (typeof seam === 'object') return { u: ok(seam.u), v: ok(seam.v) };
            if (seam !== 'auto') return none;
            // `version` bumps with every new mesh (data, ranges, resolution).
            if (!this._wrap || this._wrap.key !== this.version) {
                const ranges = this.paramRange();
                this._wrap = { key: this.version, value: Object.freeze(detectWrap((u, v) => this.F(u, v), ranges[0], ranges[1])) };
            }
            return this._wrap.value;
        },

        /** Replaces the data (same parent forms as the creator) and rebuilds the mesh. */
        setData(parents) {
            // Stage data and caches, but evaluate attributes on the registered surface.
            // The non-enumerable binding stays on the draft when Object.assign commits it.
            const next = Object.create(this, {
                evalVisProp: { value: this.evalVisProp.bind(this) }
            });
            next._setSpec(checkedSpec(this.board, parents, this._parametricParents));
            next._data++;
            next.mesh();
            next._sync();
            Object.assign(this, next);
            return this;
        },

        _steps() {
            if (this.kind === 'grid') return [this.grid.n, this.grid.n];
            const r = this.evalVisProp('resolution'),
                cap = (x, d) => {
                    const v = Math.round(Number(x));
                    return Number.isFinite(v) ? Math.max(1, Math.min(MAX_STEPS, v)) : d;
                };
            if (r === 'auto') {
                // mesh() already caches by step count. Use the live drawables so that adding or
                // removing a surface at a fixed size updates all auto meshes, irrespective of order.
                let count = 0;
                for (const d of this.layer?.drawables || []) if (d.kind === 'surface') count++;
                const n = autoSteps(this.board.canvasWidth, this.board.canvasHeight, count);
                return [n, n];
            }
            if (Array.isArray(r)) {
                const a = cap(r[0], 96);
                return [a, cap(r[1], a)];
            }
            const a = cap(r, 96);
            return [a, a];
        },

        /** The Mesh (C2), rebuilt when the data, the resolution or a range changes. */
        mesh() {
            const [nu, nv] = this._steps(),
                origin = meshOrigin(this.view?.bbox3D),
                ranges = this.kind === 'grid' ? null : this.paramRange(),
                key = String(origin) + '|' + this._data + '|' + nu + 'x' + nv + '|' + (ranges ? ranges.join(',') : '');
            if (this._mesh && key === this._meshKey) return this._mesh;
            let m;
            if (this.kind === 'grid') m = origin ? fromGrid(this.grid, origin) : gridMesh(this.grid);
            else if (this.kind === 'graph') m = sampleGraph(this._f, ranges[0], ranges[1], { nu, nv, origin });
            else if (this._vector) {
                // sampleParametric reads X, Y, Z in order. Share the evaluation only within
                // that triple: an analytic query at the same (u, v) must see fresh inputs.
                let point;
                const X = (u, v) => {
                    point = this._vector(u, v) || [NaN, NaN, NaN];
                    return point[0];
                };
                m = sampleParametric(X, () => point[1], () => point[2], ranges[0], ranges[1], { nu, nv, origin });
            } else m = sampleParametric(this._X, this._Y, this._Z, ranges[0], ranges[1], { nu, nv, origin });
            this._mesh = m;
            this._meshKey = key;
            this._cells = null;
            this._colors = null;
            this._style = null;
            this.version++;
            return m;
        },

        // Triangle flags per cell of the lattice: bit 0 lower-left (p, p+1, p+W), bit 1 upper-right.
        _cellFlags() {
            if (this._cells) return this._cells;
            const m = this.mesh(),
                nu = m.nu,
                W = nu + 1,
                flags = new Uint8Array(nu * m.nv),
                I = m.indices;
            for (let t = 0; t + 2 < I.length; t += 3) {
                const a = I[t],
                    b = I[t + 1],
                    c = I[t + 2];
                if (b === a + 1 && c === a + W) {
                    const i = a % W;
                    if (i < nu) flags[((a - i) / W) * nu + i] |= 1;
                } else if (b === a + W && c === a + W - 1) {
                    const p = a - 1,
                        i = p % W;
                    if (i < nu) flags[((p - i) / W) * nu + i] |= 2;
                }
            }
            return (this._cells = flags);
        },

        // Cell, local coordinates and triangle of world params (u, v), or null outside.
        _locate(u, v) {
            const m = this.mesh(),
                [[u0, u1], [v0, v1]] = this.paramRange(),
                fu = ((u - u0) / (u1 - u0)) * m.nu,
                fv = ((v - v0) / (v1 - v0)) * m.nv;
            if (!(fu >= -1e-9 && fv >= -1e-9 && fu <= m.nu + 1e-9 && fv <= m.nv + 1e-9)) return null;
            const i = Math.min(m.nu - 1, Math.max(0, Math.floor(fu))),
                j = Math.min(m.nv - 1, Math.max(0, Math.floor(fv))),
                x = fu - i,
                y = fv - j;
            return { i, j, x, y, lower: x + y <= 1, W: m.nu + 1 };
        },

        /** Is (u, v) covered by a triangle of the mesh (holes, jumps and clipped quantiles are not)? */
        covers(u, v) {
            const c = this._locate(u, v);
            if (!c) return false;
            return !!(this._cellFlags()[c.j * this.mesh().nu + c.i] & (c.lower ? 1 : 2));
        },

        // Piecewise-linear point of the mesh at world params (grid surfaces without f).
        _meshPoint(u, v) {
            const c = this._locate(u, v);
            if (!c || !(this._cellFlags()[c.j * this.mesh().nu + c.i] & (c.lower ? 1 : 2))) return [u, v, NaN];
            const p = c.j * c.W + c.i,
                z = (k) => (this.grid ? this.grid.vertices[k][2] : this.mesh().positions[3 * k + 2]);
            let h;
            if (c.lower) h = z(p) + c.x * (z(p + 1) - z(p)) + c.y * (z(p + c.W) - z(p));
            else {
                const q = p + c.W + 1;
                h = z(q) + (1 - c.x) * (z(p + c.W) - z(q)) + (1 - c.y) * (z(p + 1) - z(q));
            }
            return [u, v, h];
        },

        /** The C7 style, rebuilt only when an input changes. */
        style() {
            const m = this.mesh(),
                cm = this instanceof GLFill3D ? this.evalVisProp('fillcolor') : this.visProp.colormap,
                cr = this.evalVisProp('colorrange'),
                bc = this.evalVisProp('backcolor'),
                zc = this.evalVisProp('zclip'),
                wire = this.evalVisProp('wire') || {},
                lighting = this.evalVisProp('lighting') !== false,
                po = Number(this.evalVisProp('polygonoffset')) || 0,
                zr = m.zRange || [NaN, NaN],
                colorRange = Array.isArray(cr) && cr.length >= 2 ? ordered(Number(cr[0]), Number(cr[1])) : zr.slice(),
                clip =
                    zc === 'auto'
                        ? Number.isFinite(zr[0]) && Number.isFinite(zr[1])
                            ? zr.slice()
                            : null
                        : Array.isArray(zc) && zc.length >= 2 && Number.isFinite(Number(zc[0])) && Number.isFinite(Number(zc[1]))
                          ? ordered(Number(zc[0]), Number(zc[1]))
                          : null,
                w = {
                    visible: wire === false ? false : wire.visible !== false,
                    lines: Number(wire.lines) || 24,
                    strength: Number.isFinite(Number(wire.strength)) ? Number(wire.strength) : 0.29
                },
                colorKey = typeof cm === 'function' ? 'fn' : String(cm),
                key = [this.version, colorKey, colorRange, clip, w.visible, w.lines, w.strength, lighting, po, bc].join('|');
            if (this._style && this._style.__key === key && (typeof cm !== 'function' || this._colorFn === cm)) return this._style;
            let color = null,
                colors = null;
            if (typeof cm === 'function') colors = this._vertexColors(cm);
            else if (typeof cm === 'string' && cm !== 'ramp') color = rgb01(JXG, cm);
            this._style = {
                ramp: (RAMP32 ??= rampFloat32()),
                colorRange,
                color,
                colors,
                backColor: bc ? rgb01(JXG, bc) : null,
                clip,
                wire: w,
                lighting,
                polygonOffset: po,
                __key: key
            };
            return this._style;
        },

        /**
         * Axis-aligned bounds [[x0, x1], [y0, y1], [z0, z1]] of the finite mesh vertices, z limited
         * to the clip range, or null (no finite vertex). The layer's depth range covers them.
         */
        dataBounds() {
            const m = this.mesh(),
                clip = this.style().clip,
                key = this._meshKey + '|' + (clip ? clip.join(',') : '');
            if (this._bounds && this._bounds.key === key) return this._bounds.value;
            const P = worldPositions(m),
                lo = [Infinity, Infinity, Infinity],
                hi = [-Infinity, -Infinity, -Infinity];
            for (let k = 0; k + 2 < P.length; k += 3) {
                const x = P[k],
                    y = P[k + 1],
                    z = P[k + 2];
                if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
                if (x < lo[0]) lo[0] = x;
                if (x > hi[0]) hi[0] = x;
                if (y < lo[1]) lo[1] = y;
                if (y > hi[1]) hi[1] = y;
                if (z < lo[2]) lo[2] = z;
                if (z > hi[2]) hi[2] = z;
            }
            if (clip) {
                // Keep the original limits for contour levels. Compare positions
                // with the Float32 limits received by the shader.
                const z0 = m.origin?.[2] ?? 0;
                lo[2] = Math.max(lo[2], Math.fround(clip[0] - z0) + z0);
                hi[2] = Math.min(hi[2], Math.fround(clip[1] - z0) + z0);
            }
            const value = lo.every((v, k) => v <= hi[k]) ? lo.map((v, k) => [v, hi[k]]) : null;
            this._bounds = { key, value };
            return value;
        },

        // Per-vertex colours of colorMap(x, y, z, u, v) → [r, g, b] (0..255), stored as 0..1.
        _vertexColors(cm) {
            if (this._colors && this._colorFn === cm) return this._colors;
            const m = this.mesh(),
                P = worldPositions(m),
                N = P.length / 3,
                out = new Float32Array(3 * N),
                [[u0, u1], [v0, v1]] = this.paramRange();
            for (let k = 0; k < N; k++) {
                const x = P[3 * k],
                    y = P[3 * k + 1],
                    z = P[3 * k + 2];
                if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
                let c;
                try {
                    c = cm(x, y, z, u0 + m.params[2 * k] * (u1 - u0), v0 + m.params[2 * k + 1] * (v1 - v0));
                } catch (e) {
                    c = null;
                }
                if (!c) continue;
                for (let i = 0; i < 3; i++) out[3 * k + i] = Math.max(0, Math.min(255, Number(c[i]) || 0)) / 255;
            }
            this._colorFn = cm;
            this._colors = out;
            return out;
        },

        // Keeps the layer in step with attribute changes (opacity, visibility, colours, clip...).
        _sync() {
            const layer = this.layer;
            if (!layer || layer.destroyed || !this.drawable) return;
            const d = this.drawable,
                visible = d.visible,
                st = this.style(),
                sig = this.version + '|' + visible + '|' + d.opacity + '|' + d.occluder + '|' + st.__key;
            // All callbacks share one string key. The renderer caches their array by identity.
            if (sig !== this._sig || st.colors !== this._syncedColors) {
                this._sig = sig;
                this._syncedColors = st.colors;
                // Hiding must erase the previous frame. Later hidden edits
                // still update the public mesh but cannot affect that frame.
                if (visible || this._wasVisible) layer.invalidate();
                this._wasVisible = visible;
            }
        },

        // A camera change affects projection and visibility only. Keep one
        // world-space sample set, invalidated with the mesh, clip or density.
        _wireSamples(m, range, n) {
            const [[u0, u1], [v0, v1]] = range,
                z0 = m.origin?.[2] ?? 0,
                clip = this.style().clip?.map((z) => Math.fround(z - z0)),
                ns = Math.max(24, Math.min(160, Math.max(m.nu || 0, m.nv || 0) || 96)),
                samples = [];
            const push = (u, v) => {
                const p = this.covers(u, v) ? this.F(u, v) : null,
                    z = clip && p ? Math.fround(p[2] - z0) : null;
                if (!finite3(p) || (clip && (z < clip[0] || z > clip[1]))) samples.push(null);
                else samples.push({ p, uv: [u, v] });
            };
            for (let k = 0; k <= n; k++) {
                const u = u0 + ((u1 - u0) * k) / n;
                for (let j = 0; j <= ns; j++) push(u, v0 + ((v1 - v0) * j) / ns);
                samples.push(null);
            }
            for (let k = 0; k <= n; k++) {
                const v = v0 + ((v1 - v0) * k) / n;
                for (let i = 0; i <= ns; i++) push(u0 + ((u1 - u0) * i) / ns, v);
                samples.push(null);
            }
            return samples;
        },

        /** SVG hidden-line wireframe (layer modes 'cpu' and 'lost'), memoised per camera and data. */
        _wireframe() {
            const ctx = viewContext(this.view),
                wf = this.evalVisProp('wireframe') || {},
                scale = this.layer?.renderScale,
                density = scale > 0 && scale < 1 ? scale : 1,
                n = Math.max(1, Math.round((Number(wf.lines) || 24) * density));
            // The drag can end without changing the camera. Keep the density in the cache key.
            if (this._wf && this._wf.ctx === ctx && this._wf.sig === this._sig && this._wf.n === n) return this._wf.data;
            const params = { range: this.paramRange(), wrap: this.uvWrap() },
                displayed = this.drawable.mesh(),
                // Sparse previews have irregular cuts at holes. The SVG fallback
                // samples at uniform intervals, so keep its original density there.
                mesh = displayed.indices.length < 6 * displayed.nu * displayed.nv ? this.mesh() : displayed,
                old = this._wf,
                samples = old && old.mesh === mesh && old.sig === this._sig && old.n === n
                    ? old.samples
                    : this._wireSamples(mesh, params.range, n);
            const res = splitRuns(samples, {
                project: (p) => screenOf(ctx, p),
                clipW: ctx.clipW,
                hidden: (s) => classify(ctx, s.p, { on: this, uv: s.uv, params }).occluded,
                step: this.layer.motion ? 1 / this.layer.pickScale : 2,
                refine: 1,
                W: ctx.W,
                H: ctx.H
            });
            const data = runsToUser(
                ctx,
                res.runs.filter((r) => !r.hidden)
            );
            this._wf = { ctx, sig: this._sig, n, data, mesh, samples };
            return data;
        },

        // Native functiongraph3d uses nearest-point projection. Direct glsurface3d
        // graphs and sampled grids have a vertical projection contract.
        projectCoords(p, params) {
            const q = xyzOf(p);
            if (this.kind !== 'parametric') {
                const [[u0, u1], [v0, v1]] = this.paramRange(),
                    x = clampParameter(q[0], u0, u1),
                    y = clampParameter(q[1], v0, v1);
                const c = this.F(x, y);
                if (!this._nativeGraph || this.kind === 'grid' || (x === q[0] && y === q[1] && c[2] === q[2])) {
                    params[0] = x;
                    params[1] = y;
                    return [1, ...c];
                }
            }
            // Already on the surface at its params: no search (gliders update on every frame).
            if (params.length === 2 && Number.isFinite(params[0]) && Number.isFinite(params[1])) {
                const c = this.F(params[0], params[1]),
                    tol = 1e-9 * (1 + Math.abs(q[0]) + Math.abs(q[1]) + Math.abs(q[2]));
                if (finite3(c) && Math.abs(c[0] - q[0]) <= tol && Math.abs(c[1] - q[1]) <= tol && Math.abs(c[2] - q[2]) <= tol)
                    return [1, c[0], c[1], c[2]];
            }
            return JXG.Math.Geometry.projectCoordsToParametric([1, q[0], q[1], q[2]], projectionTarget(this), 2, params);
        },

        /**
         * pScr in board user coordinates (as point3d passes it). A pick can only
         * return the front sheet. Start the core minimiser at the glider's own
         * parameters when it is hidden, regardless of its SVG occlusion style.
         */
        projectScreenCoords(pScr, params, cyclic) {
            const seeded = Number.isFinite(params[0]) && Number.isFinite(params[1]),
                hidden = seeded && this.view.isOccluded(this.F(params[0], params[1]), { on: this, uv: params }),
                b = this.board,
                sx = b.origin.scrCoords[1] + pScr[0] * b.unitX,
                sy = b.origin.scrCoords[2] - pScr[1] * b.unitY,
                hit = !hidden && this.view.pick ? this.view.pick([sx, sy], { element: this }) : null;
            if (hit && hit.uv && finite3(hit.xyz)) {
                params[0] = hit.uv[0];
                params[1] = hit.uv[1];
                return [1, hit.xyz[0], hit.xyz[1], hit.xyz[2]];
            }
            const target = projectionTarget(this);
            if (!seeded) {
                const { range_u: [u0, u1], range_v: [v0, v1] } = target;
                params[0] = (u0 + u1) / 2;
                params[1] = (v0 + v1) / 2;
            }
            return JXG.GeometryElement3D.prototype.projectScreenCoords.call(target, pScr, params, cyclic);
        },

        // An earlier element may need this surface's depth before update() runs.
        // View3D replaces matrix3D on each update, including on canvas boards
        // where the core skips updateRenderer() for 3D elements.
        _checkDataKey() {
            if (!this.needsUpdate || (this.visProp.datakey === null && this._dataKey === null)) return;
            if (this._dataFrame === this.view.matrix3D) return;
            this._dataFrame = this.view.matrix3D;
            const key = this.evalVisProp('datakey');
            if (!Object.is(key, this._dataKey)) {
                this._dataKey = key;
                this._data++;
                this.mesh();
            }
        },

        update() {
            if (this.needsUpdate) {
                this._checkDataKey();
                this.mesh();
                this._sync();
            }
            return this;
        },

        updateRenderer() {
            this._dataFrame = null;
            this.needsUpdate = false;
            return this;
        },

        /** Leaves the GL layer; the last drawable destroys it. */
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
    };

    // A filled primitive owns its flat colour. Ordinary surfaces keep
    // fillColor on their fallback curve and use colorMap for the mesh.
    const GLFill3D = function () {
        GLSurface3D.call(this);
    };
    defineElement(JXG, GLSurface3D, OWN_KEYS, methods);
    defineElement(JXG, GLFill3D, [...OWN_KEYS, 'fillcolor'], methods);

    // Each full style belongs to one mesh and is replaced when the callback changes.
    const previewStyles = new WeakMap();

    function drawableOf(el) {
        const preview = () => el.layer?.motion;
        let shifted;
        return {
            id: 0,
            element: el,
            kind: 'surface',
            get version() {
                el._checkDataKey();
                // The renderer caches uploads by drawable version. Switching detail
                // must invalidate that upload even when the source mesh is unchanged.
                return preview() ? el.version + ':motion' : el.version;
            },
            get occluder() {
                const o = el.evalVisProp('occluder');
                return o === undefined || o === null ? 'auto' : o;
            },
            get opacity() {
                const a = Number(el.evalVisProp('fillopacity'));
                return Number.isFinite(a) ? a : 1;
            },
            get visible() {
                return el.evalVisProp('visible') !== false;
            },
            mesh() {
                const mesh = el.mesh();
                return preview() ? motionMesh(mesh) : mesh;
            },
            bounds() {
                el._checkDataKey();
                return el.dataBounds();
            },
            style() {
                let style = el.style();
                const z0 = el.mesh().origin?.[2];
                if (z0) {
                    // Preserve the key for previewStyles across camera-only updates.
                    if (shifted?.source !== style || shifted.z0 !== z0) {
                        const value = { ...style, colorRange: style.colorRange.map((z) => z - z0),
                            clip: style.clip?.map((z) => z - z0) ?? null };
                        shifted = { source: style, z0, value };
                    }
                    style = shifted.value;
                }
                if (!preview() || !style.colors) return style;
                if (previewStyles.has(style)) return previewStyles.get(style);
                const { sourceIndices } = this.mesh();
                if (!sourceIndices) return style;
                const colors = new Float32Array(3 * sourceIndices.length);
                for (let k = 0; k < sourceIndices.length; k++) {
                    const p = sourceIndices[k];
                    for (let c = 0; c < 3; c++) colors[3 * k + c] = style.colors[3 * p + c];
                }
                const reduced = { ...style, colors };
                previewStyles.set(style, reduced);
                return reduced;
            },
            paramRange: () => el.paramRange(),
            surfacePoint: (u, v) => el.F(u, v)
        };
    }

    function create(board, parents, attributes, parametric = false, type = 'glsurface3d') {
        ensureOptions(JXG, board, 'glsurface3d');
        const view = parents[0],
            spec = checkedSpec(board, parents.slice(1), parametric),
            attr = JXG.copyAttributes(attributes, board.options, 'glsurface3d');
        const surface = type === 'glsurface3d' ? new GLSurface3D() : new GLFill3D();
        return constructDrawable(JXG, surface, view, attr, type, (el) => {
            el._setSpec(spec);
            setup(el, attr, parametric);
        });
    }

    function setup(el, attr, parametric) {
        const view = el.view;
        // [F, uRange, vRange] means a vector only for the parametricsurface3d creator.
        // Keep that convention for setData, even after a three-function replacement.
        el._parametricParents = parametric;
        el.layer = GLLayer.of(view);
        el.drawable = drawableOf(el);
        el.layer.add(el.drawable);
        el.mesh();
        const wf = () => el.evalVisProp('wireframe') || {};
        el.element2D = child2D(view, el, 'curve', [[], []], {
            name: el.name,
            layer: attr.layer ?? el.layer.layerIndex(),
            highlight: false,
            fixed: true,
            withLabel: false,
            fillColor: 'none',
            strokeColor: () => wf().strokecolor ?? '#5a7fa8',
            strokeWidth: () => wf().strokewidth ?? 0.8,
            strokeOpacity: () => (el._wireOn ? 1 : 0),
            visible: () => el.evalVisProp('visible') !== false
        });
        el.element2D.updateDataArray = function () {
            el._sync();
            const layer = el.layer,
                mode = layer && !layer.destroyed ? layer.mode : null;
            el._wireOn = (mode === 'cpu' || mode === 'lost') && el.evalVisProp('visible') !== false;
            if (el._wireOn) {
                if (el.visProp.layer == null && this.board.renderer.svgRoot) {
                    const level = layer.layerIndex();
                    if (this.visProp.layer !== level) {
                        this.visProp.layer = level;
                        this.board.renderer.setLayer(this, level);
                    }
                }
                const d = el._wireframe();
                this.dataX = d.X;
                this.dataY = d.Y;
            } else {
                this.dataX = [];
                this.dataY = [];
            }
        };
        el._sync();
    }
    create.__gl3dCreator = true;
    JXG.registerElement('glsurface3d', create);

    const warned = new WeakSet();
    function useWebGL(board, attributes) {
        if (String(attrValue(attributes, 'renderer')).toLowerCase() !== 'webgl') return false;
        if (board.renderer?.svgRoot) return true;
        if (!warned.has(board)) {
            warned.add(board);
            JXG.warn("WebGL surfaces require an SVG board. Using a native surface without contour3d, setData, mesh or view.pick support.");
        }
        return false;
    }
    const wrap = (name, make) => {
        const orig = JXG.elements[name];
        if (typeof orig !== 'function' || orig.__gl3d) return;
        const wrapper = make(orig);
        wrapper.__gl3d = orig;
        JXG.registerElement(name, wrapper);
    };
    wrap('functiongraph3d', (orig) =>
        function (board, parents, attributes) {
            if (!useWebGL(board, attributes)) return orig(board, parents, attributes);
            const surface = JXG.elements.glsurface3d(board, parents.slice(0, 4), withoutKeys(attributes, ['renderer']));
            surface._nativeGraph = true;
            return surface;
        }
    );
    wrap('parametricsurface3d', (orig) =>
        function (board, parents, attributes) {
            // Core's transformed surface requires the native parameter functions.
            if (parents.length === 3 && parents[1]?.elType === 'glsurface3d') {
                throw new Error('Cannot transform a glsurface3d. Apply the transform to the parameter functions instead.');
            }
            if (!useWebGL(board, attributes) || parents.length === 3) return orig(board, parents, attributes);
            // [view, F(u,v) → [x,y,z], range_u, range_v] or the three-function form.
            return JXG.elements.glsurface3d(board, parents, withoutKeys(attributes, ['renderer']), true);
        }
    );
}
