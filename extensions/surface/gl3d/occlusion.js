// The `occlusion` attribute (C8): hidden parts of points, texts and curves fade, dash or
// disappear according to what the GL layer drew. Owner WP3.
//
// - point3d / text3d: function-valued fillOpacity, strokeOpacity, fillColor, strokeColor,
//   strokeWidth and visible are set once on element2D; they read `el.occluded`, memoised per
//   query context (camera + layer data) and position.
// - curve3d / line3d / polyline3d (and the curves of contour3d and arrow3d): a run painter
//   projects the samples, splits them into visible and hidden runs (runs.splitRuns), cuts dashes
//   with a continuous phase (runs.dashify) and writes the visible runs into one curve and the
//   hidden runs into a sibling curve. After each update `el.occlusionStats =
//   {visible: px, hidden: px, anyHidden}`.
// Each native creator is wrapped once. Internal point labels display literal
// text even if the point has no occlusion settings.
import { splitRuns, dashify, toNaN } from './runs.js';
import { viewContext, classify, screenOf, userOf, isGLSurface, setTag, updateTick, child2D, xyzOf } from './view-ext.js';

export const OCCLUSION_DEFAULTS = Object.freeze({
    opacity: 0.38,
    width: 0.55,
    dash: 0,
    hide: false,
    hiddenFill: null,
    hiddenStroke: null,
    hiddenStrokeWidth: null,
    on: null,
    uv: null,
    bias: 4 / 16777215,
    step: 1,
    refine: 2,
    tag: null,
    // (ctx, sample, isOccluded) → boolean: a custom hidden test that replaces on/uv/bias, e.g. a curve that
    // lies on two surfaces and is hidden only where both hide it (intersection, FEATURES §5.6).
    test: null
});

const KEYS = Object.keys(OCCLUSION_DEFAULTS);

/** Case-insensitive own property of an attribute object. */
export function attrValue(attrs, key) {
    if (!attrs || typeof attrs !== 'object') return undefined;
    if (key in attrs) return attrs[key];
    const k = key.toLowerCase();
    for (const name of Object.keys(attrs)) if (name.toLowerCase() === k) return attrs[name];
    return undefined;
}

/** A copy of `attrs` with lower-case keys (JSXGraph attribute names are case-insensitive). */
export function lowerKeys(attrs) {
    const out = {};
    for (const name of Object.keys(attrs || {})) out[name.toLowerCase()] = attrs[name];
    return out;
}

/** A copy of `attrs` without `keys` (case-insensitive). */
export function withoutKeys(attrs, keys) {
    const drop = new Set(keys.map((k) => k.toLowerCase())),
        out = {};
    for (const name of Object.keys(attrs || {})) if (!drop.has(name.toLowerCase())) out[name] = attrs[name];
    return out;
}

/** null (no occlusion) or the full option object of `occlusion: true | {...}` (camelCase or lower case keys). */
export function normalizeOcclusion(o) {
    if (!o) return null;
    const out = { ...OCCLUSION_DEFAULTS };
    if (typeof o === 'object') for (const k of KEYS) {
        const v = attrValue(o, k);
        if (v !== undefined) out[k] = v;
    }
    return out;
}

// --------------------------------------------------------------------------- samples

/**
 * C6 Sample of a path entry (A6): [x,y,z] | [x,y,z,t] (index 3 is t) | [x,y,z,u,v] (world
 * params); null or a non-finite point is a break.
 */
export function sampleOf(entry) {
    if (!entry) return null;
    const p = [Number(entry[0]), Number(entry[1]), Number(entry[2])];
    if (!(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]))) return null;
    const s = { p };
    if (entry.length >= 5) s.uv = [Number(entry[3]), Number(entry[4])];
    else if (entry.length === 4) s.t = Number(entry[3]);
    return s;
}

