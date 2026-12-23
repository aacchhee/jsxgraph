// The grammar is intentionally small. Each node produces a numeric closure and a
// printable expression. No part of an expression is interpreted as source code.
import { contourLines as chainContours, contourLinesForLevels, toNaNSeparated } from './gl3d/contour.js';
import { fromGrid } from './gl3d/mesh.js';

const functions = { ln: Math.log };
for (const name of 'sin cos tan asin acos atan sinh cosh tanh exp log sqrt abs'.split(' ')) {
    functions[name] = Math[name];
}
// Resolve operators when parsing. A mesh can call the resulting closure
// hundreds of thousands of times, including all its edge midpoints.
const ops = {
    '+': (a, b) => (x, y, z) => a(x, y, z) + b(x, y, z),
    '-': (a, b) => (x, y, z) => a(x, y, z) - b(x, y, z),
    '*': (a, b) => (x, y, z) => a(x, y, z) * b(x, y, z),
    '/': (a, b) => (x, y, z) => a(x, y, z) / b(x, y, z),
    '^': (a, b) => (x, y, z) => a(x, y, z) ** b(x, y, z)
};
// Closures take up to three arguments in the order of `variables`.
const argument = [(a) => a, (a, b) => b, (a, b, c) => c];
const names = Object.keys(functions).sort((a, b) => b.length - a.length);
// Spelled-out Greek variables (FEATURES §3.1); θ, φ/ϕ and ρ in the source are aliases.
const GREEK = { theta: 'θ', phi: 'φ', rho: 'ρ' };
const ALIASES = { θ: 'theta', φ: 'phi', ϕ: 'phi', ρ: 'rho' };
const MAX_PARAMETERS = 6; // params.js MAX_PARAMS (kept here so math.js imports nothing from it)
function listed(variables) {
    return variables.length > 1
        ? variables.slice(0, -1).join(', ') + ' and ' + variables.at(-1)
        : variables[0];
}
const printed = (name) => GREEK[name] ?? name;

// The parser behind parse() and freeParameters(): `parameters` maps names to live getters.
function compile(source, variables, parameters, forDisplay = false) {
    if (
        !Array.isArray(variables) ||
        variables.length > 3 ||
        new Set(variables).size !== variables.length ||
        !variables.every((v) => /^[a-df-z]$/.test(v) || Object.hasOwn(GREEK, v))
    )
        throw Error('Use one to three different single-letter variables.');
    if (typeof source !== 'string' || source.length > 256) throw Error('Use up to 256 characters.');
    const params = parameters ? Object.keys(parameters) : [];
    const letters = [...variables, ...params].filter((v) => v.length === 1),
        greek = variables.filter((v) => v.length > 1);
    // Tokens, longest match first (FEATURES §3.1): numbers; function names and pi that start with
    // a declared letter (so tan wins over t, sqrt over s and pi over p); declared Greek names;
    // the declared letters; pi and exp; other words (unknown symbols); any other character. For
    // x and y alone this is the original rule.
    const prefixed = [...names, 'pi']
        .filter((name) => letters.includes(name[0]))
        .sort((a, b) => b.length - a.length);
    const token = new RegExp(
        String.raw`\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|` +
            (prefixed.length ? prefixed.join('|') + '|' : '') +
            (greek.length ? greek.map((g) => g + '|' + GREEK[g] + (g === 'phi' ? '|ϕ' : '')).join('|') + '|' : '') +
            (letters.length ? '[' + letters.join('') + ']|' : '') +
            'pi|exp|[a-z]+|.',
        'gyu'
    );
    const tokens = (source.toLowerCase().match(token) || [])
        .filter((t) => t.trim())
        .map((t) => (Object.hasOwn(ALIASES, t) && greek.includes(ALIASES[t]) ? ALIASES[t] : t));
    const uses = new Set();
    let i = 0;
    function close() {
        if (tokens[i++] !== ')') throw Error('Expected a closing parenthesis.');
    }
    function unknown(t) {
        const p = params.length
            ? (params.length > 1 ? 'the parameters ' : 'the parameter ') + listed(params.slice().sort())
            : '';
        if (!variables.length)
            return Error('Unknown symbol “' + t + '”. Use a number, pi' + (p ? ', e or ' + p : ' or e') + '.');
        return Error('Unknown symbol “' + t + '”. Use ' + listed(variables.map(printed)) + (p ? ' or ' + p : '') + '.');
    }
    function expression(min = 0) {
        const t = tokens[i++];
        let f,
            tree,
            text = t,
            strength = 5;
        const wrap = (a, level) => (a.strength < level ? '(' + a.text + ')' : a.text);
        if (!t || t === ')') throw Error('Expected a number, variable or function.');
        if (t === '(') {
            const a = expression();
            close();
            f = a.f;
            text = a.text;
            strength = a.strength;
            tree = a.tree;
        } else if (t === '-' || t === '+') {
            const a = expression(3);
            f = (x, y, z) => (t === '-' ? -a.f(x, y, z) : a.f(x, y, z));
            text = t + wrap(a, 3);
            strength = 3;
            if (forDisplay) tree = { token: t, strength, left: a.tree };
        } else if (variables.includes(t)) {
            f = argument[variables.indexOf(t)];
            text = printed(t);
        } else if (params.includes(t)) {
            // Live: the getter runs on every evaluation.
            const get = parameters[t];
            f = () => get();
            uses.add(t);
        } else if (t === 'e') f = () => Math.E;
        else if (t === 'pi') f = () => Math.PI;
        else if (Number.isFinite(+t)) {
            const value = +t;
            f = () => value;
        } else if (Object.hasOwn(functions, t)) {
            if (tokens[i++] !== '(') throw Error('Use ' + t + '(…).');
            const a = expression(),
                fn = functions[t];
            close();
            f = (x, y, z) => fn(a.f(x, y, z));
            text = t + '(' + a.text + ')';
            if (forDisplay) tree = { token: t, strength, left: a.tree };
        } else throw unknown(t);
        if (forDisplay && !tree) tree = { token: text, strength };
        while (i < tokens.length && tokens[i] !== ')') {
            const next = tokens[i],
                implicit = !Object.hasOwn(ops, next);
            if (implicit && /^[.\d]/.test(next)) throw Error('Insert an operator before ' + next + '.');
            const op = implicit ? '*' : next;
            const prec = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 }[op];
            if (prec < min) break;
            if (!implicit) i++;
            const b = expression(prec + (op === '^' ? 0 : 1));
            f = ops[op](f, b.f);
            text =
                wrap({ text, strength }, prec + (op === '^' ? 1 : 0)) +
                (op === '*' ? '·' : op) +
                wrap(b, prec + (op === '-' || op === '/' ? 1 : 0));
            strength = prec;
            if (forDisplay) tree = { token: op, strength, left: tree, right: b.tree };
        }
        return { f, text, strength, tree };
    }
    const result = expression();
    if (i !== tokens.length) throw Error('Unexpected closing parenthesis.');
    const parsed = { f: result.f, text: result.text, strength: result.strength, uses: [...uses].sort() };
    if (forDisplay) parsed.tree = result.tree;
    return parsed;
}

