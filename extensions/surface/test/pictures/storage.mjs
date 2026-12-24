// Track the actual colour and depth textures. Use a small canvas even when
// asking the renderer about a large viewport, so a broken limit cannot exhaust memory.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, engine, page, dist } from './browser.mjs';

const br = await launch();
async function check(limit) {
    const { p, close } = await page(br, dist, false, { size: 160 });
    try {
        await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
        const result = await p.evaluate(async (limit) => {
            const P = WebGL2RenderingContext.prototype, get = P.getParameter, image = P.texImage2D,
                create = P.createTexture, drop = P.deleteTexture, active = new Set();
            let maxWidth = 0, attempted = false;
            P.getParameter = function (id) {
                return id === this.MAX_TEXTURE_SIZE ? limit : get.call(this, id);
            };
            P.createTexture = function () {
                const t = create.call(this);
                active.add(t);
                return t;
            };
            P.deleteTexture = function (texture) {
                active.delete(texture);
                return drop.call(this, texture);
            };
            P.texImage2D = function (...a) {
                maxWidth = Math.max(maxWidth, a[3]);
                if (a[3] > 4096) {
                    attempted = true;
                    throw Error('storage test caught oversized allocation');
                }
                return image.apply(this, a);
            };
            mk({ scene: 'empty' });
            // Keep one opaque object alive through removal of the final translucent one.
            view.create('glsurface3d', [() => -1, [-1, 1], [-1, 1]], { fillOpacity: 1, resolution: 2 });
            const s = view.create('glsurface3d', [() => 0, [-1, 1], [-1, 1]], { fillOpacity: 0.5, resolution: 2 });
            await ready();
            const layer = view.glLayer(false), renderer = layer.renderer;
            function draw(w = 160, h = 160) {
                maxWidth = 0;
                renderer.drawColor(layer, layer.matrix(), w, h);
                return [renderer.peelInfo.passes, maxWidth, active.size];
            }
            const live = active.size;
            s.setAttribute({ visible: false });
            const hidden = draw();
            s.setAttribute({ visible: true });
            draw();
            s.setAttribute({ fillOpacity: 1 });
            const opaque = draw();
            s.setAttribute({ fillOpacity: 0.5 });
            const sizes = limit === 1024 ? [draw(300), draw(600)] : [];
            const refused = limit === 1024 ? draw(1050) : draw(4096, 2050);
            const shrunk = draw();
            view.removeObject(s);
            const removed = draw();
            return { live, hidden, opaque, sizes, refused, shrunk, attempted, removed,
                warnings, error: layer.gl.getError() };
        }, limit);
        console.log(engine, br.version(), JSON.stringify(result));
        const { live, hidden, opaque, sizes, refused, shrunk, attempted, removed } = result;
        assert.equal(result.error, 0);
        assert.ok(live >= 5);
        for (const frame of [hidden, opaque, removed, refused]) {
            assert.equal(frame[0], 0);
            assert.ok(frame[2] <= live - 5);
        }
        if (limit === 1024) assert.deepEqual(sizes, [[8, 600, live], [8, 600, live]]);
        assert.deepEqual(shrunk, [8, 640, live]);
        assert.equal(attempted, false);
        assert.equal(result.warnings.filter((s) => s.includes('Blending translucent surfaces')).length, 1);
    } finally {
        await close();
    }
}
try {
    await check(1024);
    await check(16384);
} finally {
    await br.close();
}