// The hidden test for one compute: opts.on / opts.uv (a function of the sample) / sample.uv.
function hiddenFor(ctx, occl) {
    if (typeof occl.test === 'function') {
        // Reuse this pass's projection and depth buffer for every query along a curve.
        const isOccluded = (point, options) => classify(ctx, point, options).occluded;
        return (s) => !!occl.test(ctx, s, isOccluded);
    }
    const on = occl.on && isGLSurface(occl.on) ? occl.on : null,
        uvf = typeof occl.uv === 'function' ? occl.uv : null,
        // A contour can touch thousands of pixels of the same surface. Read its
        // parameter frame once for this pass, never across path or camera updates.
        params = on && ctx.layer.motion ? { range: on.paramRange(), wrap: on.uvWrap?.() } : null;
    return (s) => {
        let uv = null;
        if (on) uv = uvf ? uvf(s) : s.uv || null;
        return classify(ctx, s.p, { on, uv, bias: occl.bias, params }).occluded;
    };
}

function piecesOf(samples, project, skipDegenerate = false) {
    // Without occlusion every unbroken piece is one visible run.
    const runs = [];
    let run = null,
        length = 0, total = 0;
    const finish = () => {
        if (run && run.points.length > 1 && (!skipDegenerate || length > 0)) runs.push(run);
        run = null;
        total += length;
        length = 0;
    };
    for (const s of samples) {
        const scr = s && s.p ? project(s.p) : null;
        if (!scr || !Number.isFinite(scr[0]) || !Number.isFinite(scr[1])) {
            finish();
            continue;
        }
        if (!run) run = { hidden: false, points: [scr], start: 0 };
        else {
            const q = run.points[run.points.length - 1];
            length += Math.hypot(scr[0] - q[0], scr[1] - q[1]);
            run.points.push(scr);
        }
    }
    finish();
    return { runs, anyHidden: false, lengths: { visible: total, hidden: 0 } };
}

const isPattern = (d) => Array.isArray(d) && d.length >= 2 && Number(d[0]) > 0 && Number(d[1]) > 0;

// Shorten only the final SVG paths, after transitions and dashes have their positions.
// A path of length L with endpoints distance D apart lies in an ellipse whose minor
// diameter is sqrt(L² - D²). Keep the chord while its error is at most half a CSS px.
function simplifyRun(points) {
    let start = points[0], length = 0, next = 1;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i],
            segment = Math.hypot(b[0] - a[0], b[1] - a[1]),
            dx = b[0] - start[0], dy = b[1] - start[1];
        length += segment;
        if (i > 1 && length * length - dx * dx - dy * dy > 1) {
            points[next++] = start = a;
            length = segment;
        }
    }
    points[next++] = points[points.length - 1];
    points.length = next;
}

/**
 * Visible and hidden screen runs of a sample list.
 * @returns {{visible: object[], hidden: object[], stats: {visible, hidden, anyHidden}, ctx}}
 *   visible/hidden: runs (after dashify), screen px
 */
export function computeRuns(view, samples, { occlusion = null, dash = 0, hiddenDash = null } = {}) {
    const ctx = viewContext(view),
        motion = !!ctx.layer?.motion,
        project = (p) => screenOf(ctx, p);
    let res;
    // Keep sampling custom tests and UV callbacks even with an empty depth
    // pass. Ordinary trails only need projection, breaks and dash placement.
    const split = occlusion && ctx.layer;
    if (split && (ctx.hasOccluders || typeof occlusion.test === 'function' || typeof occlusion.uv === 'function'))
        res = splitRuns(samples, {
            project,
            clipW: ctx.clipW,
            hidden: hiddenFor(ctx, occlusion),
            // In motion use the pick buffer pixel size for the probe interval.
            uniform: motion,
            step: (occlusion.step || 1) / (motion ? ctx.layer.pickScale : 1),
            refine: occlusion.refine ?? 2,
            W: ctx.W,
            H: ctx.H
        });
    else res = piecesOf(samples, project, !!split);
    let visible = res.runs.filter((r) => !r.hidden),
        hidden = res.runs.filter((r) => r.hidden);
    const hd = hiddenDash ?? (occlusion && isPattern(occlusion.dash) ? occlusion.dash : null) ?? dash;
    if (isPattern(dash)) visible = dashify(visible, dash);
    if (isPattern(hd)) hidden = dashify(hidden, hd);
    if (motion) {
        for (const r of visible) simplifyRun(r.points);
        for (const r of hidden) simplifyRun(r.points);
    }
    return {
        visible,
        hidden,
        source: res.runs,
        pattern: hd,
        firstHidden: res.runs[0]?.hidden,
        lastHidden: res.runs[res.runs.length - 1]?.hidden,
        stats: { visible: res.lengths.visible, hidden: res.lengths.hidden, anyHidden: res.anyHidden },
        ctx
    };
}

