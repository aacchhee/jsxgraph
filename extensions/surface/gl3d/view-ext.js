// View3D extensions (C8): boxAspect, view.pick / isOccluded / occlusionInfo / glLayer /
// getDisplayScale, the shared per-camera query context, createSurfaceView and the angle
// helpers. Owner WP3.
//
// Nothing here runs at import time: install(JXG) in index.js calls installViewExtensions and
// defineElement. Projection uses public View3D fields. The legacy keyboard workaround
// is scoped to a new view in createSurfaceView. Every prototype change is either a
// `??=` addition or a wrapper with a marker, so a second install changes nothing.
import { GLLayer } from './layer.js';
import { viewState, glMatrix, meshOrigin, toScreen } from './projection.js';
import { occludedAt, onSurfaceAt, pickAt, reduceUV } from './depth.js';
import { isOccluder } from './renderer.js';

const TAU = 2 * Math.PI;

/** x wrapped into [lo, hi). */
export function wrapAngle(x, lo, hi) {
    const w = hi - lo;
    return lo + ((((x - lo) % w) + w) % w);
}

/** Explorer camera {azimuth, elevation} → View3D angles {az, el} (F2: az = π − azimuth). */
export function toViewAngles({ azimuth = -0.55, elevation = 0.52 } = {}) {
    return { az: wrapAngle(Math.PI - azimuth, 0, TAU), el: elevation };
}

/** View3D angles {az, el} → explorer camera {azimuth, elevation}. */
export function fromViewAngles({ az, el }) {
    return { azimuth: wrapAngle(Math.PI - az, -Math.PI, Math.PI), elevation: el };
}

// ------------------------------------------------------------------------------ boxAspect

function aspectOf(view) {
    let a;
    try {
        a = view.evalVisProp ? view.evalVisProp('boxaspect') : undefined;
    } catch (e) {
        a = undefined;
    }
    // A4: undefined (a board created before install) counts as null.
    if (!a || a.length !== 3) return null;
    const v = Array.from(a, Number);
    return v.every((x) => Number.isFinite(x) && x > 0) ? v : null;
}

/**
 * Display scale [sx, sy, sz] of a view: sx = 1, sy = (ay/ax)(dx/dy), sz = (az/ax)(dx/dz) from
 * boxAspect [ax, ay, az] and the current bbox3D; [1, 1, 1] without boxAspect.
 */
export function displayScale(view) {
    const a = aspectOf(view),
        b = view.bbox3D;
    if (!a || !b) return [1, 1, 1];
    const d = b.map((r) => Math.abs(r[1] - r[0]));
    if (!d.every((x) => Number.isFinite(x) && x > 0)) return [1, 1, 1];
    return [1, (a[1] / a[0]) * (d[0] / d[1]), (a[2] / a[0]) * (d[0] / d[2])];
}

const isIdentity = (S) => S[0] === 1 && S[1] === 1 && S[2] === 1;

// Q = [[1,0,0,0],[cx(1−sx),sx,0,0],[cy(1−sy),0,sy,0],[cz(1−sz),0,0,sz]]: p ↦ c + S⊙(p − c).
function aspectMatrix(view, S) {
    const c = view.bbox3D.map((r) => (r[0] + r[1]) / 2);
    return [
        [1, 0, 0, 0],
        [c[0] * (1 - S[0]), S[0], 0, 0],
        [c[1] * (1 - S[1]), 0, S[1], 0],
        [c[2] * (1 - S[2]), 0, 0, S[2]]
    ];
}

function mul(A, B) {
    return A.map((row) => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0)));
}
const mulVec = (A, v) => A.map((row) => row.reduce((s, a, k) => s + a * v[k], 0));

// Views of createSurfaceView keep an isotropic screen scale. Parallel projection scales the
// rotated box by size/extent (mat2D[1][1] = size[0]/dx, mat2D[2][2] = size[1]/dy), so the size
// is [S, S·dy/dx]; central projection scales the normalised focal coordinates by size/0.8, so
// the size is [S, S]. Recomputed before every matrix update: the projection type and bbox3D
// may change at run time. The view stays centred on (cx, cy).
function fitIsotropic(view) {
    const f = view.__gl3dIsotropic;
    if (!f) return;
    const b = view.bbox3D,
        dx = b[0][1] - b[0][0],
        dy = b[1][1] - b[1][0],
        central = String(view.evalVisProp('projection')).toLowerCase() === 'central',
        h = central || !(dx > 0 && dy > 0) ? f.S : (f.S * dy) / dx;
    if (view.size[0] === f.S && view.size[1] === h) return;
    view.size = [f.S, h];
    view.llftCorner = [f.cx - f.S / 2, f.cy - h / 2];
}

