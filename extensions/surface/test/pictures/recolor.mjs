// Change an existing fill and sample the rendered canvas, including its centre.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, engine, page, dist } from './browser.mjs';

const br = await launch();
try {
    const { p, close } = await page(br, dist, false, { size: 160 });
    try {
        await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
        const samples = await p.evaluate(async () => {
            mk({ scene: 'empty', az: 0, el: 1.35 });
            const a = [0, 0, 0], b = [1, 0, 0], c = [0, 1, 0];
            const parents = {
                glsphere3d: [a, 2],
                glplane3d: [a, b, c],
                glcircle3d: [a, [0, 0, 1], 2],
                glpolygon3d: [[-2, -2, 0], [2, -2, 0], [0, 2, 0]]
            };
            const shapes = Object.entries(parents).map(([name, args]) =>
                view.create(name, args, { fillColor: '#ff0000', visible: false }));
            await ready();
            const L = view.glLayer(false), gl = L.gl;
            function pixel() {
                L.invalidate();
                L.render();
                const rgba = new Uint8Array(4);
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                gl.readPixels(80, 80, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                return [...rgba];
            }
            return shapes.map((s) => {
                s.setAttribute({ visible: true });
                const red = pixel();
                s.setAttribute({ fillColor: '#0000ff' });
                const blue = pixel();
                s.setAttribute({ visible: false });
                return [s.elType, red, blue, s.getAttribute('fillColor'), gl.getError()];
            });
        });
        console.log(engine, br.version(), JSON.stringify(samples));
        assert.equal(samples.length, 4);
        for (const [type, red, blue, color, err] of samples) {
            assert.equal(err, 0);
            assert.deepEqual(red, [255, 0, 0, 255], type);
            assert.deepEqual(blue, [0, 0, 255, 255], type);
            assert.equal(color, '#0000ff', type);
        }
    } finally {
        await close();
    }
} finally {
    await br.close();
}
