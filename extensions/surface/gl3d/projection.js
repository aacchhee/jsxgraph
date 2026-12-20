// View3D camera → WebGL clip space (C4). Pure: no window, document, JXG or WebGL.
// Owner WP1.
//
// JSXGraph's View3D keeps its camera in `matrix3D` (3×4 for parallel projection: world
// [1,x,y,z] → board user [1,ux,uy]; 4×4 for central projection, followed by the 3×3
// `viewPortTransform` after the division by w) and `matrix3DRotShift` (rotation · shift,
// whose row 3 is the depth toward the viewer, the zIndex). This module turns a plain
// snapshot of those fields (a ViewState) into one GL matrix that maps world coordinates to
// clip space of a canvas covering `board.containerObj`, so GL pixels, SVG elements, the GPU
// depth buffer and the CPU twin in depth.js all agree. See view3d-map.md §1 and
// view3d-experiment.cjs (the verified original).
//
// Conventions shared with depth.js and runs.js:
// - screen coordinates are CSS px from the top-left of the container, y down;
// - window depth wz = (ndcZ + 1) / 2 ∈ [0, 1]; nearer is smaller (depthFunc LESS);
// - the GL matrix is column-major for vertex order [x, y, z, 1].

const copyRows = (m) => (m ? m.map((row) => Array.from(row)) : null);

/**
 * A plain-data snapshot of everything the GL matrix depends on.
 * `displayScale = view.getDisplayScale?.() ?? [1, 1, 1]` (boxAspect, see C8).
 * `dpr = min(2, devicePixelRatio)` of the container's window (1 without a window): the
 * backing-store ratio of the GL canvas (C7). It is part of the camera key, not of the matrix.
 * @param {object} view a JXG.View3D after at least one update
 * @returns {object} ViewState
 */
export function viewState(view) {
    const board = view.board,
        win = board?.containerObj?.ownerDocument?.defaultView,
        central = String(view.projectionType).toLowerCase() === 'central',
        scale = typeof view.getDisplayScale === 'function' ? view.getDisplayScale() : null,
        dpr = Number(win?.devicePixelRatio) || 1;
    return {
        projection: central ? 'central' : 'parallel',
        matrix3D: copyRows(view.matrix3D),
        matrix3DRotShift: copyRows(view.matrix3DRotShift),
        viewPortTransform: central ? copyRows(view.viewPortTransform) : null,
        bbox3D: copyRows(view.bbox3D),
        displayScale: scale ? Array.from(scale, Number) : [1, 1, 1],
        W: board.canvasWidth,
        H: board.canvasHeight,
        ox: board.origin.scrCoords[1],
        oy: board.origin.scrCoords[2],
        unitX: board.unitX,
        unitY: board.unitY,
        dpr: Math.min(2, dpr)
    };
}

/**
 * Half-diagonal of the displayed box times 1.01 (F4): the depth range is ±R around the box
 * centre, so every displayed-box point gets NDC z ∈ [−1, 1].
 * @param {object} state ViewState
 * @returns {number}
 */
export function depthRadius(state) {
    const b = state.bbox3D,
        s = state.displayScale || [1, 1, 1];
    return (
        1.01 *
        0.5 *
        Math.hypot(s[0] * (b[0][1] - b[0][0]), s[1] * (b[1][1] - b[1][0]), s[2] * (b[2][1] - b[2][0]))
    );
}

