// Compare operation counts on local bundles with a controlled frame sequence.
// The first argument is the reference distribution directory, the second a built Explorer checkout.
const [live, checkout] = process.argv.slice(2);
if (!live || !checkout) throw Error('Usage: node interactions.cjs REFERENCE_DISTRIB EXPLORER_CHECKOUT');
const { chromium } = require('playwright');
const path = require('path');
(async () => {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM,
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });

    try {
        for (const action of ['orbit', 'zoom', 'play'])
            for (const [name, dir] of Object.entries({ live, candidate: path.join(checkout, 'distrib') })) {
                const errors = [];
                const p = await browser.newPage({
                    viewport: { width: 1100, height: 920 },
                    deviceScaleFactor: 1,
                    locale: 'en-US',
                });
                p.on('pageerror', (e) => errors.push(String(e)));
                await p.route('**/*', (r) => r.abort());
                await p.setContent(
                    '<!doctype html><meta charset="utf-8"><style>body{margin:0}#figure{width:1060px;margin:12px auto}</style><div id="figure"></div>',
                );
                await p.addStyleTag({ path: path.resolve(dir, 'jsxgraph.css') });
                await p.addStyleTag({ path: path.resolve(checkout, 'extensions/surface/explorer.css') });
                await p.addStyleTag({
                    content:
                        '.sx-view, .sx-view > .sx-board{width:500px !important;height:432px !important;box-sizing:border-box !important;border:0 !important}',
                });
                for (const js of ['jsxgraphcore.js', 'jsxgraph-surface.js'])
                    await p.addScriptTag({ path: path.resolve(dir, js) });
                await p.evaluate((a) => {
                    window.fig =
                        a === 'play'
                            ? mountSurfaceLesson(document.querySelector('#figure'), 'wave')
                            : SurfaceExplorer.mount('#figure', {
                                  expression: '7xy/e^(x^2+y^2)',
                                  domain: [
                                      [-2, 2],
                                      [-2, 2],
                                  ],
                                  point: [0.5, 0.25],
                                  overlays: [],
                              });
                }, action);
                await p.waitForFunction(() => fig.inspect().mode === 'webgl2', null, { timeout: 12000 });
                await p.waitForTimeout(350);
                await p.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
                await p.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
                await p.exposeFunction('step', (ms) => p.clock.runFor(ms));
                const out = await p.evaluate(async (a) => {
                    const h = fig,
                        view = h.view3d || h.view,
                        layer = view._glLayer,
                        b = layer.board,
                        gl = layer.gl,
                        el = b.containerObj,
                        r = el.getBoundingClientRect(),
                        surface = layer.drawables.find((d) => d.kind === 'surface');
                    let counts = {};
                    function watch(o, k) {
                        if (typeof o[k] !== 'function') throw Error('no ' + k);
                        const fn = o[k];
                        o[k] = function (...args) {
                            counts[k] = (counts[k] || 0) + 1;
                            if (k === 'readPixels')
                                counts[args[2] + 'x' + args[3] + ' ' + typeof args[6]] =
                                    (counts[args[2] + 'x' + args[3] + ' ' + typeof args[6]] || 0) + 1;
                            if (k === 'drawElements') counts.indices = (counts.indices || 0) + args[1];
                            return fn.apply(this, args);
                        };
                    }
                    for (const k of ['drawArrays', 'drawElements', 'readPixels', 'bufferData', 'bufferSubData'])
                        watch(gl, k);
                    for (const k of ['updateRenderer', 'updateElements']) watch(b, k);
                    const state = () => {
                        const s = h.inspect();
                        return [
                            s.camera || h.camera(),
                            s.params || s.parameters || null,
                            surface.mesh().indices.length,
                        ];
                    };
                    el.setPointerCapture = () => {};
                    const send = (type, x) =>
                        el.dispatchEvent(
                            new PointerEvent(type, {
                                pointerId: 1,
                                pointerType: 'mouse',
                                isPrimary: true,
                                bubbles: true,
                                buttons: type === 'pointerup' ? 0 : 1,
                                clientX: r.left + x,
                                clientY: r.top + 45,
                                screenX: x,
                                screenY: 45,
                            }),
                        );
                    const start = state(),
                        seq = [];
                    counts = {};
                    if (a === 'play') h.play();
                    else if (a === 'orbit') send('pointerdown', 40);
                    for (let i = 1; i <= 12; i++) {
                        if (a === 'orbit') send('pointermove', 40 + 12 * i);
                        if (a === 'zoom') h.camera({ zoom: 1 + i / 20 });
                        await step(16);
                        seq.push(state());
                    }
                    const active = counts;
                    counts = {};
                    if (a === 'orbit') send('pointerup', 184);
                    else if (a === 'play') h.pause();
                    await step(256);
                    return {
                        size: [r.width, r.height, gl.drawingBufferWidth, gl.drawingBufferHeight],
                        start,
                        seq,
                        end: state(),
                        active,
                        idle: counts,
                    };
                }, action);
                console.log(JSON.stringify({ action, name, ...out, errors }));
                if (errors.length) process.exitCode = 1;
                await p.context().close();
            }
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
