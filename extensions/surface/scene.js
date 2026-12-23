// SurfaceScene: several 3D objects in one View3D (C12, FEATURES §2). Owner SCENE_CORE.
//
// mount(root, spec) validates the spec (scene-spec.js), builds a board with a View3D in the
// explorer's box layout and creates every object through its type definition in scene-objects/
// (graphs and parametric surfaces as glsurface3d, curves as occlusion-aware polyline3d, vectors
// as arrow3d, points as point3d or gliders, level lines as contour3d, …). The camera uses
// View3D's own pointer navigation (trackball by default) plus orbitKeys; the controls are plain
// DOM in `.sx-controls`. A bad spec shows its errors in `.sx-error[role=alert]`.
//
// Parameters (U1, FEATURES §3.3): `params` become sliders (param-controls.js) above the other
// controls; a change re-normalizes every object that depends on a changed name and calls its
// type's `update`. Shareable links (U10, FEATURES §4.2): the handle's shareState /
// applyShareState / onShareChange / shareSlot, used by share.js attachShare. The box gets nice
// ranges and ticks (gl3d/ticks.js, fix a); drags lower the GL render and pick scales (fix g).
import { parse } from './math.js';
import { MAX_RESOLUTION, normalizeSpec, normalizeObject } from './scene-spec.js';
import { objectType } from './scene-objects/index.js';
import { BOUNDS_N } from './scene-objects/common.js';
import { translator, BOX_ASPECT } from './scene-shared.js';
import { board as makeBoard } from './boards.js';
import { orbitKeys, quietDefaultAxes, touchOrbit } from './navigation.js';
import { createParams } from './params.js';
import { createParamControls } from './param-controls.js';
import { niceRange, niceTicks, niceGrid } from './gl3d/ticks.js';
import { namespace } from './gl3d/namespace.js';

// Source modules, compiled scripts and separate JSXGraph cores can share a host.
const OWNER = Symbol.for('JSXGraph.SurfaceScene.owner.v1');
const RESOLUTIONS = ['auto', 16, 32, 64, 96, 128, 192, 250];
const ZOOM_MIN = 0.5,
    ZOOM_MAX = 2;
// px of the view height kept free for the tick labels below the box (see the board fit).
const LABEL_PAD = 36;
// Resolution passed to derived objects such as intersections during playback.
const PLAY_RESOLUTION = 64;
// ms without a parameter frame (play) or a pointer move (drag) before full quality returns.
const IDLE = 150;
// Readout text updates per second while a parameter plays.
const READOUT_MS = 250;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const isSurface = (o) => !!objectType(o.type)?.provides?.includes('surface');
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const TAU = 2 * Math.PI;
const wrapPi = (x) => x - TAU * Math.floor((x + Math.PI) / TAU);

// Use the same domain clamp when checking a proposed edit and applying a shared point.
function gliderPosition(uv, domain, map) {
    if (!Array.isArray(uv) || uv.length !== 2 || !uv.every(Number.isFinite)) return null;
    const position = domain.map(([lo, hi], i) => clamp(uv[i], lo, hi)),
        xyz = map(...position);
    return xyz?.every(Number.isFinite) ? { position, xyz } : null;
}

function element(tag, className, attrs = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
}

// Every combination of the parameter values {min, value, max} (cartesian product for up to 3
// parameters; with more, only the current values): the auto box covers the whole family.
function parameterSamples(defs, scope) {
    if (!defs.length || defs.length > 3) return [{ ...scope }];
    let out = [{}];
    for (const d of defs) {
        const values = [...new Set([d.min, scope[d.name], d.max])];
        out = out.flatMap((o) => values.map((v) => ({ ...o, [d.name]: v })));
    }
    return out;
}

// Bounding box of every object, sampled through the `bounds` of its type at every parameter
// sample, each axis widened to a nice range (gl3d/ticks.js niceRange).
function autoBox(s, compile) {
    const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
    const add = (p) => {
        if (!p || !p.every(Number.isFinite)) return;
        for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], p[k]);
            hi[k] = Math.max(hi[k], p[k]);
        }
    };
    const extend = (k, a, b) => {
        lo[k] = Math.min(lo[k], a);
        hi[k] = Math.max(hi[k], b);
    };
    const scope = s.scope,
        saved = { ...scope },
        samples = parameterSamples(s.params, scope);
    try {
        for (const values of samples) {
            Object.assign(scope, values);
            for (const o of s.objects) {
                // Objects that read a parameter are compiled again at these values (ranges and
                // other constants are evaluated at compile time).
                const object = o.uses?.length && samples.length > 1 ? compile(o.id) : o;
                if (object) objectType(o.type)?.bounds?.(object, add, { N: BOUNDS_N, extend });
            }
        }
    } finally {
        Object.assign(scope, saved);
    }
    return lo.map((l, k) => niceRange([l, hi[k]]));
}


// Check the external geometry modules before exposing the bundle API and again at mount,
// including direct source imports. The scene budget assumes exactly this renderer limit.
export function requireGL3D(JXG) {
    const G = JXG?.GL3D;
    if (!G) throw Error('Load jsxgraphcore.js and jsxgraph-gl3d.js before jsxgraph-scene.js');
    if (G.mesh?.MAX_STEPS !== MAX_RESOLUTION)
        throw Error('SurfaceScene requires GL3D.mesh.MAX_STEPS = ' + MAX_RESOLUTION);
    if (typeof G.mesh.detectWrap !== 'function') throw Error('SurfaceScene requires GL3D.mesh.detectWrap');
    if (typeof G.contour?.niceStep !== 'function') throw Error('SurfaceScene requires GL3D.contour.niceStep');
    for (const name of ['createSurfaceView', 'createBoxAxes', 'toViewAngles', 'fromViewAngles']) {
        if (typeof G[name] !== 'function') throw Error('SurfaceScene requires GL3D.' + name);
    }
    return G;
}

/**
 * Mounts a scene in `root` (it becomes `.sx.sx-scene`). Never throws for a bad spec: the errors
 * are shown in `.sx-error[role=alert]` and the returned handle has no view.
 */
