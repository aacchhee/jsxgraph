/* global JXG */
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, page, skipUnlessPlaywright } from './helpers.js';

async function open(t, mode) {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent('<div id="b" style="width:400px;height:400px"></div><canvas id="out"></canvas>');
    if (mode !== 'webgl2')
        await p.evaluate((mode) => {
            const get = HTMLCanvasElement.prototype.getContext,
                ext = WebGLRenderingContext.prototype.getExtension;
            HTMLCanvasElement.prototype.getContext = function (name, ...args) {
                if (name === 'webgl2' || (mode === 'cpu' && name.includes('webgl'))) return null;
                return get.call(this, name, ...args);
            };
            WebGLRenderingContext.prototype.getExtension = function (name) {
                return name === 'OES_element_index_uint' ? null : ext.call(this, name);
            };
        }, mode);
    for (const name of ['jsxgraphcore', 'jsxgraph-gl3d'])
        await p.addScriptTag({ path: join(ROOT, 'distrib', name + '.js') });
    await p.evaluate(() => {
        const b = JXG.JSXGraph.initBoard('b', {
            boundingbox: [-1.6, 1.6, 1.6, -1.6],
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
        const v = JXG.GL3D.createSurfaceView(b, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        window.scene = {
            b,
            v,
            l: v.glLayer(),
            quad: [
                [-0.75, -0.75, 0, 0.75, -0.75, 0, 0.75, 0.75, 0, -0.75, 0.75, 0],
                [
                    [0, 1, 2],
                    [0, 3, 2]
                ]
            ]
        };
    });
    await p.waitForFunction(() => window.scene.l.mode !== 'pending');
    assert.equal(await p.evaluate(() => window.scene.l.mode), mode);
    return p;
}

for (const mode of ['webgl2', 'webgl1', 'cpu']) {
    test(mode + ' mesh updates earlier overlays on the same frame and survives invalid input', async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const p = await open(t, mode);
        const results = await p.evaluate(async () => {
            const { b, v, l, quad } = window.scene,
                warnings = [];
            JXG.warn = (message) => warnings.push(message);
            const occlusion = { hide: true };
            const line = v.create(
                'line3d',
                [
                    [-1, 0, -0.25],
                    [1, 0, -0.25]
                ],
                { occlusion }
            );
            const curve = v.create('curve3d', [(t) => [t, 0.01, -0.25], [-1, 1]], { occlusion });
            const point = v.create('point3d', [0.1, 0.1, -0.25], { occlusion });
            const n = b.objectsList.length;
            let z = 0;
            const mesh = v.create('glmesh3d', quad, {
                fillOpacity: 0.25,
                shift: () => [0, 0, z],
                fillColor: 'rgba(255,0,0,0.2)'
            });
            await Promise.resolve();
            const svg = mesh._poly?.faces[0].element2D.rendNode.getAttribute('fill');
            const hidden = () => [line.occlusionStats.anyHidden, curve.occlusionStats.anyHidden, point.occluded];
            b.update();
            const behind = hidden();
            z = -0.5;
            b.update();
            const front = hidden();
            mesh.setAttribute({ angle: 181 });
            mesh.setAttribute({ angle: 30 });
            let rejected = false;
            try {
                mesh.setData([quad[0], [[1, 2, 99]]]);
            } catch {
                rejected = true;
            }
            const hit = v.pick([202, 190], { element: mesh });
            v.removeObject(mesh);
            await Promise.resolve();
            return {
                behind,
                front,
                svg,
                rejected,
                opacity: warnings.filter((x) => x.includes('fillOpacity')).length,
                hits: [hit.xyz[2], hit.triangle === hit.face],
                stuck: b.inUpdate,
                left: b.objectsList.length - n,
                gone: l.destroyed
            };
        });
        assert.deepEqual(results.behind, [true, true, true]);
        assert.deepEqual(results.front, [false, false, false]);
        assert.deepEqual(results.hits, [-0.5, true]);
        assert.ok(results.rejected && results.gone && !results.stuck);
        assert.equal(results.left, 0);
        assert.equal(results.opacity, 1);
        if (mode === 'cpu') assert.equal(results.svg, 'rgb(255,0,0)');
        assert.deepEqual(p.errors, []);
    });
}

test('WebGL 1 splits large batches and picks high triangle numbers without uint indices', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'webgl1');
    const result = await p.evaluate(() => {
        const { v, l, b } = window.scene;
        const n = 200,
            vertices = new Float32Array(3 * (n + 1) ** 2),
            faces = new Uint32Array(6 * n * n);
        for (let i = 0; i <= n; i++)
            for (let j = 0; j <= n; j++) {
                const a = i * (n + 1) + j,
                    c = a + n + 1;
                vertices.set([(2 * i) / n - 1, (2 * j) / n - 1, 0], 3 * a);
                if (i < n && j < n) faces.set([a, c, a + 1, c, a + 1, c + 1], 6 * (i * n + j));
            }
        const batches = [],
            draw = l.gl.drawArrays.bind(l.gl);
        l.gl.drawArrays = (mode, start, count) => {
            batches.push(count);
            draw(mode, start, count);
        };
        const mesh = v.create('glmesh3d', [vertices, faces], { shading: 'smooth' });
        l.setMotion(true);
        b.update();
        l.setMotion(false);
        b.update();
        const version = mesh.version;
        let largest = 0;
        for (let x = 100; x <= 300; x += 20)
            for (let y = 100; y <= 300; y += 20) {
                const hit = v.pick([x + 0.5, y + 0.5]);
                if (!hit || hit.xyz[2] !== 0) throw Error('miss');
                largest = Math.max(largest, hit.triangle);
            }
        return [largest, Math.max(...batches), l.depth().source, mesh.version - version, l.gl.getError()];
    });
    assert.ok(result[0] > 65535);
    assert.deepEqual(result.slice(1), [65535, 'gpu', 0, 0]);
    assert.deepEqual(p.errors, []);
});

