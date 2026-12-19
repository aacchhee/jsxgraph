const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, at, unit, dot, sample, section } = require('./math.js');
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
