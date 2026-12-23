import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../math.js';
import { touchOrbit } from '../navigation.js';

test('implicit products use the same precedence as explicit products', () => {
    assert.equal(parse('1/2x').f(8), 4);
    assert.equal(parse('1/2x').text, '1/2·x');
    assert.equal(parse('x/2(x+y)').f(6, 2), 24);
});

test('printing a formula preserves nested subtraction, division and powers', () => {
    for (const source of ['x-(y-1)', 'x-(y+1)', 'x/(y/2)', 'x/(y*2)', '(-x)^2', '(x^2)^3']) {
        const expr = parse(source);
        assert.equal(parse(expr.text.replaceAll('·', '*')).f(3, 4), expr.f(3, 4), source);
    }
});

test('only a touch starting horizontally is passed to the orbit handler', () => {
    const callbacks = {};
    touchOrbit({ addEventListener(type, fn) { callbacks[type] = fn; } }, {});
    const target = { classList: { contains: () => false } };
    function passes(type, clientX, clientY) {
        let stopped = false;
        callbacks[type]({
            target, pointerType: 'touch', isPrimary: true, clientX, clientY,
            stopImmediatePropagation() { stopped = true; }
        });
        return !stopped;
    }
    passes('pointerdown', 0, 0);
    assert.equal(passes('pointermove', 0, 12), false);
    assert.equal(passes('pointermove', 35, 14), false);
    passes('pointerdown', 0, 0);
    assert.equal(passes('pointermove', 12, 0), true);
});
