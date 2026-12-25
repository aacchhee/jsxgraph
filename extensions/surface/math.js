// The grammar is intentionally small. Each node produces a numeric closure and a
// printable expression. No part of an expression is interpreted as source code.
const functions = {
    ln: Math.log,
    lg: Math.log10,
    root: Math.sqrt,
    sec: (x) => 1 / Math.cos(x),
    csc: (x) => 1 / Math.sin(x),
    cosec: (x) => 1 / Math.sin(x),
    cot: (x) => 1 / Math.tan(x)
};
for (const name of 'sin cos tan asin acos atan sinh cosh tanh exp log sqrt abs'.split(' ')) {
    functions[name] = Math[name];
}
// The forms with two arguments, as in STACK: root(x, n) is x^(1/n), and lg(x, a) has base a.
const logarithm = (x, a) => Math.log(x) / Math.log(a);
const paired = { root: (x, n) => x ** (1 / n), lg: logarithm, log: logarithm };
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
        String.raw`\s+|\*\*|%(?:pi|e)(?![a-z])|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|` +
            (prefixed.length ? prefixed.join('|') + '|' : '') +
            (greek.length ? greek.map((g) => g + '|' + GREEK[g] + (g === 'phi' ? '|ϕ' : '')).join('|') + '|' : '') +
            (letters.length ? '[' + letters.join('') + ']|' : '') +
            'pi|exp|[a-z]+|.',
        'gyu'
    );
    const tokens = (source.toLowerCase().match(token) || [])
        .filter((t) => t.trim())
        .map((t) => (t === '**' ? '^' : /^%./.test(t) ? t.slice(1) : t))
        .map((t) => (Object.hasOwn(ALIASES, t) && greek.includes(ALIASES[t]) ? ALIASES[t] : t));
    const uses = new Set();
    let i = 0;
    function close() {
        if (tokens[i] === ',') throw unknown(',');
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
            const a = expression();
            let b = null;
            if (tokens[i] === ',' && Object.hasOwn(paired, t)) {
                i++;
                b = expression();
            }
            const fn = (b ? paired : functions)[t];
            close();
            f = b ? (x, y, z) => fn(a.f(x, y, z), b.f(x, y, z)) : (x, y, z) => fn(a.f(x, y, z));
            text = t + '(' + a.text + (b ? ', ' + b.text : '') + ')';
            if (forDisplay) tree = { token: t, strength, left: a.tree, right: b?.tree };
        } else throw unknown(t);
        if (forDisplay && !tree) tree = { token: text, strength };
        while (i < tokens.length && tokens[i] !== ')' && tokens[i] !== ',') {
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
    if (tokens[i] === ',') throw unknown(',');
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
function parse(source, { variables = ['x', 'y'], parameters = null } = {}, purpose) {
    // Discover names before the Explorer has created the parameter sliders.
    // Only declared values are accepted when evaluating a formula.
    if (purpose === 'discover') {
        const free = PARAM_NAMES.filter((n) => !variables.includes(n)),
            getters = Object.fromEntries(free.map((n) => [n, () => NaN]));
        return compile(source, variables, getters);
    }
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
    return compile(source, variables, parameters, purpose === 'display');
}

// Parameter names (U1, FEATURES §3.1): single letters that are never a variable of any object
// type (x y z u v t r) and not the constant e.
const PARAM_NAMES = Object.freeze('abcdfghijklmnopqsw'.split(''));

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

export { parse, at, PARAM_NAMES };
