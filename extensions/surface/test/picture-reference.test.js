import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, diffs, layers, rim, smooth } from './pictures/ref.mjs';
import { PNG, picture } from './pictures/png.mjs';

test('a shared diagonal contributes once, with both winding orders and both surface orders', () => {
    const b64 = (a) => Buffer.from(a.buffer).toString('base64');
    function square(z, color, reversed) {
        return {
            opacity: 0.5,
            color,
            wire: { visible: false },
            pos: b64(new Float32Array([-1, -1, z, 1, -1, z, 1, 1, z, -1, 1, z])),
            par: b64(new Float32Array(8)),
            idx: b64(new Uint32Array(reversed ? [2, 1, 0, 3, 2, 0] : [0, 1, 2, 0, 2, 3]))
        };
    }
    const g = {
        w: 3,
        h: 3,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        d: [square(0.5, [0, 0, 1], false), square(-0.5, [1, 0, 0], true)]
    };
    const mask = new Uint8Array(9).fill(1);
    for (let i = 0; i < 2; i++) {
        const L = layers(g),
            { px, key } = compose(g, L);
        assert.deepEqual(
            L.map((a) => a.length),
            new Array(9).fill(2)
        );
        assert.deepEqual([...px.slice(16, 20)], [127.5, 0, 63.75, 191.25]);
        assert.equal(rim(key, 3, 3, 1)[4], 0);
        assert.deepEqual(smooth(g, mask), px);
        assert.deepEqual([...PNG(picture(g, px)).slice(12, 15)], [191, 64, 128]);
        assert.equal(diffs(px, new Uint8Array(36), 9)[4], 191.25);
        g.d.reverse();
    }
});
