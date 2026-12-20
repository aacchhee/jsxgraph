import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, at, unit, dot, sample, section } from '../math.js';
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
        'x);fetch()'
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
    for (const f of ['sqrt(x^2+y^2)', 'abs(x)', 'sqrt(x)']) {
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

test('contours never cross a gap of the shared grid', (t) => {
    const grid = sample(fn('sqrt(1-x^2-y^2)'), domain);
    const points = needs(t, () => grid.contourLines(0.5));
    if (!points) return;
    for (const line of points)
        for (const [x, y] of line.points) assert.ok(Math.abs(Math.hypot(x, y) - Math.sqrt(0.75)) < 0.02);
});
