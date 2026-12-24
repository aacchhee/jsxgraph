// Count only reads of the eighth pass. Control the number of nonempty samples
// to test the boundary without depending on rounding at grazing angles.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, engine, page, dist } from './browser.mjs';

const br = await launch();
try {
    const { p, close } = await page(br, dist, false, { size: 125 });
    try {
        await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
        const result = await p.evaluate(async () => {
            const P = WebGL2RenderingContext.prototype, read = P.readPixels;
            let count = 0, hits = 1;
            P.readPixels = function (x, y, w, h, format, type, bytes) {
                if (w !== 500 || h !== 500) return read.apply(this, arguments);
                count++;
                bytes.fill(0);
                bytes.fill(255, 0, 4 * hits);
            };
            mk({ scene: 'empty' });
            const s = view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], { fillOpacity: 0.5, resolution: 3 });
            await ready();
            const L = view.glLayer(false), states = [];
            function draw() {
                L.renderer.drawColor(L, L.matrix(), 125, 125);
                states.push([count, warnings.filter((m) => m.includes('8 layers')).length]);
            }
            draw();
            draw();
            hits = 25;
            s.setAttribute({ resolution: 4 });
            draw();
            draw();
            hits = 26;
            L.motion = true;
            s.setAttribute({ resolution: 5 });
            draw();
            L.motion = false;
            draw();
            draw();
            return { states, warnings, error: L.gl.getError() };
        });
        console.log(engine, br.version(), JSON.stringify(result));
        assert.equal(result.error, 0);
        assert.deepEqual(result.states, [[1, 0], [1, 0], [2, 0], [2, 0], [2, 0], [3, 1], [3, 1]]);
    } finally {
        await close();
    }
} finally {
    await br.close();
}
