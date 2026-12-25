/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { rotation, projectionLink } from './port.js';
// createBoxAxes: SVG tick labels, axis names and front edges of a View3D box with
// function-valued positions and texts, so they follow the camera and bbox3D changes without a
// rebuild. Back walls and grids are glbox3d's job.
//
// Placement: with eye = matrix3DRot[3][1..3], ix = eye[0] > 0 ? 1 : 0 and
// iy = eye[1] > 0 ? 1 : 0, the near edges are y = y[iy] (x labels) and x = x[ix] (y labels) on
// the floor face (z0, or z1 when the camera is below the box: eye[2] < 0), the
// z labels sit on the vertical edge [X, y[iy], z] with X = x[1 − ix], left or right of it by
// the side of the canvas the edge is on. `grid` (8) is the number of grid intervals per axis
// (glbox3d's grid) and `ticks` (4) the label step in grid intervals: labels at 0, ½ and 1 of
// each range by default. `ticks` may instead be [xs, ys, zs], explicit
// label values for all three axes. `fmt` formats the x and y labels, `fmtZ`
// (default `fmt`) the z labels.
import { viewContext, screenOf, userOf } from './view-ext.js';

const NS_DEFAULTS = {
    fmt: String,
    names: ['x', 'y', 'z'],
    ticks: 4,
    grid: 8,
    labelStyle: { fontSize: 11, strokeColor: '#60738a' },
    nameStyle: {
        fontSize: 15,
        cssClass: 'gl3d-axis-name',
        strokeColor: '#263854',
        cssStyle: 'font-style:italic;font-weight:bold;font-family:Georgia,serif'
    },
    edgeColor: '#486980',
    edgeWidth: 1
};

// px between a tick label's centre and the top or bottom of the view, at least.
const LABEL_EDGE = 8;

/** The near/far edge indices of a view for the current camera. */
export function axesEdges(view) {
    const R = rotation(view)?.[3] || [0, 1, 1, 1],
        right = rotation(view)?.[1] || [0, 1, 0, 0],
        b = view.bbox3D,
        ix = R[1] > 0 ? 1 : 0,
        iy = R[2] > 0 ? 1 : 0;
    return {
        ix,
        iy,
        eye: [R[1], R[2], R[3]],
        right: [right[1], right[2], right[3]],
        nearX: b[0][ix],
        nearY: b[1][iy],
        farX: b[0][1 - ix],
        farY: b[1][1 - iy],
        lo: b[2][0],
        hi: b[2][1],
        // The horizontal face behind the box (glbox3d's floor): z0 from above, z1 from below. The x
        // and y labels and front edges run along its near edges.
        floor: R[3] >= 0 ? b[2][0] : b[2][1]
    };
}

/**
 * The smallest stride (1, 2, 3, …) at which the labels at screen points `pts` of axis k do not
 * crowd: the z labels stand on one vertical edge, so their vertical spacing must exceed 1.5
 * line heights; the x and y labels sit along the floor edges, so their spacing along the edge
 * must exceed about four digits of the label font.
 */
export function labelStride(pts, k, style = NS_DEFAULTS.labelStyle) {
    const size = Number(style && style.fontSize) || 11;
    let gap = Infinity;
    for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0],
            dy = pts[i][1] - pts[i - 1][1];
        if (!(Number.isFinite(dx) && Number.isFinite(dy))) continue;
        gap = Math.min(gap, k === 2 ? Math.abs(dy) : Math.hypot(dx, dy));
    }
    const need = k === 2 ? 1.5 * size : 2.4 * size;
    if (!(gap > 0) || gap === Infinity) return 1;
    return Math.max(1, Math.min(Math.ceil(need / gap), Math.max(1, pts.length - 1)));
}

/**
 * Creates the box axes of a view.
 * @returns {{elements: object[], labels: {x: object[], y: object[], z: object[]}, names: object[],
 *            edges: object, state: () => object, remove: () => void}}
 */
