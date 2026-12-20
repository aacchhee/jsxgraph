// Contour map and height profile (C10, EM §4.7). Owner WP5.
// Each board holds persistent JSXGraph elements whose data are functions of a
// model; update() swaps the model and calls board.update() once. P and the
// direction handle are ordinary draggable points: a capture-phase pointerdown
// teleports the nearer one under the pointer, then JSXGraph drags it
// (teleport-then-drag). Selections are batched per animation frame.
import { board, batched } from './boards.js';
import {
    contourLevels,
    contourStep,
    labelDigits,
    placeLabels,
    handlePlacement,
    gradientGlyph,
    profileTransform,
    profileTangentEnds
} from './map-geometry.js';
import { rasterHeat, heatDataURL } from './heat.js';

const HALO = 'paint-order:stroke;stroke:#fff;stroke-width:3px;';
const FIXED = { fixed: true, highlight: false, withLabel: false };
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

/**
 * The contour map in `el` (.sx-map), which becomes the board container.
 * select([x, y]) → boolean (false: rejected) and turn(deg) are the explorer's.
 */
export function createContourMap(
    el,
    { domain, fmt, tr = (s) => s, movable, snap = false, select, turn }
) {
    const { JXG } = globalThis;
    const [[a, b], [c, d]] = domain,
        w = b - a,
        h = d - c;
    // Equal x and y scales keep perpendiculars perpendicular (EM invariant 13).
    el.style.aspectRatio = w + ' / ' + h;
    if (w < h) el.style.maxWidth = (86.2069 * w) / h + '%';
    const snapSize =
        snap === true
            ? [w / 40, h / 40]
            : typeof snap === 'number' && snap > 0
              ? [snap, snap]
              : Array.isArray(snap)
                ? snap
                : null;
    const step = snapSize ?? [w / 40, h / 40];
    let active = null, // 'P' | 'handle' while a pointer drags one of them
        grabSide = 1;
    const graph = board(el, [a - 0.12 * w, d + 0.09 * h, b + 0.09 * w, c - 0.12 * h], {
        title: tr('Contour map'),
        keyboard: {
            enabled: !!movable,
            dx: () => step[0] * graph.b.unitX,
            dy: () => step[1] * graph.b.unitY,
            panShift: false,
            panCtrl: false
        }
    });
    const B = graph.b;

    // Model: the last MapData from update(), possibly overridden by a teleport
    // until the batched select answers.
    let committed = { p: null },
        model = committed,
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
        { layer: 4 }
    );
    for (let i = 0; i <= 4; i++) {
        const x = a + (w * i) / 4,
            y = c + (h * i) / 4;
        text(B, x, c - 0.055 * h, fmt(x), { layer: 8, cssClass: 'JXGtext sx-tick' });
        text(B, a - 0.055 * w, y, fmt(y), { layer: 8, cssClass: 'JXGtext sx-tick' });
        if (i > 0 && i < 4)
            curve(B, () => [[x, c], [x, d], null, [a, y], [b, y]], '#ffffff7a', 0.9, 1, {
                layer: 4
            });
    }
    text(B, b + 0.05 * w, c, 'x', { ...NAME, layer: 8 });
    text(B, a, d + 0.05 * h, 'y', { ...NAME, layer: 8 });

    // Motion group, created once, in the legacy drawing order.
    const length = Math.min(w, h);
    curve(B, () => model.road, '#172545', 3, 2, { visible: () => !!model.road });
    curve(B, () => model.rim, '#fff', 3, 0, { visible: () => !!model.rim });
    const hasGlyph = () => !!glyph;
    curve(B, () => glyph?.segment, '#19324b', 2, 2, { visible: hasGlyph });
    curve(B, () => glyph?.corner, '#19324b', 1.6, 0, { visible: hasGlyph });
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
    const hasHandle = () => !!place.handle;
    const uLength = () => (place.side === 1 ? place.radius * 0.82 : 0.065 * length);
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
            fixed: () => active === 'P',
            visible: hasHandle,
            showInfobox: false
        }),
        'handle'
    );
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
            fixed: () => !movable || active === 'handle',
            visible: () => !!model.p,
            showInfobox: false,
            tabindex: movable ? 0 : null,
            ...(snapSize
                ? { snapToGrid: true, snapSizeX: snapSize[0], snapSizeY: snapSize[1] }
                : {})
        }),
        'map-P'
    );
    if (movable) P.rendNode?.setAttribute('aria-label', tr('Point P'));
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

    /** Moves P and the handle to the model, except the one being dragged. */
    function position() {
        if (model.p && active !== 'P')
            P.coords.setCoordinates(JXG.COORDS_BY_USER, model.p.slice(0, 2));
        if (place.handle && active !== 'handle')
            handle.coords.setCoordinates(JXG.COORDS_BY_USER, place.handle);
    }
    function render() {
        derive();
        position();
        B.update();
    }
    // A rejected selection (e.g. a point with no finite height) restores the last model.
    const selectLater = batched((q) => {
        const ok = select(q);
        if (ok === false && model !== committed) {
            model = committed;
            render();
        }
        return ok;
    });
    const turnLater = batched((deg) => turn(deg));
    // A provisional model shows P at q until the explorer answers.
    function provisional(q) {
        model = { p: q, u: committed.u, rim: committed.rim, road: committed.road };
        derive();
    }

    P.on('drag', () => {
        const q = clamp([P.X(), P.Y()]);
        if (q[0] !== P.X() || q[1] !== P.Y()) P.coords.setCoordinates(JXG.COORDS_BY_USER, q);
        provisional(q);
        position();
        selectLater(q);
    });
    handle.on('drag', () => {
        const p = model.p;
        if (!p) return;
        const s = active === 'handle' ? grabSide : place.side;
        turnLater((Math.atan2((handle.Y() - p[1]) * s, (handle.X() - p[0]) * s) * 180) / Math.PI);
    });

    const ctrl = new AbortController();
    const doc = el.ownerDocument;
    // Capture phase: runs before JSXGraph's own pointerdown on the container, so the
    // teleported element is under the pointer when JSXGraph looks for a drag target.
    el.addEventListener(
        'pointerdown',
        (e) => {
            if (!e.isPrimary || e.button !== 0) return;
            B.cPos = []; // the container may have moved since JSXGraph cached its position
            const [x, y] = B.getUsrCoordsOfMouse(e);
            const hp = place.handle;
            if (hp && model.p && Math.hypot((x - hp[0]) * B.unitX, (y - hp[1]) * B.unitY) < 23) {
                active = 'handle';
                grabSide = place.side;
                handle.coords.setCoordinates(JXG.COORDS_BY_USER, [x, y]);
                const s = grabSide,
                    p = model.p;
                turnLater((Math.atan2((y - p[1]) * s, (x - p[0]) * s) * 180) / Math.PI);
            } else if (movable && x >= a && x <= b && y >= c && y <= d) {
                active = 'P';
                P.setPositionDirectly(JXG.COORDS_BY_USER, [x, y]); // applies snapToGrid
                const q = clamp([P.X(), P.Y()]);
                P.coords.setCoordinates(JXG.COORDS_BY_USER, q);
                provisional(q);
                selectLater(q);
            } else return;
            try {
                el.setPointerCapture(e.pointerId);
            } catch {
                // synthetic events have no active pointer to capture
            }
            B.update();
        },
        { capture: true, signal: ctrl.signal }
    );
    // JSXGraph ignores moves near or beyond the container edge (without a move
    // target) and moves that come faster than its frame rate. While a pointer
    // holds P or the handle, those positions are applied here, and the release
    // position always is, so the final selection is where the pointer let go.
    function follow(e) {
        const [x, y] = B.getUsrCoordsOfMouse(e);
        if (active === 'P') {
            P.setPositionDirectly(JXG.COORDS_BY_USER, [x, y]);
            const q = clamp([P.X(), P.Y()]);
            P.coords.setCoordinates(JXG.COORDS_BY_USER, q);
            provisional(q);
            position();
            selectLater(q);
        } else if (active === 'handle' && model.p) {
            const s = grabSide,
                p = model.p;
            handle.coords.setCoordinates(JXG.COORDS_BY_USER, [x, y]);
            turnLater((Math.atan2((y - p[1]) * s, (x - p[0]) * s) * 180) / Math.PI);
        }
    }
    el.addEventListener(
        'pointermove',
        (e) => {
            if (!active || !e.isPrimary) return;
            const [sx, sy] = B.getMousePosition(e),
                edge = 10;
            if (
                sx <= edge ||
                sy <= edge ||
                sx >= B.canvasWidth - edge ||
                sy >= B.canvasHeight - edge
            ) {
                follow(e);
                B.update();
            }
        },
        { capture: true, signal: ctrl.signal }
    );
    function release(e) {
        if (!active) return;
        if (e.type === 'pointerup' && e.isPrimary) follow(e);
        active = null;
        selectLater.flush();
        turnLater.flush();
        render();
        relabel();
    }
    doc.addEventListener('pointerup', release, { signal: ctrl.signal });
    doc.addEventListener('pointercancel', release, { signal: ctrl.signal });

    let contours = [],
        labels = [],
        levelLines = [],
        labelDigitsNow = 2,
        labelKey = '';
    /** Contour labels keep clear of P, the handle, the road and the rim. */
    function relabel(force) {
        // Not while P or the handle is dragged: the labels would jump under the
        // pointer on every frame. release() places them once at the end.
        if (!levelLines.length || (active && !force)) return;
        const avoid = {
            points: [model.p, place.handle],
            curves: [model.road, model.rim]
        };
        const key = JSON.stringify(avoid);
        if (!force && key === labelKey) return;
        labelKey = key;
        if (labels.length) B.removeObject(labels);
        labels = [];
        const [[a, b], [c, d]] = domain,
            w = b - a,
            h = d - c;
        const inset = [
            [a + w * 0.08, b - w * 0.08],
            [c + h * 0.08, d - h * 0.08]
        ];
        for (const { level, point } of placeLabels(levelLines, inset, 0.16, [w, h], avoid))
            labels.push(
                text(B, point[0], point[1], fmt(level, labelDigitsNow), {
                    fontSize: 11,
                    layer: 8,
                    cssStyle: HALO + 'font-weight:600'
                })
            );
    }
    function load(grid) {
        const { lo, hi } = grid;
        B.suspendUpdate();
        if (contours.length) B.removeObject(contours);
        contours = [];
        heatURL = heatDataURL(rasterHeat(grid));
        const levels = contourLevels(lo, hi),
            digits = labelDigits(contourStep(lo, hi));
        const lines = [];
        for (const z of levels) {
            const path = grid.contour(z);
            if (!path.some(Boolean)) continue;
            lines.push({ level: z, path });
            contours.push(
                tag(
                    curve(B, () => path, '#14385c', 1.05, 0, { layer: 3 }),
                    'contour'
                )
            );
        }
        levelLines = lines;
        labelDigitsNow = digits;
        relabel(true);
        B.unsuspendUpdate();
    }
    function update(data) {
        committed = model = data || { p: null };
        render();
        relabel();
    }
    return {
        load,
        update,
        board: B,
        inspect() {
            const scr = (el) => [el.coords.scrCoords[1], el.coords.scrCoords[2]];
            return {
                p: model.p ? scr(P) : null,
                handle: place.handle ? scr(handle) : null,
                side: place.side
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
