/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// gl3d/projection.js and gl3d/colors.js against View3D states recorded in a browser
// (test/fixtures/views.json, written by test/fixtures/record-views.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    viewState,
    glMatrix,
    glMatrixFromView,
    applyMat,
    toScreen,
    cameraKey,
    depthRadius,
    MAX_DEPTH_FACTOR
} from '../gl3d/projection.js';
import { RAMP, rampColor, rampFloat32 } from '../gl3d/colors.js';

const VIEWS = JSON.parse(readFileSync(new URL('./fixtures/views.json', import.meta.url), 'utf8'));

const clone = (x) => JSON.parse(JSON.stringify(x));
const mul = (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0)));

// Transform the box analytically, adjusting the central camera distance by the
// ratio of displayed diagonals.
function withDisplayScale(state, S) {
    const s = clone(state),
        bb = s.bbox3D,
        d = bb.map((r) => r[1] - r[0]),
        c = bb.map((r) => (r[0] + r[1]) / 2),
        S0 = s.displayScale,
        T = S.map((v, k) => v * S0[k]),
        Q = [
            [1, 0, 0, 0],
            [c[0] * (1 - S[0]), S[0], 0, 0],
            [c[1] * (1 - S[1]), 0, S[1], 0],
            [c[2] * (1 - S[2]), 0, 0, S[2]]
        ];
    if (s.projection === 'central') {
        const M = s.matrix3D,
            r = M[0][0] + M[0][1] * c[0] + M[0][2] * c[1] + M[0][3] * c[2],
            diag = (sc) => Math.hypot(...d.map((v, k) => v * sc[k])),
            r2 = (r * diag(T)) / diag(S0),
            A3 = [-1, 0, 0, (20 + 8) / (8 - 20)]; // column 3 of core's clip matrix (zf = 20, zn = 8)
        for (let k = 0; k < 4; k++) M[k][0] += (r - r2) * A3[k];
    }
    s.matrix3D = mul(s.matrix3D, Q);
    s.matrix3DRotShift = mul(s.matrix3DRotShift, Q);
    s.displayScale = T;
    return s;
}

const corners = (state) => {
    const out = [];
    for (const z of state.bbox3D[2]) for (const y of state.bbox3D[1]) for (const x of state.bbox3D[0]) out.push([x, y, z]);
    return out;
};

test('fixture: 14 View3D states plus 2 boxAspect states', () => {
    assert.ok(VIEWS.length >= 16);
    assert.equal(VIEWS.filter((v) => v.state.projection === 'central').length >= 8, true);
    assert.equal(VIEWS.filter((v) => v.params.boxAspect).length >= 2, true);
});

test('glMatrix reproduces the SVG positions of point3d elements (≤ 1e-3 px)', () => {
    let worst = 0;
    for (const v of VIEWS) {
        const m = glMatrix(v.state),
            m64 = glMatrix(v.state, { float64: true });
        assert.ok(m instanceof Float32Array && m.length === 16);
        assert.ok(m64 instanceof Float64Array);
        v.points.forEach((p, i) => {
            for (const mat of [m, m64]) {
                const [sx, sy, wz] = toScreen(mat, p, v.state.W, v.state.H);
                const err = Math.hypot(sx - v.scr[i][0], sy - v.scr[i][1]);
                worst = Math.max(worst, err);
                assert.ok(err <= 1e-3, `${v.name} point ${i}: ${err} px`);
                assert.ok(wz >= 0 && wz <= 1, `${v.name} point ${i}: wz ${wz}`);
            }
        });
    }
    assert.ok(worst < 1e-3);
});