/**
 * Compiles `source` with the restricted grammar (FEATURES §3.1).
 * @param {string} source
 * @param {{variables?: string[], parameters?: Object<string, () => number>|null}} [options]
 *   variables: 0–3 names, single letters [a-df-z] or theta/phi/rho, in the closure's argument
 *   order. parameters: live getters named with PARAM_NAMES letters (at most 6, none a variable).
 * @returns {{f: Function, text: string, strength: number, uses: string[]}}
 */
function parse(source, options = {}) {
    return parseFormula(source, options, false);
}

// Only the explorer needs the expression tree. Keep it out of SurfaceMath.parse
// and build it alongside the numerical closure so the two interpretations agree.
export function parseFormula(source, { variables = ['x', 'y'], parameters = null } = {}, forDisplay = true) {
    if (parameters !== null && parameters !== undefined) {
        const keys = typeof parameters === 'object' && !Array.isArray(parameters) ? Object.keys(parameters) : null;
        if (
            !keys ||
            keys.length > MAX_PARAMETERS ||
            !keys.every((k) => PARAM_NAMES.includes(k) && typeof parameters[k] === 'function') ||
            (Array.isArray(variables) && keys.some((k) => variables.includes(k)))
        )
            throw Error('Use at most 6 parameters named with the letters a–d, f–q, s or w.');
        if (!keys.length) parameters = null;
    } else parameters = null;
    return compile(source, variables, parameters, forDisplay);
}

function unit(angle) {
    const radians = ((angle % 360) * Math.PI) / 180;
    return [Math.cos(radians), Math.sin(radians)];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
function at(f, [x, y], domain = null) {
    const z = f(x, y);
    const unavailable = { z, gradient: null, plane: null };
    if (!Number.isFinite(z)) return unavailable;
    // One length per axis: a quarter of the domain span, or the coordinate itself without a domain.
    const [sx, sy] = [x, y].map((v, i) => (domain ? Math.max((domain[i][1] - domain[i][0]) / 4, 1e-6 * Math.abs(v)) : Math.max(1, Math.abs(v))));
    // Test opposite one-sided differences and convergence to a linear model
    // along oblique rays too. This is a numerical check, not a proof.
    const h = 0.0001;
    const quotient = ([a, b], s) => (f(x + s * a * sx, y + s * b * sy) - z) / s;
    const central = (u, s) => (quotient(u, s) + quotient(u, -s)) / 2;
    const scaled = [
        [1, 0],
        [0, 1]
    ].map((u, i) => {
        const d = central(u, h / 8);
        // Truncation from a second step, rounding from the heights and from the argument.
        const error = Math.abs(central(u, h / 4) - d) / 2 +
            (4 * Number.EPSILON * (Math.abs(z) + Math.abs(d) * Math.abs([x / sx, y / sy][i]))) / (h / 8);
        return Math.abs(d) <= error ? 0 : d;
    });
    for (const u of [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1],
        [1, 2]
    ]) {
        const expected = dot(scaled, u);
        for (const s of [h, -h]) {
            const d = quotient(u, s),
                near = quotient(u, s / 8);
            if (
                !Number.isFinite(d + near + expected) ||
                Math.abs(near - expected) >
                    1e-5 * (1 + Math.abs(expected)) + 0.22 * Math.abs(d - expected)
            )
                return unavailable;
        }
    }
    const gradient = [scaled[0] / sx, scaled[1] / sy];
    return { z, gradient, plane: [...gradient, z - dot(gradient, [x, y])] };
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

// Parameter names (U1, FEATURES §3.1): single letters that are never a variable of any object
// type (x y z u v t r) and not the constant e.
const PARAM_NAMES = Object.freeze('abcdfghijklmnopqsw'.split(''));
/**
 * The parameter letters `source` uses when every PARAM_NAMES letter that is not a variable is a
 * parameter, sorted. Never throws: [] on any parse error.
 */
function freeParameters(source, { variables = ['x', 'y'] } = {}) {
    try {
        const free = PARAM_NAMES.filter((n) => !variables.includes(n)),
            getters = Object.fromEntries(free.map((n) => [n, () => NaN]));
        return compile(source, variables, getters).uses;
    } catch {
        return [];
    }
}

export { parse, unit, dot, at, sample, section, PARAM_NAMES, freeParameters };