/** NaN-separated board user coordinates of runs. */
export function runsToUser(ctx, runs) {
    const { X, Y } = toNaN(runs, 'visible'),
        x = new Array(X.length),
        y = new Array(Y.length);
    for (let i = 0; i < X.length; i++) {
        if (Number.isNaN(X[i])) {
            x[i] = y[i] = NaN;
            continue;
        }
        const u = userOf(ctx, X[i], Y[i]);
        x[i] = u[0];
        y[i] = u[1];
    }
    return { X: x, Y: y };
}

const asVisible = (runs) => runs.map((r) => ({ ...r, hidden: false }));

// Creating or removing auxiliary curves triggers board updates. Batch the whole change, and
// leave an existing suspension to its owner (e.g. all curves of a contour).
export function batchCurves(board, change) {
    const suspended = board.isSuspendedUpdate;
    if (!suspended) board.suspendUpdate();
    try {
        change();
    } finally {
        if (!suspended) board.unsuspendUpdate();
    }
}

// Built-in sample producers return fresh point arrays or immutable cached paths.
function sameSamples(a, b) {
    return a === b || (a && a.length === b.length && a.every((s, i) => {
        const t = b[i];
        return s === t || (s && t && s.t === t.t &&
            s.p.every((v, j) => v === t.p[j]) && s.uv?.[0] === t.uv?.[0] && s.uv?.[1] === t.uv?.[1]);
    }));
}

// --------------------------------------------------------------------------- run painter

/**
 * Attaches visible/hidden (and halo) curves to a 3D element whose samples come from
 * `samples()`. Paint order (DOM order in the layer): hidden halo, hidden, visible halo,
 * visible. `visibleCurve` reuses an existing curve (curve3d's element2D). `dash` is a px
 * pattern [on, off], 0, or a function returning one (read on every compute).
 * @returns {{visible, hidden, halos: object[], runs: () => object}}
 */
