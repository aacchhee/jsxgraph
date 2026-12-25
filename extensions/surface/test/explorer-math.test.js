import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, at, unit, dot, sample, section } from '../explorer-math.js';
const fn = (s) => parse(s).f;
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, x + ' ≠ ' + y);
const domain = [
    [-2, 2],
    [-2, 2]
];

test('restricted grammar, implicit factors and right-associated powers', () => {
    const p = parse('7xy/e^(x^2+y^2)');
    assert.equal(p.text, '7·x·y/e^(x^2+y^2)');
    close(p.f(0.5, 0.25), 0.640163675328);
    close(fn('2(x+y) + sin(pi/2) - 2^3^2')(0.5, 0.25), -509.5);
    close(fn('-x^2+2^-2')(3), -8.75);
    // Python's power sign, with the values Python gives for x = 3, y = 2.
    for (const [source, value] of [
        ['0.5*x**2', 4.5],
        ['-x**2', -9],
        ['2**-x', 0.125],
        ['2**3**y', 512],
        ['(-x)**2 - y ** 2/4', 8],
        ['sqrt(x**2 + y**2)', Math.sqrt(13)]
    ])
        close(fn(source)(3, 2), value);
    assert.equal(parse('0.5*x**2').text, parse('0.5x^2').text);
    // The other forms in STACK's guide for typing answers.
    for (const [source, value] of [
        ['%e^(-x) + %pi', Math.exp(-3) + Math.PI],
        ['lg(1000)', 3],
        ['lg(8, y)', 3],
        ['log(9, x) + log(1)', 2],
        ['root(16) + root(x^6, 3)', 13],
        ['root(root(16), y)', 2],
        ['sec(x)*cos(x) + csc(x)*sin(x) + cosec(y)*sin(y) + cot(x)*tan(x)', 4]
    ])
        close(fn(source)(3, 2), value);
    assert.equal(parse('2root(x+1,3)').text, '2·root(x+1, 3)');
    for (const s of [
        '',
        'x[0]',
        'alert(1)',
        'x.constructor',
        '2..3',
        '(xx',
        'xy=',
        'sin()',
        '1+',
        'Math.sin(x)',
        'x);fetch()',
        'x***2',
        'x* *2',
        'x**',
        '0,5x^2',
        'sin(0,5)',
        '(1,2)',
        'root(x,3,2)',
        'root(x,)',
        'root(,3)',
        'x,y',
        '%x',
        '%exp(x)'
    ])
        assert.throws(() => parse(s));
});
test('bowl height, plane and signed slopes', () => {
    const { z, gradient: g, plane } = at(fn('x^2+y^2'), [1, 1]);
    close(z, 2);
    [2, 2, -2].forEach((v, i) => close(plane[i], v));
    [45, 135, 225].forEach((a, i) => close(dot(g, unit(a)), [2 * Math.SQRT2, 0, -2 * Math.SQRT2][i]));
});
test('angles can cross a full turn in either direction', () => {
    const { gradient } = at(fn('sin(x*y)'), [2, -1]);
    const expected = (-3 * Math.cos(2)) / Math.SQRT2;
    for (const angle of [-405, -45, 315, 675]) close(dot(gradient, unit(angle)), expected);
    close(dot(gradient, unit(135)), -expected);
});
test('saddle sections and the fixed slope preset', () => {
    const f = fn('x^2-y^2');
    assert.deepEqual(at(f, [0, 0]).gradient, [0, 0]);
    for (const angle of [0, 45, 90]) {
        const path = section(f, sample(f, domain), [0, 0], unit(angle), [-1, 1]);
        close(path.at(-1)[2], Math.cos((angle * Math.PI) / 90));
    }
    const { gradient: g } = at(fn('sin(x*y)'), [2, -1]);
    close(g[0], -Math.cos(-2));
    close(g[1], 2 * Math.cos(-2));
});
test('opposite sine sections stay connected through the minimum between mesh samples', () => {
    const f = fn('sin(x*y)');
    const grid = sample(f, [
        [-3, 3],
        [-3, 3]
    ]);
    const trace = (angle) => section(f, grid, [2, -1], unit(angle), [-1, 1]);
    const forward = trace(45),
        reverse = trace(225).reverse();
    for (const [i, p] of forward.entries()) {
        assert.ok(p && reverse[i]);
        for (let j = 0; j < 3; j++) close(p[j], reverse[i][j]);
        close(p[3], -reverse[i][3]);
    }
});
test('hemisphere slope per parameter differs from the unit slope', () => {
    const { gradient: g } = at(fn('sqrt(9-x^2-y^2)'), [2, 2]);
    close(dot(g, [1, 1]), -4);
    close(dot(g, unit(45)), -2 * Math.SQRT2);
});
test('no invented derivative at a cusp or a boundary', () => {
    for (const f of ['sqrt(x^2+y^2)', 'abs(x)', 'abs(x)+abs(y)', 'sqrt(x)']) {
        assert.equal(at(fn(f), [0, 0]).gradient, null);
        assert.equal(at(fn(f), [0, 0]).plane, null);
    }
});
test('no triangles or section chords through missing regions', () => {
    for (const expression of ['sqrt(1-x^2-y^2)', '1/(x-y)']) {
        const f = fn(expression),
            g = sample(f, domain);
        assert.ok(g.triangles.length > 0);
        for (const tri of g.triangles) {
            const zs = tri.map((i) => g.vertices[i][2]);
            assert.ok(zs.every(Number.isFinite));
            assert.ok(zs.every((z) => z <= 0) || zs.every((z) => z >= 0));
        }
        assert.ok(section(f, g, [0, 0], [1, 0]).includes(null));
    }
});

