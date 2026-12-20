// The explorer's 3D panel (C10): a JSXGraph board with a View3D, the surface as a GL element
// (glsurface3d over the explorer's shared grid), the box (glbox3d + createBoxAxes) and every
// overlay as an occlusion-aware View3D element: P, its label and drop line, the sections, the
// tangents, the rim, the road, the tangent plane and the directed section arrow. Owner WP6.
//
// The camera belongs to View3D. The explorer keeps its own orbit feel (B8): a pointer handler and
// orbitKeys drive view.setView(π − azimuth, elevation) (F2); `camera.trackball` hands the pointer
// to View3D's own navigation instead. Picking and hidden-line tests read the GL layer's depth
// buffer through view.pick / view.isOccluded, so a tap selects exactly what the GPU drew (B11).
import { board as makeBoard, batched } from './boards.js';
import { BOX_ASPECT } from './state.js';
import { namespace } from './gl3d/namespace.js';

const LINE_KEYS = [
    'road',
    'rim',
    'x',
    'y',
    'direction',
    'tangent-x',
    'tangent-y',
    'tangent-direction',
    // FEATURES §6.3: the constraint g = c lifted onto the surface, the level curve f = f(P).
    'constraint',
    'level'
];
const EL_MIN = 0.06,
    EL_MAX = 1.56,
    ZOOM_MIN = 0.5,
    ZOOM_MAX = 2,
    TAP = 5;
// Free-space overlays (tangents, the plane rim) keep the legacy depth tolerance: 0.006 in the
// legacy normalised box is about 0.0019 in window depth (½|diag| = 1.6 normalised units).
const FREE_BIAS = 0.0019;
const HALO = { strokeColor: '#ffffffcc', strokeWidth: 4.5, hiddenWidth: 3 };
// The legacy arrow polygon, screen px relative to the tip along the section.
const ARROW = [
    [8, 0],
    [-6, -6],
    [-3, 0],
    [-6, 6],
    [8, 0]
];

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const finite = (p) => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

/**
 * Keyboard orbit for a View3D (A3.1): ←/→ azimuth ∓0.12, ↑/↓ elevation ±0.1 within the view's range,
 * `+`/`=` and `-` call `zoom(1.1)` / `zoom(1 / 1.1)`. PageUp and PageDown are swallowed before
 * View3D's own listener cycles its preset views. preventDefault only for these keys (B8), and
 * never with Ctrl, Cmd or Alt held: Ctrl/Cmd +/− zoom the page, Alt+arrows go back and forward,
 * Ctrl+PageUp switches tabs (A11Y-5). Keys aimed at a focusable child of `el` (a scene glider)
 * are left to it. Returns a function that removes the listener.
 */
