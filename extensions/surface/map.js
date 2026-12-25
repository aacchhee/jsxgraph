// Contour map and height profile (C10, EM §4.7). Owner WP5.
// Each board holds persistent JSXGraph elements whose data are functions of a
// model; update() swaps the model and calls board.update() once. P and the
// direction handle are ordinary JSXGraph points. Keyboard drags use the board.
// The map handles pointer gestures, batching the latest position per frame.
// Mouse and pen presses move the point. Touch waits for a tap or a drag.
import { board } from './boards.js';
import { batched } from './batched.js';
import { namespace } from './gl3d/namespace.js';
import {
    contourLevels,
    contourStep,
    labelDigits,
    placeLabels,
    mapScale,
    handlePlacement,
    gradientGlyph,
    profileTransform,
    profileTangentEnds
} from './map-geometry.js';
import { rasterHeat, heatDataURL } from './heat.js';

const HALO = 'paint-order:stroke;stroke:#fff;stroke-width:3px;';
const FIXED = { fixed: true, highlight: false, withLabel: false };
const TAP = 5;
// The static field, contour paths, marks and labels need a full update when they change.
// Regular updates skip them during a drag.
const STATIC = { needsRegularUpdate: false };
const CONTOURS = 3, GRID = 4;
// Every text is an SVG <text> (A10.1), hidden from assistive technology (B18).
const TEXT = {
    ...FIXED,
    anchorX: 'middle',
    anchorY: 'middle',
    fontSize: 12,
    strokeColor: '#334967',
    display: 'internal',
    parse: false
};
const NAME = {
    fontSize: 15,
    cssClass: 'JXGtext sx-axis-name',
    cssStyle: 'font-style:italic;font-weight:bold'
};
const POINT = {
    ...FIXED,
    name: '',
    size: 5,
    strokeColor: 'white',
    strokeWidth: 2.5,
    fillColor: '#db285d'
};

function tag(el, name) {
    if (el?.rendNode) el.rendNode.dataset.sx = name;
    return el;
}
function mute(el) {
    el?.rendNode?.setAttribute('aria-hidden', 'true');
    return el;
}
function setData(curve, path) {
    const xs = [],
        ys = [];
    for (const p of path || []) {
        xs.push(p ? p[0] : NaN);
        ys.push(p ? p[1] : NaN);
    }
    curve.dataX = xs;
    curve.dataY = ys;
}
/** A curve whose points are re-read from data() on every board update. */
function curve(b, data, strokeColor = '#263954', strokeWidth = 2, dash = 0, attrs = {}) {
    const c = b.create('curve', [[0], [0]], {
        ...FIXED,
        strokeColor,
        strokeWidth,
        dash,
        doAdvancedPlot: false,
        ...attrs
    });
    c.updateDataArray = function () {
        setData(this, data());
    };
    c.updateDataArray();
    return c;
}
function text(b, x, y, content, attrs = {}) {
    return mute(b.create('text', [x, y, content], { ...TEXT, ...attrs }));
}
const num = (f) => () => {
    const v = f();
    return Number.isFinite(v) ? v : 0;
};
// MapData fields compared by value: short number arrays (p, u, g) and plain objects of them
// (pair). Paths and mark lists compare by identity (state.js memoises them).
function sameValue(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b))
        return a.length === b.length && a.length <= 4 && a.every((v, i) => typeof v === 'number' && v === b[i]);
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const k of keys) if (!sameValue(a[k], b[k])) return false;
        return true;
    }
    return false;
}
function sameModel(a, b) {
    return sameValue({ ...a, marks: null }, { ...b, marks: null });
}
const marksOf = (m) => m?.marks ?? null;
// Analysis markers (FEATURES §6.2/§6.3): an SVG text glyph per point, coloured by CSS
// (.sx-mark[data-type]).
const GLYPH = { max: '▲', min: '▼', saddle: '✕', degenerate: '○', extremum: '★' };
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The contour map in `el` (.sx-map), which becomes the board container.
 * select([x, y]) → boolean (false: rejected) and turn(deg) are the explorer's.
 */