test('clipping and midpoint checks keep mesh edges and sections on one side of a pole', () => {
    for (const [expression, side] of [
        ['1/(x^2+y^2-1)', ([x, y]) => x * x + y * y - 1],
        // At 32 steps the pole is between valid samples, so clipping alone cannot catch it.
        ['tan(x)', ([x]) => Math.cos(x)]
    ]) {
        const f = fn(expression),
            grid = sample(f, domain, 32),
            path = section(f, grid, [0, 0], [1, 0]);
        assert.ok(grid.triangles.length > 0);
        for (const tri of grid.triangles) {
            const points = tri.map((i) => grid.vertices[i]);
            assert.ok(points.every((p) => grid.valid(p[2]) && side(p) * side(points[0]) > 0), expression);
        }
        assert.ok(path.some(Boolean) && path.includes(null));
        path.forEach((p, i) => {
            if (p) assert.ok(grid.valid(p[2]) && (!path[i - 1] || side(p) * side(path[i - 1]) > 0), expression);
        });
    }
});

test('a section breaks at a jump between two valid heights', () => {
    const f = fn('(x-0.01)/abs(x-0.01)'),
        path = section(f, sample(f, domain, 32), [0, 0], [1, 0]),
        gap = path.indexOf(null);
    assert.equal(path[gap - 1]?.[2], -1);
    assert.equal(path[gap + 1]?.[2], 1);
});

// C13 additions (WP4).
// Formerly skipped while WP1's modules were stubs (A1.4); the guard is gone.
function needs(t, fn) {
    return fn();
}

test('parse takes a variable list and rejects other letters', () => {
    const p = parse('u^2 - 3uv + sin(v)', { variables: ['u', 'v'] });
    close(p.f(2, 1), 4 - 6 + Math.sin(1));
    assert.equal(p.text, 'u^2-3·u·v+sin(v)');
    assert.throws(() => parse('x + u', { variables: ['u', 'v'] }), {
        message: 'Unknown symbol “x”. Use u and v.'
    });
    assert.throws(() => parse('u+v'), { message: 'Unknown symbol “u”. Use x and y.' });
    // A function that starts with the variable letter still parses.
    const c = parse('t·tan(t) + tanh(2t)'.replace('·', '*'), { variables: ['t'] });
    close(c.f(0.5), 0.5 * Math.tan(0.5) + Math.tanh(1));
    assert.throws(() => parse('t + s', { variables: ['t'] }), { message: 'Unknown symbol “s”. Use t.' });
    const xyz = parse('x + 2y - z', { variables: ['x', 'y', 'z'] });
    close(xyz.f(1, 2, 3), 2);
    assert.throws(() => parse('x', { variables: ['x', 'x'] }));
    assert.throws(() => parse('e', { variables: ['e'] }));
    // The default grammar is unchanged.
    assert.equal(parse('2(x+y)').text, '2·(x+y)');
    close(fn('xy')(2, 3), 6);
    close(fn('pix')(1), Math.PI);
});

