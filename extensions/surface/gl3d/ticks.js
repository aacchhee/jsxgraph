// Nice axis ranges and tick values for SurfaceScene boxes (FEATURES §7a). Owner SCENE_CORE. Pure.
//
// niceRange widens a data range outward to multiples of half the nice tick step (niceStep with 4
// parts) and makes ranges that straddle 0 almost symmetrically exactly symmetric; niceTicks lists
// the multiples of the nice step inside a range. Values are rounded to 12 significant digits, so
// labels never show binary noise (0.30000000000000004).
import { niceStep } from './contour.js';

const r12 = (x) => +x.toPrecision(12) || 0;

/** [a, b] ⊇ [lo, hi] with nice ends; [-1, 1] for non-finite input, [lo − 1, lo + 1] for a point. */
export function niceRange([lo, hi] = []) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [-1, 1];
    if (hi < lo) [lo, hi] = [hi, lo];
    if (hi - lo < 1e-9 * (1 + Math.abs(lo))) return [lo - 1, lo + 1];
    const half = niceStep(lo, hi, 4) / 2;
    let a = r12(Math.floor(lo / half + 1e-9) * half),
        b = r12(Math.ceil(hi / half - 1e-9) * half);
    if (a < 0 && b > 0 && Math.abs(-a - b) <= half + 1e-12) {
        const m = Math.max(-a, b);
        a = -m;
        b = m;
    }
    return [a, b];
}

/** The multiples of niceStep(a, b, 4) in [a, b]; [a, b] itself when fewer than two fit. */
export function niceTicks([a, b] = []) {
    if (!(Number.isFinite(a) && Number.isFinite(b) && b > a)) return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : [];
    const step = niceStep(a, b, 4),
        out = [];
    for (let k = Math.ceil(a / step - 1e-9); k * step <= b + 1e-9 * (b - a); k++) out.push(r12(k * step));
    return out.length >= 2 ? out : [a, b];
}

/**
 * Grid positions of a range: both ends and the multiples of half the nice tick step inside
 * [a, b], except those closer than 0.3 half-steps to an end (explicit, un-nice boxes).
 */
export function niceGrid([a, b] = []) {
    if (!(Number.isFinite(a) && Number.isFinite(b) && b > a)) return [];
    const half = niceStep(a, b, 4) / 2,
        out = [a];
    for (let k = Math.floor(a / half + 1e-9) + 1; k * half < b; k++) if (k * half > a + 0.3 * half && k * half < b - 0.3 * half) out.push(r12(k * half));
    out.push(b);
    return out;
}