export function attachRuns(view, el, { samples, occlusion = null, dash = 0, halo = null, tag = null, base = {}, visibleCurve = null }) {
    const board = view.board,
        occl = occlusion,
        state = { key: null, value: null };
    el.occlusion = occl;
    el.occlusionStats = { visible: 0, hidden: 0, anyHidden: false };
    let visible = visibleCurve;
    const ev = (key, fallback) => {
        const src = visible || null;
        if (!src) return fallback;
        const v = src.evalVisProp(key);
        return v === undefined || v === null ? fallback : v;
    };
    const runs = () => {
        const ctx = viewContext(view),
            tick = updateTick(board),
            version = el.pathVersion ?? 0;
        if (state.value && state.key && state.key[0] === tick && state.key[1] === ctx && state.key[2] === version)
            return state.value;
        let r;
        try {
            const list = samples(), pattern = typeof dash === 'function' ? dash() : dash,
                cacheable = typeof occl?.test !== 'function' && typeof occl?.uv !== 'function',
                wrap = occl?.on?.uvWrap?.(),
                signature = [pattern, occl?.dash, occl?.step, occl?.refine, occl?.bias,
                    occl?.on?.drawable?.id, wrap?.u, wrap?.v].join('|');
            if (cacheable && state.value?.ctx === ctx && !state.value.error &&
                state.signature === signature && sameSamples(state.samples, list)) {
                state.key[0] = tick;
                state.key[2] = version;
                return state.value;
            }
            state.samples = cacheable ? list : null;
            state.signature = signature;
            r = computeRuns(view, list, { occlusion: occl, dash: pattern });
        } catch (e) {
            r = { visible: [], hidden: [], stats: { visible: 0, hidden: 0, anyHidden: false }, ctx, error: e };
        }
        r.user = {
            visible: runsToUser(r.ctx, r.visible),
            hidden: runsToUser(r.ctx, asVisible(r.hidden))
        };
        el.occlusionStats = r.stats;
        el._runs = r;
        state.key = [tick, ctx, version];
        state.value = r;
        return r;
    };
    const writer = (which) =>
        function () {
            const d = runs().user[which];
            this.dataX = d.X;
            this.dataY = d.Y;
        };
    // Lower-case keys throughout, so an override (strokeColor) replaces the base value
    // (strokecolor) instead of competing with it in copyAttributes.
    const base0 = lowerKeys(base),
        curveBase = { ...base0, highlight: false, dash: base0.dash ?? 0 };
    const showHidden = occl && !occl.hide;
    const make = (attrs, which) => {
        const c = child2D(view, el, 'curve', [[], []], { ...curveBase, ...lowerKeys(attrs) });
        c.updateDataArray = writer(which);
        return c;
    };
    const halos = [];
    let hidden = null,
        hiddenHalo = null,
        visibleHalo = null;
    if (halo && showHidden)
        halos.push(
            (hiddenHalo = make(
                {
                    ...curveBase,
                    strokeColor: halo.strokeColor ?? halo.strokecolor ?? '#ffffffcc',
                    strokeWidth: halo.hiddenWidth ?? halo.hiddenwidth ?? 3,
                    strokeOpacity: () => occl.opacity,
                    lineCap: 'round',
                    visible: () => ev('visible', true) !== false
                },
                'hidden'
            ))
        );
    if (showHidden) {
        hidden = make(
            {
                ...curveBase,
                strokeColor: () => occl.hiddenStroke ?? ev('strokecolor', '#000'),
                strokeWidth: () => occl.hiddenStrokeWidth ?? ev('strokewidth', 1) * occl.width,
                strokeOpacity: () => ev('strokeopacity', 1) * occl.opacity,
                visible: () => ev('visible', true) !== false
            },
            'hidden'
        );
    }
    if (halo)
        halos.push(
            (visibleHalo = make(
                {
                    ...curveBase,
                    strokeColor: halo.strokeColor ?? halo.strokecolor ?? '#ffffffcc',
                    strokeWidth: halo.strokeWidth ?? halo.strokewidth ?? 4.5,
                    strokeOpacity: 1,
                    lineCap: 'round',
                    visible: () => ev('visible', true) !== false
                },
                'visible'
            ))
        );
    if (!visible) visible = make(curveBase, 'visible');
    else visible.updateDataArray = writer('visible');
    setTag(visible, tag);
    if (tag !== null && tag !== undefined && tag !== '') {
        if (hidden) setTag(hidden, tag + '-hidden');
        if (visibleHalo) setTag(visibleHalo, tag + '-halo');
        if (hiddenHalo) setTag(hiddenHalo, tag + '-halo-hidden');
    }
    return { visible, hidden, halos, runs };
}

// --------------------------------------------------------------------------- point3d / text3d