export function mount(root, spec = {}, JXG = namespace()) {
    if (typeof root === 'string') root = document.querySelector(root);
    if (!root) throw new Error('SurfaceScene.mount needs a host element.');
    const G = requireGL3D(JXG);
    // The downstream explorer and scene API also expose the active handle on the host.
    (root[OWNER] ?? root.explorer)?.destroy?.();
    const classes = ['sx', 'sx-scene'].filter((name) => !root.classList.contains(name));
    root.classList.add(...classes);
    const viewEl = element('div', 'sx-view'),
        controlsEl = element('div', 'sx-controls'),
        errorEl = element('div', 'sx-error', { role: 'alert' });
    root.append(viewEl, controlsEl, errorEl);

    function claimHost(api) {
        root.explorer = api;
        Object.defineProperty(root, OWNER, { value: api, configurable: true });
        return api;
    }

    function releaseHost(api) {
        if (root[OWNER] !== api) return;
        delete root[OWNER];
        if (root.explorer === api) delete root.explorer;
        root.classList.remove(...classes);
        for (const node of [viewEl, controlsEl, errorEl]) if (node.parentNode === root) node.remove();
    }

    const result = normalizeSpec(spec, { parse });
    // A spec that fails elsewhere still translates its errors, but only with labels that are an
    // object of strings, as normalizeSpec requires (SEC-5).
    const raw = isPlain(spec) ? spec.labels : undefined,
        tr = translator(result.spec?.labels ?? (isPlain(raw) && Object.values(raw).every((v) => typeof v === 'string') ? raw : {}));
    if (!result.ok) return failed(result.errors);
    // A throw while building (a limit the spec check cannot see, a bug in a type) frees what was
    // built and shows the error like a bad spec; the board, its observers and the GL layer would
    // otherwise leak, and the handle would never be registered (SCENE-1).
    const built = { teardown: null };
    try {
        return build();
    } catch (error) {
        try {
            built.teardown?.();
        } catch {
            // Already half torn down.
        }
        globalThis.console?.error?.(error);
        viewEl.replaceChildren();
        controlsEl.replaceChildren();
        return failed([{ path: '', message: String(error?.message ?? error) }]);
    }

    // The handle of a scene that could not be built: errors in .sx-error, no view.
    function failed(errors) {
        errorEl.textContent = errors.map((e) => (e.path ? e.path + ': ' : '') + tr(e.message)).join('\n');
        controlsEl.hidden = true;
        viewEl.hidden = true;
        const api = {
            view: null,
            board: null,
            errors,
            tr,
            object: () => null,
            setResolution() {},
            setZClip() {},
            setOpacity() {},
            setVisible() {},
            setCamera() {},
            answer: () => ({ points: {} }),
            restore: () => false,
            onChange: () => () => {},
            params: () => null,
            play() {},
            pause() {},
            shareState: () => ({ v: 1, k: 'scene' }),
            applyShareState: () => ({ ok: false, applied: [], rejected: [] }),
            onShareChange: () => () => {},
            shareSlot: () => controlsEl,
            inspect: () => ({ mode: 'none', errors: errors.slice(), objects: {} }),
            destroy() {
                releaseHost(api);
            }
        };
        return claimHost(api);
    }

    function build() {
        const listeners = new Set();
        function notify(observers, ...args) {
            for (const fn of [...observers]) {
                try {
                    fn(...args);
                } catch (error) {
                    console.error('SurfaceScene listener failed', error);
                }
            }
        }
        const s = result.spec,
            locale = s.locale,
            number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }),
            fmt = (v) => number.format(Math.abs(v) < 1e-12 ? 0 : v);
        // A value on the step grid of its slider, and a position or height in a range: enough decimals to tell neighbours apart.
        const fixedFormats = new Map(),
            fixed = (v, digits) => {
                const d = Math.max(0, Math.min(15, digits));
                if (!fixedFormats.has(d)) fixedFormats.set(d, new Intl.NumberFormat(locale, { maximumFractionDigits: d, useGrouping: false }));
                return fixedFormats.get(d).format(Math.abs(v) < 1e-12 ? 0 : v);
            },
            decimals = (x) => {
                const [mantissa, exponent] = String(x).split('e');
                return (mantissa.split('.')[1]?.length ?? 0) - Number(exponent ?? 0);
            },
            fmtParam = (v, def) => {
                const digits = Math.max(0, decimals(def.step), decimals(def.min));
                // A paused animation can stop between slider steps.
                const steps = (v - def.min) / def.step;
                return fixed(v, digits + (Math.abs(steps - Math.round(steps)) > 1e-8 ? 2 : 0));
            },
            fmtIn = (v, [lo, hi]) => fixed(v, 3 - Math.floor(Math.log10(hi - lo)));
        // The author's objects and where they stand in the spec (re-normalization, FEATURES §2).
        const specs = new Map(s.objects.map((o) => [o.id, o])),
            infos = new Map();
        {
            let surfaces = 0;
            s.objects.forEach((o, index) => {
                infos.set(o.id, { raw: spec.objects[index], index, surfaceIndex: surfaces });
                if (isSurface(o)) surfaces++;
            });
        }
        let scope = s.scope;
        const compile = (id, values = scope) => {
            const info = infos.get(id);
            return normalizeObject(info.raw, info.index, { parse, scope: values, ids: specs, surfaceIndex: info.surfaceIndex });
        };
        const box = s.box === 'auto' ? autoBox(s, (id) => compile(id).object) : s.box.map((r) => r.slice());
        const ticks = box.map((r) => niceTicks(r));
        const extent = box.map((r) => r[1] - r[0]);
        const aspect = s.boxAspect === 'equal' ? [1, extent[1] / extent[0], extent[2] / extent[0]] : s.boxAspect.map((a) => a / s.boxAspect[0]);
        // The explorer's scale for its BOX_ASPECT box (B9), widened for other proportions so the
        // box fits at any azimuth: horizontal footprint radius and full 3D half-diagonal.
        const rx = Math.hypot(1, aspect[1]),
            kx = rx / Math.hypot(BOX_ASPECT[0], BOX_ASPECT[1]),
            ky = Math.hypot(aspect[2], rx) / Math.hypot(...BOX_ASPECT);
        let zoom = clamp(s.camera.zoom ?? 1, ZOOM_MIN, ZOOM_MAX),
            resolution = s.resolution,
            zClip = s.zClip,
            destroyed = false,
            // The opacity of every surface once the opacity control (or a shared link) set it.
            sceneOpacity = null,
            // The resolution control (setResolution, a shared link) replaced every surface's own
            // resolution; until then the share state leaves the spec's resolutions alone (SCENE-3).
            resolutionSet = false,
            // The resolution and projection controls, when the spec asks for them.
            syncResolution = null,
            opacityInput = null,
            // Moves the z-clip slider to the current clip (shared links).
            syncZClip = null,
            projection = null;

        const handle = makeBoard(viewEl, (w, h) => {
            // LABEL_PAD px of the height stay free for the tick labels under the near corner, which
            // have a fixed size in px (on a phone the box would otherwise push them out of the view).
            const sc = zoom * Math.min(w / (3.31 * kx), (h - LABEL_PAD) / (3.05 * ky)) || 1;
            return [-w / 2 / sc, h / 2 / sc, w / 2 / sc, -h / 2 / sc];
        }, {}, JXG);
        const board = handle.b;
        built.teardown = () => handle.destroy();
        const view = G.createSurfaceView(board, {
            box3D: box,
            boxAspect: aspect,
            projection: s.camera.projection,
            navigation: 'view3d',
            sliderLabels: false,
            trackball: s.camera.trackball,
            // The scene and its saved cameras use signed elevation in either orbit mode.
            attributes: {
                el: {
                    slider: { visible: false, withLabel: false, min: -Math.PI / 2, max: Math.PI / 2 },
                    pointer: { enabled: true, key: 'none' },
                    keyboard: { enabled: false },
                    continuous: false
                }
            },
            camera: { azimuth: s.camera.azimuth, elevation: s.camera.elevation }
        });
        quietDefaultAxes(view);
        const controller = new AbortController(),
            signal = controller.signal;

        board.suspendUpdate();
        view.create('glbox3d', [], { gridLines: box.map((r) => niceGrid(r)) });
        // Tick spacing can be much smaller than the offset of the visible interval.
        const tickNumber = new Intl.NumberFormat(locale, { maximumSignificantDigits: 15, useGrouping: false });
        G.createBoxAxes(view, { fmt: tickNumber.format, ticks });
        const layer = view.glLayer();
        built.teardown = () => {
            destroyed = true;
            controller.abort();
            if (layer && !layer.destroyed) layer.destroy();
            handle.destroy();
        };
        const elements = new Map(),
            visibility = new Map();

        // ------------------------------------------------------------------ parameters
        const params = s.params.length ? createParams(s.params.map((d) => ({ ...d, value: scope[d.name] }))) : null;
        let controls = null;
        const playing = () => !!controls?.playing();

        // ------------------------------------------------------------------ readouts
        // Keep the visible values current, but speak only the settled values.
        const readouts = new Map();
        const summary = element('p', 'sx-sr', { 'aria-live': 'polite' });
        let summaryTimer;
        function announceReadouts() {
            clearTimeout(summaryTimer);
            if (playing() || !readouts.size) return;
            summaryTimer = setTimeout(() => {
                if (playing()) return;
                const text = [...readouts.values()].map((r) => r.text).join('. ');
                if (summary.textContent !== text) summary.textContent = text;
            }, 350);
        }
        let readoutTimer = null,
            readoutShown = 0;
        function showReadouts() {
            readoutTimer = null;
            readoutShown = Date.now();
            announceReadouts();
            for (const r of readouts.values()) if (r.node.textContent !== r.text) r.node.textContent = r.text;
        }
        function readout(id, text) {
            if (destroyed) return;
            if (text === null || text === undefined) {
                readouts.get(id)?.node.remove();
                readouts.delete(id);
                if (!readouts.size) summary.remove();
                announceReadouts();
                controlsEl.hidden = !controlsEl.childElementCount;
                return;
            }
            let r = readouts.get(id);
            if (!r) {
                if (!readouts.size) controlsEl.append(summary);
                const node = element('p', 'sx-readout', { 'data-for': id });
                controlsEl.append(node);
                controlsEl.hidden = false;
                r = { node, text: '' };
                readouts.set(id, r);
            }
            r.text = String(text);
            if (!playing()) {
                clearTimeout(readoutTimer);
                showReadouts();
            } else if (!readoutTimer) readoutTimer = setTimeout(showReadouts, Math.max(0, READOUT_MS - (Date.now() - readoutShown)));
        }
        // Controls go before the readout lines.
        const addControl = (node) => controlsEl.insertBefore(node, controlsEl.querySelector(':scope > .sx-readout'));

        // ------------------------------------------------------------------ updates
        let frame = 0,
            // A pointer is down on the view (a rotation or a glider drag in progress).
            activePointer = null;
        // A full update (not a navigation frame). View3D's az/el pointer handlers (trackball off)
        // act only while board._change3DView is set, which its pointerdown sets and its pointerup
        // clears: a drag in progress keeps the flag, or it would stop rotating after the first
        // IDLE refresh or play frame (V3D-2).
        function quietly(update) {
            const navigating = board._change3DView;
            board._change3DView = false;
            update();
            if (activePointer !== null && navigating) board._change3DView = true;
        }
        function refresh() {
            if (destroyed) return;
            quietly(() => board.update());
        }
        // Runs fn with board updates suspended, then updates once (nested calls: the outermost). Each
        // setAttribute updates the board, with every occlusion test: a control over every surface or a
        // shared state over every object would cost one full update per element (SEC-2).
        let batching = 0,
            wasSuspended = false,
            fullUpdate = false;
        function batch(fn, full = false) {
            if (batching++ === 0) {
                fullUpdate = false;
                wasSuspended = board.isSuspendedUpdate;
                board.suspendUpdate();
            }
            try {
                if (full) fullUpdate = true;
                return fn();
            } finally {
                if (--batching === 0 && !wasSuspended) {
                    if (fullUpdate) quietly(() => board.unsuspendUpdate());
                    else {
                        board.isSuspendedUpdate = false;
                        refresh();
                    }
                }
            }
        }
        // One coalesced board update (and GL render) in the next animation frame.
        function scheduleRefresh() {
            if (destroyed || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                refresh();
            });
        }

        const curveClip = () => (Array.isArray(zClip) ? zClip.slice() : false);
        // What every type's build/update/set* hook sees (scene-objects/index.js SceneContext).
        const ctx = {
            view,
            board,
            JXG,
            G,
            element: (id) => elements.get(id) ?? null,
            spec: (id) => specs.get(id) ?? null,
            authoredClip: s.zClip,
            get zClip() {
                return zClip;
            },
            get resolution() {
                return resolution;
            },
            curveClip,
            tr,
            fmt,
            fmtIn,
            readout,
            params,
            box: () => view.bbox3D.map((r) => r.slice()),
            refresh: scheduleRefresh
        };
        // Phase by phase (surfaces first: levels and gliders refer to them), spec order within a phase.
        const phases = [...new Set(s.objects.map((o) => objectType(o.type).phase ?? 1))].sort((x, y) => x - y);
        const order = phases.flatMap((phase) => s.objects.filter((o) => (objectType(o.type).phase ?? 1) === phase).map((o) => o.id));
        for (const id of order) {
            const o = specs.get(id),
                el = objectType(o.type).build(o, ctx);
            if (el) elements.set(id, el);
        }
        // A glider's authored UV has already been evaluated at mount. From here
        // on only its surface can move the glider in response to a parameter.
        const isGlider = (id) => !!elements.get(id)?.slide;
        // deps(id) = uses(id) ∪ deps(refs) (FEATURES §2).
        const deps = new Map();
        const depsOf = (id, seen = new Set()) => {
            if (deps.has(id)) return deps.get(id);
            const o = specs.get(id);
            if (!o || seen.has(id)) return [];
            seen.add(id);
            const names = new Set(isGlider(id) ? [] : o.uses);
            for (const r of o.refs ?? []) for (const n of depsOf(r, seen)) names.add(n);
            const out = [...names].sort();
            deps.set(id, out);
            return out;
        };
        for (const id of order) depsOf(id);

        viewEl.setAttribute('role', 'img');
        viewEl.tabIndex = 0;
        viewEl.ariaLabel = tr('3D scene. Drag to rotate. Arrow keys rotate. Plus and minus zoom.');
        const hint = element('p', 'sx-hint');
        hint.textContent = tr('Shaded surface needs WebGL. Showing a wireframe.');
        const setMode = (mode) => {
            if (mode === 'cpu') viewEl.after(hint);
            else hint.remove();
            if (viewEl.dataset.gl !== mode) viewEl.dataset.gl = mode;
        };
        board.on('glmode', (mode) => setMode(mode));
        setMode(layer?.mode ?? 'none');
        board.unsuspendUpdate();

        // Controls keep attempted values so playback can advance through an invalid interval.
        // The geometry and shared state use only the most recently accepted values.
        const paramErrors = new Map();
        const lowered = new Map();
        let lowTimer = null;
        // Lowered objects: id → {full} (a surface's own resolution) or {lower: true} (a type with a
        // `lower` hook, such as intersections, whose CPU work per frame scales with its
        // resolution², SCENE-6).
        function lowResolution(changed) {
            for (const id of order) {
                const o = specs.get(id),
                    el = elements.get(id),
                    def = objectType(o.type);
                if (!el || lowered.has(id) || !deps.get(id).some((n) => changed.has(n))) continue;
                if (def.lower) {
                    lowered.set(id, { lower: true });
                    def.lower(el, o, PLAY_RESOLUTION, ctx);
                    continue;
                }
                if (!isSurface(o) || !def.setResolution) continue;
                const full = el.evalVisProp('resolution');
                lowered.set(id, { full });
                const mesh = full === 'auto' ? el.mesh() : null;
                const steps = mesh ? [mesh.nu, mesh.nv] : full;
                const cap = (n) => Math.min(n, 32);
                const low = Array.isArray(steps) ? steps.map(cap) : cap(steps);
                def.setResolution(el, o, low, ctx);
            }
            layer?.setMotion(true);
            clearTimeout(lowTimer);
            lowTimer = setTimeout(fullResolution, IDLE);
        }
        // Back to full quality; `surfaces: false` leaves the surfaces to the caller (setResolution).
        function restoreLowered({ surfaces = false } = {}) {
            clearTimeout(lowTimer);
            lowTimer = null;
            if (!dragTimer) layer?.setMotion(false);
            for (const [id, low] of lowered) {
                const o = specs.get(id),
                    el = elements.get(id),
                    def = objectType(o.type);
                if (!el) continue;
                if (low.lower) def.lower(el, o, null, ctx);
                else if (surfaces) def.setResolution(el, o, low.full, ctx);
            }
            lowered.clear();
        }
        function fullResolution() {
            if (destroyed || !lowTimer) return;
            batch(() => restoreLowered({ surfaces: true }));
        }
        function showParamError(changed, rejected) {
            const failure = paramErrors.values().next().value?.error;
            if (!failure && !errorEl.textContent) return;
            const message = failure ? (failure.path ? failure.path + ': ' : '') + tr(failure.message) : '';
            if (errorEl.textContent !== message) errorEl.textContent = message;
            for (const name of changed) {
                const input = controls?.element.querySelector('[name="param-' + name + '"]');
                if (!input) continue;
                if (rejected) {
                    input.setAttribute('aria-invalid', 'true');
                    input.title = tr('The scene still uses the previous value') + ' ' + fmt(scope[name]);
                } else {
                    input.removeAttribute('aria-invalid');
                    input.removeAttribute('title');
                }
            }
        }
        // setValues notifies synchronously. Include the incoming point positions
        // in this edit even if a rejected slider already shows the requested value.
        let sharedEdit = null;
        function setSharedParams(values, pts) {
            if (!params) return;
            const retry = Object.keys(values).filter((name) => scope[name] !== params.get(name));
            sharedEdit = { retry, pts: isPlain(pts) ? pts : null };
            try {
                const changed = params.setValues(values, { snap: false, source: 'share' });
                if (!changed && retry.length) onParams(retry, 'share');
            } finally {
                sharedEdit = null;
            }
        }
        function onParams(names, source) {
            if (destroyed) return;
            const shared = sharedEdit;
            sharedEdit = null;
            // Preserve a drag that has already moved when playback advances before pointerup.
            const pendingDrag = activePointer !== null && JSON.stringify(answer()) !== last;

            const changed = new Set(names);
            for (const name of shared?.retry ?? []) changed.add(name);
            // Retry a rejected multi-parameter edit together when one of its inputs
            // changes. Independent edits still use the last accepted values.
            for (const [id, edit] of paramErrors) {
                if (!edit.names.some((n) => changed.has(n)) && !deps.get(id).some((n) => changed.has(n))) continue;
                for (const n of edit.names) changed.add(n);
                paramErrors.delete(id);
            }
            // Expressions capture their scope by reference. Compile against a fresh
            // snapshot before changing any live function, mesh or dependent element.
            const candidate = { ...scope },
                staged = new Map(),
                positions = new Map();
            const reject = (id, error) => {
                paramErrors.set(id, { names: [...changed], error });
                showParamError(changed, true);
            };
            for (const name of changed) candidate[name] = params.get(name);
            for (const id of order) {
                if (!deps.get(id).some((n) => changed.has(n))) continue;
                if (isGlider(id)) {
                    // A valid expression can still have a hole at the glider.
                    // Surface definitions run first, so test the proposed map
                    // without changing the live surface or the learner's point.
                    const point = specs.get(id),
                        surface = staged.get(point.on),
                        def = objectType(surface.type),
                        domain = def.domain(surface, ctx),
                        map = def.map(surface, ctx),
                        uv = shared?.pts && Object.hasOwn(shared.pts, id) ? shared.pts[id] : null,
                        next = gliderPosition(uv, domain, map) ?? gliderPosition(elements.get(id).position, domain, map);
                    if (!next) return reject(id, {
                        path: 'objects[' + infos.get(id).index + '].at',
                        message: 'The surface is undefined at this point.'
                    });
                    positions.set(id, next.position);
                    staged.set(id, point);
                    continue;
                }
                const r = compile(id, candidate);
                if (!r.ok) return reject(id, r.errors[0]);
                staged.set(id, r.object);
            }
            showParamError(changed, false);
            // Controls and links can advance even when no object reads these values.
            if (!staged.size) {
                scope = candidate;
                shareChanged();
                return;
            }
            // One board update for every object that follows the parameters (batch, SEC-2).
            batch(() => {
                scope = candidate;
                // setData samples immediately, so cap the mesh before the very first update.
                if (source === 'play' || source === 'input') lowResolution(changed);
                for (const [id, object] of staged) {
                    const previous = specs.get(id),
                        def = objectType(previous.type),
                        el = elements.get(id);
                    specs.set(id, object);
                    if (positions.has(id)) el.position = positions.get(id);
                    // Also for a type that built no element (a readout-only object).
                    if (def.update) {
                        const next = def.update(el ?? null, object, ctx, previous);
                        if (next && next !== el) elements.set(id, next);
                    }
                }
                refresh();
            });
            // Moving the surface or a fixed point is not a learner's answer.
            if (pointIds.length && !pendingDrag) last = JSON.stringify(answer());
            shareChanged();
        }
        params?.subscribe(onParams);

        // ------------------------------------------------------------------ camera
        // The camera includes View3D's bank angle: a trackball drag rolls the view, and a shared link
        // without the roll reopens the figure rotated (CRIT-1). An elevation beyond ±π/2 (the
        // trackball's atan2) is reported as the same orientation with |elevation| ≤ π/2.
        function camera() {
            let { az, el, bank = 0 } = view.angles;
            if (Math.abs(el) > Math.PI / 2) {
                el = Math.sign(el) * Math.PI - el;
                az += Math.PI;
                bank += Math.PI;
            }
            const { azimuth, elevation } = G.fromViewAngles({ az, el });
            return {
                azimuth,
                elevation,
                bank: Math.abs(wrapPi(bank)) < 1e-12 ? 0 : wrapPi(bank),
                zoom,
                projection: view.evalVisProp('projection') === 'central' ? 'central' : 'parallel',
                trackball: !!view.evalVisProp('trackball.enabled')
            };
        }
        function setCamera(next = {}) {
            if (destroyed) return;
            const now = camera(),
                nextZoom = Number.isFinite(next.zoom) ? clamp(next.zoom, ZOOM_MIN, ZOOM_MAX) : zoom,
                project = (next.projection === 'central' || next.projection === 'parallel') && next.projection !== now.projection,
                toggle = typeof next.trackball === 'boolean' && next.trackball !== now.trackball,
                azimuth = Number.isFinite(next.azimuth) ? next.azimuth : now.azimuth,
                elevation = Number.isFinite(next.elevation) ? clamp(next.elevation, -Math.PI / 2, Math.PI / 2) : now.elevation,
                bank = Number.isFinite(next.bank) ? wrapPi(next.bank) : now.bank,
                a = G.toViewAngles({ azimuth, elevation });
            batch(() => {
                if (nextZoom !== zoom) {
                    zoom = nextZoom;
                    handle.refit();
                }
                if (project) {
                    view.setAttribute({ projection: next.projection });
                    view.needsUpdate = true;
                    if (projection) projection.value = next.projection;
                }
                if (toggle) {
                    view.setAttribute({ trackball: { enabled: next.trackball } });
                    // View3D restores the old slider values when their bounds change.
                    // Do this before setting the new pose, not during the final redraw.
                    view.updateAngleSliderBounds();
                }
                view.bank_slide?.setValue(bank);
                view.setView(a.az, a.el);
            }, nextZoom !== zoom || project || toggle);
            shareChanged();
        }
        orbitKeys(viewEl, view, {
            gl3d: G,
            elevationRange: [-Math.PI / 2, Math.PI / 2],
            zoom: (factor) => setCamera({ zoom: zoom * factor }),
            signal
        });
        touchOrbit(viewEl, view, signal);

        // ------------------------------------------------------------------ drags (fix g)
        // Rotations and glider drags render at half resolution and read the pick buffer at a quarter;
        // full quality returns on pointerup/pointercancel or IDLE ms after the last move.
        let dragTimer = null;
        function lowGL() {
            if (!layer || layer.destroyed) return;
            layer.setMotion(true);
            clearTimeout(dragTimer);
            dragTimer = setTimeout(fullGL, IDLE);
        }
        function fullGL() {
            clearTimeout(dragTimer);
            dragTimer = null;
            if (destroyed || !layer || layer.destroyed) return;
            if (lowTimer || !layer.motion) return;
            layer.setMotion(false);
            refresh();
        }
        viewEl.addEventListener(
            'pointerdown',
            (e) => {
                if (activePointer !== null) return;
                activePointer = e.pointerId;
                lowGL();
            },
            { signal }
        );
        viewEl.addEventListener(
            'pointermove',
            (e) => {
                if (activePointer === e.pointerId) lowGL();
            },
            { signal }
        );
        // Older View3D attaches a document listener to this method without a
        // pointer filter. Scope it to this view, leaving other boards' events alone.
        const pointerUp = view.pointerUpHandler;
        view.pointerUpHandler = function (e) {
            if (e && activePointer !== null && e.pointerId !== activePointer) return;
            return pointerUp.call(this, e);
        };
        const release = (e) => {
            if (activePointer !== e.pointerId) return;
            if (e.type === 'pointercancel' && board._change3DView) view.pointerUpHandler(e);
            activePointer = null;
            // After JSXGraph's own pointerup handling (the glider's last position).
            queueMicrotask(fullGL);
        };
        viewEl.ownerDocument.addEventListener('pointerup', release, { signal });
        viewEl.ownerDocument.addEventListener('pointercancel', release, { signal });

        // ------------------------------------------------------------------ controls
        // Each control goes to every element whose type has the hook (surfaces for resolution, …).
        function each(hook, ...args) {
            for (const [id, el] of elements) {
                const o = specs.get(id);
                objectType(o.type)[hook]?.(el, o, ...args, ctx);
            }
        }
        function setResolution(n) {
            if (destroyed) return;
            if (n !== 'auto') {
                n = Math.round(Number(n));
                if (!Number.isFinite(n)) return;
                n = clamp(n, 2, 250);
            }
            resolution = n;
            resolutionSet = true;
            batch(() => {
                restoreLowered();
                each('setResolution', n);
            });
            syncResolution?.();
            shareChanged();
        }
        function setZClip(z) {
            if (destroyed) return;
            if (Array.isArray(z)) {
                const lo = Number(z[0]),
                    hi = Number(z[1]);
                if (!(Number.isFinite(lo) && Number.isFinite(hi) && lo < hi)) return;
                z = [lo, hi];
            } else if (z !== 'auto') z = false;
            zClip = z;
            batch(() => each('setZClip', z));
            syncZClip?.();
            shareChanged();
        }
        function applyOpacity(id, a) {
            const el = elements.get(id),
                o = specs.get(id);
            a = Number(a);
            if (!el || !Number.isFinite(a)) return false;
            a = clamp(a, 0, 1);
            const def = objectType(o.type);
            if (def.setOpacity) def.setOpacity(el, o, a, ctx);
            else el.setAttribute({ strokeOpacity: a, fillOpacity: a });
            return true;
        }
        function setOpacity(id, a) {
            if (destroyed || !elements.has(id) || !Number.isFinite(Number(a))) return;
            batch(() => applyOpacity(id, a));
            shareChanged();
        }
        function showOpacity(a) {
            opacityInput.value = String(a);
            opacityInput.setAttribute('aria-valuetext', a.toLocaleString(locale, { style: 'percent' }));
        }
        // The opacity control: every surface at once.
        function setSurfaceOpacity(a) {
            a = clamp(Number(a), 0, 1);
            if (!Number.isFinite(a)) return;
            sceneOpacity = a;
            batch(() => {
                for (const o of s.objects) if (isSurface(o)) applyOpacity(o.id, a);
            });
            if (opacityInput) showOpacity(a);
            shareChanged();
        }
        function setVisible(id, visible) {
            const el = elements.get(id);
            if (destroyed || !el) return;
            batch(() => {
                el.setAttribute({ visible: !!visible });
                visibility.set(id, !!visible);
            });
            shareChanged();
        }

        // ------------------------------------------------------------------ answers
        // Objects whose type has `answer` (points) make up the answer.
        const pointIds = s.objects.filter((o) => objectType(o.type).answer).map((o) => o.id);
        function answer() {
            // Null-prototype maps keyed by id: no id can reach Object.prototype (SEC-6).
            const data = { points: Object.create(null) };
            for (const id of pointIds) {
                const el = elements.get(id), o = specs.get(id);
                data.points[id] = objectType(o.type).answer(el, o);
                // XYZ alone need not identify a sheet. Ordinary graph answers
                // already carry their parameters in the first two coordinates.
                if (el.slide?.kind === 'parametric') (data.uv ??= Object.create(null))[id] = el.position.slice();
            }
            return data;
        }
        let last = JSON.stringify(answer());
        function changed() {
            const now = JSON.stringify(answer());
            if (now === last) return;
            last = now;
            const data = answer();
            notify(listeners, data);
        }
        // A dragged glider ends with a board 'up'.
        board.on('up', () =>
            queueMicrotask(() => {
                changed();
                shareChanged();
            })
        );
        function restore(data) {
            const points = data && data.points;
            if (!isPlain(points) || (data.uv !== undefined && !isPlain(data.uv))) return false;
            let any = false;
            for (const id of pointIds) {
                if (!Object.hasOwn(points, id)) continue;
                const o = specs.get(id),
                    def = objectType(o.type),
                    uv = data.uv && Object.hasOwn(data.uv, id) ? data.uv[id] : undefined;
                if (def.restore?.(elements.get(id), o, points[id], uv)) any = true;
            }
            if (any) {
                refresh();
                last = JSON.stringify(answer());
            }
            return any;
        }

        // ------------------------------------------------------------------ keyboard gliders (A11Y-2)
        // Each glider's point is a tab stop (role application, so screen readers pass the arrow keys
        // on). ←/→ move u and ↑/↓ move v by 1/GLIDER_STEPS of the surface's parameter range (Shift:
        // a quarter of that), like a pointer drag: answer listeners and shared links follow. The
        // position is announced in a polite live region (inside the view) once the keys rest.
        const GLIDER_STEPS = 50;
        const announcer = element('p', 'sx-sr', { 'aria-live': 'polite' });
        let announceTimer = null;
        const comma = fmt(0.5).includes(',');
        function gliderText(id) {
            const el = elements.get(id),
                o = specs.get(id),
                p = objectType(o.type).answer(el, o);
            return tr('Point {name} at ({x}, {y}, {z}). Arrow keys move it on the surface.')
                .replace('{name}', o.name || id)
                .replace('({x}, {y}, {z})', '(' + p.map((v, k) => fmtIn(v, box[k])).join(comma ? '; ' : ', ') + ')');
        }
        function moveGlider(id, du, dv) {
            const el = elements.get(id),
                surface = el?.slide;
            if (!surface || !Array.isArray(el.position) || el.position.length !== 2) return false;
            const [[u0, u1], [v0, v1]] = surface.paramRange(),
                u = clamp(el.position[0] + (du * (u1 - u0)) / GLIDER_STEPS, u0, u1),
                v = clamp(el.position[1] + (dv * (v1 - v0)) / GLIDER_STEPS, v0, v1),
                p = surface.F(u, v);
            if (!p || !p.every(Number.isFinite)) return false;
            el.position = [u, v];
            el.setPosition(p, true);
            refresh();
            changed();
            shareChanged();
            return true;
        }
        const keyGliders = [];
        for (const id of pointIds) {
            const node = elements.get(id)?.slide ? elements.get(id).element2D?.rendNode : null;
            if (!node) continue;
            keyGliders.push(id);
            node.setAttribute('tabindex', '0');
            node.setAttribute('role', 'application');
            node.setAttribute('aria-roledescription', tr('movable point'));
            node.classList.add('sx-glider');
            node.setAttribute('aria-label', gliderText(id));
            // Pointer drags, parameters and shared links move it too: the label is fresh on focus.
            node.addEventListener('focus', () => node.setAttribute('aria-label', gliderText(id)), { signal });
            node.addEventListener(
                'keydown',
                (e) => {
                    if (e.ctrlKey || e.metaKey || e.altKey) return;
                    const k = e.shiftKey ? 0.25 : 1,
                        d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowDown: [0, -k], ArrowUp: [0, k] }[e.key];
                    if (!d) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (!moveGlider(id, d[0], d[1])) return;
                    const text = gliderText(id);
                    node.setAttribute('aria-label', text);
                    clearTimeout(announceTimer);
                    announceTimer = setTimeout(() => {
                        if (!destroyed) announcer.textContent = text;
                    }, 400);
                },
                { signal }
            );
        }
        // A view with tab stops inside is a group, not an image.
        if (keyGliders.length) {
            viewEl.setAttribute('role', 'group');
            viewEl.append(announcer);
        }

        // ------------------------------------------------------------------ controls (plain DOM)
        function labelled(text, input, output) {
            const label = element('label', 'sx-control');
            const span = element('span');
            span.textContent = tr(text) + ' ';
            label.append(span, input);
            if (output) label.append(' ', output);
            addControl(label);
            return input;
        }
        if (params) {
            controls = createParamControls(controlsEl, params, {
                tr, fmtParam, signal,
                onPause(source) {
                    announceReadouts();
                    // The slider update continues in preview and restores full detail when it rests.
                    if (source !== 'input') fullResolution();
                }
            });
            controlsEl.prepend(controls.element);
        }
        for (const name of s.controls) {
            if (name === 'resolution') {
                const resolutionInput = element('select', '', { name: 'resolution' });
                const values = RESOLUTIONS.includes(resolution) ? RESOLUTIONS : [...RESOLUTIONS, resolution];
                for (const v of values) resolutionInput.add(new Option(v === 'auto' ? tr('Auto') : String(v), String(v)));
                syncResolution = () => {
                    // Keep the presets and authored option, plus at most one custom value.
                    resolutionInput.length = values.length;
                    const value = String(resolution);
                    if (!values.includes(resolution)) resolutionInput.add(new Option(value, value));
                    resolutionInput.value = value;
                };
                syncResolution();
                resolutionInput.addEventListener(
                    'change',
                    () => setResolution(resolutionInput.value === 'auto' ? 'auto' : Number(resolutionInput.value)),
                    { signal }
                );
                labelled('Resolution', resolutionInput);
            } else if (name === 'zclip') {
                const [lo, hi] = box[2],
                    input = element('input', '', { type: 'range', name: 'zclip', min: '0', max: '100', step: '1' }),
                    output = element('output');
                const show = () => {
                    const v = Number(input.value);
                    output.textContent = v >= 100 ? tr('off') : fmtIn(lo + ((hi - lo) * v) / 100, box[2]);
                    input.setAttribute('aria-valuetext', v >= 100 ? output.textContent : 'z ≤ ' + output.textContent);
                };
                syncZClip = () => {
                    const top = Array.isArray(zClip) ? zClip[1] : hi;
                    input.value = String(clamp(Math.round((100 * (top - lo)) / (hi - lo)), 0, 100));
                    show();
                };
                syncZClip();
                input.addEventListener(
                    'input',
                    () => {
                        const v = Number(input.value);
                        show();
                        setZClip(v >= 100 ? false : [lo - (hi - lo), lo + ((hi - lo) * v) / 100]);
                    },
                    { signal }
                );
                labelled('Clip above z', input, output);
            } else if (name === 'opacity') {
                const first = s.objects.find(isSurface);
                if (!first) continue;
                opacityInput = element('input', '', { type: 'range', name: 'opacity', min: '0.1', max: '1', step: '0.05' });
                showOpacity(first.opacity);
                opacityInput.addEventListener('input', () => setSurfaceOpacity(Number(opacityInput.value)), { signal });
                labelled('Opacity', opacityInput);
            } else if (name === 'projection') {
                projection = element('select', '', { name: 'projection' });
                projection.add(new Option(tr('Parallel'), 'parallel'));
                projection.add(new Option(tr('Perspective'), 'central'));
                projection.value = s.camera.projection;
                projection.addEventListener('change', () => setCamera({ projection: projection.value }), { signal });
                labelled('Projection', projection);
            }
        }
        controlsEl.hidden = !controlsEl.childElementCount;

        // ------------------------------------------------------------------ shareable state (U10)
        const shareListeners = new Set();
        let shareFrame = 0,
            lastShared = null;
        const gliders = () => pointIds.filter(isGlider);
        function shareState({ spec: withSpec = false } = {}) {
            const c = camera(),
                pts = Object.create(null),
                vis = Object.create(null);
            for (const id of gliders()) {
                const pos = elements.get(id).position;
                if (pos && pos.length === 2 && Number.isFinite(pos[0]) && Number.isFinite(pos[1])) pts[id] = [pos[0], pos[1]];
            }
            for (const [id, v] of visibility) if (v === false) vis[id] = false;
            const ctl = { zClip: Array.isArray(zClip) ? zClip.slice() : zClip };
            if (resolutionSet) ctl.resolution = resolution;
            if (sceneOpacity !== null) ctl.opacity = sceneOpacity;
            const state = {
                v: 1,
                k: 'scene',
                cam: { azimuth: c.azimuth, elevation: c.elevation, bank: c.bank, zoom: c.zoom, projection: c.projection },
                par: { ...scope },
                pts,
                vis,
                ctl
            };
            if (withSpec) state.spec = JSON.parse(JSON.stringify(spec));
            return state;
        }
        // Notifies onShareChange listeners at most once per frame, and only when the state changed.
        function shareChanged() {
            if (destroyed || !shareListeners.size || shareFrame) return;
            shareFrame = requestAnimationFrame(() => {
                shareFrame = 0;
                if (destroyed) return;
                const now = JSON.stringify(shareState());
                if (now === lastShared) return;
                lastShared = now;
                notify(shareListeners);
            });
        }
        // Rotations (pointer, keys) end in board updates.
        board.on('update', () => {
            if (shareListeners.size) shareChanged();
        });
        // The whole state in one board update (batch), then the answer the gliders now give.
        function applyShareState(state) {
            if (destroyed) return applyState(state);
            const result = batch(() => applyState(state));
            // A shared state never counts as the user's answer.
            last = JSON.stringify(answer());
            return result;
        }
        function applyState(state) {
            const applied = [],
                rejected = [];
            if (destroyed || !isPlain(state) || state.v !== 1 || state.k !== 'scene') return { ok: false, applied, rejected: ['k'] };
            const ok = (n) => applied.push(n),
                bad = (n) => rejected.push(n);
            const finite = (x) => typeof x === 'number' && Number.isFinite(x);
            for (const key of Object.keys(state)) if (!['v', 'k', 'cam', 'par', 'pts', 'vis', 'ctl', 'spec'].includes(key)) bad(key);
            if (state.cam !== undefined) {
                const c = state.cam;
                if (!isPlain(c)) bad('cam');
                else {
                    const next = {};
                    // Each camera field on its own: [name, valid, value to apply].
                    const fields = [
                        ['azimuth', finite(c.azimuth), () => wrapPi(c.azimuth)],
                        ['elevation', finite(c.elevation), () => clamp(c.elevation, -Math.PI / 2, Math.PI / 2)],
                        ['bank', finite(c.bank), () => wrapPi(c.bank)],
                        ['zoom', finite(c.zoom), () => clamp(c.zoom, 0.25, 4)],
                        ['projection', c.projection === 'parallel' || c.projection === 'central', () => c.projection]
                    ];
                    for (const [name, valid, value] of fields) {
                        if (c[name] === undefined) continue;
                        if (!valid) {
                            bad('cam.' + name);
                            continue;
                        }
                        next[name] = value();
                        ok('cam.' + name);
                    }
                    for (const key of Object.keys(c)) if (!['azimuth', 'elevation', 'bank', 'zoom', 'projection'].includes(key)) bad('cam.' + key);
                    setCamera(next);
                }
            }
            const rejectedParams = new Set();
            if (state.par !== undefined) {
                if (!isPlain(state.par)) bad('par');
                else {
                    const values = {};
                    for (const [name, x] of Object.entries(state.par)) {
                        if (params && params.names.includes(name) && finite(x)) values[name] = x;
                        else bad('par.' + name);
                    }
                    // Playback can pause between slider steps. Restore the recorded
                    // values exactly, still clamping to each parameter's range.
                    setSharedParams(values, state.pts);
                    // A finite value may still have failed a dependent range check.
                    for (const name of Object.keys(values)) {
                        if (scope[name] === params.get(name)) ok('par.' + name);
                        else {
                            rejectedParams.add(name);
                            bad('par.' + name);
                        }
                    }
                }
            }
            if (state.pts !== undefined) {
                if (!isPlain(state.pts)) bad('pts');
                else {
                    // A rejected surface edit must not move its points on the old surface.
                    const ids = gliders().filter((id) => !deps.get(id).some((n) => rejectedParams.has(n)));
                    for (const [id, uv] of Object.entries(state.pts)) {
                        const el = elements.get(id),
                            surface = el?.slide,
                            next = ids.includes(id) && gliderPosition(uv, surface.paramRange(), (u, v) => surface.F(u, v));
                        if (!next) {
                            bad('pts.' + id);
                            continue;
                        }
                        el.position = next.position;
                        el.setPosition(next.xyz, true);
                        ok('pts.' + id);
                    }
                }
            }
            if (state.vis !== undefined) {
                if (!isPlain(state.vis)) bad('vis');
                else
                    for (const [id, v] of Object.entries(state.vis)) {
                        if (!elements.has(id) || typeof v !== 'boolean') bad('vis.' + id);
                        else {
                            setVisible(id, v);
                            ok('vis.' + id);
                        }
                    }
            }
            if (state.ctl !== undefined) {
                const c = state.ctl;
                if (!isPlain(c)) bad('ctl');
                else {
                    if (c.resolution !== undefined) {
                        if (c.resolution === 'auto' || (finite(c.resolution) && c.resolution >= 2)) {
                            setResolution(c.resolution);
                            ok('ctl.resolution');
                        } else bad('ctl.resolution');
                    }
                    if (c.zClip !== undefined) {
                        const z = c.zClip;
                        if (z === false || z === 'auto' || (Array.isArray(z) && z.length === 2 && z.every(finite) && z[0] < z[1])) {
                            setZClip(z);
                            ok('ctl.zClip');
                        } else bad('ctl.zClip');
                    }
                    if (c.opacity !== undefined) {
                        if (finite(c.opacity) && c.opacity >= 0 && c.opacity <= 1) {
                            setSurfaceOpacity(c.opacity);
                            ok('ctl.opacity');
                        } else bad('ctl.opacity');
                    }
                    for (const key of Object.keys(c)) if (!['resolution', 'zClip', 'opacity'].includes(key)) bad('ctl.' + key);
                }
            }
            refresh();
            // A shared state never counts as the user's answer.
            last = JSON.stringify(answer());
            return { ok: true, applied, rejected };
        }

        // ------------------------------------------------------------------ test hooks
        function project(p) {
            const q = view.project3DTo2D([p[0], p[1], p[2]]),
                o = board.origin.scrCoords;
            return [o[1] + (q[1] / q[0]) * board.unitX, o[2] - (q[2] / q[0]) * board.unitY];
        }
        function idOf(el) {
            for (const [id, e] of elements) if (e === el) return id;
            return null;
        }
        function inspect() {
            const objects = Object.create(null);
            for (const [id, el] of elements) {
                const o = specs.get(id),
                    info = {
                        type: o.type,
                        visible: el.evalVisProp('visible') !== false,
                        ...(objectType(o.type).inspect?.(el, o, ctx) ?? {})
                    };
                objects[id] = info;
            }
            return {
                mode: layer?.mode ?? 'none',
                camera: camera(),
                box: view.bbox3D.map((r) => r.slice()),
                ticks: ticks.map((t) => t.slice()),
                resolution,
                zClip,
                objects,
                params: params ? params.values() : {},
                playing: playing(),
                readouts: Object.fromEntries([...readouts].map(([id, r]) => [id, r.text])),
                gl: { renderScale: layer?.renderScale ?? 1, pickScale: layer?.pickScale ?? 1 },
                isOccluded: (p, opts) => view.isOccluded(p, opts),
                pick([sx, sy]) {
                    const hit = view.pick([sx, sy]);
                    return hit ? { id: idOf(hit.element), uv: hit.uv ? hit.uv.slice() : null, xyz: hit.xyz ? hit.xyz.slice() : null } : null;
                },
                project
            };
        }

        const api = {
            view,
            board,
            tr,
            object: (id) => elements.get(id) ?? null,
            setResolution,
            setZClip,
            setOpacity,
            setVisible,
            setCamera,
            camera,
            answer,
            restore,
            onChange(fn) {
                listeners.add(fn);
                return () => listeners.delete(fn);
            },
            params: () => params,
            play: () => controls?.play(),
            pause: () => controls?.pause(),
            shareState,
            applyShareState,
            onShareChange(fn) {
                if (!shareListeners.size) lastShared = JSON.stringify(shareState());
                shareListeners.add(fn);
                return () => shareListeners.delete(fn);
            },
            shareSlot() {
                controlsEl.hidden = false;
                return controlsEl;
            },
            inspect,
            destroy() {
                if (destroyed) return;
                destroyed = true;
                if (activePointer !== null && board._change3DView) view.pointerUpHandler();
                hint.remove();
                controls?.destroy();
                clearTimeout(summaryTimer);
                controller.abort();
                listeners.clear();
                shareListeners.clear();
                cancelAnimationFrame(frame);
                cancelAnimationFrame(shareFrame);
                clearTimeout(lowTimer);
                clearTimeout(dragTimer);
                clearTimeout(readoutTimer);
                clearTimeout(announceTimer);
                for (const [id, el] of elements) {
                    const o = specs.get(id);
                    objectType(o.type).dispose?.(el, o, ctx);
                }
                if (layer && !layer.destroyed) layer.destroy();
                handle.destroy();
                releaseHost(api);
            }
        };
        return claimHost(api);
    }
}