function installBoxAspect(JXG) {
    const P = JXG.View3D.prototype;
    if (!P.update.__gl3dBoxAspect) {
        const update = P.update;
        const wrapped = function () {
            // The original recomputes the matrices only under this condition (VM §2, probe2).
            const run = this.needsUpdate && this.az_slide && this.el_slide && this.bank_slide;
            if (run) fitIsotropic(this);
            const out = update.apply(this, arguments);
            if (run) {
                const S = displayScale(this);
                if (isIdentity(S)) this._gl3dQ = null;
                else {
                    const Q = aspectMatrix(this, S);
                    this.matrix3D = mul(this.matrix3D, Q);
                    this.matrix3DRotShift = mul(this.matrix3DRotShift, Q);
                    this._gl3dQ = Q;
                }
            }
            return out;
        };
        wrapped.__gl3dBoxAspect = update;
        P.update = wrapped;
    }
    if (P.worldToFocal && !P.worldToFocal.__gl3dBoxAspect) {
        const worldToFocal = P.worldToFocal;
        const wrapped = function (pWorld, homog) {
            const Q = this._gl3dQ;
            const args = Array.from(arguments);
            if (Q && pWorld && pWorld.length === 4) args[0] = mulVec(Q, pWorld);
            return worldToFocal.apply(this, args);
        };
        wrapped.__gl3dBoxAspect = worldToFocal;
        P.worldToFocal = wrapped;
    }
    if (P.getCameraDistance && !P.getCameraDistance.__gl3dBoxAspect) {
        const distance = P.getCameraDistance;
        const wrapped = function () {
            const S = displayScale(this);
            if (isIdentity(S)) return distance.apply(this, arguments);
            // The displayed diagonal (F4): call the original with the displayed box.
            const real = this.bbox3D,
                c = real.map((r) => (r[0] + r[1]) / 2),
                d = real.map((r) => Math.abs(r[1] - r[0]));
            this.bbox3D = real.map((r, k) => [c[k] - (S[k] * d[k]) / 2, c[k] + (S[k] * d[k]) / 2]);
            try {
                return distance.apply(this, arguments);
            } finally {
                this.bbox3D = real;
            }
        };
        wrapped.__gl3dBoxAspect = distance;
        P.getCameraDistance = wrapped;
    }
}

// ------------------------------------------------------------------------------ query context

/** The live (not destroyed) layer of a view, or null; never creates one. */
export function layerOf(view) {
    const layer = GLLayer.of(view, { create: false });
    return layer && !layer.destroyed ? layer : null;
}

// Core may allocate equal matrices again on an unrelated board update.
function sameRows(a, b) {
    return a === b || !!(a && b && a.length === b.length &&
        a.every((row, i) => row.length === b[i].length && row.every((v, j) => v === b[i][j])));
}

function dataStamp(layer) {
    if (!layer) return '';
    let s = layer._epoch + '|' + layer.mode + '|' + layer.pickScale + '|' + layer.count + '|' + !!layer.motion;
    for (const d of layer.drawables) {
        if (!isOccluder(d)) continue;
        s += ';' + d.id + ':' + d.version;
        const st = d.style() || {}, c = st.clip;
        s += 'o' + (c ? c[0] + ',' + c[1] : '') + ':' + (st.polygonOffset || 0);
    }
    // The depth range follows the drawn data bounds (visibility, clip; projection.js depthRadius).
    const b = layer.dataBounds?.();
    if (b) s += '|b' + b.map((r) => r.join(',')).join(',');
    return s;
}

/**
 * The camera and depth data for queries in the current update: projection matrices (float64
 * for exact SVG positions, float32 as the GPU uses), the board transform and, lazily, the
 * layer's DepthBuffer. Cached by camera matrix values and
 * per drawable data, so per-sample queries cost no more than the depth tests themselves.
 */
