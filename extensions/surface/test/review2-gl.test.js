// Review fixes (round 2, fixer gl), Node unit tests: 16-bit indices on WebGL 1 (GLRT-6), the
// bound JSXGraph namespace (GLRT-4), the GL elements' own setAttribute keys (V3D-4) and the
// browser baseline check (CRIT-7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxMesh } from '../gl3d/glbox3d.js';
import { createRenderer } from '../gl3d/renderer.js';
import { sampleGraph, sampleParametric } from '../gl3d/mesh.js';
import { bindNamespace, namespace } from '../gl3d/namespace.js';
import { setOwnAttributes } from '../gl3d/view-ext.js';
import { missingFeatures, unsupportedMessage, refuse, BASELINE } from '../gl3d/support.js';
import { orbitKeys } from '../panel3d.js';
import { toViewAngles, fromViewAngles } from '../gl3d/view-ext.js';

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

test('GLRT-6: glbox3d emits 16-bit line and wall indices when the vertices fit', () => {
    const m = boxMesh(view, { x: -2, y: -1, floor: -3 }, 8);
    assert.ok(m.indices instanceof Uint16Array, 'line indices: ' + m.indices.constructor.name);
    assert.ok(m.triangles instanceof Uint16Array, 'wall indices: ' + m.triangles.constructor.name);
    assert.ok(m.indices.length > 0 && m.triangles.length === 18);
});

test('GLRT-6: WebGL 1 without OES_element_index_uint uploads a small Uint32Array as Uint16', () => {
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

test('GLRT-4: namespace() keeps the bound JSXGraph after another core replaced globalThis.JXG', () => {
    const saved = globalThis.JXG;
    try {
        const first = { GL3D: { toViewAngles, fromViewAngles } };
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

test('GLRT-4: orbitKeys mounted after a second core still rotates with the installed GL3D', () => {
    const saved = globalThis.JXG;
    try {
        bindNamespace({ GL3D: { toViewAngles, fromViewAngles } });
        globalThis.JXG = { boards: {} };
        const listeners = [],
            el = {
                addEventListener: (type, fn) => listeners.push([type, fn]),
                removeEventListener() {}
            },
            calls = [],
            view = {
                angles: toViewAngles({ azimuth: -0.55, elevation: 0.52 }),
                board: {},
                setView(az, elev) {
                    calls.push([az, elev]);
                }
            };
        orbitKeys(el, view);
        const keydown = listeners.find(([type]) => type === 'keydown')[1];
        let prevented = false;
        keydown({ key: 'ArrowLeft', target: el, preventDefault: () => (prevented = true) });
        assert.equal(prevented, true);
        assert.equal(calls.length, 1);
        const a = toViewAngles({ azimuth: -0.43, elevation: 0.52 });
        assert.ok(Math.abs(calls[0][0] - a.az) < 1e-12 && Math.abs(calls[0][1] - a.el) < 1e-12);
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

test('V3D-4: own keys stay on the 3D element, one board update, no warnings', () => {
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

test('CRIT-7: missingFeatures names the ES2022 built-ins and structuredClone', () => {
    assert.deepEqual(missingFeatures(globalThis), []);
    const old = { Object: {}, Array: { prototype: {} } };
    assert.deepEqual(missingFeatures(old), ['Object.hasOwn', 'Array.prototype.at', 'structuredClone']);
    assert.deepEqual(missingFeatures({ Object, Array }), ['structuredClone']);
    const message = unsupportedMessage(['structuredClone']);
    assert.match(message, /too old/);
    assert.ok(message.includes(BASELINE) && message.includes('structuredClone'));
});

test('CRIT-7: refuse() turns every exported function into one that throws the message', () => {
    const api = refuse({ mount: () => 1, Scene: { mount: () => 2, data: [1] }, data: { a: 1 } }, 'too old');
    assert.throws(() => api.mount(), /^Error: too old$/);
    assert.throws(() => api.Scene.mount(null), /too old/);
    assert.deepEqual(api.Scene.data, [1]);
    assert.deepEqual(api.data, { a: 1 });
    // A mount root shows the message as .sx-error[role=alert].
    const children = [],
        root = {
            nodeType: 1,
            get firstChild() {
                return children[0] || null;
            },
            removeChild: (c) => children.splice(children.indexOf(c), 1),
            appendChild: (c) => children.push(c),
            ownerDocument: {
                createElement: (tag) => ({ tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } })
            }
        };
    children.push({ old: true });
    assert.throws(() => api.Scene.mount(root, {}), /too old/);
    assert.equal(children.length, 1);
    assert.equal(children[0].className, 'sx-error');
    assert.equal(children[0].attrs.role, 'alert');
    assert.equal(children[0].textContent, 'too old');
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
