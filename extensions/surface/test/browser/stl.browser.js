/* global view, plane, board, mesh */
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve, skipUnlessPlaywright } from './helpers.js';

async function viewer(t) {
    const server = await serve(), browser = await launch();
    t.after(() => server.close());
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/stl.html');
    await p.waitForFunction(() => view.glLayer().mode !== 'pending');
    return p;
}

test('the cutting sheet respects mesh depth and its four sides follow the height slider', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await viewer(t);
    const result = await p.evaluate(() => {
        const layer = view.glLayer(), gl = layer.gl;
        const outlines = Object.values(board.objects).filter((el) => el.elType === 'line3d' && el.occlusionStats);
        const hidden = outlines.filter((el) => el.occlusionStats.anyHidden).length;
        view.setView(0, Math.PI / 2);
        const slider = document.getElementById('height');
        function read(z) {
            slider.value = z;
            slider.dispatchEvent(new Event('input'));
            layer.render();
            const pixel = new Uint8Array(4);
            gl.readPixels(Math.floor(gl.drawingBufferWidth * 0.68), Math.floor(gl.drawingBufferHeight / 2),
                1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return [...pixel];
        }
        const below = read(-0.8), above = read(0.8);
        document.getElementById('plane').click();
        const off = read(0.8);
        return { type: plane.elType, count: outlines.length, hidden, below, above, off };
    });
    assert.equal(result.type, 'glsurface3d');
    assert.equal(result.count, 5);
    assert.ok(result.hidden >= 2);
    assert.deepEqual(result.below, result.off);
    assert.notDeepEqual(result.above, result.off);
    assert.deepEqual(p.errors, []);
});

test('local STL loads recover after errors, dragging does not pick and Ctrl + arrows rotate', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await viewer(t);
    const facet = (points) => 'solid s\nfacet normal 0 0 1\nouter loop\n' +
        points.map((x) => 'vertex ' + x + ' 0\n').join('') + 'endloop\nendfacet\nendsolid s\n';
    const a = facet(['0 0', '1 0', '1 1']), b = facet(['0 0', '1 1', '0 1']);
    const load = (name, data) => p.locator('#file').setInputFiles({
        name, mimeType: 'model/stl', buffer: Buffer.from(data)
    });
    await load('one.stl', a);
    await p.waitForFunction(() => document.getElementById('name').textContent === 'one.stl');
    await load('broken.stl', 'solid s\nfacet\nvertex NaN 0 0\nendsolid s');
    await p.waitForFunction(() => document.getElementById('error').textContent);
    assert.equal(await p.locator('#name').textContent(), 'one.stl');
    await load('two.stl', a + b);
    await p.waitForFunction(() => document.getElementById('name').textContent === 'two.stl');
    assert.equal(await p.evaluate(() => mesh.mesh().triangle.length), 2);
    assert.equal(await p.locator('#error').textContent(), '');
    const box = await p.locator('#board').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await p.mouse.move(x - 60, y);
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 6 });
    await p.mouse.up();
    const drag = await p.locator('#pick').textContent();
    await p.mouse.click(x, y);
    assert.match(await p.locator('#pick').textContent(), /^Triangle [01]/);
    await p.locator('#board').focus();
    const azimuth = () => p.evaluate(() => view.az_slide.Value());
    const before = await azimuth();
    await p.keyboard.press('Control+ArrowRight');
    assert.deepEqual({ drag, rotated: (await azimuth()) !== before }, { drag: '', rotated: true });
    assert.deepEqual(p.errors, []);
});
