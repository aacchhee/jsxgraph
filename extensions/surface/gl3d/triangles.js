// Convert numeric polyhedron data once, independently of the camera.
import { meshOrigin } from './projection.js';

const list = (x) => Array.isArray(x) || (ArrayBuffer.isView(x) && typeof x.length === 'number');
const bounds = () => [
    [Infinity, -Infinity],
    [Infinity, -Infinity],
    [Infinity, -Infinity]
];
function include(box, k, x) {
    box[k][0] = Math.min(box[k][0], x);
    box[k][1] = Math.max(box[k][1], x);
}

function place(vertices, box, { fit, up, scale, shift }) {
    if (!list(vertices) || !vertices.length) throw Error('glmesh3d: expected vertices');
    const flat = typeof vertices[0] === 'number',
        n = flat ? vertices.length / 3 : vertices.length;
    if (!Number.isInteger(n)) throw Error('glmesh3d: incomplete xyz triple');
    if (!Number.isFinite(scale) || !scale || !list(shift) || shift.length !== 3 || !shift.every(Number.isFinite))
        throw Error('glmesh3d: expected nonzero scale and finite shift triple');
    const order = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] }[up];
    if (!Array.isArray(order)) throw Error('glmesh3d: up must be x, y or z');
    const p = new Float64Array(3 * n),
        range = bounds();
    for (let i = 0; i < n; i++) {
        const row = vertices[i];
        if (!flat && (!list(row) || row.length !== 3)) throw Error('glmesh3d: expected xyz at vertex ' + i);
        for (let k = 0; k < 3; k++) {
            const x = flat ? vertices[3 * i + order[k]] : row[order[k]];
            if (!Number.isFinite(x)) throw Error('glmesh3d: non-finite vertex ' + i);
            p[3 * i + k] = up === 'y' && k === 1 ? -x : x;
            include(range, k, p[3 * i + k]);
        }
    }
    const span = ([a, b]) => b - a,
        mid = ([a, b]) => a + (b - a) / 2;
    const factor = fit && range.some((r) => span(r)) ? Math.min(...range.map((r, k) => span(box[k]) / span(r))) : 1;
    if (!Number.isFinite(factor) || factor <= 0) throw Error('glmesh3d: cannot fit vertex range');
    const after = box.map((r) => (fit ? mid(r) : 0)),
        tolerance = box.map((r) => r.map((wall) => 1e-12 * Math.max(span(r), Math.abs(wall))));
    for (let i = 0; i < p.length; i++) {
        const k = i % 3;
        // Subtract the lower bound first to centre a small, distant model accurately.
        const x = fit ? p[i] - range[k][0] - span(range[k]) / 2 : p[i];
        p[i] = x * factor * scale + after[k] + shift[k];
        // A rounding error at a wall would clip away a whole coplanar face.
        const side = Math.abs(p[i] - box[k][0]) < Math.abs(p[i] - box[k][1]) ? 0 : 1;
        if (Math.abs(p[i] - box[k][side]) <= tolerance[k][side]) p[i] = box[k][side];
        // Beyond this range a cut can lose even the location of the
        // opposite box wall to cancellation. Fail before writing depth.
        if (!Number.isFinite(Math.fround(p[i])) || Math.abs(p[i] - box[k][0]) > 1e12 * span(box[k]))
            throw Error('glmesh3d: vertex ' + Math.floor(i / 3) + ' out of range. Try fit: true.');
    }
    return p;
}