export function createBoxAxes(view, opts = {}) {
    const o = { ...NS_DEFAULTS, ...opts },
        board = view.board,
        fmt = typeof o.fmt === 'function' ? o.fmt : String,
        // z tick labels may use their own formatter.
        fmtZ = typeof o.fmtZ === 'function' ? o.fmtZ : fmt,
        grid = Math.max(1, Math.round(Number(o.grid) || 8)),
        explicit = Array.isArray(o.ticks) && o.ticks.length === 3 && o.ticks.every(Array.isArray) ? o.ticks : null,
        step = Math.max(1, Math.round(Number(explicit ? 4 : o.ticks) || 4)),
        names = Array.isArray(o.names) ? o.names : NS_DEFAULTS.names,
        labelStyle = { ...NS_DEFAULTS.labelStyle, ...(opts.labelStyle || {}) },
        nameStyle = { ...NS_DEFAULTS.nameStyle, ...(opts.nameStyle || {}) },
        elements = [],
        labels = { x: [], y: [], z: [] },
        nameEls = [];
    const fractions = [];
    for (let i = 0; i <= grid; i += step) fractions.push(i / grid);
    if (fractions[fractions.length - 1] !== 1) fractions.push(1);
    // Label value getters per axis: fixed values (explicit ticks) or fractions of the live range.
    const along = (k, f) => () => {
        const r = view.bbox3D[k];
        return r[0] + (r[1] - r[0]) * f;
    };
    const values = [0, 1, 2].map((k) =>
        explicit ? explicit[k].filter(Number.isFinite).map((x) => () => x) : fractions.map((f) => along(k, f))
    );

    // Memoised per query context (camera): edges and the screen side of the z edge.
    let memo = null;
    const state = () => {
        const ctx = viewContext(view, true);
        if (memo && memo.ctx === ctx && memo.bbox === JSON.stringify(view.bbox3D)) return memo.value;
        const e = axesEdges(view),
            zEdge = screenOf(ctx, [e.farX, e.nearY, (e.lo + e.hi) / 2]);
        e.zLeft = zEdge[0] < ctx.W / 2;
        // On narrow panels leave room for three digits and a decimal separator
        // before spending the available space on the gap beside the axis.
        const room = e.zLeft ? zEdge[0] : ctx.W - zEdge[0],
            width = 2.2 * (Number(labelStyle.fontSize) || 11);
        e.zOffset = (e.zLeft ? -1 : 1) * Math.max(1, Math.min(13, room - width));
        // Label strides: every label where they fit on screen, else every 2nd, 3rd, … one.
        e.stride = [0, 1, 2].map((k) => labelStride(values[k].map((value) => screenOf(ctx, labelAt(k, value(), e))), k, labelStyle));
        memo = { ctx, bbox: JSON.stringify(view.bbox3D), value: e };
        return e;
    };
    // The world point of the label of axis k with value x (see the label positions below).
    const labelAt = (k, x, e) => (k === 0 ? [x, e.nearY, e.floor] : k === 1 ? [e.nearX, x, e.floor] : [e.farX, e.nearY, x]);
    // Whether label i of axis k shows at the current stride: the labels at the anchor (the value
    // 0, else the first) and every stride-th one from it.
    const anchor = [0, 1, 2].map((k) => {
        const i = values[k].findIndex((value) => value() === 0);
        return i < 0 ? 0 : i;
    });
    const strided = (k, i) => (i - anchor[k]) % state().stride[k] === 0;
    const at = (k, f) => {
        const r = view.bbox3D[k];
        return r[0] + (r[1] - r[0]) * f;
    };
    // User coordinates of a world point moved by (dx, dy) px, kept LABEL_EDGE px inside the top
    // and bottom of the view: in a small view (a phone) the label under the near corner would
    // otherwise be cut off by the bottom edge.
    const place = (ctx, p, off) => {
        const s = screenOf(ctx, p()),
            d = off(),
            y = s[1] + d[1];
        return userOf(ctx, s[0] + d[0], ctx.H > 4 * LABEL_EDGE ? Math.min(Math.max(y, LABEL_EDGE), ctx.H - LABEL_EDGE) : y);
    };
    const text = (p, off, txt, style, extra = {}) => {
        let cache = null;
        const pos = () => {
            const ctx = viewContext(view, true);
            if (!cache || cache.ctx !== ctx || cache.tick !== board.__gl3dTick?.n) cache = { ctx, tick: board.__gl3dTick?.n, u: place(ctx, p, off) };
            return cache.u;
        };
        const t = view.create('text', [() => pos()[0], () => pos()[1], txt], {
            display: 'internal',
            parse: false,
            anchorX: 'middle',
            anchorY: 'middle',
            fixed: true,
            highlight: false,
            withLabel: false,
            ...projectionLink(view),
            name: '',
            ...style,
            ...extra
        });
        t.dump = false;
        elements.push(t);
        return t;
    };

    values[0].forEach((value, i) =>
        // x labels on the near y edge, at the floor.
        labels.x.push(
            text(
                () => {
                    const e = state();
                    return [value(), e.nearY, e.floor];
                },
                () => [0, 15],
                () => fmt(value()),
                labelStyle,
                { visible: () => strided(0, i) }
            )
        )
    );
    values[1].forEach((value, i) =>
        // y labels on the near x edge, except at the corner shared with the x labels.
        labels.y.push(
            text(
                () => {
                    const e = state();
                    return [e.nearX, value(), e.floor];
                },
                () => [0, 15],
                () => fmt(value()),
                labelStyle,
                {
                    visible: () => {
                        const e = state();
                        return value() !== e.nearY && strided(1, i);
                    }
                }
            )
        )
    );
    values[2].forEach((value, i) =>
        // z labels on the vertical edge [X, y[iy], z].
        labels.z.push(
            text(
                () => {
                    const e = state();
                    return [e.farX, e.nearY, value()];
                },
                () => [state().zOffset, 3],
                () => fmtZ(value()),
                labelStyle,
                { anchorX: () => (state().zLeft ? 'right' : 'left'), visible: () => strided(2, i) }
            )
        )
    );

    if (names[0] !== null && names[0] !== undefined && names[0] !== '')
        nameEls.push(
            text(
                () => {
                    const e = state();
                    return [at(0, 0.5), e.nearY, e.floor];
                },
                () => [state().right[1] > 0 ? -16 : 16, 22],
                String(names[0]),
                nameStyle
            )
        );
    if (names[1] !== null && names[1] !== undefined && names[1] !== '')
        nameEls.push(
            text(
                () => {
                    const e = state();
                    return [e.nearX, at(1, 0.5), e.floor];
                },
                () => [state().eye[0] > 0 ? 16 : -16, 22],
                String(names[1]),
                nameStyle
            )
        );
    if (names[2] !== null && names[2] !== undefined && names[2] !== '')
        nameEls.push(
            text(
                () => {
                    const e = state();
                    return [e.farX, e.nearY, e.hi];
                },
                () => [0, -11],
                String(names[2]),
                nameStyle
            )
        );

    // Front edges: the x and y edges at the floor and the z edge, one curve.
    const edges = view.create('curve', [[], []], {
        strokeColor: o.edgeColor,
        strokeWidth: o.edgeWidth,
        fillColor: 'none',
        fixed: true,
        highlight: false,
        withLabel: false,
        ...projectionLink(view),
        name: ''
    });
    edges.dump = false;
    edges.updateDataArray = function () {
        const e = state(),
            b = view.bbox3D,
            ctx = viewContext(view, true),
            X = [],
            Y = [];
        const put = (p) => {
            const s = screenOf(ctx, p),
                u = userOf(ctx, s[0], s[1]);
            X.push(u[0]);
            Y.push(u[1]);
        };
        for (const [a, c] of [
            [
                [b[0][0], e.nearY, e.floor],
                [b[0][1], e.nearY, e.floor]
            ],
            [
                [e.nearX, b[1][0], e.floor],
                [e.nearX, b[1][1], e.floor]
            ],
            [
                [e.farX, e.nearY, e.lo],
                [e.farX, e.nearY, e.hi]
            ]
        ]) {
            put(a);
            put(c);
            X.push(NaN);
            Y.push(NaN);
        }
        this.dataX = X;
        this.dataY = Y;
    };
    elements.push(edges);

    // aria-hidden on every node, again after updates in case JSXGraph recreated one.
    const hide = () => {
        for (const el of elements) if (el.rendNode && el.rendNode.getAttribute('aria-hidden') !== 'true') el.rendNode.setAttribute('aria-hidden', 'true');
    };
    board.on('update', hide);
    hide();
    board.update();

    let removed = false;
    return {
        elements,
        labels,
        names: nameEls,
        edges,
        state,
        remove() {
            if (removed) return;
            removed = true;
            board.off('update', hide);
            board.suspendUpdate();
            try {
                for (const el of elements.slice().reverse()) if (board.objects[el.id] === el) board.removeObject(el);
            } finally {
                board.unsuspendUpdate();
            }
            elements.length = 0;
        }
    };
}