// The four clip-space rows in JSX column order [1, x, y, z] (Float64).
function clipRows(state) {
    const { matrix3D: M, W, H, ox, oy, unitX, unitY } = state,
        sX = (2 * unitX) / W,
        tX = (2 * ox) / W - 1,
        sY = (2 * unitY) / H,
        tY = 1 - (2 * oy) / H,
        R = depthRadius(state) || 1,
        lin = (a, u, b, v) => [0, 1, 2, 3].map((k) => a * u[k] + (v ? b * v[k] : 0));
    if (state.projection === 'central') {
        // matrix3D · [1,x,y,z] = [w, a, b, ·]; user (ux, uy) = V · [1, a/w, b/w].
        // Multiplying by w keeps everything linear: ux·w = V10·w + V11·a + V12·b.
        const V = state.viewPortTransform,
            row = (k) => [0, 1, 2, 3].map((j) => V[k][0] * M[0][j] + V[k][1] * M[1][j] + V[k][2] * M[2][j]),
            uxw = row(1),
            uyw = row(2),
            bb = state.bbox3D,
            c = [1, (bb[0][0] + bb[0][1]) / 2, (bb[1][0] + bb[1][1]) / 2, (bb[2][0] + bb[2][1]) / 2],
            r = M[0][0] * c[0] + M[0][1] * c[1] + M[0][2] * c[2] + M[0][3] * c[3], // eye distance of the centre
            n = Math.max(r - R, 1e-3 * r),
            f = r + R;
        return [
            lin(sX, uxw, tX, M[0]),
            lin(sY, uyw, tY, M[0]),
            lin((f + n) / (f - n), M[0], (-2 * f * n) / (f - n), [1, 0, 0, 0]),
            M[0].slice(0, 4)
        ];
    }
    // Parallel: matrix3D · [1,x,y,z] = [1, ux, uy]; depth D·p grows toward the viewer.
    const D = state.matrix3DRotShift[3];
    return [lin(sX, M[1], tX, M[0]), lin(sY, M[2], tY, M[0]), lin(-1 / R, D, 0, null), M[0].slice(0, 4)];
}

/**
 * Column-major GL matrix for vertex order [x, y, z, 1] (VM §1, with the displayed-box depth
 * radius of F4). `float64: true` returns the same matrix as a Float64Array (tests, CPU use
 * where float32 parity with the GPU is not wanted).
 * @param {object} state ViewState
 * @param {{float64?: boolean}} [opts]
 * @returns {Float32Array|Float64Array} 16 entries
 */
export function glMatrix(state, { float64 = false } = {}) {
    const rows = clipRows(state),
        out = float64 ? new Float64Array(16) : new Float32Array(16);
    for (let i = 0; i < 4; i++) {
        const g = [rows[i][1], rows[i][2], rows[i][3], rows[i][0]];
        for (let j = 0; j < 4; j++) out[j * 4 + i] = g[j];
    }
    return out;
}

/** `glMatrix(viewState(view))`. */
export function glMatrixFromView(view) {
    return glMatrix(viewState(view));
}

/**
 * Column-major `m · [x, y, z, 1]`, divided by w.
 * @returns {number[]} [ndcX, ndcY, ndcZ, w] (w is the clip-space w before the division)
 */
export function applyMat(m, p) {
    const x = p[0],
        y = p[1],
        z = p[2],
        cx = m[0] * x + m[4] * y + m[8] * z + m[12],
        cy = m[1] * x + m[5] * y + m[9] * z + m[13],
        cz = m[2] * x + m[6] * y + m[10] * z + m[14],
        w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [cx / w, cy / w, cz / w, w];
}

/**
 * Screen position in CSS px from the container's top-left (y down) and window depth
 * `wz = (ndcZ + 1) / 2` (nearer is smaller). A point at or behind the camera (w ≤ 0) gives
 * NaNs.
 * @returns {number[]} [sx, sy, wz]
 */
export function toScreen(m, p, W, H) {
    const q = applyMat(m, p);
    if (!(q[3] > 0)) return [NaN, NaN, NaN];
    return [((q[0] + 1) / 2) * W, ((1 - q[1]) / 2) * H, (q[2] + 1) / 2];
}

const flat = (m) => (m ? m.map((row) => Array.from(row).join(',')).join(';') : '-');

/**
 * A string that changes iff any ViewState number (or `extra`) changes. Numbers are written
 * with JavaScript's shortest round-trip form, so no two different values collide.
 * @param {object} state ViewState
 * @param {string} [extra] e.g. a data version
 * @returns {string}
 */
export function cameraKey(state, extra = '') {
    const s = state;
    return [
        s.projection,
        flat(s.matrix3D),
        flat(s.matrix3DRotShift),
        flat(s.viewPortTransform),
        flat(s.bbox3D),
        Array.from(s.displayScale || [1, 1, 1]).join(','),
        [s.W, s.H, s.ox, s.oy, s.unitX, s.unitY, s.dpr].join(','),
        String(extra)
    ].join('|');
}