// Ear clipping in the dominant projection of a simple planar polygon.
function polygon(p, row, emit, face) {
    const ring = [],
        normal = [0, 0, 0];
    function same(a, b) {
        return p[3 * a] === p[3 * b] && p[3 * a + 1] === p[3 * b + 1] && p[3 * a + 2] === p[3 * b + 2];
    }
    for (const id of row) {
        if (!ring.length || !same(id, ring[ring.length - 1])) ring.push(id);
    }
    if (same(ring[0], ring[ring.length - 1])) ring.pop();
    if (ring.length < 3) return;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i] * 3,
            b = ring[(i + 1) % ring.length] * 3;
        for (let k = 0; k < 3; k++) {
            const j = (k + 1) % 3,
                l = (k + 2) % 3;
            normal[k] += (p[a + j] - p[b + j]) * (p[a + l] + p[b + l]);
        }
    }
    const axis = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))),
        x = (axis + 1) % 3,
        y = (axis + 2) % 3,
        sign = Math.sign(normal[axis]);
    if (!sign) return;
    function turn(a, b, c) {
        return (
            sign *
            ((p[3 * b + x] - p[3 * a + x]) * (p[3 * c + y] - p[3 * a + y]) -
                (p[3 * b + y] - p[3 * a + y]) * (p[3 * c + x] - p[3 * a + x]))
        );
    }
    while (ring.length > 3) {
        const i = ring.findIndex((b, j) => {
            const a = ring[(j + ring.length - 1) % ring.length],
                c = ring[(j + 1) % ring.length];
            return (
                turn(a, b, c) > 0 &&
                !ring.some(
                    (q) =>
                        q !== a && q !== b && q !== c && turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0
                )
            );
        });
        if (i < 0) throw Error('glmesh3d: cannot split face ' + face);
        emit(ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]);
        ring.splice(i, 1);
    }
    emit(ring[0], ring[1], ring[2]);
}

function triangulate(p, faces, links) {
    if (!list(faces) || !faces.length) throw Error('glmesh3d: expected faces');
    const flat = typeof faces[0] === 'number',
        count = flat ? faces.length / 3 : faces.length;
    if (!Number.isInteger(count)) throw Error('glmesh3d: incomplete index triple');
    let capacity = flat ? count : 0;
    if (!flat)
        for (const row of faces) {
            if (!list(row)) throw Error('glmesh3d: expected a row of indices per face');
            capacity += Math.max(0, row.length - 2);
        }
    const index = new Uint32Array(3 * capacity),
        source = new Uint32Array(capacity),
        normals = new Float32Array(3 * capacity);
    const thin = new Map();
    let n = 0,
        face = 0;
    function emit(a, b, c, attempt = 0) {
        const i = 3 * a,
            j = 3 * b,
            k = 3 * c;
        const u = p[j] - p[i],
            v = p[j + 1] - p[i + 1],
            w = p[j + 2] - p[i + 2],
            r = p[k] - p[i],
            s = p[k + 1] - p[i + 1],
            t = p[k + 2] - p[i + 2];
        const x = v * t - w * s,
            y = w * r - u * t,
            z = u * s - v * r,
            len = Math.hypot(x, y, z);
        // Subtracting two nearly equal long vectors can lose a short
        // edge entirely. Try a different anchor before dropping the face.
        if (!len && attempt < 2) return emit(b, c, a, attempt + 1);
        source[n] = face;
        index[3 * n] = a;
        index[3 * n + 1] = b;
        index[3 * n + 2] = c;
        if (links) {
            const ab = u * u + v * v + w * w,
                bc = (p[k] - p[j]) ** 2 + (p[k + 1] - p[j + 1]) ** 2 + (p[k + 2] - p[j + 2]) ** 2,
                ca = r * r + s * s + t * t,
                longest = Math.max(ab, bc, ca);
            // Height relative to the longest edge. Repeated corners cannot bridge two edges.
            if (ab && bc && ca && len <= 1e-5 * longest)
                thin.set(3 * n, 3 * n + (ab === longest ? 0 : bc === longest ? 1 : 2));
        }
        if (len) {
            normals[3 * n] = x / len;
            normals[3 * n + 1] = y / len;
            normals[3 * n + 2] = z / len;
        }
        n++;
    }
    for (; face < count; face++) {
        const row = flat ? faces : faces[face],
            start = flat ? 3 * face : 0,
            len = flat ? 3 : row.length;
        for (let j = start; j < start + len; j++) {
            const id = row[j];
            if (!Number.isInteger(id) || id < 0 || id >= p.length / 3)
                throw Error('glmesh3d: bad index in face ' + face);
        }
        if (len < 3) continue;
        if (len === 3) emit(row[start], row[start + 1], row[start + 2]);
        else polygon(p, row, emit, face);
    }
    return { index, source, normals, n, count, thin };
}

