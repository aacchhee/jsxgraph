import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motionMesh, sampleGraph } from '../gl3d/mesh.js';

test('motion meshes keep the sampled coordinates, UVs, winding and boundaries without closing holes', () => {
    const full = sampleGraph((x, y) => x + y, [-1, 1], [0, 1], { nu: 83, nv: 9 });
    const motion = motionMesh(full);
    assert.equal(motionMesh(full), motion);
    assert.equal(motionMesh(motion), motion);
    assert.equal(motion.nv, 9);
    assert.equal(motion.nu, 32);
    for (let j = 0; j <= motion.nv; j++) {
        for (let i = 0; i <= motion.nu; i++) {
            const k = j * (motion.nu + 1) + i;
            const p = j * (full.nu + 1) + Math.round(i * full.nu / motion.nu);
            for (const [key, n] of [['positions', 3], ['params', 2]]) {
                assert.deepEqual(motion[key].slice(n * k, n * k + n), full[key].slice(n * p, n * p + n));
            }
        }
    }
    assert.deepEqual([...motion.indices.slice(0, 6)], [0, 1, 33, 1, 34, 33]);
    const holes = sampleGraph((x) => 1 / x, [-1, 1], [-1, 1]);
    assert.equal(motionMesh(holes), holes);
});
