// SurfaceScene: several 3D objects in one View3D (C12). Owner WP6.
//
// mount(root, spec) validates the spec (scene-spec.js), builds a board with a View3D in the
// explorer's box layout and creates one element per object: graphs and parametric surfaces as
// glsurface3d, curves as occlusion-aware polyline3d, vectors as arrow3d, points as point3d
// (a glider when the point lies on a surface) and level lines as contour3d. The camera uses
// View3D's own pointer navigation (trackball by default) plus orbitKeys; the controls are plain
// DOM in `.sx-controls`. A bad spec shows its errors in `.sx-error[role=alert]`.
import { parse } from './math.js';
import { normalizeSpec } from './scene-spec.js';
import { translator } from './state.js';
import { board as makeBoard } from './boards.js';
import { orbitKeys, quietDefaultAxes } from './panel3d.js';

const SURFACES = ['graph', 'parametric'];
const RESOLUTIONS = ['auto', 16, 32, 64, 96, 128, 192, 250];
const CURVE_SAMPLES = 361;
const ZOOM_MIN = 0.5,
    ZOOM_MAX = 2;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function element(tag, className, attrs = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
}

// Bounding box of every object, sampled; degenerate or empty ranges become ±1 around the value.
function autoBox(objects) {
    const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
    const add = (p) => {
        if (!p || !p.every(Number.isFinite)) return;
        for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], p[k]);
            hi[k] = Math.max(hi[k], p[k]);
        }
    };
    const N = 48;
    for (const o of objects) {
        if (o.type === 'graph') {
            for (const k of [0, 1]) {
                const r = k ? o.y : o.x;
                lo[k] = Math.min(lo[k], r[0]);
                hi[k] = Math.max(hi[k], r[1]);
            }
            for (let i = 0; i <= N; i++)
                for (let j = 0; j <= N; j++) {
                    const x = o.x[0] + ((o.x[1] - o.x[0]) * i) / N,
                        y = o.y[0] + ((o.y[1] - o.y[0]) * j) / N;
                    add([x, y, o.z.f(x, y)]);
                }
        } else if (o.type === 'parametric') {
            for (let i = 0; i <= N; i++)
                for (let j = 0; j <= N; j++) {
                    const u = o.u[0] + ((o.u[1] - o.u[0]) * i) / N,
                        v = o.v[0] + ((o.v[1] - o.v[0]) * j) / N;
                    add([o.x.f(u, v), o.y.f(u, v), o.z.f(u, v)]);
                }
        } else if (o.type === 'curve') {
            for (let i = 0; i <= 4 * N; i++) {
                const t = o.t[0] + ((o.t[1] - o.t[0]) * i) / (4 * N);
                add([o.x.f(t), o.y.f(t), o.z.f(t)]);
            }
        } else if (o.type === 'vector') {
            add(o.at);
            add(o.at.map((a, k) => a + o.v[k]));
        } else if (o.type === 'point' && o.at) add(o.at);
    }
    return lo.map((l, k) => {
        if (!Number.isFinite(l) || !Number.isFinite(hi[k])) return [-1, 1];
        if (hi[k] - l < 1e-9 * (1 + Math.abs(l))) return [l - 1, l + 1];
        // Ends rounded outward to half a power of ten of the range, so the tick labels are short.
        const step = 10 ** Math.floor(Math.log10(hi[k] - l)) / 2;
        return [Math.floor(l / step + 1e-9) * step, Math.ceil(hi[k] / step - 1e-9) * step];
    });
}

/**
 * Mounts a scene in `root` (it becomes `.sx.sx-scene`). Never throws for a bad spec: the errors
 * are shown in `.sx-error[role=alert]` and the returned handle has no view.
 */
