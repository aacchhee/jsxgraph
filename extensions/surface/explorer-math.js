import { contourLines as chainContours, contourLinesForLevels, toNaNSeparated } from './gl3d/contour.js';
import { fromGrid } from './gl3d/mesh.js';
import { parse as compile } from './math.js';
export { at, PARAM_NAMES } from './math.js';

export function parse(source, options) {
    return compile(source, options);
}

export function parseFormula(source, options, forDisplay = true) {
    return compile(source, options, forDisplay ? 'display' : undefined);
}

export function freeParameters(source, { variables } = {}) {
    try {
        return compile(source, { variables }, 'discover').uses;
    } catch {
        return [];
    }
}

// Only the formula field accepts decimal commas. Leave the expression grammar
// and linked formulas independent of locale. In particular log(8,2) could
// mean a logarithm to base 2, even though our parser only knows unary log.
const unary = new Set('sin cos tan asin acos atan sinh cosh tanh exp sqrt abs ln'.split(' '));
export function hasOnlyDecimalCommas(source) {
    const allowed = [];
    for (const match of source.matchAll(/([a-z][a-z\d]*)?\s*\(|\)|[\d.,]+(?:e[+-]?\d+)?/gi)) {
        const [token, name] = match;
        if (token.endsWith('(')) {
            // A bare pair such as (1,2) could be a point. In sin(1,2) the
            // argument is a scalar, and (x-0,5) is an ordinary expression.
            const rest = source.slice(match.index + token.length);
            allowed.push(name ? unary.has(name.toLowerCase()) : !/^\s*[+-]?\s*\d+,\d+(e[+-]?\d+)?\s*\)/i.test(rest));
        } else if (token === ')') allowed.pop();
        else if (token.includes(',') && (allowed.at(-1) === false || !/^\d+,\d+(e[+-]?\d+)?$/i.test(token))) return false;
    }
    return true;
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function unit(angle) {
    const radians = ((angle % 360) * Math.PI) / 180;
    return [Math.cos(radians), Math.sin(radians)];
}
// Grid steps per axis: a number or {n}. At most MAX_STEPS, so the shared mesh
// always fits 16-bit indices.
const MAX_STEPS = 250;
function steps(n) {
    const value = typeof n === 'object' && n !== null ? n.n : n;
    if (value === undefined) return 96;
    if (!Number.isFinite(value) || value < 1) throw Error('Use a resolution of at least 1.');
    return Math.min(MAX_STEPS, Math.round(value));
}