test('SVG fallback counts real clipped triangles, then switches to an outline once', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'cpu');
    const result = await p.evaluate(async () => {
        const { v, b } = window.scene,
            vertices = [],
            faces = [],
            warnings = [];
        JXG.warn = (s) => warnings.push(s);
        for (let i = 0; i < 151; i++) {
            const y = i / 151 - 0.5;
            vertices.push([1, y, 0], [0, y + 0.005, 0], [2, y + 0.005, 0]);
            faces.push([3 * i, 3 * i + 1, 3 * i + 2]);
        }
        const m = v.create('glmesh3d', [vertices, faces]);
        await Promise.resolve();
        const small = m._poly.faces.length;
        m.setData([vertices, faces.concat(faces)]);
        b.update();
        await Promise.resolve();
        b.update();
        return [
            small,
            !!m._poly,
            m.element2D.dataX.length,
            warnings.filter((s) => s.includes('Showing bounds')).length
        ];
    });
    assert.deepEqual(result, [151, false, 36, 1]);
    assert.deepEqual(p.errors, []);
});

test('two mesh views export and print, lose and restore one context independently', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'webgl2');
    await p.evaluate(() => {
        const { b, v, quad } = window.scene;
        const second = JXG.GL3D.createSurfaceView(b, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        window.scene.other = second.glLayer();
        window.scene.first = v.create('glmesh3d', quad, { lighting: false, fillColorArray: ['red', 'blue'] });
        second.create('glmesh3d', quad, { fillColor: 'green' });
    });
    await p.waitForFunction(() => window.scene.other.live);
    const exported = await p.evaluate(async () => {
        const { b, l, other } = window.scene,
            layers = [l, other];
        const svg = atob(b.renderer.dumpToDataURI().split(',')[1]);
        const images = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('image');
        const count = Array.from(images).filter((node) =>
            layers.some((layer) => node.getAttribute('href') === layer.snapshotURL)
        ).length;
        await b.renderer.dumpToCanvas('out', 400, 400);
        const alpha = document.getElementById('out').getContext('2d').getImageData(200, 200, 1, 1).data[3];
        window.dispatchEvent(new Event('beforeprint'));
        await Promise.all(layers.map((x) => x.img.decode()));
        const visible = layers.every((x) => !x.img.hidden && x.img.src.startsWith('data:image/png'));
        window.dispatchEvent(new Event('afterprint'));
        return [count, alpha, visible];
    });
    assert.deepEqual(exported, [2, 255, true]);
    await p.evaluate(() => {
        const scene = window.scene;
        scene.ext = scene.l.gl.getExtension('WEBGL_lose_context');
        scene.ext.loseContext();
    });
    await p.waitForFunction(() => window.scene.l.mode === 'lost' && !!window.scene.first._poly);
    await p.evaluate(() => window.scene.ext.restoreContext());
    await p.waitForFunction(() => window.scene.l.live && !window.scene.first._poly);
    assert.deepEqual(
        await p.evaluate(() => {
            const { v, l, other, first } = window.scene;
            return [other.live, l.snapshot().startsWith('data:image/png'), v.pick([200, 200]).element === first];
        }),
        [true, true, true]
    );
    assert.deepEqual(p.errors, []);
});