function memoOccluded(el, view, opts) {
    let key = null,
        value = false;
    const on = () => (opts.on && isGLSurface(opts.on) ? opts.on : el.slide && isGLSurface(el.slide) ? el.slide : null);
    return () => {
        const ctx = viewContext(view);
        if (!ctx.hasOccluders) return false;
        const xyz = xyzOf(el.coords),
            surface = on(),
            uv = typeof opts.uv === 'function' ? opts.uv(el) : surface && surface === el.slide ? el.position : null,
            k = xyz ? xyz.join(',') + '|' + (uv ? uv[0] + ',' + uv[1] : '') : '';
        if (key && key[0] === ctx && key[1] === k) return value;
        value = xyz ? classify(ctx, xyz, { on: surface, uv, bias: opts.bias }).occluded : false;
        key = [ctx, k];
        return value;
    };
}

const evaluate = (v, el) => (typeof v === 'function' ? v(el) : v);

// Shortcut keys that stand only for other keys (JXG.Options.shortcuts); resolveShortcuts adds
// the keys they stand for, so the shortcut itself is dropped before forwarding.
const PURE_SHORTCUTS = new Set(['color', 'opacity', 'highlightcolor', 'highlightopacity']);

/** '#rrggbbaa' → ['#rrggbb', a] (as JXG.rgba2rgbo); anything else → null. */
function splitRgba(v) {
    if (typeof v !== 'string' || !/^#[0-9a-f]{8}$/i.test(v)) return null;
    return [v.slice(0, 7), parseInt(v.slice(7), 16) / 255];
}

/**
 * Keeps the function-valued visProps that occlusion (or a derived 2D child) installed on `e2`
 * through later setAttribute calls, which GeometryElement3D.setAttribute forwards to
 * element2D. Each key in `managed` (lower case → handler(value)) goes to its handler instead
 * of replacing the function, and is set on `e2` as well only if the handler returns true;
 * '#rrggbbaa' on a colour key whose opacity key is managed is split first. Everything else is
 * set as before, and the call still ends with the board update.
 */
export function guardAttributes(e2, managed) {
    if (!e2 || typeof e2.setAttribute !== 'function' || e2.__gl3dGuarded) return;
    const orig = e2.setAttribute;
    e2.__gl3dGuarded = true;
    e2.setAttribute = function (...args) {
        let attrs = {};
        for (const a of args) {
            if (typeof a === 'string') {
                const i = a.indexOf(':');
                if (i > 0) attrs[a.slice(0, i).trim()] = a.slice(i + 1).trim();
            } else if (Array.isArray(a)) attrs[a[0]] = a[1];
            else if (a && typeof a === 'object') Object.assign(attrs, a);
        }
        if (typeof this.resolveShortcuts === 'function') attrs = this.resolveShortcuts(attrs);
        const rest = {};
        for (const [k, v0] of Object.entries(attrs)) {
            const key = k.replace(/\s+/g, '').toLowerCase();
            if (PURE_SHORTCUTS.has(key)) continue;
            let v = v0;
            const rgba = key.endsWith('color') ? splitRgba(v) : null,
                op = key.replace('color', 'opacity');
            if (rgba && managed[op]) {
                v = rgba[0];
                managed[op](rgba[1]);
            }
            if (!managed[key] || managed[key](v) === true) rest[k] = v;
        }
        return orig.call(this, rest);
    };
}

function occludePoint(el, opts, text) {
    const view = el.view,
        e2 = el.element2D,
        vp = e2.visProp,
        test = memoOccluded(el, view, opts),
        base = {
            fillopacity: vp.fillopacity,
            strokeopacity: vp.strokeopacity,
            fillcolor: vp.fillcolor,
            strokecolor: vp.strokecolor,
            strokewidth: vp.strokewidth,
            visible: vp.visible,
            highlightfillopacity: vp.highlightfillopacity,
            highlightstrokeopacity: vp.highlightstrokeopacity
        };
    Object.defineProperty(el, 'occluded', { configurable: true, get: test });
    const hidden = () => !!el.occluded;
    const fade = (key) => (arg) => {
        const v = Number(evaluate(base[key], arg ?? el));
        const b = Number.isFinite(v) ? v : 1;
        return hidden() ? b * opts.opacity : b;
    };
    vp.strokeopacity = fade('strokeopacity');
    vp.highlightstrokeopacity = fade(base.highlightstrokeopacity !== undefined ? 'highlightstrokeopacity' : 'strokeopacity');
    if (!text) {
        vp.fillopacity = fade('fillopacity');
        vp.highlightfillopacity = fade(base.highlightfillopacity !== undefined ? 'highlightfillopacity' : 'fillopacity');
        if (opts.hiddenFill !== null && opts.hiddenFill !== undefined)
            vp.fillcolor = (arg) => (hidden() ? opts.hiddenFill : evaluate(base.fillcolor, arg ?? el));
        if (opts.hiddenStrokeWidth !== null && opts.hiddenStrokeWidth !== undefined)
            vp.strokewidth = (arg) => (hidden() ? opts.hiddenStrokeWidth : evaluate(base.strokewidth, arg ?? el));
    }
    if (opts.hiddenStroke !== null && opts.hiddenStroke !== undefined)
        vp.strokecolor = (arg) => (hidden() ? opts.hiddenStroke : evaluate(base.strokecolor, arg ?? el));
    if (opts.hide) vp.visible = (arg) => !hidden() && evaluate(base.visible, arg ?? el) !== false;
    if (opts.tag !== null && opts.tag !== undefined) setTag(e2, opts.tag);
    // A later setAttribute changes the base the fades start from, not the fades themselves.
    const managed = {};
    for (const key of Object.keys(base)) {
        if (typeof vp[key] === 'function' && vp[key] !== base[key]) {
            managed[key] = (v) => {
                // Returning true would tell guardAttributes to overwrite the predicate.
                base[key] = v;
            };
        }
    }
    guardAttributes(e2, managed);
    return el;
}

// --------------------------------------------------------------------------- curve3d / line3d

function curveSamples(el) {
    const pts = el.points || [],
        out = new Array(pts.length);
    let t0 = NaN,
        dt = NaN;
    try {
        const r = el.range && (typeof el.range === 'function' ? el.range() : el.range);
        if (r && pts.length > 1) {
            const s = evaluate(r[0]),
                e = evaluate(r[1]);
            t0 = Number(s);
            // Core accumulates the parameter step. Rounding can skip the
            // last sample when that sum is just above the upper bound.
            if (el.evalVisProp('lastarrow') && !el.dataX && !Array.isArray(el._X) &&
                pts.length + 1 === el.evalVisProp('numberpointshigh')) {
                const tip = sampleOf(el.F(Number(e)));
                if (tip) out.push({ ...tip, t: Number(e) });
            }
            dt = (Number(e) - t0) / (out.length - 1);
        }
    } catch (e) {
        t0 = NaN;
    }
    for (let i = 0; i < pts.length; i++) {
        const s = sampleOf(xyzOf(pts[i]));
        if (s && Number.isFinite(t0)) s.t = t0 + i * dt;
        out[i] = s;
    }
    return out;
}

function lineSamples(el) {
    const e = el.endpoints;
    if (e && e[0] && e[1]) return [sampleOf(xyzOf(e[0].coords)), sampleOf(xyzOf(e[1].coords))];
    if (typeof el.getPointCoords === 'function') {
        try {
            return [sampleOf(el.getPointCoords(0)), sampleOf(el.getPointCoords(1))];
        } catch (err) {
            return [];
        }
    }
    return [];
}

// Cut the shaft in screen coordinates, before applying its dash pattern.
// Keep the original tip for the SVG marker, even on a short or curved run.
function shorten(points, distance) {
    const tip = points[0];
    let length = 0;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i],
            segment = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length + segment < distance && i < points.length - 1) {
            length += segment;
            continue;
        }
        // Leave a nonempty segment for the marker on very short runs.
        const t = segment ? Math.min(0.999, (distance - length) / segment) : 0;
        const base = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        points.splice(0, i, base);
        return { tip, base, length: length + segment * t };
    }
}