export function viewContext(view, screenOnly = false) {
    const board = view.board,
        layer = layerOf(view),
        o = board.origin.scrCoords,
        // An axis label needs just x, y and w. The drawn data can change
        // the depth range, but it never changes these projection rows.
        stamp = screenOnly ? null : dataStamp(layer);
    let c = view.__gl3dCtx;
    if (
        c &&
        sameRows(c.m3, view.matrix3D) &&
        sameRows(c.rs, view.matrix3DRotShift) &&
        sameRows(c.vp, view.viewPortTransform) &&
        c.W === board.canvasWidth &&
        c.H === board.canvasHeight &&
        c.ox === o[1] &&
        c.oy === o[2] &&
        c.unitX === board.unitX &&
        c.unitY === board.unitY &&
        c.layer === layer &&
        (screenOnly || c.stamp === stamp)
    )
        return c;
    const state = viewState(view),
        m64 = glMatrix(state, { float64: true });
    c = {
        m3: view.matrix3D,
        rs: view.matrix3DRotShift,
        vp: view.viewPortTransform,
        W: board.canvasWidth,
        H: board.canvasHeight,
        ox: o[1],
        oy: o[2],
        unitX: board.unitX,
        unitY: board.unitY,
        layer,
        stamp: stamp ?? dataStamp(layer),
        // The stamp tracks membership, including changes to auto opacity.
        // A scene with just a box or translucent slices has no hidden points.
        hasOccluders: !!layer?.drawables.some(isOccluder),
        state,
        m64,
        clipW: state.projection === 'central'
            ? (p) => m64[3] * p[0] + m64[7] * p[1] + m64[11] * p[2] + m64[15]
            : null,
        // Overlay queries use world points. Avoid rounding away the translation.
        m32: meshOrigin(state.bbox3D) ? m64 : glMatrix(state),
        _buf: undefined,
        get buf() {
            if (this._buf === undefined) this._buf = this.layer && !this.layer.destroyed ? this.layer.depth() : null;
            return this._buf;
        }
    };
    view.__gl3dCtx = c;
    return c;
}

/** CSS px of a world point (exact SVG position), [NaN, NaN] behind a central camera. */
export function screenOf(ctx, p) {
    const s = toScreen(ctx.m64, p, ctx.W, ctx.H);
    return [s[0], s[1]];
}

/** Board user coordinates of CSS px. */
export function userOf(ctx, sx, sy) {
    return [(sx - ctx.ox) / ctx.unitX, (ctx.oy - sy) / ctx.unitY];
}

/** [x, y, z] of a point given as [x,y,z], [w,x,y,z] or a point3d. */
export function xyzOf(p) {
    if (!p) return null;
    if (p.is3D && p.coords) p = p.coords;
    if (p.length >= 4) {
        const w = p[0] || 1;
        return [p[1] / w, p[2] / w, p[3] / w];
    }
    return [p[0], p[1], p[2]];
}

/** True for a glsurface3d (anything carrying a C7 surface drawable). */
export function isGLSurface(el) {
    return !!(el && el.drawable && el.drawable.kind === 'surface' && typeof el.paramRange === 'function');
}

/** Projection uses interval limits even when sampling follows a descending parameter. */
export function clampParameter(value, a, b) {
    return Math.max(Math.min(a, b), Math.min(value, Math.max(a, b)));
}

/** Normalised params of world params `uv` on surface `on`. */
export function normalizedUV(on, uv, range = on.paramRange()) {
    const [[u0, u1], [v0, v1]] = range;
    return [(uv[0] - u0) / (u1 - u0), (uv[1] - v0) / (v1 - v0)];
}

/**
 * Hidden test of one world point against the context's buffer (C8 isOccluded rule):
 * `on` (an occluding glsurface3d) + world params → uv identity (onSurfaceAt); a null answer,
 * or no `on`, → depth test (occludedAt). Graph surfaces take uv = (x, y) when none is given.
 * @returns {{occluded: boolean, test: 'uv'|'depth'}}
 */