export function orbitKeys(el, view, { zoom = null, onChange = null, elevationRange = [EL_MIN, EL_MAX], signal } = {}) {
    // The installed namespace, not globalThis.JXG, which a later second core replaces (GLRT-4).
    const G = namespace().GL3D;
    function keydown(e) {
        const modified = e.ctrlKey || e.metaKey || e.altKey;
        if (e.key === 'PageUp' || e.key === 'PageDown') {
            if (!modified) e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (modified || e.target !== el) return;
        let { azimuth, elevation } = G.fromViewAngles(view.angles),
            factor = 0;
        if (e.key === 'ArrowLeft') azimuth -= 0.12;
        else if (e.key === 'ArrowRight') azimuth += 0.12;
        else if (e.key === 'ArrowUp') elevation = Math.max(elevation, Math.min(elevationRange[1], elevation + 0.1));
        else if (e.key === 'ArrowDown') elevation = Math.min(elevation, Math.max(elevationRange[0], elevation - 0.1));
        else if (e.key === '+' || e.key === '=') factor = 1.1;
        else if (e.key === '-') factor = 1 / 1.1;
        else return;
        e.preventDefault();
        view.board._change3DView = false;
        if (factor) {
            if (typeof zoom === 'function') zoom(factor);
        } else {
            const a = G.toViewAngles({ azimuth, elevation });
            view.setView(a.az, a.el);
        }
        onChange?.({ azimuth, elevation });
    }
    // Capture: at the target, capture listeners run before View3D's own keydown listener.
    el.addEventListener('keydown', keydown, { capture: true, signal });
    return () => el.removeEventListener('keydown', keydown, { capture: true });
}

// The browser can deliver a few moves before claiming a vertical pan or pinch. Keep those
// away from both View3D's trackball and the explorer's orbit handler. A horizontal start
// unlocks both axes for the rest of this drag. A glider can be dragged in any direction.
export function touchOrbit(el, view, signal, cancelTap) {
    const capture = { capture: true, signal };
    let start = null;
    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        // Core marks the trackball active on down. Without a new move, a board update during
        // a pinch (e.g. the idle refresh) would replay the last delta of the previous orbit.
        view._trackball = null;
        if (!e.isPrimary) {
            start = null;
            cancelTap?.();
            e.stopImmediatePropagation();
            return;
        }
        start = { x: e.clientX, y: e.clientY, drag: e.target.classList.contains('sx-glider') };
    }, capture);
    el.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch') return;
        if (start && e.isPrimary && !start.drag) {
            const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
            if (Math.hypot(dx, dy) > TAP) {
                if (dx > dy) start.drag = true;
                else start = null;
            }
        }
        if (!start?.drag || !e.isPrimary) e.stopImmediatePropagation();
    }, capture);
    el.addEventListener('pointercancel', (e) => {
        // View3D normally removes its document listeners only on pointerup (C9).
        if (e.pointerType === 'touch' && e.isPrimary && view.board._change3DView) view.pointerUpHandler(e);
    }, capture);
}

/**
 * The core View3D creator always builds its default axes3d (six planes, their meshes and some
 * their auxiliary elements). createSurfaceView hides them. To save work on every
 * camera frame, so they leave the regular update (`needsRegularUpdate: false`, a JSXGraph
 * attribute); a full update (resize, zoom, z range) still refreshes them.
 */
export function quietDefaultAxes(view) {
    const seen = new Set(),
        walk = (e) => {
            if (!e || typeof e !== 'object' || !e.id || seen.has(e)) return;
            seen.add(e);
            walk(e.element2D);
            walk(e.polyhedron);
            for (const k in e.childElements || {}) walk(e.childElements[k]);
            for (const c of e.inherits || []) walk(c);
        };
    for (const k in view.defaultAxes || {}) walk(view.defaultAxes[k]);
    let n = 0;
    for (const e of seen)
        if (e.visPropCalc && !e.visPropCalc.visible && e.needsRegularUpdate !== false) {
            e.needsRegularUpdate = false;
            n++;
        }
    return n;
}

/**
 * The explorer's 3D panel. `el` (.sx-view) becomes the board container. Never throws for missing
 * WebGL: the layer then runs in mode 'cpu' and the surface draws an SVG wireframe.
 */
