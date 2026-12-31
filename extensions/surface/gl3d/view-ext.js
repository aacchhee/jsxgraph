import { fitBox, readCamera, projectionRows } from './port.js';
// View queries, setup and construction helpers for the extension’s own types.
import { GLLayer } from './layer.js';
import { viewState, cameraKey, glMatrix, meshOrigin, toScreen } from './projection.js';
import { bufferPos, occludedAt, onSurfaceAt, pickAt, reduceUV } from './depth.js';
import { depthPixels, hiddenAtOutline } from './outline.js';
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

// ------------------------------------------------------------------------------ query context

/** The live (not destroyed) layer of a view, or null; never creates one. */
export function layerOf(view) {
    const layer = GLLayer.of(view, { create: false });
    return layer && !layer.destroyed ? layer : null;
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
    const layer = layerOf(view),
        camera = readCamera(view),
        revision = cameraKey(viewState(view, camera, false)),
        stamp = screenOnly ? null : dataStamp(layer);
    let c = view.__gl3dCtx;
    if (c && c.revision === revision && c.layer === layer && (screenOnly || c.stamp === stamp)) return c;
    const state = viewState(view, camera),
        { W, H, ox, oy } = state,
        { ux, uy } = projectionRows(state),
        m64 = glMatrix(state, { float64: true });
    c = {
        revision, W, H, ox, oy, ux, uy,
        layer,
        hasOccluders: !!layer?.drawables.some(isOccluder),
        stamp: stamp ?? dataStamp(layer),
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
        },
        get depthPx() {
            return (this._depthPx ??= depthPixels(this.state, this.m64, this.buf.width));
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
    return [(sx - ctx.ox) / ctx.ux, (ctx.oy - sy) / ctx.uy];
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
 * Next to an outline of `on`, its shape tells the two sheets that meet there apart (outline.js).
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
            const nuv = normalizedUV(on, w, params?.range),
                r = onSurfaceAt(buf, ctx.m32, p, { id: on.drawable.id, uv: nuv, wrap });
            if (r !== null)
                return {
                    occluded: hiddenAtOutline(ctx, on, nuv, bufferPos(buf, ctx.m32, p), r, { wrap, bias: bias ?? undefined }) ?? !r,
                    test: 'uv'
                };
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

/** Installs additional view methods on JXG.View3D.prototype (idempotent). */
export function installViewExtensions(JXG) {
    const P = JXG.View3D.prototype;
    for (const name of Object.keys(methods)) P[name] ??= methods[name];
}

// ------------------------------------------------------------------------------ elements

export { ensureOptions, defineElement, setOwnAttributes, construct3D, constructDrawable, child2D } from './port.js';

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

/**
 * A View3D with ascending box ranges, set up for surfaces (C8): isotropic screen scale (size [S, S·dy/dx] for
 * displayed side lengths in parallel projection, [S, S] in central projection) centred on
 * the board origin, optional box proportions, no core axes or planes, sliders hidden unless asked for, View3D
 * pointer and keyboard rotation in azimuth and elevation with navigation 'view3d'.
 */
export function createSurfaceView(board, opts = {}) {
    const box = opts.box3D?.map(([a, b]) => a > b ? [b, a] : [a, b]) || [
            [-1, 1],
            [-1, 1],
            [-1, 1]
        ],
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
        slider = () => !sliders && opts.sliderLabels === false ? { visible: false, withLabel: false } : { visible: sliders },
        nav = (enabled) => ({
            slider: slider(),
            pointer: { enabled, key: 'none' },
            keyboard: { enabled }
        });
    const attrs = {
        projection: opts.projection || 'parallel',
        ...fitBox(opts),
        ...(opts.webglLines === undefined ? {} : { webglLines: opts.webglLines }),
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
    if (own && !Object.keys(opts.attributes || {}).some((k) => k.toLowerCase() === 'values'))
        view.setAttribute({ values: [] });
    const a = toViewAngles(opts.camera || {});
    view.setView(a.az, a.el);
    return view;
}