export function classify(ctx, p, { on = null, uv = null, bias, params } = {}) {
    const buf = ctx.hasOccluders && ctx.buf;
    if (!buf || !p || !(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])))
        return { occluded: false, test: 'depth' };
    if (on && isGLSurface(on) && on.drawable.id && buf.u && isOccluder(on.drawable)) {
        let w = uv;
        if (!(w && Number.isFinite(w[0]) && Number.isFinite(w[1])))
            w = on.kind === 'parametric' ? null : [p[0], p[1]];
        if (w) {
            // `wrap`: how the surface glues its parameter edges (periodic / flipped seams), if it
            // says so; onSurfaceAt then compares params modulo those identifications.
            const wrap = params ? params.wrap : on.uvWrap?.();
            const r = onSurfaceAt(buf, ctx.m32, p, { id: on.drawable.id, uv: normalizedUV(on, w, params?.range), wrap });
            if (r !== null) return { occluded: !r, test: 'uv' };
        }
    }
    return { occluded: occludedAt(buf, ctx.m32, p, bias === undefined || bias === null ? {} : { bias }), test: 'depth' };
}

// Point and options of view.isOccluded(p, opts): a glider on a glsurface3d brings its own surface and params.
function queryOf(p, opts = {}) {
    const xyz = xyzOf(p);
    let on = opts.on ?? null,
        uv = opts.uv ?? null;
    if (p && p.is3D && p.slide && !on && isGLSurface(p.slide)) on = p.slide;
    if (p && p.is3D && on && on === p.slide && !uv && p.position && p.position.length === 2) uv = p.position;
    return { xyz, on, uv, bias: opts.bias };
}

// Newton steps in screen space: the analytic surface point under the pointer (A4 refinement).
function refinePick(ctx, el, uv, target) {
    const [[u0, u1], [v0, v1]] = el.paramRange(),
        wrap = el.uvWrap?.({ pick: true }),
        // A nearest pixel can be on the other side of a seam. A Newton step across that
        // edge continues on the glued sheet (with a reflection for a flip seam).
        constrain = (u, v) => {
            if (wrap && (wrap.u !== 'none' || wrap.v !== 'none')) {
                const [a, b] = reduceUV([(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)], wrap);
                u = u0 + a * (u1 - u0);
                v = v0 + b * (v1 - v0);
            }
            return [clampParameter(u, u0, u1), clampParameter(v, v0, v1)];
        },
        hu = 1e-6 * (u1 - u0) || 1e-9,
        hv = 1e-6 * (v1 - v0) || 1e-9,
        at = (u, v) => {
            const p = el.F(u, v);
            if (!p || !(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]))) return null;
            const s = toScreen(ctx.m64, p, ctx.W, ctx.H);
            return Number.isFinite(s[0]) && Number.isFinite(s[1]) ? s : null;
        };
    let cur = uv,
        s = at(cur[0], cur[1]);
    if (!s) return uv;
    let err = Math.hypot(s[0] - target[0], s[1] - target[1]);
    for (let k = 0; k < 4 && err > 1e-5; k++) {
        const su = at(cur[0] + hu, cur[1]),
            sv = at(cur[0], cur[1] + hv);
        if (!su || !sv) break;
        const a = (su[0] - s[0]) / hu,
            b = (sv[0] - s[0]) / hv,
            c = (su[1] - s[1]) / hu,
            d = (sv[1] - s[1]) / hv,
            det = a * d - b * c;
        if (!(Math.abs(det) > 0)) break;
        const ex = target[0] - s[0],
            ey = target[1] - s[1],
            du = (d * ex - b * ey) / det,
            dv = (-c * ex + a * ey) / det,
            next = constrain(cur[0] + du, cur[1] + dv),
            sn = at(next[0], next[1]);
        if (!sn) break;
        const e2 = Math.hypot(sn[0] - target[0], sn[1] - target[1]);
        if (!(e2 < err)) break;
        cur = next;
        s = sn;
        err = e2;
    }
    // Guard (fix h): a refined uv that does not reproject onto the pointer (within 0.75 px), or
    // that lies behind another sheet, left the picked sheet: keep the buffer's bilinear uv.
    if (cur === uv || !(err <= 0.75)) return uv;
    const p = el.F(cur[0], cur[1]);
    if (classify(ctx, p, { on: el, uv: cur }).occluded) return uv;
    // Beside a cut edge the steps can lead onto the part that zClip has removed.
    const clip = el.style().clip;
    if (clip) {
        const [lo, hi] = clip,
            cut = (z) => Math.max(0, lo - z, z - hi);
        if (cut(p[2]) - cut(el.F(uv[0], uv[1])[2]) > 1e-3 * (hi - lo)) return uv;
    }
    return cur;
}

