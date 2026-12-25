/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxMesh } from '../gl3d/glbox3d.js';
import { createRenderer } from '../gl3d/renderer.js';
import { sampleGraph, sampleParametric } from '../gl3d/mesh.js';
import { bindNamespace, namespace } from '../gl3d/namespace.js';
import { setOwnAttributes } from '../gl3d/view-ext.js';
// A WebGL 1 context stub without OES_element_index_uint: every call succeeds, bufferData is
// recorded, constants are numbers.
function webgl1Stub() {
    const uploads = [],
        base = {
            ELEMENT_ARRAY_BUFFER: 34963,
            ARRAY_BUFFER: 34962,
            UNSIGNED_SHORT: 5123,
            UNSIGNED_INT: 5125,
            bufferData(target, data) {
                uploads.push({ target, data });
            },
            getExtension: () => null,
            getShaderParameter: () => true,
            getProgramParameter: (p, name) => (name === base.LINK_STATUS ? true : 0),
            getParameter: () => [1, 1],
            isContextLost: () => false,
            createBuffer: () => ({}),
            createShader: () => ({}),
            createProgram: () => ({}),
            LINK_STATUS: 35714
        };
    const gl = new Proxy(base, {
        get(target, key) {
            if (key in target) return target[key];
            if (typeof key === 'string' && /^[A-Z0-9_]+$/.test(key)) return 1;
            return () => undefined;
        }
    });
    return { gl, uploads };
}

const view = {
    bbox3D: [
        [-2, 2],
        [-1, 1],
        [-3, 3]
    ]
};

test('glbox3d emits 16-bit line and wall indices when the vertices fit', () => {
    const m = boxMesh(view, { x: -2, y: -1, floor: -3 }, 8);
    assert.ok(m.indices instanceof Uint16Array, 'line indices: ' + m.indices.constructor.name);
    assert.ok(m.triangles instanceof Uint16Array, 'wall indices: ' + m.triangles.constructor.name);
    assert.ok(m.indices.length > 0 && m.triangles.length === 18);
});

test('WebGL 1 without OES_element_index_uint uploads a small Uint32Array as Uint16', () => {
    const { gl, uploads } = webgl1Stub(),
        r = createRenderer(gl, { webgl2: false, derivatives: true });
    const drawable = {
        version: 1,
        kind: 'lines',
        mesh: () => ({
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]),
            indices: Uint32Array.of(0, 1, 1, 2),
            triangles: Uint32Array.of(0, 1, 2)
        })
    };
    const rec = r.upload(drawable);
    const index = uploads.filter((u) => u.target === gl.ELEMENT_ARRAY_BUFFER).map((u) => u.data);
    assert.equal(index.length, 2);
    for (const data of index) assert.ok(data instanceof Uint16Array, data.constructor.name);
    assert.deepEqual([...index[0]], [0, 1, 1, 2]);
    assert.equal(rec.indexType, gl.UNSIGNED_SHORT);
    assert.equal(rec.fillType, gl.UNSIGNED_SHORT);
    // Unlike WebGL 2, WebGL 1 has no fixed restart marker at the largest Uint16.
    const last = r.upload({ ...drawable, mesh: () => ({
        positions: new Float32Array(3 * 65536), indices: Uint32Array.of(65534, 65535)
    }) });
    assert.equal(last.indexType, gl.UNSIGNED_SHORT);
    // Indices that do not fit 16 bits still need the extension.
    const big = { ...drawable, version: 2, mesh: () => ({ positions: new Float32Array(3), indices: Uint32Array.of(0, 70000) }) };
    assert.throws(() => r.upload(big), /32-bit indices need WebGL2 or OES_element_index_uint/);
});

test('namespace() keeps the bound JSXGraph after another core replaced globalThis.JXG', () => {
    const saved = globalThis.JXG;
    try {
        const first = { GL3D: {} };
        globalThis.JXG = first;
        bindNamespace(first);
        // A second jsxgraphcore.js: a fresh namespace without GL3D.
        globalThis.JXG = { boards: {} };
        assert.equal(namespace(), first);
        bindNamespace(null);
        assert.equal(namespace(), first, 'binding nothing keeps the namespace');
    } finally {
        globalThis.JXG = saved;
    }
});

// A 3D element stub with a hook curve that only knows `visible` and `layer`, as JSXGraph's
// element.js setAttribute: unknown keys warn, every call ends with a board update.
function elementStub() {
    const log = { warnings: [], updates: 0, forwarded: [] },
        board = {
            update: () => {
                log.updates++;
            }
        },
        curve = {
            visProp: { visible: true, layer: 1 },
            setAttribute(attrs) {
                log.forwarded.push(Object.keys(attrs));
                for (const k of Object.keys(attrs)) {
                    const key = k.toLowerCase();
                    if (key in this.visProp) this.visProp[key] = attrs[k];
                    else log.warnings.push(key);
                }
                board.update();
            }
        },
        el = {
            board,
            visProp: {},
            element2D: curve,
            _set(key, value) {
                this.visProp[key.toLowerCase()] = value;
            }
        };
    return { el, log };
}

