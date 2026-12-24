import { test } from 'node:test';
import assert from 'node:assert/strict';
import levels from '../scene-objects/levels.js';
import { levelsFor } from '../gl3d/contour.js';

for (const [name, zRange, authoredClip] of [
    ['saddle', [-1.125, 1.125], false],
    ['1/x', [-100, 100], [-3, 3]],
    ['exp(x+y)', [Math.exp(-8), Math.exp(8)], [0, 10]]
]) {
    test(name + ' retains the same visible contours when clipped', () => {
        const ctx = {
            view: { create: (type, parents, attrs) => attrs.levels },
            G: { contour: { levelsFor } }, authoredClip,
            element: () => ({ mesh: () => ({ zRange }) })
        };
        const count = levels.build({ levels: 7 }, ctx);
        const full = levelsFor(...(authoredClip || zRange), 7);
        const top = name === 'exp(x+y)' ? 5 : 0;
        const expected = full.filter((z) => z < top);
        assert.ok(expected.length >= 2);
        assert.deepEqual(levelsFor(-4.5, top, count), expected);
        assert.deepEqual(levels.build({ levels: [-1, 2] }, ctx), [-1, 2]);
    });
}