export function createContourMap(
    el,
    { domain, fmt, tr = (s) => s, movable, snap = false, select, turn, dragging = null, pressed = null }
) {
    // The installed namespace, not globalThis.JXG (GLRT-4).
    const JXG = namespace();
    const [[a, b], [c, d]] = domain,
        w = b - a,
        h = d - c;
    const scale = mapScale(w, h);
    el.style.aspectRatio = String(scale.ratio);
    if (w < h) el.style.maxWidth = 86.2069 * scale.ratio + '%';
    const snapSize =
        snap === true
            ? [w / 40, h / 40]
            : typeof snap === 'number' && snap > 0
              ? [snap, snap]
              : Array.isArray(snap)
                ? snap
                : null;
    const step = snapSize ?? [w / 40, h / 40];
    let pointer = null; // control: 'P' or 'handle' while a pointer drags one of them
    const graph = board(el, [a - 0.12 * w, d + 0.09 * h, b + 0.09 * w, c - 0.12 * h], {
        title: tr('Contour map'),
        // One owner for pointer drags. The board's own hit test can miss P after
        // grid snapping, and its move handler redraws before the selection settles.
        registerEvents: { pointer: false },
        keyboard: {
            enabled: true, // the direction handle can turn even when P is fixed
            dx: () => step[0] * graph.b.unitX,
            dy: () => step[1] * graph.b.unitY,
            panShift: false,
            panCtrl: false
        }
    });
    const B = graph.b;

    let model = { p: null },
        place = handlePlacement(null, null, domain, 1),
        glyph = null,
        heatURL = '';
    function derive() {
        place = handlePlacement(model.p, model.u, domain, place.side);
        glyph = gradientGlyph(model.p, model.g, place.handle, domain);
    }
    const clamp = ([x, y]) => [Math.min(b, Math.max(a, x)), Math.min(d, Math.max(c, y))];

    B.suspendUpdate();
    // Static base: heat field, frame, grid, ticks and axis names. Contours are added by load().
    const field = B.create('image', [() => heatURL, [a, c], [w, h]], {
        ...FIXED,
        ...STATIC,
        layer: 0,
        visible: () => !!heatURL
    });
    curve(
        B,
        () => [
            [a, c],
            [b, c],
            [b, d],
            [a, d],
            [a, c]
        ],
        '#486980',
        1,
        0,
        { layer: GRID, ...STATIC }
    );
    for (let i = 0; i <= 4; i++) {
        const x = a + (w * i) / 4,
            y = c + (h * i) / 4;
        text(B, x, c - 0.055 * h, fmt(x), { layer: 8, cssClass: 'JXGtext sx-tick', ...STATIC });
        text(B, a - 0.055 * w, y, fmt(y), { layer: 8, cssClass: 'JXGtext sx-tick', ...STATIC });
        if (i > 0 && i < 4)
            curve(B, () => [[x, c], [x, d], null, [a, y], [b, y]], '#ffffff7a', 0.9, 1, {
                layer: GRID,
                ...STATIC
            });
    }
    text(B, b + 0.05 * w, c, 'x', { ...NAME, layer: 8, ...STATIC });
    text(B, a, d + 0.05 * h, 'y', { ...NAME, layer: 8, ...STATIC });

    // Motion group, created once, in the legacy drawing order.
    const length = Math.min(w, h);
    curve(B, () => model.road, '#172545', 3, 2, { visible: () => !!model.road });
    // Keep white contours visible on the light end of the height scale.
    curve(B, () => model.rim, '#19324b', 5.5, 0, { visible: () => !!model.rim });
    curve(B, () => model.rim, '#fff', 3, 0, { visible: () => !!model.rim });
    // Lagrange (FEATURES §6.3): the constraint g = c and the level curve of f through P.
    curve(B, () => model.constraint, '#0b6e4f', 3, 0, {
        cssClass: 'sx-constraint',
        visible: () => !!model.constraint
    });
    curve(B, () => model.levelf, '#19324b', 5, 0, {
        cssClass: 'sx-levelf-outline',
        visible: () => !!model.levelf
    });
    curve(B, () => model.levelf, '#fff', 2.5, 0, {
        cssClass: 'sx-levelf',
        visible: () => !!model.levelf
    });
    const hasGlyph = () => !!glyph;
    curve(B, () => glyph?.segment, '#19324b', 2, 2, { visible: hasGlyph });
    curve(B, () => glyph?.corner, '#19324b', 1.6, 0, { visible: () => !!glyph?.corner });
    const arrowStyle = {
        ...FIXED,
        strokeWidth: 3,
        lastArrow: { size: 4, type: 2 },
        point1: FIXED,
        point2: FIXED
    };
    B.create(
        'arrow',
        [
            [num(() => model.p?.[0]), num(() => model.p?.[1])],
            [num(() => glyph?.tip[0]), num(() => glyph?.tip[1])]
        ],
        { ...arrowStyle, strokeColor: '#132347', visible: hasGlyph }
    );
    text(
        B,
        num(() => glyph?.labelPos[0]),
        num(() => glyph?.labelPos[1]),
        '∇f',
        {
            strokeColor: '#132347',
            fontSize: 15,
            cssStyle: HALO + 'font-weight:bold',
            visible: hasGlyph
        }
    );
    // ∇f and ∇g at P with one common scale, so their length ratio is λ (FEATURES §6.3).
    // model.pair = {f: [dx, dy], g: [dx, dy]} in map units; the label sits just past the tip.
    const vec = (k) => (model.p && model.pair?.[k]) || null;
    const tipOf = (k, i, past = 0) => () => {
        const v = vec(k);
        if (!v) return 0;
        const n = Math.hypot(v[0], v[1]) || 1;
        return model.p[i] + v[i] * (1 + (past * length) / n);
    };
    for (const [k, color, cls] of [
        ['f', '#132347', 'sx-gradf'],
        ['g', '#0b6e4f', 'sx-gradg']
    ]) {
        const shown = () => {
            const v = vec(k);
            return !!v && Math.hypot(v[0], v[1]) > 1e-9 * length;
        };
        B.create(
            'arrow',
            [
                [num(() => model.p?.[0]), num(() => model.p?.[1])],
                [num(tipOf(k, 0)), num(tipOf(k, 1))]
            ],
            { ...arrowStyle, strokeColor: color, cssClass: cls, visible: shown }
        );
        // The label stays inside the frame (the arrow itself may reach past it).
        const inside = (i, lo, hi) => () => Math.min(hi - 0.045 * length, Math.max(lo + 0.045 * length, tipOf(k, i, 0.055)()));
        text(B, num(inside(0, a, b)), num(inside(1, c, d)), '∇' + k, {
            strokeColor: color,
            fontSize: 14,
            cssClass: 'JXGtext ' + cls,
            cssStyle: HALO + 'font-weight:bold',
            visible: shown
        });
    }
    const hasHandle = () => !!place.handle;
    const uLength = () => (place.side === 1 || !model.u ? place.radius * 0.82 : (0.065 * length) / scale.distance(...model.u));
    curve(B, () => place.handle && [place.handle, model.p], '#9b1445', 2, 2, {
        visible: () => hasHandle() && place.side === -1
    });
    B.create(
        'arrow',
        [
            [num(() => model.p?.[0]), num(() => model.p?.[1])],
            [
                num(() => model.p?.[0] + uLength() * model.u?.[0]),
                num(() => model.p?.[1] + uLength() * model.u?.[1])
            ]
        ],
        { ...arrowStyle, strokeColor: '#9b1445', visible: hasHandle }
    );
    const handle = tag(
        B.create('point', [0, 0], {
            ...POINT,
            fillColor: 'white',
            strokeColor: '#9b1445',
            size: 6,
            fixed: () => pointer?.control === 'P',
            visible: hasHandle,
            tabindex: 0,
            showInfobox: false
        }),
        'handle'
    );
    handle.rendNode?.setAttribute('aria-label', tr('Angle in degrees'));
    handle.rendNode?.setAttribute('role', 'application');
    text(
        B,
        () => handle.X(),
        () => handle.Y(),
        () => (place.side === 1 ? 'u' : '−u'),
        {
            fontSize: 10,
            strokeColor: '#8a153e',
            visible: hasHandle
        }
    );
    const P = tag(
        B.create('point', [a, c], {
            ...POINT,
            fixed: () => !movable || pointer?.control === 'handle',
            visible: () => !!model.p,
            showInfobox: false,
            tabindex: movable ? 0 : null,
            ...(snapSize
                ? { snapToGrid: true, snapSizeX: snapSize[0], snapSizeY: snapSize[1] }
                : {})
        }),
        'map-P'
    );
    if (movable) {
        P.rendNode?.setAttribute('role', 'application');
        P.rendNode?.setAttribute('aria-roledescription', tr('movable point'));
    }
    // Keyboard support is enabled for the handle even on fixed maps. The SVG renderer
    // serializes a null tabindex as the literal string "null" on visibility changes.
    else B.on('update', () => P.rendNode?.removeAttribute('tabindex'));
    text(
        B,
        () => P.X() - 0.043 * w,
        () => P.Y() + 0.04 * h,
        'P',
        {
            fontSize: 15,
            strokeColor: '#a20c40',
            cssStyle: HALO + 'font-weight:bold',
            visible: () => !!model.p
        }
    );
    tag(field, 'field');
    B.unsuspendUpdate();

    // Analysis markers {x, y, type, glyph?, title, color?}: recreated only when the explorer
    // passes a new list (a new analysis result), never per drag frame.
    let markEls = [],
        shownMarks = null;
    function placeMarks(list) {
        shownMarks = list;
        if (markEls.length) B.removeObject(markEls);
        markEls = [];
        for (const m of list || []) {
            const mark = text(B, m.x, m.y, m.glyph ?? GLYPH[m.type] ?? '●', {
                layer: 8,
                fontSize: 17,
                strokeColor: m.color || '#192e45',
                cssClass: 'JXGtext sx-mark',
                cssStyle: HALO + 'font-weight:bold',
                ...STATIC
            });
            const node = mark.rendNode;
            if (node) {
                node.dataset.type = m.type;
                const title = el.ownerDocument.createElementNS(SVG_NS, 'title');
                title.textContent = m.title || m.type;
                node.appendChild(title);
            }
            markEls.push(mark);
        }
    }

    // P follows the accepted (possibly constraint-projected) selection. The
    // handle follows the pointer until release, then returns to its radius.
    function positionControls() {
        derive();
        if (model.p) {
            const xy = model.p.slice(0, 2);
            P.coords.setCoordinates(JXG.COORDS_BY_USER, xy);
            if (movable) {
                const values = xy.map((v) => fmt(v)).join(fmt(0.5).includes(',') ? '; ' : ', ');
                P.rendNode?.setAttribute('aria-label', tr('Point P') + ' (' + values + ')');
            }
        }
        if (place.handle && (pointer?.control !== 'handle' || pointer.releasing))
            handle.coords.setCoordinates(JXG.COORDS_BY_USER, place.handle);
    }

    const ctrl = new AbortController();
    const doc = el.ownerDocument;
    function clampPoint() {
        const q = clamp([P.X(), P.Y()]);
        if (q[0] !== P.X() || q[1] !== P.Y()) P.coords.setCoordinates(JXG.COORDS_BY_USER, q);
        return q;
    }
    // Compute the pointer position once per frame. Keyboard drags have already
    // moved the point and need clamping before the board's own update.
    const selectLater = batched((e, q) => {
        if (e) {
            P.setPositionDirectly(JXG.COORDS_BY_SCREEN, B.getMousePosition(e));
            q = clampPoint();
            // Repeated moves inside a snap cell and a stationary release need
            // neither another selection nor a fresh set of 3D overlays.
            if (sameValue(q, pointer.last) && sameValue(q, model.p)) return;
        }
        const ok = select(q);
        if (e) pointer.last = ok === false ? null : q;
        // A rejected selection or a constraint projecting back to the same
        // point leaves the model unchanged. Restore the point under the glyphs.
        if (ok === false || (model.p && (P.X() !== model.p[0] || P.Y() !== model.p[1]))) render();
    });
    function handleAngle() {
        const p = model.p;
        const s = pointer?.control === 'handle' ? pointer.side : place.side;
        return (Math.atan2((handle.Y() - p[1]) * s, (handle.X() - p[0]) * s) * 180) / Math.PI;
    }
    const turnLater = batched((e, angle) => {
        if (!model.p) return;
        if (e) handle.coords.setCoordinates(JXG.COORDS_BY_SCREEN, B.getMousePosition(e));
        turn(angle ?? handleAngle());
    });
    P.on('drag', () => selectLater(null, clampPoint()));
    // A queued replot can move the handle back before the next frame.
    handle.on('drag', () => {
        if (model.p) turnLater(null, handleAngle());
    });
    function follow(e) {
        if (pointer.control === 'P') selectLater(e);
        else turnLater(e);
    }
    // The static paths can be expensive to repaint underneath a moving point.
    // Keep them on separate SVG layers only while dragging, including the
    // dashed grid. Otherwise queued paints can stall the next 3D orbit.
    function dragBackground(active) {
        for (const index of [CONTOURS, GRID]) {
            B.renderer.layer?.[index]?.classList?.toggle('sx-drag-background', active);
        }
    }
    el.addEventListener(
        'pointerdown',
        (e) => {
            const touch = e.pointerType === 'touch';
            // For touch, wait for a tap or a drag before moving anything. Otherwise the first
            // finger of a pinch or a vertical swipe could silently change an assessment answer.
            if (touch && !e.isPrimary && pointer?.touch) pointer.ignore = true;
            if (pointer || !e.isPrimary || e.button !== 0) return;
            B.cPos = []; // the container may have moved since JSXGraph cached its position
            const [, x, y] = new JXG.Coords(JXG.COORDS_BY_SCREEN, B.getMousePosition(e), B).usrCoords;
            const hp = place.handle;
            const nearHandle = hp && model.p && Math.hypot((x - hp[0]) * B.unitX, (y - hp[1]) * B.unitY) < 23;
            if (!nearHandle && !(movable && x >= a && x <= b && y >= c && y <= d)) return;
            pointer = {
                id: e.pointerId, x: e.clientX, y: e.clientY, touch, buttons: e.buttons,
                control: nearHandle ? 'handle' : 'P', side: place.side,
                onPoint: e.target === P.rendNode || e.target === handle.rendNode
            };
            pressed?.(true);
            try {
                el.setPointerCapture(e.pointerId);
            } catch {
                // synthetic events have no active pointer to capture
            }
            if (!touch) {
                e.preventDefault();
                follow(e);
            }
        },
        { capture: true, signal: ctrl.signal }
    );
    // Some Chromium versions pan despite touch-action on an SVG circle. Only a
    // one-finger drag starting on a control should suppress that native action.
    el.addEventListener('touchmove', (e) => {
        if (pointer?.onPoint && !pointer.ignore && e.touches.length === 1 && e.cancelable) e.preventDefault();
    }, { passive: false, signal: ctrl.signal });
    el.addEventListener(
        'pointermove',
        (e) => {
            if (!pointer || pointer.id !== e.pointerId || pointer.ignore) return;
            // A dialog can take the release. The next move then comes without a button.
            if (pointer.buttons && !e.buttons) return release(e);
            if (!pointer.drag) {
                const dx = Math.abs(e.clientX - pointer.x), dy = Math.abs(e.clientY - pointer.y);
                if (Math.hypot(dx, dy) <= TAP) return;
                if (pointer.touch && !pointer.onPoint && dy >= dx) {
                    pointer.ignore = true;
                    return;
                }
                pointer.drag = true;
                dragBackground(true);
                dragging?.(true);
            }
            follow(e);
        },
        { capture: true, signal: ctrl.signal }
    );
    function release(e) {
        if (!pointer || e.pointerId !== pointer.id) return;
        if (e.type === 'pointerup' && !pointer.ignore) follow(e);
        // Let the final selection paint the resting handle, labels and full-precision
        // 3D overlay together. A stationary or cancelled drag may skip that paint.
        pointer.releasing = true;
        const finish = pointer.drag && dragging?.(false);
        selectLater.flush();
        turnLater.flush();
        const { control, drag, rendered } = pointer;
        pointer = null;
        if (!rendered) render(control === 'handle');
        if (drag) dragBackground(false);
        if (typeof finish === 'function') finish();
        pressed?.(false);
    }
    doc.addEventListener('pointerup', release, { signal: ctrl.signal });
    // The next press, wherever it lands, ends a drag whose release never came.
    doc.addEventListener('pointerdown', release, { capture: true, signal: ctrl.signal });
    doc.addEventListener('pointercancel', release, { signal: ctrl.signal });

    const contours = [], labels = [];
    let placements = [],
        levelLines = [],
        labelDigitsNow = 2,
        labelKey = '';
    /** Contour labels keep clear of P, the handle, the road and the rim. */
    function relabel(avoid) {
        const inset = [
            [a + w * 0.08, b - w * 0.08],
            [c + h * 0.08, d - h * 0.08]
        ];
        // Keep each label's text and position together until the next placement.
        placements = placeLabels(levelLines, inset, 0.16, [w, h], avoid)
            .map(({ point, level }) => ({ point, text: fmt(level, labelDigitsNow) }));
        if (labels.length > placements.length) B.removeObject(labels.splice(placements.length));
        while (labels.length < placements.length) {
            const i = labels.length;
            labels.push(text(B, () => placements[i].point[0], () => placements[i].point[1],
                () => placements[i].text, {
                    fontSize: 11,
                    layer: 8,
                    cssStyle: HALO + 'font-weight:600',
                    ...STATIC
                }));
        }
    }
    function loadContours(grid, preview) {
        const { lo, hi } = grid;
        heatURL = heatDataURL(rasterHeat(grid, preview ? 3 : 5));
        const levels = contourLevels(lo, hi),
            paths = grid.contours ? grid.contours(levels) : levels.map((z) => grid.contour(z)),
            digits = labelDigits(contourStep(lo, hi));
        const lines = [];
        for (let i = 0; i < levels.length; i++) {
            const path = paths[i];
            if (!path.some(Boolean)) continue;
            lines.push({ level: levels[i], path });
        }
        levelLines = lines;
        // Keep the native curves when only their sampled positions change.
        if (contours.length > lines.length) B.removeObject(contours.splice(lines.length));
        while (contours.length < lines.length) {
            const i = contours.length;
            contours.push(tag(curve(B, () => levelLines[i]?.path, '#14385c', 1.05, 0, { layer: CONTOURS, ...STATIC }), 'contour'));
        }
        labelDigitsNow = digits;
    }
    function render(moved = true, grid = null, preview = false) {
        if (pointer?.releasing) pointer.rendered = true;
        if (moved) positionControls();
        const marks = marksOf(model);
        // During a drag the labels stay put. A changed grid invalidates them even if P
        // ends the drag in the original spot. release() paints the new placements.
        if (grid) labelKey = null;
        const avoid = (!pointer || pointer.releasing) && (grid || levelLines.length || labels.length)
            ? { points: [model.p, place.handle], curves: [model.road, model.rim] }
            : null;
        const key = avoid && JSON.stringify(avoid);
        const moveLabels = avoid && key !== labelKey;
        if (!grid && !moveLabels && marks === shownMarks) {
            if (moved) B.update();
            return;
        }

        // All static elements must see the same model on the single full update.
        const suspended = B.isSuspendedUpdate;
        if (!suspended) B.suspendUpdate();
        try {
            if (grid) loadContours(grid, preview);
            if (marks !== shownMarks) placeMarks(marks);
            if (moveLabels) {
                relabel(avoid);
                labelKey = key;
            }
        } finally {
            if (!suspended) B.unsuspendUpdate();
        }
    }
    function update(data, grid, preview) {
        const next = data || { p: null },
            moved = !!grid || pointer?.control === 'handle' || !sameModel(model, next);
        model = next;
        render(moved, grid, preview);
    }
    return {
        load(grid, preview) {
            update(model, grid, preview);
        },
        update,
        board: B,
        inspect() {
            const scr = (el) => [el.coords.scrCoords[1], el.coords.scrCoords[2]];
            return {
                p: model.p ? scr(P) : null,
                handle: place.handle ? scr(handle) : null,
                side: place.side,
                marks: markEls.length
            };
        },
        destroy() {
            ctrl.abort();
            selectLater.cancel();
            turnLater.cancel();
            graph.destroy();
            el.style.aspectRatio = el.style.maxWidth = '';
        }
    };
}