test('sample accepts n or {n}, caps it at 250 and keeps the legacy grid', () => {
    const f = fn('x^2+y^2');
    assert.equal(sample(f, domain).n, 96);
    assert.equal(sample(f, domain, 32).n, 32);
    assert.equal(sample(f, domain, { n: 40 }).n, 40);
    const big = sample(f, domain, { n: 400 });
    assert.equal(big.n, 250);
    assert.equal(big.vertices.length, 251 * 251);
    assert.ok(big.triangles.every((tri) => tri.every((i) => i < 65536)));
    assert.throws(() => sample(f, domain, 0));
});

test('sample(f, d, {n: 250}).mesh() fits 16-bit indices', (t) => {
    const grid = sample(fn('7xy/e^(x^2+y^2)'), domain, { n: 250 });
    const mesh = needs(t, () => grid.mesh());
    if (!mesh) return;
    assert.ok(mesh.indices instanceof Uint16Array);
    let max = 0;
    for (const i of mesh.indices) max = Math.max(max, i);
    assert.ok(max < 65536 && max === 251 * 251 - 1);
    assert.equal(grid.mesh(), mesh, 'cached');
    assert.deepEqual(mesh.zRange, [grid.lo, grid.hi]);
});

// The unchained per-triangle crossings of the previous math.js.
function legacyContour(grid, level) {
    const points = [];
    for (const tri of grid.triangles) {
        const start = points.length;
        for (let i = 0; i < 3; i++) {
            const p = grid.vertices[tri[i]],
                q = grid.vertices[tri[(i + 1) % 3]];
            if (p[2] < level === q[2] < level) continue;
            const s = (level - p[2]) / (q[2] - p[2]);
            points.push([p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1]), level]);
        }
        if (start < points.length) points.push(null);
    }
    return points;
}
// Point sets equal up to order and duplicates, within 1e-12·(1+|v|) (A5.2).
function sameSet(a, b) {
    const near = (p, q) => p.every((v, i) => Math.abs(v - q[i]) <= 1e-12 * (1 + Math.abs(v)));
    return a.every((p) => b.some((q) => near(p, q)));
}

test('contour() is chained: one run for the bowl at level 1, same points as before', (t) => {
    const f = fn('x^2+y^2'),
        grid = sample(f, domain);
    const chained = needs(t, () => {
        const lines = grid.contourLines(1);
        if (lines.length > 1 && lines.every((l) => l.points.length <= 2))
            throw Error('contour() is not chained');
        return grid.contour(1);
    });
    if (!chained) return;
    assert.equal(chained.filter((p) => p === null).length, 1, 'one polyline');
    assert.equal(chained.at(-1), null);
    const run = chained.slice(0, -1);
    assert.deepEqual(run[0], run.at(-1), 'closed loop repeats its first point');
    for (const p of run) {
        assert.equal(p.length, 3);
        assert.equal(p[2], 1, 'z is the level exactly');
        assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 1) < 0.01);
    }
    const old = legacyContour(grid, 1).filter(Boolean);
    assert.ok(sameSet(run, old) && sameSet(old, run), 'same point set as the unchained contour');
    const lines = grid.contourLines(1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].closed, true);
    for (const [x, y, z, u, v] of lines[0].points) {
        assert.equal(z, 1);
        close(u, x);
        close(v, y);
    }
    // Open level curves of the saddle, cut at the domain boundary.
    const saddle = sample(fn('x^2-y^2'), domain);
    const cut = saddle.contour(1);
    assert.equal(cut.filter((p) => p === null).length, 2);
    const before = legacyContour(saddle, 1).filter(Boolean);
    assert.ok(sameSet(cut.filter(Boolean), before) && sameSet(before, cut.filter(Boolean)));
});

test('map contours in one pass match separate cuts including duplicates, gaps and unsorted levels', () => {
    const levels = [0.35, -0.35, 0, 0.35, 1, -1];
    for (const fn of [(x, y) => x * y, (x, y) => 1 / (x + y)]) {
        const grid = sample(fn, [[-2, 2], [-2, 2]], 96);
        assert.deepEqual(grid.contours(levels), levels.map(grid.contour));
    }
});

test('contours never cross a gap of the shared grid', (t) => {
    const grid = sample(fn('sqrt(1-x^2-y^2)'), domain);
    const points = needs(t, () => grid.contourLines(0.5));
    if (!points) return;
    for (const line of points)
        for (const [x, y] of line.points) assert.ok(Math.abs(Math.hypot(x, y) - Math.sqrt(0.75)) < 0.02);
});

// U1 (FEATURES §3.1): parameters, zero variables, Greek variables, token priority.
import { PARAM_NAMES, freeParameters } from '../explorer-math.js';

