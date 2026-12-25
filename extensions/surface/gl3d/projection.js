/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { viewState, projectionRows } from './port.js';
export { viewState, cameraKey } from './port.js';

// Conventions shared with depth.js and runs.js:
// - screen coordinates are CSS px from the top-left of the container, y down;
// - window depth wz = (ndcZ + 1) / 2 ∈ [0, 1]; nearer is smaller (depthFunc LESS);
// - the GL matrix is column-major for vertex order [x, y, z, 1].

// A distant axis can lose significant bits in both the vertex and the matrix.
// Keep ordinary world meshes unchanged when the centre is within 32 box widths.
export function meshOrigin(box) {
    if (!box || !box.some(([a, b]) => Math.abs(a + b) > 64 * Math.abs(b - a))) return null;
    return box.map(([a, b]) => (a + b) / 2);
}

/** The depth range covers drawn data up to this many box half-diagonals from the box centre. */
export const MAX_DEPTH_FACTOR = 16;

/**
 * The depth radius R: the depth range is ±R around the box centre. R is 1.01 times
 * the larger of the displayed box's half-diagonal and the farthest displayed corner of
 * `state.dataBounds` (the drawn GL data, which may leave the box) from the box centre, capped at
 * MAX_DEPTH_FACTOR half-diagonals (a pole at 1e10 would leave no depth precision for the box).
 * Every displayed-box point, and every data point within the cap, gets NDC z ∈ [−1, 1]
 * for every camera angle.
 * @param {object} state ViewState
 * @returns {number}
 */
export function depthRadius(state) {
    const b = state.bbox3D,
        s = state.displayScale || [1, 1, 1],
        box = 0.5 * Math.hypot(s[0] * (b[0][1] - b[0][0]), s[1] * (b[1][1] - b[1][0]), s[2] * (b[2][1] - b[2][0]));
    let r = box;
    const d = state.dataBounds;
    if (d) {
        const c = b.map((q) => (q[0] + q[1]) / 2);
        // The farthest corner of the bounds: per axis the end farther from the centre.
        const far = [0, 1, 2].map((k) => s[k] * Math.max(Math.abs(d[k][0] - c[k]), Math.abs(d[k][1] - c[k])));
        const data = Math.hypot(...far);
        if (Number.isFinite(data)) r = Math.max(r, Math.min(data, MAX_DEPTH_FACTOR * box));
    }
    return 1.01 * r;
}

// The four clip-space rows in JSX column order [1, x, y, z] (Float64).
function clipRows(state) {
    const { W, H, ox, oy } = state,
        { M, D, V, ux: unitX, uy: unitY } = projectionRows(state),
        sX = (2 * unitX) / W,
        tX = (2 * ox) / W - 1,
        sY = (2 * unitY) / H,
        tY = 1 - (2 * oy) / H,
        R = depthRadius(state) || 1,
        lin = (a, u, b, v) => [0, 1, 2, 3].map((k) => a * u[k] + (v ? b * v[k] : 0));
    if (state.projection === 'central') {
        // matrix3D · [1,x,y,z] = [w, a, b, ·]; user (ux, uy) = V · [1, a/w, b/w].
        // Multiplying by w keeps everything linear: ux·w = V10·w + V11·a + V12·b.
        const row = (k) => [0, 1, 2, 3].map((j) => V[k][0] * M[0][j] + V[k][1] * M[1][j] + V[k][2] * M[2][j]),
            uxw = V ? row(1) : M[1],
            uyw = V ? row(2) : M[2],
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
    return [lin(sX, M[1], tX, M[0]), lin(sY, M[2], tY, M[0]), lin(-1 / R, D, 0, null), M[0].slice(0, 4)];
}

/**
 * Column-major GL matrix for vertex order [x, y, z, 1] with the displayed box depth
 * radius. `float64: true` returns the same matrix as a Float64Array (tests, CPU use
 * where float32 parity with the GPU is not wanted).
 * @param {object} state ViewState
 * @param {{float64?: boolean, origin?: number[]|null}} [opts]
 * @returns {Float32Array|Float64Array} 16 entries
 */
export function glMatrix(state, { float64 = false, origin = null } = {}) {
    const rows = clipRows(state),
        out = float64 ? new Float64Array(16) : new Float32Array(16);
    for (let i = 0; i < 4; i++) {
        const g = [rows[i][1], rows[i][2], rows[i][3], rows[i][0]];
        if (origin) g[3] += g[0] * origin[0] + g[1] * origin[1] + g[2] * origin[2];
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
