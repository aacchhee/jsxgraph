// Is a point of a surface hidden by the same surface next to its outline? Two sheets of a
// surface meet at its outline (fold) on screen. Close to it they share pixels and depths, and
// their parameters nearly agree, so a query of the depth buffer cannot tell them apart. The
// shape of the surface can. It comes from the grid points of the mesh, without evaluating the
// surface. All lengths are pixels of the depth buffer, also along the line of sight.
import { applyMat } from './projection.js';
import { DEPTH_MAX, reduceUV } from './depth.js';

const NEAR = 5, // between a point and its outline
    LOOSE = 1.5, // between a point and the surface it refers to
    SAME = 0.05, // between the places of both sheets on screen
    ON = 1e-4, // to the outline itself, where rounding errors would decide
    GAP = 0.25, // between both sheets along the line of sight
    BEND = 2, // least change of slope across the outline, over 12 pixels
    CLEAR = 8, // behind the point: anything nearer to it may still hide it
    STEEP = 0.5, // |cosine| of the angle between the normal and the line of sight
    TURN = 1e-4, // least turn of the normal over half a cell, in radians: a plane has no outline
    CREASE = 0.3, // least part of the normal that is left at the outline
    KINK = 0.1, // turn of a grid line at one vertex, in radians,
    ALONE = 0.2, // if it turns this many times less at the next ones, or
    JUMP = 0.8; // if two turns differ by this much, it is no smooth line

/** Buffer pixels per unit of NDC depth at the centre of the box. */
export function depthPixels(state, m, width) {
    const s = state.displayScale || [1, 1, 1],
        q = applyMat(m, state.bbox3D.map((r) => (r[0] + r[1]) / 2)),
        length = (row, at) => Math.hypot(...[0, 1, 2].map((k) => (m[4 * k + row] - at * m[4 * k + 3]) / s[k]));
    return ((width / 2) * length(0, q[0])) / length(2, q[2]);
}

// Can an outline of the surface `id` pass within NEAR pixels of (bx, by)? A cheap test in the
// buffer. Around an outline the 3×3 pixels are steep, or show something else, and between
// opposite pixels a little further away than NEAR the depth jumps or bends.
const RING = [6, 0, 0, 6, 4, 4, 4, -4];
function outlineNear({ width, height, id: ids, depth }, id, bx, by, depthPx) {
    const ci = Math.floor(bx), cj = Math.floor(by), centre = cj * width + ci,
        // Window depth is half of NDC depth.
        px = 2 * depthPx;
    if (ci < 6 || cj < 6 || ci >= width - 6 || cj >= height - 6) return true;
    let near = Infinity, far = -Infinity;
    for (let k = centre - width - 1; k <= centre + width + 1; k += k === centre - width + 1 || k === centre + 1 ? width - 2 : 1) {
        if (ids[k] !== id) return true;
        const d = depth[k];
        if (d < near) near = d;
        if (d > far) far = d;
    }
    // At STEEP two pixels cover 3.5 px of depth.
    if (!((far - near) * px > 3)) return false;
    for (let r = 0; r < 8; r += 2) {
        const k = RING[r + 1] * width + RING[r], p = centre + k, q = centre - k;
        if (ids[p] !== id || ids[q] !== id) return true;
        const up = (depth[p] - depth[centre]) * px, down = (depth[centre] - depth[q]) * px;
        if (Math.abs(up - down) > BEND + 0.2 * Math.abs(up + down)) return true;
    }
    return false;
}

const glued = (w) => w === 'periodic' || w === 'flip';

