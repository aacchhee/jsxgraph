// Run with NODE_PATH set to the Playwright installation and CHROMIUM if needed.
// node probe.cjs /path/to/distrib [--cpu] [--preload] [--scene] [--detail]
// --preload loads jsxgraph-gl3d.js before the app. --scene also loads jsxgraph-scene.js.
// Reports differences without failing on an expected bad build. No browser or repo files are modified.
'use strict';
const { existsSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { chromium } = require('playwright');
const [dir, ...flags] = process.argv.slice(2);
if (!dir) throw Error('Pass a distrib directory.');
const dist = resolve(dir), has = (s) => flags.includes('--' + s);
const file = (s) => join(dist, s);
const settle = (page) => page.evaluate(async () => {
    // Renderer writes SVG attributes later, then Chromium interpolates fill and stroke for 100 ms.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150))));
    await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
});
const views = [
    // At these first two poses the bowl hides P, then shows it. It hides the minimum in both.
    ['low-y', [0, 1], -0.55, 0.52, 'parallel'],
    ['low-x', [1, 0], -0.55, 0.52, 'parallel'],
    ['high', [0, 1], -0.55, 1.18, 'parallel'],
    ['reverse', [-1, 0], Math.PI - 0.55, 0.52, 'parallel'],
    ['central', [0.5, 0.25], 0.8, 0.86, 'central']
];
const scenarios = [
    ['bowl', 'x^2+y^2', 1],
    ['critical', 'x^3-3x-y^3+3y', 4]
];

function inspectPose({ name, pose, expectedMarks }) {
    const h = window.fig, i = h.inspect(), panel = document.querySelector('.sx-view');
    const box = panel.getBoundingClientRect(), view = h.view3d;
    const tag = (t) => panel.querySelector('[data-sx="' + t + '"]');
    const projected = (p) => i.project(p);
    const shown = (node) => {
        if (!node?.isConnected) return false;
        const css = getComputedStyle(node);
        return css.display !== 'none' && css.visibility !== 'hidden' && +css.opacity > 0 &&
            node.getClientRects().length > 0;
    };
    const distance = (a, b) => a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity;
    const center = (node) => {
        const r = node.getBoundingClientRect();
        return [r.x + r.width / 2 - box.left, r.y + r.height / 2 - box.top];
    };
    const nearby = (nodes, xy) => nodes.filter(shown)
        .sort((a, b) => distance(center(a), xy) - distance(center(b), xy))[0];
    const xyz = i.point.xyz, xy = projected(xyz), hidden = i.isOccluded(xyz);
    // Detect actual SVG even if a broken adapter lost the data-sx tags.
    const marker = tag('P') || nearby([...panel.querySelectorAll('svg ellipse, svg circle')].filter((n) =>
        n.dataset.sx !== 'P-outline' && !n.dataset.type &&
        Math.abs(Number(n.getAttribute('rx') ?? n.getAttribute('r')) - 6.5) < 1), xy);
    const outline = tag('P-outline'), label = tag('P-label'), drop = tag('drop');
    const css = marker ? getComputedStyle(marker) : {};
    const hollow = css.fill === 'none' || css.fill === 'transparent' || +css.fillOpacity === 0;
    const ring = shown(outline), hint = /P is hidden/.test(document.querySelector('.sx-rotate').textContent);
    const hasDrop = shown(drop) && !!drop.getAttribute('d') && drop.getTotalLength() > 0.1;
    const uv = i.pick(xy), gap = distance(uv, xyz);
    const picked = !!uv && (hidden ? gap > 0.01 : gap < 0.01);
    const labelDist = shown(label) ? distance(center(label), xy) : Infinity;
    const pDist = shown(marker) ? distance(center(marker), xy) : Infinity;
    const labelOK = label?.textContent.trim() === 'P' && labelDist > 5 && labelDist < 36;
    const rows = i.marks.map((m) => {
        const at = projected(m.xyz);
        const el = nearby([...panel.querySelectorAll('[data-type]')].filter(n => n.dataset.type === m.type), at);
        const depth = i.isOccluded(m.xyz), opacity = el ? Number(getComputedStyle(el).strokeOpacity) : null;
        return { type: m.type, depth, flag: m.occluded, opacity, tag: el?.dataset.sx === 'mark',
            aligned: !!el && distance(center(el), at) < 4, fadeOK: opacity !== null && Math.abs(opacity - (depth ? 0.35 : 1)) < 0.02 };
    });
    let rayHidden = null;
    if (name === 'bowl' && i.camera.projection === 'parallel') {
        // The second intersection of the ray p + td with z=x^2+y^2 must be in the box.
        const d = view.matrix3DRot[3].slice(1).map((v, k) => v / view.getDisplayScale()[k]);
        const t = (d[2] - 2 * (d[0] * xyz[0] + d[1] * xyz[1])) / (d[0] ** 2 + d[1] ** 2);
        rayHidden = t > 0 && [0, 1].every((k) => Math.abs(xyz[k] + t * d[k]) <= 2);
    }
    return {
        pose, mode: i.mode, hidden, flag: i.point.occluded, pTag: !!tag('P'), hollow, ring, hint, hasDrop,
        paint: [css.fill, css.stroke, css.fillOpacity, css.strokeOpacity],
        pOK: pDist < 1.5 && distance(i.point.screen, xy) < 0.01, labelOK,
        styleOK: shown(marker) && hollow === hidden && ring === hidden &&
            (hidden ? css.stroke === 'rgb(101, 7, 40)' : css.fill === 'rgb(219, 40, 93)'),
        gap: Number(gap.toFixed(5)), picked, rayHidden, rows, expectedMarks,
        linked: distance(h.answer().point, xyz) < 1e-7 && distance(h.shareState().p, xyz) < 1e-7,
        sections: ['x','tangent-x','direction','tangent-direction'].every((k) =>
            (i.lines[k]?.visible + i.lines[k]?.hidden) > 0),
        plane: !!tag('plane') && Object.values(view.objects).filter((o) => o.elType === 'glsurface3d').length === 2,
        arrow: !!i.arrow?.tip && shown(tag('arrow')) && !!tag('arrow').getAttribute('d'),
        target: [box.left + xy[0], box.top + xy[1]], uv
    };
}

async function main() {
    const browser = await chromium.launch({
        headless: true,
        ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    });
    const errors = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1100, height: 920 }, deviceScaleFactor: 1,
            locale: 'en-US', reducedMotion: 'reduce' });
        page.on('pageerror', (e) => errors.push(e.message.slice(0, 240)));
        await page.route('**/*', (route) => route.abort());
        await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:0}#figure{width:1060px;margin:12px auto}</style><div id="figure"></div>');
        if (has('cpu')) await page.evaluate(() => {
            const orig = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
                return /webgl/i.test(kind) ? null : orig.call(this, kind, ...args);
            };
        });
        for (const css of ['jsxgraph.css', 'explorer.css']) {
            const path = [file(css), file('../extensions/surface/' + css),
                ...(process.env.STYLE_DIR ? [join(process.env.STYLE_DIR, css)] : [])].find(existsSync);
            if (path) await page.addStyleTag({ path });
        }
        await page.addScriptTag({ path: file('jsxgraphcore.js') });
        if (has('preload') || has('scene')) await page.addScriptTag({ path: file('jsxgraph-gl3d.js') });
        if (has('scene')) await page.addScriptTag({ path: file('jsxgraph-scene.js') });
        await page.addScriptTag({ path: file('jsxgraph-surface.js') });
        const status = await page.evaluate(() => ({ explorer: !!window.SurfaceExplorer?.mount,
            pictures: !!window.JXG?.registerView3DExtension, gl3d: window.JXG?.GL3D?.version ?? null }));
        console.log(JSON.stringify({ dist, flags, ...status }));
        if (!status.explorer) return;
        for (const [name, expression, expectedMarks] of scenarios) {
            const samples = [];
            try {
                const mounted = await page.evaluate((expression) => {
                    window.fig = SurfaceExplorer.mount('#figure', {
                        expression, domain: [[-2, 2], [-2, 2]], point: [0, 1],
                        controls: ['critical', 'x', 'direction', 'plane'], overlays: ['critical', 'x', 'direction', 'plane']
                    });
                    if (!fig.view3d || !fig.inspect().point) {
                        return document.querySelector('.sx-error').textContent || document.querySelector('.sx-view').textContent || 'no point or view';
                    }
                    return null;
                }, expression);
                if (mounted) throw Error(mounted);
                await page.waitForFunction(() => window.fig.inspect().mode !== 'pending', null, { timeout: 10000 });
                await settle(page);
                for (const [pose, point, azimuth, elevation, projection] of views) {
                    await page.evaluate(({ point, camera }) => {
                        if (!window.fig.restore({ point })) throw Error('restore refused');
                        window.fig.camera(camera);
                    }, { point, camera: { azimuth, elevation, projection } });
                    await settle(page);
                    const row = await page.evaluate(inspectPose, { name, pose, expectedMarks });
                    samples.push(row);
                    if (has('detail')) console.log(JSON.stringify({ name, ...row }));
                }
                const count = (predicate) => samples.filter(predicate).length;
                const marks = samples.flatMap(r => r.rows), n = samples.length;
                const bits = (get) => samples.map(r => +!!get(r)).join('');
                const last = samples.at(-1);
                await page.evaluate(() => {
                    window.fig.restore({ point: [-0.75, 0.25] });
                    window.tapChanges = 0;
                    window.fig.onChange(() => window.tapChanges++);
                });
                await settle(page);
                await page.mouse.click(...last.target);
                await settle(page);
                const [clickUV, tapChanges] = await page.evaluate(() => [window.fig.answer().point, window.tapChanges]);
                const clickErr = last.uv && clickUV ? +Math.hypot(clickUV[0] - last.uv[0], clickUV[1] - last.uv[1]).toFixed(5) : null;
                const exported = await page.evaluate(() => {
                    const svg = atob(window.fig.board3d.renderer.dumpToDataURI(false).split(',')[1]);
                    return { image: /<image\b/.test(svg), label: svg.includes('P-label') };
                });
                console.log(JSON.stringify({ name, mode: last.mode, n, depth: bits(r => r.hidden),
                    p: bits(r => r.flag), hollow: bits(r => r.hollow), hint: bits(r => r.hint), ring: bits(r => r.ring),
                    firstHiddenPaint: samples.find(r => r.hidden)?.paint,
                    pTagged: count(r => r.pTag), pStyleOK: count(r => r.styleOK),
                    pAligned: count(r => r.pOK), labelOK: count(r => r.labelOK), dropOK: count(r => r.hasDrop !== r.hidden),
                    rayDisagree: count(r => r.rayHidden !== null && r.rayHidden !== r.hidden),
                    pickOK: count(r => r.picked), clickErr, tapChanges, linked: count(r => r.linked),
                    sections: count(r => r.sections), arrow: count(r => r.arrow), plane: count(r => r.plane),
                    marks: marks.length, expected: n * expectedMarks, markHidden: marks.filter(m => m.depth).length,
                    markReported: marks.filter(m => m.flag).length, markMismatch: marks.filter(m => m.depth !== m.flag).length,
                    markTagged: marks.filter(m => m.tag).length, markAligned: marks.filter(m => m.aligned).length,
                    markFadeOK: marks.filter(m => m.fadeOK).length, exported }));
            } catch (e) {
                console.log(JSON.stringify({ name, error: e.message.split('\n')[0].slice(0, 240), completed: samples.length }));
            } finally {
                await page.evaluate(() => { window.fig?.destroy(); window.fig = null; });
            }
        }
        console.log(JSON.stringify(await page.evaluate(() => ({
            boardsAfter: Object.keys(JXG.boards).length, contextsAfter: JXG.GL3D.GLBudget.live()
        }))));
    } finally {
        console.log(JSON.stringify({ pageErrors: errors.length, first: errors[0] }));
        await browser.close();
    }
}
main().catch(e => { console.error(e.message.slice(0, 400)); process.exitCode = 1; });