function pointerXY(view, where) {
    if (where && typeof where.clientX === 'number') {
        const b = view.board;
        if (typeof b.getMousePosition === 'function') return b.getMousePosition(where);
        const r = b.containerObj.getBoundingClientRect();
        return [where.clientX - r.left, where.clientY - r.top];
    }
    return [Number(where[0]), Number(where[1])];
}

const methods = {
    /** The GLLayer of this view (created unless `create` is false). */
    glLayer(create = true) {
        return GLLayer.of(this, { create });
    },

    /** [sx, sy, sz] from boxAspect; [1, 1, 1] without it. */
    getDisplayScale() {
        return displayScale(this);
    },

    /**
     * The frontmost occluding surface at CSS px (relative to the container) or a PointerEvent:
     * {element, uv, xyz, screen, depth} or null, where uv are world params and xyz is
     * element.F(u, v). opts: {element} restricts the answer to one surface, {refine: false}
     * skips the Newton refinement of the bilinear buffer pick (A4).
     */
    pick(where, opts = {}) {
        const layer = layerOf(this);
        if (!layer || !layer.count || !where) return null;
        const [sx, sy] = pointerXY(this, where);
        if (!(Number.isFinite(sx) && Number.isFinite(sy))) return null;
        const ctx = viewContext(this),
            buf = ctx.buf;
        if (!buf) return null;
        const hit = pickAt(buf, sx, sy, (id) => layer.drawable(id)?.element?.uvWrap?.({ pick: true }));
        if (!hit || !hit.id) return null;
        const d = layer.drawable(hit.id),
            element = d && d.element;
        if (!element || (opts.element && opts.element !== element)) return null;
        if (hit.u === null || hit.u === undefined || Number.isNaN(hit.u))
            return { element, uv: null, xyz: null, screen: [sx, sy], depth: hit.depth };
        const [[u0, u1], [v0, v1]] = element.paramRange();
        let uv = [u0 + hit.u * (u1 - u0), v0 + hit.v * (v1 - v0)];
        if (opts.refine !== false) uv = refinePick(ctx, element, uv, [sx, sy]);
        return { element, uv, xyz: element.F(uv[0], uv[1]), screen: [sx, sy], depth: hit.depth };
    },

    /**
     * Is p behind what the GL layer drew? p: [x,y,z] | [1,x,y,z] | point3d.
     * opts: {on: glsurface3d the point lies on, uv: its world params, bias}.
     */
    isOccluded(p, opts = {}) {
        const q = queryOf(p, opts);
        if (!q.xyz || !layerOf(this)) return false;
        return classify(viewContext(this), q.xyz, q).occluded;
    },

    /** {occluded, outside, by: element|null, depth, test: 'uv'|'depth'} for p (see isOccluded). */
    occlusionInfo(p, opts = {}) {
        const q = queryOf(p, opts),
            layer = layerOf(this);
        if (!q.xyz) return { occluded: false, outside: true, by: null, depth: null, test: 'depth' };
        const ctx = viewContext(this),
            s = toScreen(ctx.m32, q.xyz, ctx.W, ctx.H),
            outside = !(s[0] >= 0 && s[1] >= 0 && s[0] < ctx.W && s[1] < ctx.H);
        if (!layer || !ctx.buf) return { occluded: false, outside, by: null, depth: null, test: 'depth' };
        const r = classify(ctx, q.xyz, q),
            hit = outside ? null : pickAt(ctx.buf, s[0], s[1]),
            d = hit && hit.id ? layer.drawable(hit.id) : null;
        return {
            occluded: r.occluded,
            outside,
            by: r.occluded && d ? d.element || null : null,
            depth: hit ? hit.depth : null,
            test: r.test
        };
    }
};

/** Installs boxAspect and the view methods on JXG.View3D.prototype (idempotent). */
export function installViewExtensions(JXG) {
    installBoxAspect(JXG);
    const P = JXG.View3D.prototype;
    for (const name of Object.keys(methods)) P[name] ??= methods[name];
    // Removing a view releases its GL context with it.
    if (typeof P.remove === 'function' && !P.remove.__gl3d) {
        const remove = P.remove;
        const wrapped = function () {
            const layer = this._glLayer;
            if (layer && !layer.destroyed) layer.destroy();
            return remove.apply(this, arguments);
        };
        wrapped.__gl3d = remove;
        P.remove = wrapped;
    }
}