// Four Catmull-Rom weights and their derivatives at x in cells of a direction with n cells.
// The points beyond an open edge continue the surface with a constant second difference.
const WU = new Float64Array(8), WV = new Float64Array(8);
function weights(out, x, n, seam) {
    const i = seam ? Math.floor(x) : Math.max(0, Math.min(n - 1, Math.floor(x))), f = x - i;
    out[0] = (((2 - f) * f - 1) * f) / 2;
    out[1] = ((3 * f - 5) * f * f + 2) / 2;
    out[2] = (((4 - 3 * f) * f + 1) * f) / 2;
    out[3] = ((f - 1) * f * f) / 2;
    out[4] = (((4 - 3 * f) * f - 1) / 2) * n;
    out[5] = (((9 * f - 10) * f) / 2) * n;
    out[6] = (((8 - 9 * f) * f + 1) / 2) * n;
    out[7] = (((3 * f - 2) * f) / 2) * n;
    if (!seam && (i === 0 || i === n - 1))
        for (const c of [0, 4]) {
            if (i === 0) {
                out[c + 1] += 3 * out[c];
                out[c + 2] -= 3 * out[c];
                out[c + 3] += out[c];
                out[c] = 0;
            }
            if (i === n - 1) {
                out[c + 2] += 3 * out[c + 3];
                out[c + 1] -= 3 * out[c + 3];
                out[c] += out[c + 3];
                out[c + 3] = 0;
            }
        }
    return i;
}

// Vertex of the grid point (i, j), across the seams as reduceUV does it.
function vertex({ nu, nv }, wrap, i, j) {
    if (glued(wrap?.u)) {
        const k = Math.floor(i / nu);
        i -= k * nu;
        if (wrap.u === 'flip' && k % 2) j = nv - j;
    }
    if (glued(wrap?.v)) {
        const k = Math.floor(j / nv);
        j -= k * nv;
        if (wrap.v === 'flip' && k % 2) i = nu - i;
    }
    return j * (nu + 1) + i;
}

/**
 * The surface through the grid points of `mesh` at normalised parameters (a, b): its place
 * (x, y, z) in the buffer, the tangents (ux, uy, uz) and (vx, vy, vz) along both parameters, the
 * determinant `det` of their screen parts, the screen part (nx, ny) of the normal and the world
 * height. NaN next to a hole and behind the camera.
 */
export function surfaceAt(mesh, wrap, m, buf, depthPx, a, b) {
    const { nu, nv, positions, origin } = mesh,
        i = weights(WU, a * nu, nu, glued(wrap?.u)),
        j = weights(WV, b * nv, nv, glued(wrap?.v)),
        direct = i > 0 && j > 0 && i + 2 <= nu && j + 2 <= nv;
    // Point (p), and tangents along u (d) and v (e).
    let p0 = 0, p1 = 0, p2 = 0, d0 = 0, d1 = 0, d2 = 0, e0 = 0, e1 = 0, e2 = 0;
    for (let r = 0; r < 4; r++) {
        const w = WV[r], dw = WV[r + 4];
        if (w === 0 && dw === 0) continue;
        let x0 = 0, x1 = 0, x2 = 0;
        for (let c = 0; c < 4; c++) {
            const g = WU[c], dg = WU[c + 4] * w;
            if (g === 0 && dg === 0) continue;
            const k = 3 * (direct ? (j + r - 1) * (nu + 1) + i + c - 1 : vertex(mesh, wrap, i + c - 1, j + r - 1)),
                q0 = positions[k], q1 = positions[k + 1], q2 = positions[k + 2];
            x0 += g * q0;
            x1 += g * q1;
            x2 += g * q2;
            d0 += dg * q0;
            d1 += dg * q1;
            d2 += dg * q2;
        }
        p0 += w * x0;
        p1 += w * x1;
        p2 += w * x2;
        e0 += dw * x0;
        e1 += dw * x1;
        e2 += dw * x2;
    }
    if (origin) {
        p0 += origin[0];
        p1 += origin[1];
        p2 += origin[2];
    }
    // The projection and its derivative along both tangents.
    const w = m[3] * p0 + m[7] * p1 + m[11] * p2 + m[15],
        x = (m[0] * p0 + m[4] * p1 + m[8] * p2 + m[12]) / w,
        y = (m[1] * p0 + m[5] * p1 + m[9] * p2 + m[13]) / w,
        z = (m[2] * p0 + m[6] * p1 + m[10] * p2 + m[14]) / w,
        dw = m[3] * d0 + m[7] * d1 + m[11] * d2,
        ew = m[3] * e0 + m[7] * e1 + m[11] * e2,
        // A point behind the camera has no place on screen.
        sx = w > 0 ? buf.width / 2 : NaN, sy = -buf.height / 2,
        ux = ((m[0] * d0 + m[4] * d1 + m[8] * d2 - x * dw) / w) * sx,
        uy = ((m[1] * d0 + m[5] * d1 + m[9] * d2 - y * dw) / w) * sy,
        uz = ((m[2] * d0 + m[6] * d1 + m[10] * d2 - z * dw) / w) * depthPx,
        vx = ((m[0] * e0 + m[4] * e1 + m[8] * e2 - x * ew) / w) * sx,
        vy = ((m[1] * e0 + m[5] * e1 + m[9] * e2 - y * ew) / w) * sy,
        vz = ((m[2] * e0 + m[6] * e1 + m[10] * e2 - z * ew) / w) * depthPx;
    return {
        x: (x + 1) * sx, y: (y - 1) * sy, z: z * depthPx, height: p2, ux, uy, uz, vx, vy, vz,
        det: ux * vy - uy * vx, nx: uy * vz - uz * vy, ny: uz * vx - ux * vz
    };
}