export function createSurfacePanel(
    el,
    { select, visibility, fmt = String, movable = false, domain, camera = {}, onCamera = null } = {}
) {
    const G = namespace().GL3D;
    const [[a, b], [c, d]] = domain || [
        [-2, 2],
        [-2, 2]
    ];
    const initial = {
        azimuth: Number.isFinite(camera.azimuth) ? camera.azimuth : -0.55,
        elevation: clamp(Number.isFinite(camera.elevation) ? camera.elevation : 0.52, EL_MIN, EL_MAX),
        zoom: clamp(Number.isFinite(camera.zoom) ? camera.zoom : 1, ZOOM_MIN, ZOOM_MAX),
        projection: camera.projection === 'central' ? 'central' : 'parallel'
    };
    let zoom = initial.zoom;
    // The legacy scale: zoom·min(W/3.31, H/3.05) px per half box width (createSurfaceView maps
    // half the box width to one user unit), centred (B9).
    const handle = makeBoard(
        el,
        (w, h) => {
            const s = zoom * Math.min(w / 3.31, h / 3.05) || 1;
            return [-w / 2 / s, h / 2 / s, w / 2 / s, -h / 2 / s];
        },
        // The explorer's own handlers drive the view; JSXGraph needs no board events here (no
        // draggable element), which also saves its hit tests on every pointer move.
        { registerEvents: false }
    );
    const board = handle.b;
    const view = G.createSurfaceView(board, {
        box3D: [
            [a, b],
            [c, d],
            [-1, 1]
        ],
        boxAspect: BOX_ASPECT.slice(),
        projection: initial.projection,
        navigation: camera.trackball ? 'view3d' : 'own',
        trackball: !!camera.trackball,
        camera: initial
    });
    quietDefaultAxes(view);
    const controller = new AbortController(),
        signal = controller.signal;
    let grid = null,
        surface = null,
        P = null,
        data = { lines: [] },
        dataVersion = 0,
        destroyed = false;

    board.suspendUpdate();
    // Grid lines only, as the legacy panel drew them (no wall fill).
    view.create('glbox3d', [], { fillColor: 'none' });
    // The box edges come from glbox3d's depth-tested grid, as in the legacy panel; the SVG
    // front edges of createBoxAxes would cross the surface.
    const axes = G.createBoxAxes(view, { fmt: (v) => fmt(v), fmtZ: (v) => fmt(v, 1), edgeColor: 'none' });
    const layer = view.glLayer();

    // ------------------------------------------------------------------ geometry helpers
    const project = (p) => {
        const q = view.project3DTo2D([p[0], p[1], p[2]]),
            o = board.origin.scrCoords;
        return [o[1] + (q[1] / q[0]) * board.unitX, o[2] - (q[2] / q[0]) * board.unitY];
    };
    const user = ([sx, sy]) => {
        const o = board.origin.scrCoords;
        return [(sx - o[1]) / board.unitX, (o[2] - sy) / board.unitY];
    };
    // A point of the explorer's graph lies on the surface: test it by uv identity (F3).
    const onSurface = (p) =>
        !!(surface && grid && finite(p)) &&
        p[0] >= a &&
        p[0] <= b &&
        p[1] >= c &&
        p[1] <= d &&
        Math.abs(surface.Z(p[0], p[1]) - p[2]) <= 0.005 * (grid.hi - grid.lo);
    // [x, y, z] only: view.isOccluded reads a 4-entry array as homogeneous [w, x, y, z].
    const occluded = (p) => {
        if (!finite(p)) return false;
        const q = [p[0], p[1], p[2]];
        return onSurface(q) ? view.isOccluded(q, { on: surface, uv: [q[0], q[1]] }) : view.isOccluded(q);
    };

    // ------------------------------------------------------------------ overlays
    // Tangent plane: a translucent, depth-tested GL quad (no occluder) and its rim.
    const plane = { corners: null, el: null };
    const corner = (k) => (u, v) => {
        const q = plane.corners;
        if (!q) return NaN;
        return (1 - u) * (1 - v) * q[0][k] + u * (1 - v) * q[1][k] + u * v * q[2][k] + (1 - u) * v * q[3][k];
    };
    view.create('polyline3d', [() => (plane.corners ? [...plane.corners, plane.corners[0]] : [])], {
        strokeColor: '#3344a4',
        strokeWidth: 1.6,
        layer: 4,
        occlusion: { bias: FREE_BIAS },
        tag: 'plane'
    });

    // One polyline3d per ViewData key, created on first use.
    const lines = new Map(),
        onSurfaceLines = new Set();
    function lineOf(key, color) {
        if (lines.has(key)) return lines.get(key);
        const tangent = key.startsWith('tangent'),
            line = view.create('polyline3d', [[]], {
                strokeColor: color || '#14385c',
                strokeWidth: 2.7,
                lineCap: tangent ? 'butt' : 'round',
                layer: 5,
                dash: tangent ? [6, 4] : 0,
                halo: HALO,
                // Sections, rim and road lie on the surface: uv identity; tangents are free.
                occlusion: tangent
                    ? { bias: FREE_BIAS }
                    : { on: surface, uv: (s) => [s.p[0], s.p[1]] },
                tag: 'line-' + key
            });
        // Hidden runs and their halos under every visible run (legacy layer order).
        line.hiddenCurve?.setAttribute({ layer: 4 });
        if (line.haloCurves.length === 2) line.haloCurves[0].setAttribute({ layer: 4 });
        if (!tangent) onSurfaceLines.add(line);
        lines.set(key, line);
        return line;
    }

    view.create(
        'polyline3d',
        [
            () => {
                const p = data.point;
                return p && grid && P && !P.occluded ? [p, [p[0], p[1], view.bbox3D[2][0]]] : [];
            }
        ],
        { strokeColor: '#334158', strokeWidth: 1.3, dash: [4, 4], lineCap: 'butt', layer: 6, tag: 'drop' }
    );

    const pointCoords = [0, 1, 2].map((k) => () => data.point?.[k] ?? NaN);
    const pointStyle = {
        name: '',
        withLabel: false,
        fixed: true,
        highlight: false,
        showInfobox: false,
        // JSXGraph draws a circle of radius size + 1: 6.5 px as before.
        size: 5.5,
        face: 'o',
        gradient: null
    };
    P = view.create('point3d', pointCoords, {
        ...pointStyle,
        fillColor: '#db285d',
        strokeColor: '#ffffff',
        strokeWidth: 2.5,
        layer: 9,
        occlusion: {
            opacity: 1,
            uv: () => (data.point ? [data.point[0], data.point[1]] : null),
            hiddenFill: 'none',
            hiddenStroke: '#650728',
            hiddenStrokeWidth: 2,
            tag: 'P'
        }
    });
    // A thin, hollow ring distinguishes hidden P, with white on either side of its
    // dark stroke so it reads against both dark and light parts of the surface.
    const pointOutline = view.create('point3d', pointCoords, {
        ...pointStyle,
        fillColor: 'none',
        strokeColor: '#ffffff',
        strokeWidth: 4,
        layer: 8,
        visible: () => !!data.point && P.occluded
    });

    // Analysis markers (FEATURES §6.2/§6.3): a pool of point3d on the surface, created on first
    // use, each reading its entry of `marks` ({xyz, face, color}); hidden ones fade.
    const markPool = [];
    // One empty list, so that "no marks" is the same value every frame (a new [] would restyle).
    const NO_MARKS = [];
    let marks = NO_MARKS;
    function markOf(i) {
        if (markPool[i]) return markPool[i];
        const at = (k) => () => marks[i]?.xyz[k] ?? NaN;
        const mark = view.create('point3d', [at(0), at(1), at(2)], {
            name: '',
            withLabel: false,
            fixed: true,
            highlight: false,
            showInfobox: false,
            size: 5,
            face: 'o',
            strokeWidth: 1.5,
            layer: 8,
            fillColor: () => marks[i]?.color ?? '#54697d',
            strokeColor: () => (marks[i]?.face === 'x' ? marks[i].color : '#ffffff'),
            visible: () => !!marks[i],
            occlusion: {
                opacity: 0.35,
                on: surface,
                uv: () => (marks[i] ? [marks[i].xyz[0], marks[i].xyz[1]] : null),
                tag: 'mark'
            }
        });
        markPool[i] = mark;
        return mark;
    }

    // Screen geometry of the marker, the directed arrow and the label, once per camera and data.
    // View3D builds a new matrix3D whenever it updates, so the key changes with every update.
    let memo = null;
    const geometryKey = () => [
        view.matrix3D,
        board.unitX,
        board.unitY,
        board.origin.scrCoords[1],
        board.origin.scrCoords[2],
        dataVersion,
        surface?.version,
        layer?.mode,
        layer?.pickScale
    ];
    function geometry() {
        const key = geometryKey();
        if (memo && memo.key.every((v, i) => v === key[i])) return memo.value;
        let value = null;
        const p = data.point;
        if (p && finite(p)) {
            const marker = project(p),
                directed = data.lines.find((l) => l.directed);
            let head = null;
            if (directed && Number.isFinite(marker[0] + marker[1])) {
                const path = directed.path,
                    points = path.map((q) => (q && finite(q) ? project(q) : null)),
                    t = path.map((q) => (q ? q[3] : NaN));
                head = G.runs.arrowHead(points, t, marker, (i) => occluded(path[i]), { W: board.canvasWidth });
                if (head) head.color = directed.color;
            }
            const near = head && Math.hypot(head.tip[0] - marker[0] - 14, head.tip[1] - marker[1] + 12) < 18;
            value = { marker, head, label: [marker[0] + (near ? -20 : 9), marker[1] - 7] };
        }
        memo = { key, value };
        return value;
    }

    const arrow = view.create('curve', [[], []], {
        element3d: view,
        name: '',
        withLabel: false,
        fixed: true,
        highlight: false,
        layer: 8,
        strokeColor: '#ffffff',
        strokeWidth: 3,
        lineJoin: 'round',
        fillColor: () => geometry()?.head?.color ?? '#a10e48',
        fillOpacity: () => (geometry()?.head?.faint ? 0.5 : 1),
        strokeOpacity: () => (geometry()?.head?.faint ? 0.5 : 1)
    });
    arrow.dump = false;
    arrow.updateDataArray = function () {
        const head = geometry()?.head;
        this.dataX = [];
        this.dataY = [];
        if (!head) return;
        const cos = Math.cos(head.angle),
            sin = Math.sin(head.angle);
        for (const [x, y] of ARROW) {
            const u = user([head.tip[0] + x * cos - y * sin, head.tip[1] + x * sin + y * cos]);
            this.dataX.push(u[0]);
            this.dataY.push(u[1]);
        }
    };

    const label = view.create(
        'text',
        [() => user(geometry()?.label ?? [NaN, NaN])[0], () => user(geometry()?.label ?? [NaN, NaN])[1], 'P'],
        {
            element3d: view,
            display: 'internal',
            fixed: true,
            highlight: false,
            layer: 9,
            anchorX: 'left',
            anchorY: 'bottom',
            fontSize: 15,
            strokeColor: '#9b1044',
            cssStyle: 'font-weight:bold;stroke:#fff;stroke-width:3px;paint-order:stroke;stroke-linejoin:round',
            visible: () => !!geometry()
        }
    );
    label.dump = false;

    // Tags of the 2D helpers, again after updates in case JSXGraph recreated a node. The arrow
    // paints its white outline under the fill (canvas order: stroke, then fill).
    const tags = () => {
        const set = (e, tag) => {
            if (e?.rendNode && e.rendNode.dataset.sx !== tag) e.rendNode.dataset.sx = tag;
        };
        set(arrow, 'arrow');
        set(label, 'P-label');
        set(pointOutline.element2D, 'P-outline');
        markPool.forEach((mark, i) => {
            const node = mark.element2D?.rendNode,
                type = marks[i]?.type ?? '';
            if (node && node.dataset.type !== type) node.dataset.type = type;
        });
        set(surface?.element2D, 'wireframe');
        if (arrow.rendNode && arrow.rendNode.getAttribute('paint-order') !== 'stroke')
            arrow.rendNode.setAttribute('paint-order', 'stroke');
        for (const e of [label, pointOutline.element2D, ...axes.elements])
            if (e.rendNode && e.rendNode.getAttribute('aria-hidden') !== 'true') e.rendNode.setAttribute('aria-hidden', 'true');
    };

    // Hint (EM §2.6): hidden curve parts and a hidden P, reported only on change.
    let reported = null;
    function report() {
        if (destroyed) return;
        tags();
        let any = false;
        for (const { key } of data.lines) if (lines.get(key)?.occlusionStats?.anyHidden) any = true;
        const hidden = !!(data.point && grid) && !!P.occluded;
        if (reported && reported[0] === any && reported[1] === hidden) return;
        reported = [any, hidden];
        visibility?.(any, hidden);
    }
    board.on('update', report);

    // Mode marker (C11) and the hint for the wireframe fallback.
    const setMode = (mode) => {
        if (el.dataset.gl !== mode) el.dataset.gl = mode;
    };
    board.on('glmode', (mode) => setMode(mode));
    setMode(layer?.mode ?? 'none');
    board.unsuspendUpdate();

    // ------------------------------------------------------------------ camera
    function refresh() {
        if (destroyed) return;
        board._change3DView = false;
        board.update();
    }
    function current() {
        const { azimuth, elevation } = G.fromViewAngles(view.angles);
        return { azimuth, elevation, zoom, projection: view.evalVisProp('projection') === 'central' ? 'central' : 'parallel' };
    }
    function apply(next) {
        if (destroyed) return;
        const now = current();
        if (Number.isFinite(next.zoom) && clamp(next.zoom, ZOOM_MIN, ZOOM_MAX) !== zoom) {
            zoom = clamp(next.zoom, ZOOM_MIN, ZOOM_MAX);
            board._change3DView = false;
            handle.refit();
        }
        if (next.projection && next.projection !== now.projection) {
            view.setAttribute({ projection: next.projection === 'central' ? 'central' : 'parallel' });
            view.needsUpdate = true;
        }
        const azimuth = Number.isFinite(next.azimuth) ? next.azimuth : now.azimuth,
            elevation = Number.isFinite(next.elevation) ? clamp(next.elevation, EL_MIN, EL_MAX) : now.elevation,
            v = G.toViewAngles({ azimuth, elevation });
        board._change3DView = false;
        view.setView(v.az, v.el);
        onCamera?.(current());
    }
    orbitKeys(el, view, {
        zoom: (factor) => apply({ zoom: zoom * factor }),
        onChange: () => onCamera?.(current()),
        signal
    });

    // Own orbit pointer handler (B8): drag rotates, a tap (≤ 5 px) selects the frontmost sheet.
    let start = null;
    const rotate = batched((azimuth, elevation) => {
        const v = G.toViewAngles({ azimuth, elevation });
        board._change3DView = false;
        view.setView(v.az, v.el);
    });
    const own = !camera.trackball;
    touchOrbit(el, view, signal, () => {
        if (start?.touch) end();
    });
    const listen = (type, fn) => el.addEventListener(type, fn, { signal });
    // Mouse, touch and pen may each have a primary pointer at the same time.
    const ownsPointer = (e) => start && start.id === e.pointerId;
    listen('pointerdown', (e) => {
        // touchOrbit ends one-finger rotation on a pinch, restoring its scales (EXPL-6).
        if (!e.isPrimary || (start && !ownsPointer(e))) return;
        if (e.button !== 0) {
            if (start) end();
            return;
        }
        if (own) el.setPointerCapture?.(e.pointerId);
        start = { id: e.pointerId, touch: e.pointerType === 'touch', x: e.clientX, y: e.clientY, ...current() };
    });
    listen('pointermove', (e) => {
        if (!ownsPointer(e) || !e.isPrimary) return;
        const dx = e.clientX - start.x,
            dy = e.clientY - start.y;
        if (Math.hypot(dx, dy) > TAP && !start.drag) {
            start.drag = true;
            // Cheaper frames while rotating (§11 drag gate): a quarter-resolution depth buffer and a
            // half-resolution colour pass. Both are restored, with a full redraw, at release.
            if (own && layer && !layer.destroyed) {
                layer.setMotion(true);
            }
        }
        if (!start.drag || !own) return;
        rotate(start.azimuth + dx * 0.012, clamp(start.elevation + dy * 0.01, EL_MIN, EL_MAX));
    });
    function end() {
        const dragged = start?.drag;
        start = null;
        rotate.flush();
        if (dragged && layer && !layer.destroyed && (layer.pickScale !== 1 || layer.renderScale !== 1)) {
            layer.setMotion(animating || mapDrag, { overlayOnly: mapDrag && !animating });
            refresh();
        }
    }
    listen('pointercancel', (e) => {
        if (!ownsPointer(e)) return;
        board._change3DView = false;
        end();
    });
    listen('pointerup', (e) => {
        if (!ownsPointer(e) || !e.isPrimary) return;
        const tap =
            start &&
            !start.drag &&
            e.isPrimary &&
            Math.hypot(start.x - e.clientX, start.y - e.clientY) <= TAP;
        // The end of a rotation (own orbit or View3D's trackball) is a camera change.
        if (start && !tap) onCamera?.(current());
        end();
        // Before View3D's document listener clears the flag: a full update for the selection (A3.2).
        board._change3DView = false;
        if (!tap || !movable || !grid || !surface) return;
        const r = el.getBoundingClientRect(),
            hit = view.pick([e.clientX - r.left, e.clientY - r.top], { element: surface });
        if (hit?.uv) select?.([hit.uv[0], hit.uv[1]]);
    });

    // ------------------------------------------------------------------ seam
    function clearPaths() {
        data = { lines: [] };
        dataVersion++;
        plane.corners = null;
        for (const line of lines.values()) line.setPath([]);
    }

    let animating = false;
    function load(next, preview = false) {
        if (destroyed) return;
        // Include the first full grid after playback. An intermediate colour
        // draw would consume the busy-queue check before overlay asks for depth.
        const batch = preview || animating;
        animating = preview;
        if (!own || !start?.drag) layer?.setMotion(animating || mapDrag, { overlayOnly: mapDrag && !animating });
        // Old curves belong to the previous height scale (EM invariant 9): clear them first.
        clearPaths();
        grid = next;
        view.bbox3D[2] = grid.hi === grid.lo ? [grid.lo - 1, grid.lo + 1] : [grid.lo, grid.hi];
        view.needsUpdate = true;
        board.suspendUpdate();
        if (!surface) {
            surface = view.create('glsurface3d', [grid], {});
            // P and the on-surface lines test against this surface by uv identity.
            P.visProp.occlusion.on = surface;
            for (const line of onSurfaceLines) line.occlusion.on = surface;
        } else surface.setData([grid]);
        // A batched load has no intermediate redraw. Leave the plane in place
        // until overlay supplies its new corners and visibility together.
        if (plane.el && !batch) plane.el.setAttribute({ visible: false });
        board._change3DView = false;
        // During playback and on pause overlay() follows immediately. Its single regular
        // update projects the new height range and the matching overlays together.
        if (batch) board.isSuspendedUpdate = false;
        else board.unsuspendUpdate();
    }

    function overlay(next) {
        if (destroyed) return;
        data = { ...next, lines: next?.lines ?? [] };
        dataVersion++;
        const keys = new Set();
        // Elements are created under suspendUpdate (its unsuspend is a full update). A plain data
        // change needs one regular update only: a full one every drag frame cost about 4 ms (fix f).
        const nextMarks = data.marks?.length ? data.marks : NO_MARKS,
            restyle = nextMarks !== marks;
        const suspend =
            data.lines.some((l) => LINE_KEYS.includes(l.key) && !lines.has(l.key)) ||
            (!!data.plane && !plane.el) ||
            (plane.el && plane.el.visProp.visible !== !!data.plane) ||
            (restyle && !!surface);
        if (suspend) board.suspendUpdate();
        if (restyle && surface) {
            marks = nextMarks;
            marks.forEach((m, i) => {
                const e2 = markOf(i).element2D;
                if (e2 && e2.visProp.face !== m.face) e2.setAttribute({ face: m.face, size: m.face === '<>' ? 6 : 5 });
            });
        }
        for (const item of data.lines) {
            if (!LINE_KEYS.includes(item.key)) continue;
            keys.add(item.key);
            lineOf(item.key, item.color).setPath(item.path || []);
        }
        for (const [key, line] of lines) if (!keys.has(key) && line.points3D().length) line.setPath([]);
        plane.corners = data.plane ? data.plane.slice(0, 4) : null;
        if (plane.corners && !plane.el) {
            plane.el = view.create('glsurface3d', [corner(0), corner(1), corner(2), [0, 1], [0, 1]], {
                resolution: 1,
                colorMap: '#5957c4',
                fillOpacity: 0.26,
                occluder: false,
                polygonOffset: -1,
                lighting: false,
                wire: { visible: false },
                wireframe: { strokeColor: '#3344a4', strokeWidth: 1, lines: 1 }
            });
        } else if (plane.el) {
            // setAttribute updates the board itself: only on a change.
            if (plane.el.visProp.visible !== !!plane.corners) plane.el.setAttribute({ visible: !!plane.corners });
            if (plane.corners) plane.el.setData([corner(0), corner(1), corner(2), [0, 1], [0, 1]]);
        }
        if (suspend) board.unsuspendUpdate();
        else refresh();
    }

    function reset() {
        apply({ ...initial });
    }

    // Fix f: while the map drags P, the 3D overlay classifies against a quarter-resolution
    // CPU depth buffer. A stationary camera can reuse the full GPU buffer on release.
    // Release restores full precision with one regular update in the same task.
    let mapDrag = false;
    function dragging(on) {
        if (destroyed || !!on === mapDrag) return;
        mapDrag = !!on;
        if (!layer || layer.destroyed || (own && start?.drag) || animating) return;
        layer.setMotion(mapDrag, { overlayOnly: true });
        if (!mapDrag) refresh();
    }

    function inspect() {
        const cam = current(),
            g = geometry(),
            out = {};
        for (const { key } of data.lines) {
            const s = lines.get(key)?.occlusionStats;
            if (s) out[key] = { visible: s.visible, hidden: s.hidden };
        }
        return {
            mode: layer && !layer.destroyed ? layer.mode : 'none',
            camera: cam,
            gl: layer && !layer.destroyed ? { renderScale: layer.renderScale, pickScale: layer.pickScale } : null,
            point:
                data.point && g
                    ? { xyz: data.point.slice(0, 3), screen: g.marker, occluded: !!P.occluded }
                    : null,
            arrow: g?.head ? { tip: g.head.tip.slice(), faint: !!g.head.faint } : null,
            lines: out,
            marks: marks.map((m, i) => ({ xyz: m.xyz.slice(), type: m.type, occluded: !!markPool[i]?.occluded })),
            isOccluded: (xyz) => occluded(xyz),
            pick([sx, sy]) {
                if (!surface) return null;
                const hit = view.pick([sx, sy], { element: surface });
                return hit?.uv ? [hit.uv[0], hit.uv[1]] : null;
            },
            project: (xyz) => project(xyz)
        };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        controller.abort();
        rotate.cancel();
        view.glLayer(false)?.destroy();
        handle.destroy();
    }

    return {
        load,
        overlay,
        reset,
        dragging,
        camera(next) {
            if (next) apply(next);
            return current();
        },
        inspect,
        destroy,
        board,
        view,
        get mode() {
            const l = view.glLayer(false);
            return l && !l.destroyed ? l.mode : 'none';
        }
    };
}