/** The height profile along the direction section (EM §4.7), in `el` (.sx-map). */
export function createProfile(el, { fmt, tr = (s) => s }) {
    const graph = board(el, [-1.25, 1.3, 1.25, -1.3], { title: tr('Height profile') });
    const B = graph.b;
    let model = null,
        map = null;
    const shown = () => !!model;
    B.suspendUpdate();
    const lines = [];
    for (let i = 0; i <= 4; i++) {
        const x = -1 + i * 0.5;
        lines.push([x, -1], [x, 1], null, [-1, x], [1, x], null);
        text(
            B,
            x,
            -1.12,
            () =>
                model ? fmt(model.range[0] + (i * (model.range[1] - model.range[0])) / 4, 2) : '',
            {
                visible: shown,
                cssClass: 'JXGtext sx-tick'
            }
        );
        text(B, -1.11, x, () => (model ? fmt(model.lo + (i * (model.hi - model.lo)) / 4, 2) : ''), {
            visible: shown,
            cssClass: 'JXGtext sx-tick'
        });
    }
    curve(B, () => lines, '#d9e4eb', 1, 0, { visible: shown });
    text(B, 1.13, -1, 't', { visible: shown });
    text(B, -1, 1.14, 'z', { visible: shown });
    curve(
        B,
        () => map && [[-1, map.v(0)], [1, map.v(0)], null, [map.t(0), -1], [map.t(0), 1]],
        '#52677b',
        1,
        0,
        {
            visible: shown
        }
    );
    curve(B, () => model?.path.map((p) => p && [map.t(p[3]), map.v(p[2])]), '#007c83', 3, 0, {
        visible: shown
    });
    const ends = () =>
        model && profileTangentEnds(model.range, model.lo, model.hi, model.z, model.slope);
    curve(B, () => ends()?.map(([x, z]) => [map.t(x), map.v(z)]), '#c12a56', 2.5, 2, {
        visible: () => shown() && !!ends()
    });
    tag(
        B.create('point', [num(() => map?.t(0)), num(() => map?.v(model.z))], {
            ...POINT,
            visible: () => shown() && Number.isFinite(model.z)
        }),
        'profile-P'
    );
    B.unsuspendUpdate();
    return {
        board: B,
        update(data) {
            model = data;
            map = profileTransform(data.range, data.lo, data.hi);
            B.update();
        },
        clear() {
            model = map = null;
            B.update();
        },
        destroy: graph.destroy
    };
}