test('parameters are live getters and `uses` lists the ones that occur', () => {
    let a = 1;
    const p = parse('a*sin(x)*cos(y) + b', { parameters: { a: () => a, b: () => 0.5, c: () => 9 } });
    assert.deepEqual(p.uses, ['a', 'b']);
    assert.equal(p.text, 'a·sin(x)·cos(y)+b');
    close(p.f(Math.PI / 2, 0), 1.5);
    a = 2;
    close(p.f(Math.PI / 2, 0), 2.5, 'the closure reads the getter on every call');
    assert.deepEqual(parse('x+y').uses, [], 'no parameters: uses is []');
    assert.deepEqual(parse('x', { parameters: { a: () => 1 } }).uses, []);
    // Implicit products with parameters.
    close(parse('2a x', { parameters: { a: () => 3 } }).f(2, 0), 12);
    close(parse('ka', { parameters: { k: () => 2, a: () => 5 } }).f(), 10);
});

test('pi, function names and asin win over parameter letters', () => {
    const g = { p: () => 7, i: () => 11, s: () => 3, a: () => 2 };
    close(parse('pi', { parameters: { p: g.p, i: g.i } }).f(), Math.PI);
    close(parse('p*i', { parameters: { p: g.p, i: g.i } }).f(), 77);
    close(parse('sqrt(4)s', { parameters: { s: g.s } }).f(), 6);
    close(parse('asin(1)', { parameters: { a: g.a } }).f(), Math.PI / 2, 'asin is the arcsine');
    close(parse('a sin(pi/2)', { parameters: { a: g.a } }).f(), 2);
    close(parse('a*sin(x)', { parameters: { a: g.a } }).f(Math.PI / 2, 0), 2);
    close(parse('abs(-a)', { parameters: { a: g.a } }).f(), 2);
});

test('zero variables compile constants; Greek variables and their aliases', () => {
    const c = parse('2pi', { variables: [] });
    close(c.f(), 2 * Math.PI);
    assert.equal(c.f.length <= 3, true);
    close(parse('sqrt(2)/2', { variables: [] }).f(), Math.SQRT1_2);
    const s = parse('rho sin(phi) cos(theta)', { variables: ['theta', 'phi', 'rho'] });
    assert.equal(s.text, 'ρ·sin(φ)·cos(θ)');
    close(s.f(0, Math.PI / 2, 2), 2);
    const alias = parse('ρ sin(ϕ) + φ - θ', { variables: ['theta', 'phi', 'rho'] });
    assert.equal(alias.text, 'ρ·sin(φ)+φ-θ');
    close(alias.f(1, 0.5, 2), 2 * Math.sin(0.5) + 0.5 - 1);
    const cyl = parse('r^2 cos(3theta)', { variables: ['r', 'theta'] });
    assert.equal(cyl.text, 'r^2·cos(3·θ)');
    close(cyl.f(2, Math.PI / 3), -4);
    close(parse('0.9+0.12sin(4theta)sin(3phi)', { variables: ['theta', 'phi'] }).f(Math.PI / 8, Math.PI / 6), 1.02);
    assert.throws(() => parse('theta', { variables: ['x'] }), { message: 'Unknown symbol “theta”. Use x.' });
    assert.throws(() => parse('x', { variables: ['r', 'theta'] }), { message: 'Unknown symbol “x”. Use r and θ.' });
    assert.throws(() => parse('1', { variables: ['alpha'] }), { message: 'Use one to three different single-letter variables.' });
    assert.throws(() => parse('1', { variables: ['x', 'y', 'z', 'u'] }));
});

test('error strings with parameters and with zero variables', () => {
    const ab = { a: () => 1, b: () => 2 };
    assert.throws(() => parse('q', { parameters: ab }), { message: 'Unknown symbol “q”. Use x and y or the parameters a and b.' });
    assert.throws(() => parse('q', { parameters: { a: () => 1 } }), { message: 'Unknown symbol “q”. Use x and y or the parameter a.' });
    assert.throws(() => parse('x', { variables: [], parameters: ab }), {
        message: 'Unknown symbol “x”. Use a number, pi, e or the parameters a and b.'
    });
    assert.throws(() => parse('x', { variables: [] }), { message: 'Unknown symbol “x”. Use a number, pi or e.' });
    const bad = 'Use at most 6 parameters named with the letters a–d, f–q, s or w.';
    assert.throws(() => parse('x', { parameters: { e: () => 1 } }), { message: bad });
    assert.throws(() => parse('x', { parameters: { x: () => 1 } }), { message: bad });
    assert.throws(() => parse('x', { parameters: { a: 1 } }), { message: bad });
    assert.throws(() => parse('x', { parameters: Object.fromEntries('abcdfgh'.split('').map((n) => [n, () => 1])) }), { message: bad });
    assert.throws(() => parse('u', { variables: ['u', 'v'], parameters: { u: () => 1 } }), { message: bad });
    // Every other message is unchanged.
    assert.throws(() => parse('sin x', { parameters: ab }), { message: 'Use sin(…).' });
    assert.throws(() => parse('a 2', { parameters: ab }), { message: 'Insert an operator before 2.' });
});