function anchorHead(marker, cut, start, tip = 10) {
    if (!marker || !cut) return;
    const dx = cut.tip[0] - cut.base[0], dy = cut.tip[1] - cut.base[1],
        size = Number(marker.getAttribute('markerWidth'));
    if (!size) return;
    // The core defines SVG heads in a ten-unit coordinate system. The bar of type 3 ends at 3.33.
    const offset = 10 * Math.hypot(dx, dy) / size;
    marker.setAttribute('refX', start ? offset : tip - offset);
    if (offset) marker.setAttribute('orient', Math.atan2(dy, dx) * 180 / Math.PI + (start ? 180 : 0));
    else marker.setAttribute('orient', 'auto');
}

function arrowShaft(curve, painter, hidden) {
    const write = curve.updateDataArray;
    let first, last;
    curve.updateDataArray = function () {
        first = last = null;
        if (!this.evalVisProp('firstarrow') && !this.evalVisProp('lastarrow')) return write.call(this);
        const data = painter.runs();
        if (!data.source) return write.call(this);
        const arrow = this.board.renderer.getArrowHeadData(this, this.evalVisProp('strokewidth'), '');
        const paths = [];
        for (const run of data.source) {
            if (run.hidden !== hidden) continue;
            const start = arrow.evFirst && run === data.source[0],
                end = arrow.evLast && run === data.source[data.source.length - 1],
                points = run.points.slice();
            if (start) first = shorten(points, arrow.offFirst);
            if (end) {
                last = shorten(points.reverse(), arrow.offLast);
                points.reverse();
            }
            const shaft = { hidden: false, points, start: run.start + (start ? first.length : 0) };
            const parts = hidden && isPattern(data.pattern) ? dashify([shaft], data.pattern) : [shaft];
            // If the marker falls in a dash gap, extend the adjacent dash up to its base.
            if (!parts.length && (start || end)) parts.push(shaft);
            if (start && parts[0] !== shaft) parts[0].points.unshift(points[0]);
            if (end && parts[0] !== shaft) parts[parts.length - 1].points.push(points[points.length - 1]);
            paths.push(...parts);
        }
        const { X, Y } = runsToUser(data.ctx, paths);
        this.dataX = X;
        this.dataY = Y;
    };
    // Highlighting changes the size of the head, so it needs a new anchor too.
    for (const key of ['updateRenderer', 'highlight', 'noHighlight']) {
        const draw = curve[key];
        curve[key] = function (...args) {
            const result = draw.apply(this, args);
            anchorHead(this.rendNodeTriangleStart, first, true);
            anchorHead(this.rendNodeTriangleEnd, last, false, this.visPropCalc.typeLast === 3 ? 3.33 : 10);
            return result;
        };
    }
}

