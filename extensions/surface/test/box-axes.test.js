/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxWalls } from '../gl3d/glbox3d.js';
import { axesEdges } from '../gl3d/axes3d.js';

// A view stub: the third row of matrix3DRot is the unit vector toward the viewer.
const viewAt = (az, el) => ({
    bbox3D: [
        [-2, 2],
        [-1, 1],
        [-3, 3]
    ],
    matrix3DRot: [
        [1, 0, 0, 0],
        [0, Math.cos(az), Math.sin(az), 0],
        [0, 0, 0, 1],
        [0, Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el)]
    ]
});

test('the floor is z0 from above and the ceiling z1 from below', () => {
    for (const az of [0.3, 2, 4, 5.5]) {
        assert.equal(boxWalls(viewAt(az, 0.6)).floor, -3, 'above, az ' + az);
        assert.equal(boxWalls(viewAt(az, -0.19)).floor, 3, 'below, az ' + az);
        assert.equal(boxWalls(viewAt(az, -1.2)).floor, 3, 'far below, az ' + az);
        assert.equal(boxWalls(viewAt(az, -1.2), { floor: false }).floor, null);
        assert.equal(axesEdges(viewAt(az, 0.6)).floor, -3);
        assert.equal(axesEdges(viewAt(az, -1.2)).floor, 3);
    }
    // The z edge still spans the whole box.
    const e = axesEdges(viewAt(1, -1));
    assert.deepEqual([e.lo, e.hi], [-3, 3]);
});
