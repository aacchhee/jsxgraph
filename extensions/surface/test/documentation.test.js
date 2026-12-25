/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../gl3d/README.md', import.meta.url), 'utf8');

test('box line width documentation states the portable WebGL limit', () => {
    const box = readme.split('### glbox3d')[1].split('###')[0];
    assert.match(box, /one device pixel/i);
    assert.doesNotMatch(box, /strokeWidth[^.]*overrides[^.]*WebGL/i);
    assert.match(box, /strokeWidth[^.]*SVG/i);
});