test('reversed faces take equal light and a concave crease survives the fill', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'webgl2');
    const result = await p.evaluate(() => {
        const { v, l, quad } = window.scene,
            gl = l.gl;
        const m = v.create('glmesh3d', quad, { fillColor: '#0044cc', strokeColor: 'red', edges: true });
        function read(x, y) {
            const data = new Uint8Array(4);
            gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
            return Array.from(data);
        }
        l.render();
        const a = read(200, 160),
            b = read(200, 240);
        m.setData([
            [
                [-0.75, -0.75, 0.6],
                [-0.75, 0.75, 0.6],
                [0, 0.75, 0],
                [0, -0.75, 0],
                [0.75, -0.75, 0.6],
                [0.75, 0.75, 0.6]
            ],
            [
                [0, 1, 2],
                [2, 3, 0],
                [2, 3, 4],
                [4, 5, 2]
            ]
        ]);
        l.render();
        const crease = Math.max(read(199, 190)[0], read(200, 190)[0]);
        m.setAttribute({ angle: 120 });
        l.render();
        return { a, b, crease, flat: Math.max(read(199, 190)[0], read(200, 190)[0]) };
    });
    assert.deepEqual(result.a, result.b);
    assert.ok(result.a[2] > 160 && result.a[3] === 255);
    assert.ok(result.crease > 80 && result.flat === 0);
    assert.deepEqual(p.errors, []);
});

test('uniform mesh colours and lighting reuse geometry and GPU buffers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'webgl2');
    const result = await p.evaluate(() => {
        const { v, l, quad } = window.scene, gl = l.gl;
        const m = v.create('glmesh3d', quad, { fillColor: 'red' });
        l.render();
        const original = m.mesh(), upload = gl.bufferData.bind(gl);
        let uploads = 0;
        gl.bufferData = (...args) => {
            uploads++;
            return upload(...args);
        };
        m.setAttribute({ fillColor: 'blue', strokeColor: 'green', lighting: false });
        l.render();
        const pixel = new Uint8Array(4);
        gl.readPixels(200, 160, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const uniform = [original === m.mesh(), uploads, ...pixel];
        m.setAttribute({ fillColorArray: ['red', 'red'] });
        l.render();
        gl.readPixels(200, 160, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const palette = [original === m.mesh(), ...pixel];
        m.setAttribute({ fillColorArray: [] });
        l.render();
        gl.readPixels(200, 160, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        m.setAttribute({ shift: [0, 0, 0.1] });
        return [uniform, palette, [...pixel], original !== m.mesh()];
    });
    assert.deepEqual(result, [[true, 0, 0, 0, 255, 255], [true, 255, 0, 0, 255], [0, 0, 255, 255], true]);
    assert.deepEqual(p.errors, []);
});

test('native mesh faces distinguish the sides of a cube without changing layers', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, 'cpu');
    const result = await p.evaluate(async () => {
        const { v } = window.scene;
        const vertices = Array.from({ length: 8 }, (_, i) => [1, 2, 4].map((k) => (i & k ? 0.5 : -0.5)));
        const faces = [
            [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]
        ];
        const m = v.create('glmesh3d', [vertices, faces], { fillColor: 'red' });
        await Promise.resolve();
        const colours = () => new Set(m._poly.faces.map((f) => f.element2D.rendNode.getAttribute('fill'))).size;
        const lit = colours(), layer = m._poly.faces[0].element2D.visProp.layer;
        m.setAttribute({ lighting: false });
        await Promise.resolve();
        return [lit, colours(), layer, m._poly.faces[0].element2D.visProp.layer];
    });
    assert.equal(result[0], 3);
    assert.equal(result[1], 1);
    assert.equal(result[2], result[3]);
    assert.deepEqual(p.errors, []);
});