function clip(points, box, closed = true) {
    for (let k = 0; k < 3; k++)
        for (const side of [0, 1]) {
            if (!points.length) break;
            const limit = box[k][side],
                inside = (a) => (side ? a[k] <= limit : a[k] >= limit);
            let a = closed ? points[points.length - 1] : points[0];
            const out = [];
            for (const b of points) {
                // A vertex exactly on the plane already belongs to the output.
                if (a[k] !== limit && b[k] !== limit && inside(a) !== inside(b)) {
                    const [near, far] = Math.abs(limit - a[k]) < Math.abs(limit - b[k]) ? [a, b] : [b, a];
                    const t = (limit - near[k]) / (far[k] - near[k]);
                    const v = near.map((x, i) => x + t * (far[i] - x));
                    v[k] = limit;
                    out.push(v);
                }
                if (inside(b)) out.push(b);
                a = b;
            }
            points = out;
        }
    return points;
}

const next = (i) => (i % 3 === 2 ? i - 2 : i + 1);
const base = (i) => i - (i % 3);
const empty = (a, i) => !a[i] && !a[i + 1] && !a[i + 2];

// Join corners across smooth edges, never across a point contact. The sign
// records the change of winding along each link in a smoothing group.
function adjacency(p, { index, n, normals, thin }, box, origin, { angle, edges, shading }) {
    const smooth = shading === 'smooth',
        threshold = Math.cos((angle * Math.PI) / 180);
    const groups = smooth ? new Int32Array(n * 3).fill(-1) : null,
        sign = smooth ? new Int8Array(n * 3).fill(1) : null;
    function root(i) {
        if (groups[i] < 0) return i;
        const j = groups[i];
        groups[i] = root(j);
        sign[i] *= sign[j];
        return groups[i];
    }
    function join(i, j, s) {
        let a = root(i),
            b = root(j);
        if (a === b) return;
        if (groups[a] > groups[b]) [a, b] = [b, a];
        groups[a] += groups[b];
        groups[b] = a;
        sign[b] = s * sign[i] * sign[j];
    }
    const pending = new Map(),
        lines = [],
        stride = p.length / 3;
    const edgeKey = (a, b) => (a < b ? a * stride + b : b * stride + a);
    // A nearly collinear triangle can have an arbitrary normal after rounding.
    // Borrow the normal across its longest side before comparing any edges.
    // Keep the original zero normal for deciding which triangles to draw.
    const directions = thin.size ? normals.slice() : normals;
    if (thin.size) {
        for (const i of thin.values()) pending.set(edgeKey(index[i], index[next(i)]), i);
        for (let j = 0; j < n * 3 && pending.size; j++) {
            if (thin.has(base(j)) || empty(normals, base(j))) continue;
            const key = edgeKey(index[j], index[next(j)]),
                i = pending.get(key);
            if (i === undefined) continue;
            const s = index[i] === index[j] ? -1 : 1;
            for (let k = 0; k < 3; k++) directions[base(i) + k] = s * normals[base(j) + k];
            pending.delete(key);
        }
        pending.clear();
    }
    function line(i) {
        const pair = [i, next(i)].map((j) => Array.from(p.subarray(3 * index[j], 3 * index[j] + 3)));
        const segment = clip(pair, box, false);
        if (segment.length === 2) for (const v of segment) for (let k = 0; k < 3; k++) lines.push(v[k] - origin[k]);
    }
    for (let i = 0; i < n * 3; i++) {
        const a = index[i],
            b = index[next(i)];
        if (a === b || empty(directions, base(i))) continue;
        const key = edgeKey(a, b),
            j = pending.get(key);
        if (j === undefined) {
            pending.set(key, i);
            continue;
        }
        pending.delete(key);
        const s = index[j] === a ? -1 : 1,
            u = base(i),
            v = base(j);
        const cosine =
            s * (directions[u] * directions[v] + directions[u + 1] * directions[v + 1] +
                directions[u + 2] * directions[v + 2]);
        if (cosine + 1e-7 < threshold) {
            if (edges) line(i);
        } else if (smooth) {
            join(i, s === 1 ? next(j) : j, s);
            join(next(i), s === 1 ? j : next(j), s);
        }
    }
    if (edges) for (const i of pending.values()) line(i);
    if (!smooth) return { lines, directions };
    const sums = new Float32Array(9 * n);
    for (let i = 0; i < 3 * n; i++) {
        const j = 3 * root(i);
        for (let k = 0; k < 3; k++) sums[j + k] += sign[i] * directions[base(i) + k];
    }
    for (let j = 0; j < sums.length; j += 3) {
        const len = Math.hypot(sums[j], sums[j + 1], sums[j + 2]) || 1;
        for (let k = 0; k < 3; k++) sums[j + k] /= len;
    }
    return { lines, sums, sign, root, directions };
}

