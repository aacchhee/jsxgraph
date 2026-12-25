/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motionMesh, sampleGraph, sampleParametric } from '../gl3d/mesh.js';

test('a preview keeps reversed parametric edges together on both odd and even grids', () => {
    for (const nv of [33, 48, 80]) {
        const full = sampleParametric(
            (u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u),
            (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
            (u, v) => v * Math.sin(u / 2) + v * v,
            [0, 2 * Math.PI], [-1, 1], { nu: 64, nv, jumps: false }
        );
        const m = motionMesh(full), w = m.nu + 1;
        assert.ok(m.nv <= 32);
        for (let j = 0; j <= m.nv; j++) {
            const front = 3 * j * w, back = 3 * ((m.nv - j) * w + m.nu);
            for (let k = 0; k < 3; k++) {
                assert.ok(Math.abs(m.positions[front + k] - m.positions[back + k]) < 1e-6, 'nv=' + nv + ', j=' + j);
            }
        }
    }
});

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

test('motion preserves the corners of a thin parametric fan within the preview budget', () => {
    // A plane cut through the centre of the cube has six corners. The regular
    // fan contains only 96 cells, but skipping boundary samples cuts the tips.
    const ring = [[1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1], [1, -1, 0]],
        axis = (k) => (u, v) => {
            const i = Math.floor(v), f = v - i;
            return u * (ring[i % 6][k] * (1 - f) + ring[(i + 1) % 6][k] * f);
        },
        full = sampleParametric(axis(0), axis(1), axis(2), [0, 1], [0, 6], { nu: 2, nv: 48 }),
        preview = motionMesh(full);
    const contains = (p) => preview.indices.some((i) => p.every((v, k) => preview.positions[3 * i + k] === v));
    for (const p of ring) assert.ok(contains(p), 'missing corner ' + p);
});
