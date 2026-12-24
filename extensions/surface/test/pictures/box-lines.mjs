// Force the width range found on many WebGL implementations, even when the local driver allows wider lines.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, page, engine, dist } from './browser.mjs';

const br = await launch();
try {
    const { p, close } = await page(br, dist);
    try {
        await p.addScriptTag({ path: fileURLToPath(new URL('scenes.js', import.meta.url)) });
        const ink = await p.evaluate(async () => {
            for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
                const get = C.prototype.getParameter;
                C.prototype.getParameter = function (id) {
                    return id === this.ALIASED_LINE_WIDTH_RANGE ? new Float32Array([1, 1]) : get.call(this, id);
                };
            }
            Object.assign(document.getElementById('box').style, { width: '300px', height: '300px' });
            const values = [];
            for (const [width, opacity] of [[1, 1], [1, 0.5], [2, 0.5]]) {
                mk({ scene: 'empty' });
                view.create('glbox3d', [], { walls: false, strokeColor: '#000000', strokeWidth: width });
                view.create('glsphere3d', [[0, 0, 0], 0.4], { fillOpacity: opacity, fillColor: '#ffffff' });
                await ready();
                const g = grab(false), bytes = atob(g.px);
                let total = 0;
                for (let i = 0; i < bytes.length; i += 4) total += bytes.charCodeAt(i + 3) - bytes.charCodeAt(i);
                values.push([g.err, g.passes, Math.round(total / 255)]);
                JXG.JSXGraph.freeBoard(board);
            }
            return values;
        });
        console.log(engine, br.version(), 'GL error, passes, total black coverage', ink);
        assert.deepEqual(ink.map(([e, n]) => [e, n]), [[0, 0], [0, 8], [0, 8]]);
        const [original, one, two] = ink.map((s) => s[2]);
        assert.ok(original > 1000);
        assert.ok(Math.abs(one - original) < original * 0.12, 'one pixel stays one pixel');
        assert.ok(two > 1.7 * one && two < 2.2 * one, 'a wider stroke covers about twice the area');
    } finally {
        await close();
    }
} finally {
    await br.close();
}