// ------------------------------------------------------------------------------ elements

/**
 * Board options for an element type registered after the board was created (C8 install
 * step 2): copies JXG.Options[type] into board.options once.
 */
export function ensureOptions(JXG, board, type) {
    if (board.options && !board.options[type] && JXG.Options[type]) board.options[type] = JXG.deepCopy(JXG.Options[type]);
}

/**
 * A GL3D element owns its renderer settings. Keep the usual SVG attributes on the
 * core path, but read the 3D values (including callbacks) for the keys in `own`.
 * An element with no hook curve, such as contour3d, owns all of its attributes.
 */
export function defineElement(JXG, Ctor, own, proto) {
    const keys = new Set(own);
    Ctor.prototype = new JXG.GeometryElement();
    JXG.copyPrototypeMethods(Ctor, JXG.GeometryElement3D, 'constructor3D');
    const { getAttribute: get, getAttributes: getAll } = Ctor.prototype;
    JXG.extend(Ctor.prototype, {
        getAttribute(key) {
            key = key.toLowerCase();
            if (!this.element2D || keys.has(key)) return this.visProp[key];
            return get.call(this, key);
        },

        getAttributes() {
            if (!this.element2D) return JXG.GeometryElement.prototype.getAttributes.call(this);
            const attrs = getAll.call(this);
            for (const key of keys) attrs[key] = JXG.deepCopy(this.visProp[key]);
            return attrs;
        },

        setAttribute(...args) {
            return setOwnAttributes(this, args, keys);
        },

        ...proto
    });
    return Ctor;
}

/**
 * Apply the whole edit before updating the board. Calling the stock 3D setter
 * for the remaining keys would forward the same object once per key.
 */
export function setOwnAttributes(el, args, own) {
    const attrs = {},
        rest = {};
    for (const arg of args) {
        if (typeof arg === 'string') {
            const i = arg.indexOf(':');
            if (i > 0) attrs[arg.slice(0, i).trim()] = arg.slice(i + 1).trim();
        } else if (Array.isArray(arg)) attrs[arg[0]] = arg[1];
        else if (arg && typeof arg === 'object') Object.assign(attrs, arg);
    }
    for (const [k, raw] of Object.entries(attrs)) {
        const key = k.replace(/\s+/g, '').toLowerCase(),
            // Match GeometryElement.setAttribute for the string form "visible: false".
            value = key === 'visible' && (raw === 'false' || raw === 'true') ? raw === 'true' : raw;
        el._set(key, value);
        // The hook and the drawable both use visibility. The hook may initially
        // contain a wrapper around the 3D predicate, so read back the original.
        if (el.element2D && (key === 'visible' || !own.has(key))) rest[k] = value;
    }
    if (Object.keys(rest).length) el.element2D.setAttribute(rest);
    else if (!el.board.isSuspendedUpdate && Object.keys(attrs).length) el.board.update();
    return el;
}

/** Base constructor body of a 3D element. */
export function construct3D(JXG, el, view, attr, type, elType) {
    el.constructor(view.board, attr, type, JXG.OBJECT_CLASS_3D);
    el.constructor3D(view, elType);
    el.board.finalizeAdding(el);
}

/**
 * Core registers the element by name and id before evaluating its attributes. If setup
 * fails, release only this drawable and its hook, including a partially created curve.
 */