test('NDC z of every displayed-box corner lies in [−1, 1], also for z display scales 40 and 0.02', () => {
    for (const v of VIEWS) {
        const states = [v.state, withDisplayScale(v.state, [1, 1, 40]), withDisplayScale(v.state, [1, 1, 0.02])];
        for (const s of states) {
            const m = glMatrix(s);
            let lo = Infinity,
                hi = -Infinity;
            for (const p of corners(s)) {
                const q = applyMat(m, p);
                assert.ok(q[3] > 0, `${v.name} ${s.displayScale}: w ${q[3]}`);
                assert.ok(q[2] >= -1 && q[2] <= 1, `${v.name} ${s.displayScale}: ndc z ${q[2]}`);
                lo = Math.min(lo, q[2]);
                hi = Math.max(hi, q[2]);
            }
            // Parallel: |ndc z| ≤ 1/1.01, the 1 % margin of R.
            if (s.projection === 'parallel') assert.ok(Math.max(-lo, hi) <= 1 / 1.01 + 1e-6, `${v.name}`);
        }
    }
});

test('depth radius uses the displayed box', () => {
    const s = VIEWS.find((v) => v.name === 'parallel default').state;
    const d = s.bbox3D.map((r) => r[1] - r[0]);
    assert.equal(depthRadius(s), 1.01 * 0.5 * Math.hypot(...d));
    const big = withDisplayScale(s, [1, 1, 40]);
    assert.ok(Math.abs(depthRadius(big) - 1.01 * 0.5 * Math.hypot(d[0], d[1], 40 * d[2])) < 1e-9);
});

test('a display-scaled state projects (x, y) like the unscaled state projects the displayed point', () => {
    for (const v of VIEWS.filter((e) => e.state.projection === 'parallel' && !e.params.boxAspect)) {
        const S = [1, 1.7, 0.3],
            s2 = withDisplayScale(v.state, S),
            c = v.state.bbox3D.map((r) => (r[0] + r[1]) / 2);
        for (const p of v.points) {
            const shown = p.map((x, k) => c[k] + S[k] * (x - c[k]));
            const a = toScreen(glMatrix(s2, { float64: true }), p, v.state.W, v.state.H),
                b = toScreen(glMatrix(v.state, { float64: true }), shown, v.state.W, v.state.H);
            assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9);
        }
    }
});

test('NDC-z order is the reverse of the zIndex order (nearer = smaller depth)', () => {
    const scaled = VIEWS.flatMap((v) => [v, { ...v, state: withDisplayScale(v.state, [1, 1, 40]), scaled: true }]);
    for (const v of scaled) {
        const m = glMatrix(v.state, { float64: true }),
            ndc = v.points.map((p) => applyMat(m, p)[2]),
            zi = v.scaled
                ? v.points.map((p) => {
                      const D = v.state.matrix3DRotShift[3];
                      return D[0] + D[1] * p[0] + D[2] * p[1] + D[3] * p[2];
                  })
                : v.zIndex;
        for (let i = 0; i < zi.length; i++)
            for (let j = 0; j < zi.length; j++)
                if (zi[i] > zi[j] + 1e-9) assert.ok(ndc[i] < ndc[j], `${v.name}: ${i} vs ${j}`);
    }
});

test('the recorded zIndex is the depth row of matrix3DRotShift', () => {
    for (const v of VIEWS) {
        const D = v.state.matrix3DRotShift[3];
        v.points.forEach((p, i) => {
            assert.ok(Math.abs(D[0] + D[1] * p[0] + D[2] * p[1] + D[3] * p[2] - v.zIndex[i]) < 1e-9);
        });
    }
});

test('applyMat and toScreen conventions', () => {
    const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    assert.deepEqual(applyMat(I, [0.5, -0.25, 0.75]), [0.5, -0.25, 0.75, 1]);
    // NDC (−1, 1) is the top-left corner, (1, −1) the bottom-right; wz = (ndcZ + 1) / 2.
    assert.deepEqual(toScreen(I, [-1, 1, -1], 200, 100), [0, 0, 0]);
    assert.deepEqual(toScreen(I, [1, -1, 1], 200, 100), [200, 100, 1]);
    assert.deepEqual(toScreen(I, [0, 0, 0], 200, 100), [100, 50, 0.5]);
    // Behind the camera (w ≤ 0): no screen position.
    const behind = new Float32Array(I);
    behind[15] = -1;
    assert.ok(toScreen(behind, [0, 0, 0], 200, 100).every(Number.isNaN));
});