// Do the grid points around the cell (i, j) follow a smooth surface? At a crease a grid line
// bends at one vertex, or at the two around it, and hardly at the next ones. At a jump it bends
// there and back.
const LINE = new Float64Array(18);
function smooth(mesh, wrap, scale, i, j) {
    const { nu, nv, positions } = mesh;
    // Both grid lines along u, then both along v, from 2 points before the cell to 2 behind it.
    for (let n = 0; n < 4; n++) {
        const along = n < 2, count = along ? nu : nv, at = along ? i : j, open = !glued(along ? wrap?.u : wrap?.v),
            from = open ? Math.max(-2, -at) : -2, to = open ? Math.min(3, count - at) : 3;
        for (let k = from; k <= to; k++) {
            const v = 3 * (along ? vertex(mesh, wrap, i + k, j + n) : vertex(mesh, wrap, i + n - 2, j + k));
            for (let c = 0; c < 3; c++) LINE[3 * (k + 2) + c] = positions[v + c] * scale[c];
        }
        const edge = (k, c) => LINE[3 * (k + 3) + c] - LINE[3 * (k + 2) + c],
            size = (k) => Math.hypot(edge(k, 0), edge(k, 1), edge(k, 2)),
            bend = (k) => (k > from && k < to ? Math.hypot(edge(k, 0) - edge(k - 1, 0), edge(k, 1) - edge(k - 1, 1), edge(k, 2) - edge(k - 1, 2)) : 0),
            most = Math.max(bend(0), bend(1));
        if (most > KINK * size(0) && Math.max(bend(-1), bend(2)) < ALONE * most) return false;
        if (from > -1 || to < 2) continue;
        const before = size(-1), middle = size(0), after = size(1);
        // At a pole all points of a grid line coincide.
        if (!(Math.min(before, middle, after) > 1e-5 * Math.max(before, middle, after))) continue;
        let first = 0, second = 0, both = 0;
        for (let c = 0; c < 3; c++) {
            const s = edge(0, c) / middle - edge(-1, c) / before, t = edge(1, c) / after - edge(0, c) / middle;
            first += s * s;
            second += t * t;
            both += (t - s) * (t - s);
        }
        const more = Math.max(first, second);
        if (both > JUMP * JUMP || (more > KINK * KINK && Math.min(first, second) < ALONE * ALONE * more)) return false;
    }
    return true;
}