export function constructDrawable(JXG, el, view, attr, type, setup) {
    const board = view.board,
        previous = GLLayer.of(view, { create: false }),
        boardObject = board.objects[attr.id],
        viewObject = view.objects[attr.id],
        boardName = board.elementsByName[attr.name],
        viewName = view.elementsByName[attr.name];
    previous?.checkCapacity();

    function rollback(error) {
        const layer = GLLayer.of(view, { create: false });
        if (layer && el.drawable) layer.remove(el.drawable);
        if (layer && layer !== previous && !layer.count) layer.destroy();
        el.layer = null;
        if (view.elementsByName[el.name] === el) delete view.elementsByName[el.name];
        if (board.elementsByName[el.name] === el) delete board.elementsByName[el.name];
        const registered = view.objects[el.id] === el,
            resume = registered && !board.isSuspendedUpdate && !board.inUpdate;
        // Curve construction can throw between board.setId and el.addChild.
        if (registered && !el.element2D) {
            const hook = board.objectsList.find((o) => o.visProp?.element3d === el);
            if (hook) {
                el.element2D = hook;
                el.addChild(hook);
            }
        }
        // removeObject updates the board. A dependent element may look up
        // the old surface by name or id as soon as that update starts.
        if (resume) board.suspendUpdate();
        try {
            if (registered) view.removeObject(el);
        } finally {
            if (boardObject) board.objects[attr.id] = boardObject;
            if (viewObject) view.objects[attr.id] = viewObject;
            if (boardName) board.elementsByName[attr.name] = boardName;
            if (viewName) view.elementsByName[attr.name] = viewName;
            if (resume) board.unsuspendUpdate();
        }
        throw error;
    }

    try {
        construct3D(JXG, el, view, attr, JXG.OBJECT_TYPE_SURFACE3D ?? 0, type);
        setup(el);
    } catch (error) {
        rollback(error);
    }
    // Board.create finishes construction with one fullUpdate outside the element factory.
    el.fullUpdate = function (...args) {
        delete el.fullUpdate;
        try {
            return el.fullUpdate(...args);
        } catch (error) {
            rollback(error);
        }
    };
    return el;
}

/**
 * Creates a 2D helper element of a 3D element: `element3d` makes it re-run while the view
 * rotates (F7). It becomes a child of `el` (removed with it).
 */
export function child2D(view, el, type, parents, attrs) {
    const a = { ...attrs, element3d: el, id: null };
    if (!('name' in a)) a.name = '';
    const e = view.create(type, parents, a);
    e.view = view;
    e.dump = false;
    el.addChild(e);
    el.inherits.push(e);
    e.setParents(el);
    return e;
}

/**
 * A counter per board that increases after every board update; memoised per-update results
 * key on it together with the query context.
 */
export function updateTick(board) {
    if (!board.__gl3dTick) {
        board.__gl3dTick = { n: 0 };
        board.on('update', () => {
            board.__gl3dTick.n++;
        });
    }
    return board.__gl3dTick.n;
}

/**
 * `rendNode.dataset.sx = tag` on a 2D element, re-applied after every board update in case
 * JSXGraph recreated the node (C8 tags).
 */
export function setTag(el2d, tag) {
    if (!el2d) return;
    const board = el2d.board;
    if (tag === null || tag === undefined || tag === '') {
        if (board.__gl3dTags?.delete(el2d) && el2d.rendNode?.dataset) delete el2d.rendNode.dataset.sx;
        return;
    }
    if (!board.__gl3dTags) {
        const tags = (board.__gl3dTags = new Map());
        board.on('update', () => {
            for (const [e, t] of tags) {
                if (board.objects[e.id] !== e) tags.delete(e);
                else if (e.rendNode && e.rendNode.dataset && e.rendNode.dataset.sx !== t) e.rendNode.dataset.sx = t;
            }
        });
    }
    board.__gl3dTags.set(el2d, String(tag));
    if (el2d.rendNode && el2d.rendNode.dataset) el2d.rendNode.dataset.sx = String(tag);
}

// ------------------------------------------------------------------------------ createSurfaceView

function configurePageKeys(view, attributes) {
    const explicit = Object.keys(attributes || {}).some((k) => k.toLowerCase() === 'values');
    if (view.keyDownHandler) {
        // A core with the named handler already honours an empty list.
        if (!explicit) view.setAttribute({ values: [] });
        return;
    }
    // 1.14.4 always steps through the presets and throws on an empty list.
    // Adjust only this view's listener, leaving other views and page controls alone.
    if (view.x_internalkeydown?.length !== 1) return;
    const container = view.board.containerObj,
        legacy = view.x_internalkeydown[0];
    container.removeEventListener('keydown', legacy);
    if (!explicit && !['az', 'el', 'bank'].some((a) => view.evalVisProp(a + '.keyboard.enabled'))) return;
    // Keep native axis shortcuts and allow the preset list to change after creation.
    const listener = (event) => {
        if ((event.key === 'PageUp' || event.key === 'PageDown') && !view.evalVisProp('values')?.length) return;
        legacy(event);
    };
    listener.origin = legacy.origin;
    view.x_internalkeydown[0] = listener;
    container.addEventListener('keydown', listener);
    const remove = view.remove;
    view.remove = function (...args) {
        container.removeEventListener('keydown', listener);
        return remove.apply(this, args);
    };
}