test('own keys stay on the 3D element, one board update, no warnings', () => {
    const { el, log } = elementStub(),
        own = new Set(['colormap', 'colorrange', 'backcolor', 'seam']);
    setOwnAttributes(el, [{ colorMap: 'ramp', colorRange: 'auto', backColor: null, seam: 'none' }], own);
    assert.deepEqual(log.warnings, []);
    assert.equal(log.updates, 1);
    assert.deepEqual(log.forwarded, []);
    assert.deepEqual(el.visProp, { colormap: 'ramp', colorrange: 'auto', backcolor: null, seam: 'none' });
    // Curve keys still reach the hook curve; strings and pairs are accepted as in core.
    setOwnAttributes(el, [{ visible: false, resolution: 32 }, 'seam: auto', ['layer', 3]], new Set(['resolution', 'seam']));
    assert.deepEqual(log.warnings, []);
    assert.equal(el.visProp.resolution, 32);
    assert.equal(el.visProp.seam, 'auto');
    assert.equal(el.element2D.visProp.visible, false);
    assert.equal(el.element2D.visProp.layer, 3);
    assert.deepEqual(log.forwarded, [['visible', 'layer']]);
    assert.equal(log.updates, 2);
});

test('a translucent travelling wave keeps its winding through all frames', () => {
    const { gl } = webgl1Stub();
    const renderer = createRenderer(gl, { webgl2: false, derivatives: true });
    const wave = {
        kind: 'surface',
        opacity: 0.5,
        mesh: () => sampleGraph((x) => 1.2 * Math.sin(2 * x + wave.version / 10), [-3, 3], [-3, 3], { nu: 96 })
    };
    for (wave.version = 0; wave.version < 60; wave.version++) {
        assert.equal(renderer.upload(wave).inward, false, 'frame ' + wave.version);
    }
});

test('box line width respects the portable one device pixel limit', () => {
    const { gl } = webgl1Stub();
    const widths = [];
    gl.lineWidth = (width) => widths.push(width);
    const renderer = createRenderer(gl, { webgl2: false, derivatives: true });
    const box = {
        kind: 'lines', version: 1,
        mesh: () => boxMesh(view, { x: -2, y: -1, floor: -3 }, 8),
        style: () => ({ lineWidth: 3 })
    };
    renderer.drawColor({ drawables: [box], dpr: 2 }, new Float32Array(16), 640, 480);
    assert.deepEqual(widths, [1]);
});

test('bodies with an opening keep the drawing order of closed bodies', () => {
    const { gl } = webgl1Stub();
    const renderer = createRenderer(gl, { webgl2: false, derivatives: true });
    const inward = (to, side) => renderer.upload({
        kind: 'surface', version: 1, opacity: 0.5,
        mesh: () => sampleParametric((u, v) => Math.cos(u) * Math.sin(v), (u, v) => side * Math.sin(u) * Math.sin(v),
            (u, v) => Math.cos(v), [0, to], [0, Math.PI], { nu: 48 })
    }).inward;
    for (const to of [2 * Math.PI, 6, 5]) assert.deepEqual([inward(to, 1), inward(to, -1)], [true, false], 'u up to ' + to);
});

test('a solid graph in a larger woven grid does not copy its old vertex colours', () => {
    const { gl } = webgl1Stub(),
        bound = new Map(),
        matrix = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    // Add WebGL 2 copies to the stub and check both byte ranges.
    let copies = 0;
    gl.COPY_READ_BUFFER = 36662;
    gl.COPY_WRITE_BUFFER = 36663;
    gl.bindBuffer = (target, buffer) => bound.set(target, buffer);
    gl.bufferData = (target, data) => {
        bound.get(target).bytes = data.byteLength ?? data;
    };
    gl.copyBufferSubData = (src, dst, read, write, bytes) => {
        copies++;
        assert.ok(read + bytes <= bound.get(src).bytes, 'reading ' + bytes + ' bytes from ' + bound.get(src).bytes);
        assert.ok(write + bytes <= bound.get(dst).bytes);
    };
    const renderer = createRenderer(gl, { webgl2: true }),
        graph = (f, n) => sampleGraph(f, [-1, 1], [-1, 1], { nu: n }),
        bowl = (x, y) => x * x + y * y - 0.5,
        draw = (...drawables) => renderer.drawColor({ drawables }, matrix, 80, 80);
    let mesh = graph((x) => x, 2), style = { colors: new Float32Array(mesh.positions.length) };
    const a = { id: 1, version: 1, kind: 'surface', opacity: 0.5, mesh: () => mesh, style: () => style };
    draw(a);
    style = { color: [1, 0, 0] };
    draw(a);
    mesh = graph(bowl, 4);
    a.version++;
    const dome = graph((x, y) => -bowl(x, y), 4),
        blue = { colors: new Float32Array(dome.positions.length) },
        b = { ...a, id: 2, mesh: () => dome, style: () => blue };
    draw(a, b);
    assert.ok(copies > 0, 'the two curved graphs share one draw');
    renderer.destroy();
});