// A minimal object with the View3D/Board fields viewState reads.
function mockView(state, extra = {}) {
    return {
        camera() {
            // The viewport is already folded into the camera matrix.
            return {
                projection: state.projection,
                matrix: clone(this.matrix3D),
                box: clone(this.bbox3D),
                pixels: {
                    width: state.W, height: state.H,
                    originX: state.ox, originY: state.oy,
                    unitX: state.unitX, unitY: state.unitY
                }
            };
        },
        matrix3D: clone(state.matrix3D),
        bbox3D: clone(state.bbox3D),
        board: {
            canvasWidth: state.W,
            canvasHeight: state.H,
            unitX: state.unitX,
            unitY: state.unitY,
            origin: { scrCoords: [1, state.ox, state.oy] },
            containerObj: { ownerDocument: { defaultView: { devicePixelRatio: state.dpr } } }
        },
        ...extra
    };
}

test('viewState reads a View3D and glMatrixFromView = glMatrix(viewState(view))', () => {
    for (const v of VIEWS) {
        const S = v.state.displayScale;
        const view = mockView(v.state, S.some((x) => x !== 1) ? { getDisplayScale: () => S.slice() } : {});
        const s = viewState(view);
        assert.deepEqual(s, v.state);
        assert.deepEqual(glMatrixFromView(view), glMatrix(v.state));
        // a snapshot: later changes of the view do not leak into it
        view.matrix3D[1][1] += 1;
        assert.notDeepEqual(viewState(view).matrix3D, s.matrix3D);
    }
    // No window: dpr 1. Large devicePixelRatio is capped at 2.
    const s = VIEWS[0].state;
    const view = mockView(s);
    view.board.containerObj = null;
    assert.equal(viewState(view).dpr, 1);
    view.board.containerObj = { ownerDocument: { defaultView: { devicePixelRatio: 3 } } };
    assert.equal(viewState(view).dpr, 2);
    assert.deepEqual(viewState(mockView(s)).displayScale, [1, 1, 1]);
});

test('cameraKey changes iff an input changes', () => {
    const base = VIEWS.find((v) => v.name === 'central az=1.0 el=0.5 bank=0.6').state;
    const k0 = cameraKey(base, 'v1');
    assert.equal(typeof k0, 'string');
    assert.equal(cameraKey(clone(base), 'v1'), k0);
    assert.notEqual(cameraKey(base, 'v2'), k0);
    assert.notEqual(cameraKey(base), k0);
    const bounds = { ...base, dataBounds: clone(base.bbox3D) };
    assert.notEqual(cameraKey(bounds, 'v1'), k0);
    const p = clone(base);
    p.projection = 'parallel';
    assert.notEqual(cameraKey(p, 'v1'), k0);
    // Every number of the state, nudged by one unit in the last place.
    const nudge = (x) => (x === 0 ? Number.MIN_VALUE : x * (1 + Number.EPSILON));
    let count = 0;
    const visit = (obj, path) => {
        for (const key of Object.keys(obj)) {
            const val = obj[key];
            if (typeof val === 'number') {
                const s = clone(base);
                let o = s;
                for (const k of path) o = o[k];
                o[key] = nudge(val);
                assert.notEqual(cameraKey(s, 'v1'), k0, [...path, key].join('.'));
                count++;
            } else if (val && typeof val === 'object') visit(val, [...path, key]);
        }
    };
    visit(base, []);
    // Two 4×4 matrices, three box pairs, three scales and seven pixel values.
    assert.equal(count, 2 * 16 + 6 + 3 + 7);
    // The same values in a fresh object give the same key; swapping two values does not.
    const sw = clone(base);
    [sw.W, sw.H] = [sw.H, sw.W];
    assert.notEqual(cameraKey(sw, 'v1'), k0);
    const keys = new Set(VIEWS.map((v) => cameraKey(v.state)));
    assert.equal(keys.size, VIEWS.length);
});

// colors.js --------------------------------------------------------------------------------

