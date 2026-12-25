/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// An unwrapped, fully covered 3×3 neighbourhood. The identity camera projects
// the origin to the centre pixel. No rim, clipping or seam exceptions apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onSurfaceAt } from '../gl3d/depth.js';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const query = (buf, uv) => onSurfaceAt(buf, identity, [0, 0, 0], { id: 7, uv });
const patch = (u, v) => ({ width: 3, height: 3, id: new Uint8Array(9).fill(7), u, v });

test('clear UV matches and misses need only one pass over a full patch', () => {
    let reads = 0;
    const buf = patch(
        new Proxy(Array.from({ length: 9 }, (_, k) => (k % 3) / 16), {
            get(target, key) {
                reads++;
                return target[key];
            }
        }),
        Array.from({ length: 9 }, (_, k) => Math.floor(k / 3) / 16)
    );
    assert.equal(query(buf, [0.06, 0.05]), true);
    assert.ok(reads <= 24, `${reads} reads for nine centres and twelve differences`);
    reads = 0;
    assert.equal(query(buf, [0.9, 0.9]), false);
    assert.ok(reads <= 24, `${reads} reads for a clear miss`);
});

// Direct median definition, including the separate caps on u and v.
function tolerances({ u, v }) {
    const median = (a) => {
        const b = a.sort((x, y) => x - y);
        return (b[b.length / 2 - 1] + b[b.length / 2]) / 2;
    };
    const differences = (a) => [
        [0, 1, 3, 4, 6, 7].map((k) => Math.abs(a[k] - a[k + 1])),
        [0, 1, 2, 3, 4, 5].map((k) => Math.abs(a[k] - a[k + 3]))
    ];
    const du = differences(u), dv = differences(v), a = du.flat(), b = dv.flat();
    const joint = median(a.map((x, i) => Math.max(x, b[i])));
    return [du, dv].map((d) => Math.max(1 / 65535, 3 * Math.min(joint, Math.max(...d.map(median)))));
}

test('UV visibility matches the median rule at both tolerance boundaries, including nearly collapsed parameters', () => {
    let seed = 1729;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    for (let n = 0; n < 200; n++) {
        const axis = () => {
            const dx = rand() * 0.08, dy = rand() * 0.08, scale = rand() < 0.2 ? 1e-5 : 1;
            return Float32Array.from({ length: 9 }, (_, k) => 0.4 + scale * (dx * (k % 3) + dy * Math.floor(k / 3) + rand() / 64));
        };
        const buf = patch(axis(), axis()), [tu, tv] = tolerances(buf);
        for (const side of [-1, 1]) for (const offset of [-1e-10, 0, 1e-10]) {
            const u = buf.u[4] + side * (tu + offset), v = buf.v[4] - side * (tv + offset);
            const expected = buf.u.some((x, k) => Math.abs(x - u) <= tu && Math.abs(buf.v[k] - v) <= tv);
            assert.equal(query(buf, [u, v]), expected, `patch ${n}, side ${side}, offset ${offset}`);
        }
    }
});

test('a wrapped surface can accept interior hits in one pass and still recognises the other edge', () => {
    let reads = 0;
    const buf = patch(
        new Proxy(Array.from({ length: 9 }, (_, k) => 0.25 + (k % 3) / 16), {
            get(target, key) {
                reads++;
                return target[key];
            }
        }),
        Array.from({ length: 9 }, (_, k) => 0.8 + Math.floor(k / 3) / 16)
    );
    const hit = (uv, v) => onSurfaceAt(buf, identity, [0, 0, 0], { id: 7, uv, wrap: { v } });
    assert.equal(hit([0.31, 1.86], 'periodic'), true);
    assert.ok(reads <= 24, `${reads} reads for a wrapped interior hit`);
    assert.equal(hit([0.69, 1.86], 'flip'), true);
    assert.equal(hit([0.31, 0.01], 'periodic'), true);
    assert.equal(hit([0.31, 0.01], 'flip'), false);
    assert.equal(hit([0.69, 0.01], 'flip'), true);
});