// The two steps at which the parabola through (0, d0), (x1, d1) and (x2, d2) is 0, the nearer
// one first. NaN if it does not reach 0: the surface is about to fold.
function roots(d0, x1, d1, x2, d2) {
    const s1 = (d1 - d0) / x1, s2 = (d2 - d0) / x2;
    if (!(Math.abs(x2 - x1) > 0.1 * Math.abs(x1) && x2)) return [-d0 / s1, NaN];
    const p = (s2 - s1) / (x2 - x1), q = s1 - p * x1,
        w = -0.5 * (q + Math.sign(q || 1) * Math.sqrt(q * q - 4 * p * d0));
    return [d0 / w, w / p];
}

// Grid, clip range and gaps of a surface, read once for a picture.
function shapeOf(ctx, el) {
    const shapes = (ctx.shapes ??= new Map());
    let shape = shapes.get(el);
    if (!shape) {
        const shown = el.drawable.mesh?.(), mesh = shown?.whole ?? shown;
        shapes.set(el, (shape = mesh?.nu > 2 && mesh.nv > 2
            ? {
                mesh, clip: el.style().clip, full: mesh.indices.length === 6 * mesh.nu * mesh.nv,
                // Per cell: 0 not known yet, 1 smooth, 2 a crease or a jump.
                cells: new Uint8Array(mesh.nu * mesh.nv)
            }
            : { mesh: null }));
    }
    return shape;
}

/**
 * Is the point at `place` ([bx, by, window depth]) with normalised parameters `uv` of the
 * surface `el` hidden? Only for points at most NEAR pixels from an outline of the surface,
 * otherwise null. `seen`: the answer of onSurfaceAt. `ctx`: see viewContext.
 *
 * With the screen position S(u, v), the outline is det S′ = 0. Along the direction k that the
 * projection shortens most, the determinant reaches 0 after a step t, and the other sheet
 * returns to the same place on screen after about 2t.
 */