export function buildTriangles(vertices, faces, bbox, options) {
    const box = bbox.map(([a, b]) => (a < b ? [a, b] : [b, a])),
        origin = meshOrigin(box) || [0, 0, 0];
    const links = options.edges || options.shading === 'smooth',
        p = place(vertices, box, options),
        data = triangulate(p, faces, links);
    const { n, count, source, index, normals } = data;
    if (!['flat', 'smooth'].includes(options.shading) || !(options.angle >= 0 && options.angle <= 180))
        throw Error('glmesh3d: expected flat or smooth shading and an angle in [0,180]');
    const adj = links ? adjacency(p, data, box, origin, options) : { lines: [], directions: normals };
    const range = bounds(),
        outside = new Uint8Array(p.length / 3);
    for (let i = 0; i < p.length; i++) {
        const [a, b] = box[i % 3];
        if (p[i] < a || p[i] > b) outside[Math.floor(i / 3)] = 1;
    }
    let size = n,
        used = 0,
        valid = false;
    let positions = new Float32Array(9 * n),
        lighting = new Float32Array(9 * n),
        triangle = new Uint32Array(n),
        face = new Uint32Array(n);
    function reserve(t) {
        if (used === size) {
            size = Math.ceil(size * 1.5);
            const grow = (a, k) => {
                const b = new a.constructor(size * k);
                b.set(a);
                return b;
            };
            positions = grow(positions, 9);
            lighting = grow(lighting, 9);
            triangle = grow(triangle, 1);
            face = grow(face, 1);
        }
        triangle[used] = t;
        face[used++] = source[t];
    }
    function put(i, k, x, normal) {
        include(range, k, x);
        positions[3 * i + k] = x - origin[k];
        lighting[3 * i + k] = normal;
    }
    for (let t = 0; t < n; t++) {
        const a = 3 * t;
        if (empty(normals, a)) continue;
        valid = true;
        const cut = outside[index[a]] || outside[index[a + 1]] || outside[index[a + 2]];
        const points = cut ? [] : null;
        if (!cut) reserve(t);
        for (let i = a; i < a + 3; i++) {
            const q = cut ? [] : null,
                j = adj.sums ? 3 * adj.root(i) : -1;
            for (let k = 0; k < 3; k++) {
                const x = p[3 * index[i] + k];
                const normal = j < 0 || empty(adj.sums, j) ? adj.directions[a + k] : adj.sign[i] * adj.sums[j + k];
                if (cut) {
                    q[k] = x;
                    q[k + 3] = normal;
                } else put(3 * (used - 1) + i - a, k, x, normal);
            }
            if (cut) points.push(q);
        }
        if (cut) {
            const poly = clip(points, box);
            for (let j = 2; j < poly.length; j++) {
                const u = poly[0],
                    v = poly[j - 1],
                    w = poly[j];
                const x = v[0] - u[0],
                    y = v[1] - u[1],
                    z = v[2] - u[2],
                    r = w[0] - u[0],
                    s = w[1] - u[1],
                    h = w[2] - u[2];
                if (x * s === y * r && x * h === z * r && y * h === z * s) continue;
                reserve(t);
                let i = 3 * (used - 1);
                for (const q of [poly[0], poly[j - 1], poly[j]]) {
                    for (let k = 0; k < 3; k++) put(i, k, q[k], q[k + 3]);
                    i++;
                }
            }
        }
    }
    if (!valid && index.length) throw Error('glmesh3d: no triangle has area');
    const params = new Float32Array(used * 6),
        indices = new Uint32Array(used * 3);
    for (let i = 0; i < used * 3; i++) {
        const id = Math.floor(i / 3);
        indices[i] = i;
        params[i * 2] = (id % 65536) / 65535;
        params[i * 2 + 1] = Math.floor(id / 65536) / 65535;
    }
    return {
        corners: true,
        origin,
        bounds: used ? range : null,
        count,
        params,
        indices,
        positions: used === size ? positions : positions.slice(0, 9 * used),
        normals: used === size ? lighting : lighting.slice(0, 9 * used),
        face: used === size ? face : face.slice(0, used),
        triangle: used === size ? triangle : triangle.slice(0, used),
        edges: Float32Array.from(adj.lines)
    };
}