test('PARAM_NAMES and freeParameters', () => {
    assert.deepEqual(PARAM_NAMES, ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 's', 'w']);
    assert.ok(Object.isFrozen(PARAM_NAMES));
    assert.deepEqual(freeParameters('a*sin(x)*cos(y)'), ['a']);
    assert.deepEqual(freeParameters('sqrt(1-x^2-y^2)'), []);
    assert.deepEqual(freeParameters('pi*k x'), ['k']);
    assert.deepEqual(freeParameters('x^3-3a*x+y^2'), ['a']);
    assert.deepEqual(freeParameters('b x + a y + asin(c)'), ['a', 'b', 'c']);
    assert.deepEqual(freeParameters('t + s', { variables: ['t'] }), ['s']);
    assert.deepEqual(freeParameters('x + z'), [], 'z is no parameter letter: a parse error gives []');
    assert.deepEqual(freeParameters('(x'), []);
    assert.deepEqual(freeParameters(42), []);
});

test('default behaviour is unchanged without parameters', () => {
    for (const [source, text] of [
        ['7xy/e^(x^2+y^2)', '7·x·y/e^(x^2+y^2)'],
        ['pix', 'pi·x'],
        ['2(x+y) + sin(pi/2) - 2^3^2', '2·(x+y)+sin(pi/2)-2^3^2'],
        ['sqrt(1-x^2-y^2)', 'sqrt(1-x^2-y^2)'],
        ['exp(x)y', 'exp(x)·y']
    ]) {
        const p = parse(source);
        assert.equal(p.text, text);
        assert.deepEqual(p.uses, []);
    }
    assert.throws(() => parse('a*x'), { message: 'Unknown symbol “a”. Use x and y.' });
    assert.throws(() => parse('ex'), { message: 'Unknown symbol “ex”. Use x and y.' });
});

// TEST-10: the 256-character cap bounds the recursion and the work per expression of URL-supplied
// specs (share.js exempts spec strings from its own string limit).
test('parse accepts up to 256 characters, nested or not, and rejects 257', () => {
    const at256 = 'x+'.repeat(127) + 'xy';
    assert.equal(at256.length, 256);
    close(fn(at256)(1, 2), 129);
    const nested = '('.repeat(127) + 'x' + ')'.repeat(127) + ' ';
    assert.equal(nested.length, 256);
    close(fn(nested)(3, 0), 3);
    for (const source of ['x+'.repeat(128) + 'x', '('.repeat(128) + 'x' + ')'.repeat(128), ' '.repeat(257), '1'.repeat(257)]) {
        assert.equal(source.length > 256, true);
        assert.throws(() => parse(source), { message: 'Use up to 256 characters.' }, source.slice(0, 20));
        assert.throws(() => parse(source, { variables: [] }), { message: 'Use up to 256 characters.' });
    }
});

test('scientific notation stays a single number in formulas and constants', () => {
    assert.equal(parse('1e-3', { variables: [] }).f(), 0.001);
    assert.equal(fn('2.5E+2x')(2), 500);
    assert.equal(fn('2e^x')(1), 2 * Math.E);
});

test('the bottom of a valley gets the same level line as a ridge', () => {
    for (const f of [(x) => x * x, (x, y) => (x - y) ** 2]) {
        const path = sample(f, domain, 40).contour(0).filter(Boolean);
        assert.ok(path.length >= 40);
        for (const [x, y, z] of path) assert.ok(f(x, y) === 0 && z === 0);
    }
});

test('a step of one third of the height range still breaks the mesh', () => {
    const grid = sample((x) => x + (x < 0 ? -1 : 1), domain, 40);
    assert.ok(grid.triangles.length > 0);
    for (const tri of grid.triangles) {
        const sides = tri.map((i) => grid.vertices[i][0] < 0);
        assert.ok(sides.every((side) => side === sides[0]));
    }
});