// SVG markers belong to the ends of the original path. Crossing a surface
// splits that path into two curves, either of which may own each endpoint.
function routeArrows(el, painter) {
    for (const [curve, hidden] of [[painter.visible, false], [painter.hidden, true]]) {
        if (!curve) continue;
        const marker = (key, end) => () => {
            const arrow = el.evalVisProp(key);
            if (!arrow || painter.runs()[end] !== hidden) return false;
            // A filled marker remains legible on a thinner, faded run. Honour
            // any explicit marker style, including its size and shape.
            return arrow === true ? { type: 1 } : arrow;
        };
        curve.visProp.firstarrow = marker('firstarrow', 'firstHidden');
        curve.visProp.lastarrow = marker('lastarrow', 'lastHidden');
        if (curve.board.renderer.svgRoot) arrowShaft(curve, painter, hidden);
    }
}

function occludeCurve(el, opts) {
    const view = el.view;
    const painter = attachRuns(view, el, {
        samples: () => curveSamples(el),
        occlusion: opts,
        tag: opts.tag,
        visibleCurve: el.element2D
    });
    routeArrows(el, painter);
    guardAttributes(el.element2D, { firstarrow: () => {}, lastarrow: () => {} });
    el.hiddenCurve = painter.hidden;
    el.runs = painter.runs;
    return el;
}

