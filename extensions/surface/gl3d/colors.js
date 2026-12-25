/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Height colour ramp shared by the GL surface, the heat field and the scale bar.
// Pure: no window, document, JXG or WebGL.

/**
 * The five ramp stops (0..255). `t = 0` is the lowest height, `t = 1` the highest.
 * @type {ReadonlyArray<ReadonlyArray<number>>}
 */
export const RAMP = Object.freeze(
    [
        [66, 62, 153],
        [51, 125, 194],
        [39, 181, 178],
        [154, 215, 139],
        [255, 200, 72]
    ].map((c) => Object.freeze(c))
);

/**
 * Colour of the ramp at `t ∈ [0, 1]` as integer `[r, g, b]` (0..255). The parameter
 * `t` is clamped, the four intervals are linear and each
 * channel is rounded. NaN counts as 0.
 * @param {number} t
 * @returns {number[]}
 */
export function rampColor(t) {
    let v = Math.max(0, Math.min(4, t * 4));
    if (v !== v) v = 0; // NaN
    const i = Math.min(3, Math.floor(v)),
        a = RAMP[i],
        b = RAMP[i + 1];
    return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * (v - i)));
}

/**
 * The ramp as 15 floats in [0, 1] (stop-major RGB), ready for `uniform3fv(uRamp, …)`.
 * A new array on every call.
 * @returns {Float32Array}
 */
export function rampFloat32() {
    const out = new Float32Array(15);
    for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) out[3 * i + k] = RAMP[i][k] / 255;
    return out;
}
