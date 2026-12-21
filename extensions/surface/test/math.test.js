import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, at, PARAM_NAMES } from '../math.js';
const fn = (s) => parse(s).f;
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, x + ' ≠ ' + y);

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

test('the parser reports only the declared parameters used in an expression', () => {
    assert.deepEqual(PARAM_NAMES, ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 's', 'w']);
    assert.ok(Object.isFrozen(PARAM_NAMES));
    const parameters = Object.fromEntries(['a', 'b', 'c', 'k', 's'].map((name) => [name, () => 1]));
    const uses = (source, variables) => parse(source, { parameters, variables }).uses;
    assert.deepEqual(uses('a*sin(x)*cos(y)'), ['a']);
    assert.deepEqual(uses('sqrt(1-x^2-y^2)'), []);
    assert.deepEqual(uses('pi*k x'), ['k']);
    assert.deepEqual(uses('x^3-3a*x+y^2'), ['a']);
    assert.deepEqual(uses('b x + a y + asin(c)'), ['a', 'b', 'c']);
    assert.deepEqual(uses('t + s', ['t']), ['s']);
    assert.throws(() => uses('x + z'));
    assert.throws(() => uses('(x'));
    assert.throws(() => uses(42));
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

test('gradients agree with analytic derivatives on smooth surfaces', () => {
    const { gradient: g } = at(fn('sin(x*y)'), [2, -1]);
    close(g[0], -Math.cos(-2));
    close(g[1], 2 * Math.cos(-2));
    assert.deepEqual(at(fn('x^2-y^2'), [0, 0]).gradient, [0, 0]);
});

test('no invented derivative at a cusp or a boundary', () => {
    for (const f of ['sqrt(x^2+y^2)', 'abs(x)', 'abs(x)+abs(y)', 'sqrt(x)']) {
        assert.equal(at(fn(f), [0, 0]).gradient, null);
        assert.equal(at(fn(f), [0, 0]).plane, null);
    }
});