function occludeLine(el, opts) {
    const view = el.view,
        seg = el.element2D,
        vp = seg.visProp;
    const base = {
        strokeColor: vp.strokecolor,
        strokeWidth: vp.strokewidth,
        strokeOpacity: vp.strokeopacity,
        dash: vp.dash,
        lineCap: vp.linecap,
        layer: vp.layer,
        visible: vp.visible
    };
    // The segment stays for hit tests and dragging; the runs are drawn by curves.
    vp.firstarrow = vp.lastarrow = false;
    vp.strokeopacity = 0;
    vp.highlightstrokeopacity = 0;
    const painter = attachRuns(view, el, {
        samples: () => lineSamples(el),
        occlusion: opts,
        tag: opts.tag,
        base
    });
    el.runCurve = painter.visible;
    routeArrows(el, painter);
    el.hiddenCurve = painter.hidden;
    el.runs = painter.runs;
    // Later style changes go to the run curves (the hidden one reads the visible one); the
    // segment keeps strokeOpacity 0, or it would draw the whole line over the runs.
    const run = painter.visible,
        runOnly = (key) => (v) => {
            run._set(key, v);
        },
        both = (key) => (v) => {
            run._set(key, v);
            return true;
        };
    guardAttributes(seg, {
        strokeopacity: runOnly('strokeopacity'),
        highlightstrokeopacity: () => {},
        strokecolor: both('strokecolor'),
        strokewidth: both('strokewidth'),
        dash: runOnly('dash'),
        visible: both('visible')
    });
    return el;
}

/**
 * The explicit form of the `occlusion` attribute: makes the hidden parts of a point3d,
 * text3d, curve3d or line3d fade (or dash or disappear). Returns `el`.
 */
export function occlude(el, opts = true) {
    const o = normalizeOcclusion(opts);
    if (!el || !o) return el;
    if (el.__gl3dOccluded) return el;
    el.__gl3dOccluded = true;
    if (el.visProp) el.visProp.occlusion = o;
    switch (el.elType) {
        case 'point3d':
            return occludePoint(el, o, false);
        case 'text3d':
            return occludePoint(el, o, true);
        case 'curve3d':
            return occludeCurve(el, o);
        case 'line3d':
            return occludeLine(el, o);
        default:
            if (el.element2D && el.element2D.elementClass === 1) return occludePoint(el, o, false);
            return el;
    }
}

/** Wraps the point3d, curve3d, line3d and text3d creators once (marker wrapper.__gl3d = orig). */
export function wrapOcclusionCreators(JXG) {
    for (const name of ['point3d', 'curve3d', 'line3d', 'text3d']) {
        const orig = JXG.elements[name];
        if (typeof orig !== 'function' || orig.__gl3d) continue;
        const wrapper = function (board, parents, attributes) {
            if (name === 'point3d') {
                const label = attrValue(attributes, 'label'),
                    display = attrValue(label, 'display') ?? board.options.point3d.label?.display ??
                        board.options.point.label?.display ?? board.options.label?.display ?? board.options.text?.display;
                if (display === 'internal' && attrValue(label, 'parse') === undefined) {
                    attributes = { ...withoutKeys(attributes, ['label']), label: { ...label, parse: false } };
                }
            }
            const el = orig(board, parents, attributes);
            const option = el?.visProp?.occlusion;
            return option ? occlude(el, option) : el;
        };
        wrapper.__gl3d = orig;
        JXG.registerElement(name, wrapper);
    }
}