export function hiddenAtOutline(ctx, el, uv, place, seen, { wrap, bias = 4 / DEPTH_MAX } = {}) {
    const { m64: m, buf, depthPx } = ctx, id = el.drawable.id;
    if (!outlineNear(buf, id, place[0], place[1], depthPx)) return null;
    const { mesh, clip, full, cells } = shapeOf(ctx, el);
    if (!mesh) return null;
    const at = (a, b) => surfaceAt(mesh, wrap, m, buf, depthPx, a, b),
        openU = !glued(wrap?.u), openV = !glued(wrap?.v),
        inside = (a, b) => (!openU || (a >= 0 && a <= 1)) && (!openV || (b >= 0 && b <= 1)),
        [a, b] = uv,
        o = at(a, b), { ux, uy, uz, vx, vy, vz, det, nx, ny } = o,
        flat = nx * nx + ny * ny, uu = ux * ux + uy * uy, vv = vx * vx + vy * vy, limit = uu + uz * uz + vv + vz * vz;
    if (!(det * det < STEEP * STEEP * (flat + det * det))) return null;
    // At a pole the tangents have no common plane.
    if (!(flat + det * det > 1e-10 * limit * limit)) return null;
    if (!(Math.hypot(place[0] - o.x, place[1] - o.y, (2 * place[2] - 1) * depthPx - o.z) < LOOSE)) return null;
    const angle = 0.5 * Math.atan2(2 * (ux * vx + uy * vy), uu - vv),
        ka = -Math.sin(angle), kb = Math.cos(angle),
        half = 0.5 / Math.max(Math.abs(ka) * mesh.nu, Math.abs(kb) * mesh.nv),
        step = inside(a + half * ka, b + half * kb) ? half : -half,
        next = at(a + step * ka, b + step * kb), turn = next.det - det;
    if (!(turn * turn > TURN * TURN * flat)) return null;
    const kz = uz * ka + vz * kb, short = Math.hypot(ux * ka + vx * kb, uy * ka + vy * kb),
        close = 0.3 * Math.abs(det) + 0.02 * Math.sqrt(flat);
    // The shortened distance falls linearly to 0 on the way to the outline.
    let t = (-det * step) / turn, fold = null;
    if (!((Math.abs(t) * short) / 2 < NEAR)) return null;
    for (let n = 0; n < 4; n++) {
        fold = at(a + t * ka, b + t * kb);
        if (Math.abs(fold.det) < close) break;
        // Look again where the parabola through the three values is 0.
        t = roots(det, step, next.det, t, fold.det)[0];
        if (n === 3 || !(Math.abs(t) * short < 4 * NEAR)) return null;
    }
    if (!((Math.abs(t) * short) / 2 > ON)) return null;
    // At a sharp crease or a cuspidal edge the whole normal vanishes or turns round.
    if (!(fold.nx * nx + fold.ny * ny > CREASE * flat)) return null;
    // The point of the sheet around (c, d) that is drawn at the same place on screen, or null.
    const meet = (c, d, tolerance) => {
            for (let n = 0; inside(c, d); n++) {
                const q = at(c, d), dx = o.x - q.x, dy = o.y - q.y,
                    dc = (dx * q.vy - dy * q.vx) / q.det, dd = (dy * q.ux - dx * q.uy) / q.det;
                if (Math.hypot(dx, dy) < tolerance)
                    // Next to an outline a small step on screen is a long one in depth.
                    return drawn(c, d, q.height) ? { c, d, det: q.det, nearer: q.z + q.uz * dc + q.vz * dd < o.z - GAP } : null;
                if (!(n < 8)) return null;
                c += dc;
                d += dd;
            }
            return null;
        },
        // Holes and zClip remove parts of a surface.
        drawn = (c, d, z) => {
            if (clip && (z < clip[0] || z > clip[1])) return false;
            if (full) return true;
            const [[u0, u1], [v0, v1]] = el.paramRange(), [p, q] = reduceUV([c, d], wrap);
            return el.covers(u0 + p * (u1 - u0), v0 + q * (v1 - v0));
        },
        even = (c, d) => {
            const [p, q] = reduceUV([c, d], wrap), { nu, nv } = mesh,
                i = Math.max(0, Math.min(nu - 1, Math.floor(p * nu))), j = Math.max(0, Math.min(nv - 1, Math.floor(q * nv)));
            return (cells[j * nu + i] ||= smooth(mesh, wrap, ctx.state.displayScale || [1, 1, 1], i, j) ? 1 : 2) === 1;
        },
        known = () => even(a, b) && even(a + t * ka, b + t * kb);
    for (const r of roots(det, step, next.det, t, fold.det)) {
        if (!(r * kz < 0 && Math.abs(r) * short < 2 * NEAR)) continue;
        // The other sheet is nearer. Without a gap the point is on the outline itself.
        const q = meet(a + 2 * r * ka, b + 2 * r * kb, SAME);
        if (q?.nearer && q.det * det < 0) return !seen || (known() && even(q.c, q.d)) ? true : null;
    }
    if (seen) return false;
    if (!known()) return null;
    // The point is on the front sheet, so only something else can hide it: another surface, or
    // the sheet that the pixel shows if it passes in front of the point.
    const pixel = Math.floor(place[1]) * buf.width + Math.floor(place[0]);
    if (!buf.id[pixel] || !(place[2] + CLEAR / (2 * depthPx) > buf.depth[pixel] + bias)) return false;
    if (buf.id[pixel] !== id) return true;
    const there = at(buf.u[pixel], buf.v[pixel]);
    // The wall that is drawn at a jump is not a part of the smooth surface.
    if (!(Math.hypot(there.x - Math.floor(place[0]) - 0.5, there.y - Math.floor(place[1]) - 0.5) < LOOSE)) return null;
    return meet(buf.u[pixel], buf.v[pixel], SAME / 5)?.nearer ?? null;
}
