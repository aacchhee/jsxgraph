// The grammar is intentionally small. Each node produces a numeric closure and a
// printable expression. No part of an expression is interpreted as source code.
(function (root) {
    'use strict';
    const functions = { ln: Math.log };
    for (const name of 'sin cos tan asin acos atan sinh cosh tanh exp log sqrt abs'.split(' ')) {
        functions[name] = Math[name];
    }
    const ops = {
        '+': (a, b) => a + b,
        '-': (a, b) => a - b,
        '*': (a, b) => a * b,
        '/': (a, b) => a / b,
        '^': (a, b) => a ** b
    };
    function parse(source) {
        if (typeof source !== 'string' || source.length > 256) throw Error('Use up to 256 characters.');
        const token = /\s+|\d+(?:\.\d*)?|\.\d+|[xy]|pi|exp|[a-z]+|./gy;
        const tokens = (source.toLowerCase().match(token) || []).filter((t) => t.trim());
        let i = 0;
        function close() {
            if (tokens[i++] !== ')') throw Error('Expected a closing parenthesis.');
        }
        function expression(min = 0) {
            const t = tokens[i++];
            let f,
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
            } else if (t === '-' || t === '+') {
                const a = expression(3);
                f = (x, y) => (t === '-' ? -a.f(x, y) : a.f(x, y));
                text = t + wrap(a, 3);
                strength = 3;
            } else if (t === 'x') f = (x) => x;
            else if (t === 'y') f = (x, y) => y;
            else if (t === 'e') f = () => Math.E;
            else if (t === 'pi') f = () => Math.PI;
            else if (Number.isFinite(+t)) f = () => +t;
            else if (Object.hasOwn(functions, t)) {
                if (tokens[i++] !== '(') throw Error('Use ' + t + '(…).');
                const a = expression();
                close();
                f = (x, y) => functions[t](a.f(x, y));
                text = t + '(' + a.text + ')';
            } else throw Error('Unknown symbol “' + t + '”. Use x and y.');
            while (i < tokens.length && tokens[i] !== ')') {
                const next = tokens[i],
                    implicit = !Object.hasOwn(ops, next);
                if (implicit && /^[.\d]/.test(next)) throw Error('Insert an operator before ' + next + '.');
                const op = implicit ? '*' : next;
                const prec = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 }[op];
                if (prec < min) break;
                if (!implicit) i++;
                const a = f,
                    b = expression(prec + (op === '^' ? 0 : 1));
                f = (x, y) => ops[op](a(x, y), b.f(x, y));
                text =
                    wrap({ text, strength }, prec + (op === '^' ? 1 : 0)) +
                    (op === '*' ? '·' : op) +
                    wrap(b, prec + (op === '-' || op === '/' ? 1 : 0));
                strength = prec;
            }
            return { f, text, strength };
        }
        const result = expression();
        if (i !== tokens.length) throw Error('Unexpected closing parenthesis.');
        return result;
    }

    function unit(angle) {
        const radians = ((angle % 360) * Math.PI) / 180;
        return [Math.cos(radians), Math.sin(radians)];
    }
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
    function at(f, [x, y]) {
        const z = f(x, y);
        const unavailable = { z, gradient: null, plane: null };
        if (!Number.isFinite(z)) return unavailable;
        // Test opposite one-sided differences and convergence to a linear model
        // along oblique rays too. This is a numerical check, not a proof.
        const h = 0.0001 * Math.max(1, Math.abs(x), Math.abs(y));
        const quotient = ([a, b], s) => (f(x + s * a, y + s * b) - z) / s;
        const gradient = [
            [1, 0],
            [0, 1]
        ].map((u) => (quotient(u, h / 8) + quotient(u, -h / 8)) / 2);
        for (const u of [
            [1, 0],
            [0, 1],
            [1, 1],
            [1, -1],
            [1, 2]
        ]) {
            const expected = dot(gradient, u);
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
        return { z, gradient, plane: [...gradient, z - dot(gradient, [x, y])] };
    }

    function sample(f, domain, n = 96) {
        const [[a, b], [c, d]] = domain;
        const vertices = [],
            values = [];
        for (let j = 0; j <= n; j++)
            for (let i = 0; i <= n; i++) {
                const x = a + ((b - a) * i) / n,
                    y = c + ((d - c) * j) / n,
                    z = f(x, y);
                vertices.push([x, y, z]);
                if (Number.isFinite(z)) values.push(z);
            }
        if (!values.length) throw Error('No finite heights in this domain.');
        values.sort((x, y) => x - y);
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
        const triangles = [];
        function add(i, j, k) {
            const a = vertices[i],
                b = vertices[j],
                c = vertices[k];
            if (connected(a, b) && connected(b, c) && connected(c, a)) triangles.push([i, j, k]);
        }
        for (let j = 0; j < n; j++)
            for (let i = 0; i < n; i++) {
                const p = j * (n + 1) + i;
                add(p, p + 1, p + n + 1);
                add(p + 1, p + n + 2, p + n + 1);
            }
        // Intersect exactly the same triangles as used for picking and drawing.
        function contour(level) {
            const points = [];
            for (const tri of triangles) {
                const start = points.length;
                for (let i = 0; i < 3; i++) {
                    const p = vertices[tri[i]],
                        q = vertices[tri[(i + 1) % 3]];
                    if (p[2] < level === q[2] < level) continue;
                    const t = (level - p[2]) / (q[2] - p[2]);
                    points.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), level]);
                }
                if (start < points.length) points.push(null);
            }
            return points;
        }
        return {
            domain,
            vertices,
            triangles,
            lo,
            hi,
            n,
            valid,
            connected,
            contour,
            clipped: lo > q(0) || hi < q(1)
        };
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
    const api = { parse, unit, dot, at, sample, section };
    if (typeof module !== 'undefined') module.exports = api;
    else root.SurfaceMath = api;
})(globalThis);