function referenceColor(t) {
    const colors = [
        [66, 62, 153],
        [51, 125, 194],
        [39, 181, 178],
        [154, 215, 139],
        [255, 200, 72]
    ];
    const v = Math.max(0, Math.min(4, t * 4)),
        i = Math.min(3, Math.floor(v));
    return colors[i].map((a, k) => Math.round(a + (colors[i + 1][k] - a) * (v - i)));
}

test('rampColor interpolates and clamps the five colour stops', () => {
    for (let i = -100; i <= 1100; i++) assert.deepEqual(rampColor(i / 1000), referenceColor(i / 1000));
    for (let i = 0; i <= 255; i++) assert.deepEqual(rampColor(i / 255), referenceColor(i / 255));
    assert.deepEqual(rampColor(0), [66, 62, 153]);
    assert.deepEqual(rampColor(1), [255, 200, 72]);
    assert.deepEqual(rampColor(Infinity), [255, 200, 72]);
    assert.deepEqual(rampColor(-Infinity), [66, 62, 153]);
    assert.deepEqual(rampColor(NaN), [66, 62, 153]);
});

test('RAMP and rampFloat32', () => {
    assert.deepEqual(
        RAMP.map((c) => [...c]),
        [
            [66, 62, 153],
            [51, 125, 194],
            [39, 181, 178],
            [154, 215, 139],
            [255, 200, 72]
        ]
    );
    assert.ok(Object.isFrozen(RAMP) && Object.isFrozen(RAMP[0]));
    const f = rampFloat32();
    assert.ok(f instanceof Float32Array && f.length === 15);
    RAMP.flat().forEach((c, i) => assert.equal(f[i], Math.fround(c / 255)));
    assert.notEqual(rampFloat32(), f); // a fresh array each time
});

// Clipping to the box diagonal alone can cut a surface as the camera turns.
test('the depth range covers drawn data outside the box, up to a cap', () => {
    for (const v of VIEWS) {
        const s = v.state,
            b = s.bbox3D,
            d = b.map((r) => r[1] - r[0]),
            // A bowl rising 2.5 box heights above the top, as z = 0.6(x² + y²) in [−2, 2]² × [−1, 1].
            data = [b[0].slice(), b[1].slice(), [b[2][0], b[2][1] + 2.5 * d[2]]],
            withData = { ...s, dataBounds: data },
            m = glMatrix(withData, { float64: true });
        assert.ok(depthRadius(withData) > depthRadius(s), v.name);
        for (const x of data[0])
            for (const y of data[1])
                for (const z of data[2]) {
                    const q = applyMat(m, [x, y, z]);
                    // Central projection: a point behind (or at) the camera is never drawn.
                    if (s.projection === 'central' && !(q[3] > 0.05 * applyMat(m, b.map((r) => (r[0] + r[1]) / 2))[3])) continue;
                    assert.ok(q[3] > 0 && q[2] >= -1 && q[2] <= 1, `${v.name}: ndc z ${q[2]} at ${[x, y, z]}`);
                }
        // The box alone keeps its radius; data inside the box changes nothing.
        assert.equal(depthRadius({ ...s, dataBounds: b.map((r) => r.slice()) }), depthRadius(s));
        // A pole at 1e10 is capped.
        const pole = { ...s, dataBounds: [b[0].slice(), b[1].slice(), [b[2][0], 1e10]] };
        assert.ok(depthRadius(pole) <= MAX_DEPTH_FACTOR * depthRadius(s) * (1 + 1e-12), v.name);
        // The key changes with the data bounds.
        assert.notEqual(cameraKey(withData), cameraKey(s));
    }
});

test('viewState reads the data bounds of the view’s GL layer', () => {
    const s = VIEWS[0].state,
        bounds = [
            [-1, 1],
            [-1, 1],
            [-1, 9]
        ];
    const view = mockView(s, { _glLayer: { destroyed: false, dataBounds: () => bounds } });
    assert.deepEqual(viewState(view).dataBounds, bounds);
    assert.equal(viewState(mockView(s, { _glLayer: { destroyed: true, dataBounds: () => bounds } })).dataBounds, undefined);
    assert.equal(viewState(mockView(s, { _glLayer: { destroyed: false, dataBounds: () => null } })).dataBounds, undefined);
});
