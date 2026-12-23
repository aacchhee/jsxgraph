// Triangle grids for flat-coloured fills. Padding is unreferenced and only
// satisfies the square storage convention of glsurface3d.
const SEGMENTS = 96;
const sub = (a, b) => a.map((x, i) => x - b[i]);
const add = (a, s, b) => a.map((x, i) => x + s * b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function unit(v) {
    const len = Math.hypot(...v);
    if (!len) throw RangeError('A nonzero normal or direction is required');
    return v.map((x) => x / len);
}

function grid(box, vertices, triangles) {
    const n = Math.max(1, Math.ceil(Math.sqrt(vertices.length)) - 1);
    while (vertices.length < (n + 1) ** 2) vertices.push([0, 0, 0]);
    return { n, vertices, triangles, domain: box.slice(0, 2), lo: box[2][0], hi: box[2][1] };
}

/** Disc in the plane perpendicular to the supplied normal. */
export function discGrid(box, centre, normal, radius) {
    const n = unit(normal),
        u = unit(cross(n, Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])),
        v = cross(n, u),
        vertices = [centre], triangles = [];
    for (let i = 0; i < SEGMENTS; i++) {
        const t = (2 * Math.PI * i) / SEGMENTS;
        vertices.push(add(add(centre, radius * Math.cos(t), u), radius * Math.sin(t), v));
        triangles.push([0, 1 + i, 1 + ((i + 1) % SEGMENTS)]);
    }
    return grid(box, vertices, triangles);
}

/** A closed sphere, sharing vertices across the seam and at both poles. */
export function sphereGrid(box, centre, radius) {
    const vertices = [add(centre, -radius, [0, 0, 1])], triangles = [];
    for (let j = 1; j < SEGMENTS / 2; j++) {
        const b = vertices.length, a = (2 * Math.PI * j) / SEGMENTS - Math.PI / 2, r = Math.cos(a);
        for (let i = 0; i < SEGMENTS; i++) {
            const t = (2 * Math.PI * i) / SEGMENTS, k = b + i, q = b + ((i + 1) % SEGMENTS);
            vertices.push(add(centre, radius, [r * Math.cos(t), r * Math.sin(t), Math.sin(a)]));
            if (j === 1) triangles.push([0, q, k]);
            else triangles.push([k - SEGMENTS, q - SEGMENTS, k], [q - SEGMENTS, q, k]);
        }
    }
    const top = vertices.length;
    vertices.push(add(centre, radius, [0, 0, 1]));
    for (let i = 0; i < SEGMENTS; i++)
        triangles.push([top, top - SEGMENTS + i, top - SEGMENTS + ((i + 1) % SEGMENTS)]);
    return grid(box, vertices, triangles);
}

// Intersect a convex polygon with a half-space in world or parameter coordinates.
function cut(poly, distance) {
    const result = [];
    let a = poly[poly.length - 1];
    for (const b of poly) {
        const s = distance(a), t = distance(b);
        if ((s < 0 && t > 0) || (s > 0 && t < 0)) result.push(add(a, s / (s - t), sub(b, a)));
        if (t >= 0) result.push(b);
        a = b;
    }
    return result;
}

/** Intersect the plane with the twelve edges of the view box, then apply optional bounds. */
export function planeGrid(box, origin, dir1, dir2, ranges = []) {
    const u = unit(dir1), v = unit(dir2), normal = cross(u, v), n = unit(normal),
        length = Math.hypot(...normal), corners = [];
    for (let i = 0; i < 8; i++) corners.push(box.map((r, j) => r[(i >> j) & 1]));
    const distances = corners.map((q) => dot(n, sub(q, origin)));
    let vertices = [];
    for (let i = 0; i < 8; i++) {
        if (distances[i] === 0) vertices.push(corners[i]);
        for (const bit of [1, 2, 4]) {
            const j = i | bit;
            if (distances[i] * distances[j] < 0) {
                const t = distances[i] / (distances[i] - distances[j]);
                vertices.push(add(corners[i], t, sub(corners[j], corners[i])));
            }
        }
    }
    const c = vertices.reduce((a, p) => add(a, 1 / vertices.length, p), [0, 0, 0]),
        axis = cross(n, u),
        angle = (p) => Math.atan2(dot(axis, sub(p, c)), dot(u, sub(p, c)));
    vertices.sort((a, b) => angle(a) - angle(b));
    const dual = [cross(v, n), cross(n, u)];
    ranges.forEach((range, i) => {
        if (!range) return;
        const param = (p) => dot(sub(p, origin), dual[i]) / length;
        vertices = cut(vertices, (p) => param(p) - Math.min(...range));
        vertices = cut(vertices, (p) => Math.max(...range) - param(p));
    });
    const triangles = [];
    for (let i = 2; i < vertices.length; i++) triangles.push([0, i - 1, i]);
    return grid(box, vertices, triangles);
}

function turn(a, b, c) {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function intersects(a, b, c, d) {
    for (const i of [0, 1]) {
        if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i]))
            return false;
    }
    return turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0;
}

/** Ear clipping on the dominant projection of a simple planar polygon. */
export function polygonGrid(box, points) {
    const vertices = points.slice();
    if (vertices.length && vertices[0].every((v, j) => v === vertices[vertices.length - 1][j])) vertices.pop();
    const n = vertices.length;
    if (n < 3) throw RangeError('glpolygon3d needs three vertices');
    // Do not use signed area to select the projection. A bow tie can have area zero.
    let normal = [0, 0, 0];
    for (let i = 2; i < n; i++) {
        const a = cross(sub(vertices[i - 1], vertices[0]), sub(vertices[i], vertices[0]));
        if (dot(a, a) > dot(normal, normal)) normal = a;
    }
    const magnitudes = normal.map(Math.abs), drop = magnitudes.indexOf(Math.max(...magnitudes)),
        xy = vertices.map((v) => v.filter((_, j) => j !== drop)),
        indices = xy.map((_, j) => j), triangles = [];
    let area = 0;
    for (let i = 0; i < n; i++) {
        const a = xy[i], b = xy[(i + 1) % n];
        area += turn(xy[0], a, b);
        for (let j = i + 2; j < n; j++) {
            const k = (j + 1) % n;
            if (k !== i && intersects(a, b, xy[j], xy[k]))
                throw RangeError('glpolygon3d: self-intersecting polygon');
        }
    }
    if (!area) throw RangeError('glpolygon3d: degenerate polygon');
    if (area < 0) indices.reverse();
    while (indices.length >= 3) {
        const m = indices.length;
        const ear = indices.findIndex((b, i) => {
            const a = indices[(i + m - 1) % m], c = indices[(i + 1) % m];
            if (turn(xy[a], xy[b], xy[c]) <= 0) return false;
            const inside = (p) => turn(xy[a], xy[b], p) >= 0 && turn(xy[b], xy[c], p) >= 0 &&
                turn(xy[c], xy[a], p) >= 0;
            return !indices.some((j) => j !== a && j !== b && j !== c && inside(xy[j]));
        });
        if (ear < 0) throw RangeError('glpolygon3d: no valid triangulation');
        triangles.push([indices[(ear + m - 1) % m], indices[ear], indices[(ear + 1) % m]]);
        indices.splice(ear, 1);
    }
    return grid(box, vertices, triangles);
}