function sample(f, domain, resolution) {
    const n = steps(resolution);
    const [[a, b], [c, d]] = domain;
    const width = n + 1,
        vertices = new Array(width * width),
        heights = new Float64Array(vertices.length);
    let finite = 0;
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const x = a + ((b - a) * i) / n,
                y = c + ((d - c) * j) / n,
                z = f(x, y);
            vertices[j * width + i] = [x, y, z];
            if (Number.isFinite(z)) heights[finite++] = z;
        }
    if (!finite) throw Error('No finite heights in this domain.');
    const values = heights.subarray(0, finite).sort();
    // Numeric typed-array sort puts -0 before +0. Preserve the original stable
    // order of those ties, including the signs of the extrema.
    let zero = values.indexOf(0);
    if (zero >= 0) {
        for (const p of vertices) if (p[2] === 0) values[zero++] = p[2];
    }
    const q = (t) => values[Math.floor((values.length - 1) * t)];
    const span = q(0.95) - q(0.05) || q(1) - q(0) || 1;
    let lo = Math.max(q(0), q(0.05) - span),
        hi = Math.min(q(1), q(0.95) + span);
    if (lo === hi) {
        lo--;
        hi++;
    }
    // A section can reach a smooth extremum between mesh vertices. Allow
    // a second-order sampling error only on sides that were not clipped.
    const margin = (hi - lo) / (n * n);
    const lower = lo === q(0) ? lo - margin : lo,
        upper = hi === q(1) ? hi + margin : hi;
    const valid = (z) => Number.isFinite(z) && z >= lower && z <= upper;
    function connected(p, q) {
        if (!valid(p[2]) || !valid(q[2])) return false;
        const mid = f((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
        return Number.isFinite(mid) && Math.abs(mid - (p[2] + q[2]) / 2) < (hi - lo) * 0.1;
    }
    // Adjacent triangles share a midpoint test. Compute each edge on demand so
    // rejecting a triangle still short-circuits its remaining tests.
    const horizontal = new Int8Array(vertices.length),
        vertical = new Int8Array(vertices.length),
        diagonal = new Int8Array(vertices.length),
        triangles = new Array(2 * n * n);
    let triangleCount = 0;
    function edge(cache, key, from, to) {
        if (!cache[key]) cache[key] = connected(vertices[from], vertices[to]) ? 1 : -1;
        return cache[key] > 0;
    }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * width + i,
                q = p + width;
            if (edge(horizontal, p, p, p + 1) && edge(diagonal, p, p + 1, q) && edge(vertical, p, q, p))
                triangles[triangleCount++] = [p, p + 1, q];
            if (edge(vertical, p + 1, p + 1, q + 1) && edge(horizontal, q, q + 1, q) && edge(diagonal, p, q, p + 1))
                triangles[triangleCount++] = [p + 1, q + 1, q];
        }
    triangles.length = triangleCount;
    // Float64 twin of the mesh for contouring: the same vertices and the same
    // triangles in the same order (A5.1), so a level curve is the exact
    // intersection with the drawn and picked surface.
    let source;
    function contourSource() {
        if (source) return source;
        const count = vertices.length;
        const positions = new Float64Array(3 * count),
            params = new Float64Array(2 * count),
            indices = new Uint32Array(3 * triangles.length);
        vertices.forEach(([x, y, z], i) => {
            positions.set([x, y, z], 3 * i);
            params[2 * i] = (x - a) / (b - a);
            params[2 * i + 1] = (y - c) / (d - c);
        });
        triangles.forEach((tri, i) => indices.set(tri, 3 * i));
        return (source = {
            kind: 'graph',
            nu: n,
            nv: n,
            positions,
            params,
            indices,
            uRange: [a, b],
            vRange: [c, d],
            zRange: [lo, hi]
        });
    }
    // Chained polylines {points:[[x,y,z,u,v]…], closed}; every z is the level.
    function contourLines(level) {
        const mesh = contourSource();
        const lines = chainContours(mesh, level, { z: level });
        if (lines.length || level !== lo || lo === hi) return lines;
        // The contour algorithm takes the high side of equal edges. At a
        // sampled minimum, trace the corresponding ridge on the same mesh.
        const positions = mesh.positions.slice();
        for (let i = 2; i < positions.length; i += 3) positions[i] = -positions[i];
        return chainContours({ ...mesh, positions, zRange: [-hi, -lo] }, -level, { z: level });
    }
    // Legacy format: points with one null after each polyline; closed loops
    // repeat their first point.
    function contour(level) {
        return toNaNSeparated(contourLines(level), { dims: 3 });
    }
    // The map needs every level. Traverse the Float64 triangles only once,
    // preserving the ordering and null separators of the individual cuts.
    function contours(levels) {
        return contourLinesForLevels(contourSource(), levels).map((lines) => toNaNSeparated(lines));
    }
    let cached;
    const grid = {
        domain,
        vertices,
        triangles,
        lo,
        hi,
        n,
        valid,
        connected,
        contour,
        contours,
        contourLines,
        // Typed-array mesh (C2) for the GL layer and picking, built once.
        mesh: () => (cached ??= fromGrid(grid)),
        clipped: lo > q(0) || hi < q(1)
    };
    return grid;
}

function section(f, grid, p, u, range) {
    let [min, max] = range || [-Infinity, Infinity];
    for (let i = 0; i < 2; i++) {
        if (Math.abs(u[i]) < 1e-12) continue;
        const ends = grid.domain[i].map((v) => (v - p[i]) / u[i]);
        min = Math.max(min, Math.min(...ends));
        max = Math.min(max, Math.max(...ends));
    }
    const path = [];
    let last;
    for (let i = 0; i <= 200; i++) {
        const t = min + ((max - min) * i) / 200;
        const x = p[0] + u[0] * t,
            y = p[1] + u[1] * t,
            z = f(x, y);
        const next = [x, y, z, t];
        if (!grid.valid(z)) {
            path.push(null);
            last = null;
            continue;
        }
        if (last && !grid.connected(last, next)) path.push(null);
        path.push(next);
        last = next;
    }
    return path;
}

export { unit, sample, section };