/**
 * A View3D with ascending box ranges, set up for surfaces (C8): isotropic screen scale (size [S, S·dy/dx] in parallel
 * projection, [S, S] in central projection, kept up to date by the update wrapper) centred on
 * the board origin, boxAspect, no core axes or planes, sliders hidden unless asked for, View3D
 * pointer and keyboard rotation in azimuth and elevation with navigation 'view3d'. `boxAspect` defaults
 * to null (the box shown in its true proportions); the explorer passes state.BOX_ASPECT.
 */
export function createSurfaceView(board, opts = {}) {
    const box = opts.box3D?.map(([a, b]) => a > b ? [b, a] : [a, b]) || [
            [-1, 1],
            [-1, 1],
            [-1, 1]
        ],
        aspect = opts.boxAspect === undefined ? null : opts.boxAspect,
        S = opts.size ?? 2,
        dx = box[0][1] - box[0][0],
        dy = box[1][1] - box[1][0],
        central = String(opts.projection || 'parallel').toLowerCase() === 'central',
        size = [S, central ? S : (S * dy) / dx],
        own = (opts.navigation ?? 'own') !== 'view3d',
        sliders = !!opts.sliders,
        hidden = { visible: false },
        // Core otherwise builds and reprojects 300 shaded faces for the three
        // hidden rear planes, even with axesPosition 'none'. Keep the six native
        // planes, bounding their invisible grid work for large coordinate ranges.
        span = Math.max(...box.map(([lo, hi]) => Math.ceil(hi) - Math.floor(lo)), 1),
        plane = { visible: false, type: 'wireframe', mesh3d: { visible: false, stepWidthU: span, stepWidthV: span } },
        // Private cameras can opt out of slider labels. Otherwise moving
        // an invisible slider measures its HTML text on every frame.
        slider = () => !sliders && opts.sliderLabels === false ? { visible: false, withLabel: false } : { visible: sliders },
        nav = (enabled) => ({
            slider: slider(),
            pointer: { enabled, key: 'none' },
            keyboard: { enabled }
        });
    const attrs = {
        projection: opts.projection || 'parallel',
        boxAspect: aspect,
        ...(opts.webglLayer === undefined ? {} : { webglLayer: opts.webglLayer }),
        axesPosition: 'none',
        xPlaneRear: plane,
        yPlaneRear: plane,
        zPlaneRear: plane,
        xPlaneFront: plane,
        yPlaneFront: plane,
        zPlaneFront: plane,
        xPlaneRearYAxis: hidden,
        xPlaneRearZAxis: hidden,
        yPlaneRearXAxis: hidden,
        yPlaneRearZAxis: hidden,
        zPlaneRearXAxis: hidden,
        zPlaneRearYAxis: hidden,
        xPlaneFrontYAxis: hidden,
        xPlaneFrontZAxis: hidden,
        yPlaneFrontXAxis: hidden,
        yPlaneFrontZAxis: hidden,
        zPlaneFrontXAxis: hidden,
        zPlaneFrontYAxis: hidden,
        az: nav(!own),
        el: nav(!own),
        bank: { slider: slider(), pointer: { enabled: false }, keyboard: { enabled: false } },
        trackball: { enabled: !own && !!opts.trackball },
        // r = 1: parallel projection then maps the box without View3D's 'auto' stretch of 1.01,
        // so the explorer's legacy projection is reproduced exactly (B9); central projection puts
        // the camera at one box diagonal from the centre.
        r: opts.r ?? 1,
        ...(opts.attributes || {})
    };
    const view = board.create('view3d', [[-size[0] / 2, -size[1] / 2], size, box], attrs);
    if (own) configurePageKeys(view, opts.attributes);
    view.__gl3dIsotropic = { S, cx: 0, cy: 0 };
    const a = toViewAngles(opts.camera || {});
    view.setView(a.az, a.el);
    return view;
}