export function mount(root, spec = {}) {
    const JXG = globalThis.JXG,
        G = JXG.GL3D;
    root.explorer?.destroy?.();
    root.classList.add('sx', 'sx-scene');
    const viewEl = element('div', 'sx-view'),
        controlsEl = element('div', 'sx-controls'),
        errorEl = element('div', 'sx-error', { role: 'alert' });
    root.replaceChildren(viewEl, controlsEl, errorEl);

    const result = normalizeSpec(spec, { parse });
    const tr = translator(result.spec?.labels ?? (spec && typeof spec.labels === 'object' ? spec.labels : {}));
    const listeners = new Set();
    if (!result.ok) {
        errorEl.textContent = result.errors.map((e) => (e.path ? e.path + ': ' : '') + tr(e.message)).join('\n');
        controlsEl.hidden = true;
        viewEl.hidden = true;
        const api = {
            view: null,
            board: null,
            errors: result.errors,
            object: () => null,
            setResolution() {},
            setZClip() {},
            setOpacity() {},
            setVisible() {},
            setCamera() {},
            answer: () => ({ points: {} }),
            restore: () => false,
            onChange: () => () => {},
            inspect: () => ({ mode: 'none', errors: result.errors.slice(), objects: {} }),
            destroy() {
                root.replaceChildren();
                if (root.explorer === api) delete root.explorer;
            }
        };
        root.explorer = api;
        return api;
    }

    const s = result.spec,
        locale = s.locale,
        number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }),
        fmt = (v) => number.format(Math.abs(v) < 1e-12 ? 0 : v);
    const box = s.box === 'auto' ? autoBox(s.objects) : s.box.map((r) => r.slice());
    const extent = box.map((r) => r[1] - r[0]);
    const aspect = s.boxAspect === 'equal' ? [1, extent[1] / extent[0], extent[2] / extent[0]] : s.boxAspect.map((a) => a / s.boxAspect[0]);
    // The explorer's scale for the [1, 1, 0.74] box (B9), widened for other proportions so the
    // box fits at any azimuth: horizontal footprint radius and full 3D half-diagonal.
    const rx = Math.hypot(1, aspect[1]),
        kx = rx / Math.SQRT2,
        ky = Math.hypot(aspect[2], rx) / Math.hypot(0.74, Math.SQRT2);
    let zoom = clamp(s.camera.zoom ?? 1, ZOOM_MIN, ZOOM_MAX),
        resolution = s.resolution,
        zClip = s.zClip,
        destroyed = false,
        // The resolution and projection controls, when the spec asks for them.
        resolutionInput = null,
        projection = null;

    const handle = makeBoard(viewEl, (w, h) => {
        const sc = zoom * Math.min(w / (3.31 * kx), h / (3.05 * ky)) || 1;
        return [-w / 2 / sc, h / 2 / sc, w / 2 / sc, -h / 2 / sc];
    });
    const board = handle.b;
    const view = G.createSurfaceView(board, {
        box3D: box,
        boxAspect: aspect,
        projection: s.camera.projection,
        navigation: 'view3d',
        trackball: s.camera.trackball,
        camera: { azimuth: s.camera.azimuth, elevation: s.camera.elevation }
    });
    quietDefaultAxes(view);
    const controller = new AbortController(),
        signal = controller.signal;

    board.suspendUpdate();
    view.create('glbox3d', [], {});
    G.createBoxAxes(view, { fmt, fmtZ: fmt });
    const layer = view.glLayer();
    const elements = new Map(),
        specs = new Map(s.objects.map((o) => [o.id, o]));

    const curvePath = (o) => {
        const out = [];
        for (let i = 0; i < CURVE_SAMPLES; i++) {
            const t = o.t[0] + ((o.t[1] - o.t[0]) * i) / (CURVE_SAMPLES - 1),
                p = [o.x.f(t), o.y.f(t), o.z.f(t)];
            out.push(p.every(Number.isFinite) ? p : null);
        }
        return out;
    };
    const curveClip = () => (Array.isArray(zClip) ? zClip.slice() : false);

    // Surfaces first: levels and gliders refer to them.
    for (const o of s.objects) {
        if (!SURFACES.includes(o.type)) continue;
        const attrs = {
            name: o.id,
            resolution: o.resolution ?? resolution,
            colorMap: o.color,
            fillOpacity: o.opacity,
            zClip
        };
        const parents =
            o.type === 'graph'
                ? [(x, y) => o.z.f(x, y), o.x, o.y]
                : [(u, v) => o.x.f(u, v), (u, v) => o.y.f(u, v), (u, v) => o.z.f(u, v), o.u, o.v];
        elements.set(o.id, view.create('glsurface3d', parents, attrs));
    }
    for (const o of s.objects) {
        let el = null;
        if (o.type === 'curve') {
            el = view.create('polyline3d', [curvePath(o)], {
                strokeColor: o.color,
                strokeWidth: o.width,
                dash: o.dash || 0,
                lineCap: 'round',
                zClip: curveClip(),
                occlusion: true,
                tag: o.id
            });
        } else if (o.type === 'vector') {
            el = view.create('arrow3d', [o.at, o.v], {
                mode: 'vector',
                strokeColor: o.color,
                strokeWidth: 2,
                occlusion: true,
                tag: o.id
            });
        } else if (o.type === 'point') {
            const surface = o.on ? elements.get(o.on) : null;
            let xyz = o.at;
            if (surface) {
                const [[u0, u1], [v0, v1]] = surface.paramRange(),
                    uv = o.uv ?? [(u0 + u1) / 2, (v0 + v1) / 2];
                xyz = surface.F(uv[0], uv[1]);
            }
            el = view.create('point3d', surface ? [...xyz, surface] : xyz, {
                name: o.name,
                withLabel: !!o.name,
                label: { display: 'internal', fontSize: 14, strokeColor: '#1d2733', offset: [8, 8] },
                size: 4,
                face: 'o',
                gradient: null,
                fillColor: o.color,
                strokeColor: '#ffffff',
                strokeWidth: 2,
                highlight: false,
                fixed: !surface,
                layer: 9,
                occlusion: { hiddenFill: 'none', hiddenStroke: o.color, hiddenStrokeWidth: 1.5, tag: o.id }
            });
        } else if (o.type === 'levels') {
            el = view.create('contour3d', [elements.get(o.of)], {
                levels: o.levels,
                position: o.on,
                colorMap: o.color === 'ramp' ? 'ramp' : null,
                ...(o.color === 'ramp' ? {} : { strokeColor: o.color }),
                tag: o.id
            });
        }
        if (el) elements.set(o.id, el);
    }

    viewEl.setAttribute('role', 'img');
    viewEl.tabIndex = 0;
    viewEl.ariaLabel = tr('3D scene. Drag to rotate. Arrow keys rotate. Plus and minus zoom.');
    const setMode = (mode) => {
        if (viewEl.dataset.gl !== mode) viewEl.dataset.gl = mode;
    };
    board.on('glmode', (mode) => setMode(mode));
    setMode(layer?.mode ?? 'none');
    board.unsuspendUpdate();

    // ------------------------------------------------------------------ updates and camera
    function refresh() {
        if (destroyed) return;
        board._change3DView = false;
        board.update();
    }
    function camera() {
        const { azimuth, elevation } = G.fromViewAngles(view.angles);
        return {
            azimuth,
            elevation,
            zoom,
            projection: view.evalVisProp('projection') === 'central' ? 'central' : 'parallel',
            trackball: !!view.evalVisProp('trackball.enabled')
        };
    }
    function setCamera(next = {}) {
        if (destroyed) return;
        const now = camera();
        board._change3DView = false;
        if (Number.isFinite(next.zoom) && clamp(next.zoom, ZOOM_MIN, ZOOM_MAX) !== zoom) {
            zoom = clamp(next.zoom, ZOOM_MIN, ZOOM_MAX);
            handle.refit();
        }
        if ((next.projection === 'central' || next.projection === 'parallel') && next.projection !== now.projection) {
            view.setAttribute({ projection: next.projection });
            view.needsUpdate = true;
            if (projection) projection.value = next.projection;
        }
        if (typeof next.trackball === 'boolean' && next.trackball !== now.trackball)
            view.setAttribute({ trackball: { enabled: next.trackball } });
        const azimuth = Number.isFinite(next.azimuth) ? next.azimuth : now.azimuth,
            elevation = Number.isFinite(next.elevation) ? clamp(next.elevation, -Math.PI / 2, Math.PI / 2) : now.elevation,
            a = G.toViewAngles({ azimuth, elevation });
        board._change3DView = false;
        view.setView(a.az, a.el);
    }
    orbitKeys(viewEl, view, { zoom: (factor) => setCamera({ zoom: zoom * factor }), signal });

    const surfaces = () => [...elements].filter(([id]) => SURFACES.includes(specs.get(id).type)).map(([, el]) => el);
    function setResolution(n) {
        if (destroyed) return;
        if (n !== 'auto') {
            n = Math.round(Number(n));
            if (!Number.isFinite(n)) return;
            n = clamp(n, 2, 250);
        }
        resolution = n;
        for (const el of surfaces()) el.setAttribute({ resolution: n });
        if (resolutionInput) resolutionInput.value = String(n);
        refresh();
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
        for (const el of surfaces()) el.setAttribute({ zClip: z });
        for (const [id, el] of elements) if (specs.get(id).type === 'curve') el.setAttribute({ zClip: curveClip() });
        refresh();
    }
    function setOpacity(id, a) {
        const el = elements.get(id),
            o = specs.get(id);
        a = Number(a);
        if (!el || !Number.isFinite(a)) return;
        a = clamp(a, 0, 1);
        if (SURFACES.includes(o.type)) el.setAttribute({ fillOpacity: a });
        else el.setAttribute({ strokeOpacity: a, fillOpacity: a });
        refresh();
    }
    function setVisible(id, visible) {
        const el = elements.get(id);
        if (!el) return;
        el.setAttribute({ visible: !!visible });
        refresh();
    }

    // ------------------------------------------------------------------ answers
    const pointIds = s.objects.filter((o) => o.type === 'point').map((o) => o.id);
    function answer() {
        const points = {};
        for (const id of pointIds) {
            const c = elements.get(id).coords;
            points[id] = [c[1] / c[0], c[2] / c[0], c[3] / c[0]];
        }
        return { points };
    }
    let last = JSON.stringify(answer());
    function changed() {
        const now = JSON.stringify(answer());
        if (now === last) return;
        last = now;
        const data = answer();
        for (const fn of listeners) fn(data);
    }
    // A dragged glider ends with a board 'up'.
    board.on('up', () => queueMicrotask(changed));
    function restore(data) {
        const points = data && data.points;
        if (!points || typeof points !== 'object') return false;
        let any = false;
        for (const id of pointIds) {
            const p = points[id],
                el = elements.get(id);
            if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || el.visProp.fixed) continue;
            el.setPosition(p, true);
            any = true;
        }
        if (any) {
            refresh();
            last = JSON.stringify(answer());
        }
        return any;
    }

    // ------------------------------------------------------------------ controls (plain DOM)
    function labelled(text, input, output) {
        const label = element('label', 'sx-control');
        const span = element('span');
        span.textContent = tr(text) + ' ';
        label.append(span, input);
        if (output) label.append(' ', output);
        controlsEl.append(label);
        return input;
    }
    for (const name of s.controls) {
        if (name === 'resolution') {
            resolutionInput = element('select', '', { name: 'resolution' });
            const values = RESOLUTIONS.includes(resolution) ? RESOLUTIONS : [...RESOLUTIONS, resolution];
            for (const v of values) resolutionInput.add(new Option(v === 'auto' ? tr('Auto') : String(v), String(v)));
            resolutionInput.value = String(resolution);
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
            const top = Array.isArray(zClip) ? zClip[1] : hi;
            input.value = String(Math.round((100 * (top - lo)) / (hi - lo)));
            const show = () => {
                const v = Number(input.value);
                output.textContent = v >= 100 ? tr('off') : fmt(lo + ((hi - lo) * v) / 100);
            };
            show();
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
            const first = s.objects.find((o) => SURFACES.includes(o.type));
            if (!first) continue;
            const input = element('input', '', { type: 'range', name: 'opacity', min: '0.1', max: '1', step: '0.05' });
            input.value = String(first.opacity);
            input.addEventListener(
                'input',
                () => {
                    for (const o of s.objects) if (SURFACES.includes(o.type)) setOpacity(o.id, Number(input.value));
                },
                { signal }
            );
            labelled('Opacity', input);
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
        const objects = {};
        for (const [id, el] of elements) {
            const o = specs.get(id),
                info = { type: o.type, visible: el.evalVisProp('visible') !== false };
            if (SURFACES.includes(o.type)) {
                const m = el.mesh();
                info.vertices = m.positions.length / 3;
                info.opacity = Number(el.evalVisProp('fillopacity'));
                info.zClip = el.evalVisProp('zclip');
            } else if (o.type === 'curve') info.stats = { ...(el.occlusionStats || {}) };
            else if (o.type === 'levels') {
                const sum = (list, k) => list.reduce((acc, c) => acc + (c.occlusionStats?.[k] || 0), 0);
                info.levels = el.levels.slice();
                info.surface = { visible: sum(el.curves.surface, 'visible'), hidden: sum(el.curves.surface, 'hidden') };
                info.floor = { visible: sum(el.curves.floor, 'visible'), hidden: sum(el.curves.floor, 'hidden') };
            } else if (o.type === 'point') {
                info.xyz = answer().points[id];
                info.occluded = !!el.occluded;
                info.glider = !!el.slide;
            }
            objects[id] = info;
        }
        return {
            mode: layer?.mode ?? 'none',
            camera: camera(),
            box: view.bbox3D.map((r) => r.slice()),
            resolution,
            zClip,
            objects,
            isOccluded: (p, opts) => view.isOccluded(p, opts),
            pick([sx, sy]) {
                const hit = view.pick([sx, sy]);
                return hit ? { id: idOf(hit.element), uv: hit.uv.slice(), xyz: hit.xyz.slice() } : null;
            },
            project
        };
    }

    const api = {
        view,
        board,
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
        inspect,
        destroy() {
            if (destroyed) return;
            destroyed = true;
            controller.abort();
            listeners.clear();
            if (layer && !layer.destroyed) layer.destroy();
            handle.destroy();
            root.replaceChildren();
            if (root.explorer === api) delete root.explorer;
        }
    };
    root.explorer = api;
    return api;
}
