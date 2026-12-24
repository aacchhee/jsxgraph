// Usage: node crossing.cjs CHECKOUT  (with test/future/surface.html from 0a70e2207)
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(process.argv[2]);
const html = fs.readFileSync(process.argv[3] || path.join(root, 'test/future/surface.html'), 'utf8')
    .replace('const sheet =', 'let alpha = 1, height = 0; const sheet =')
    .replace('() => 0, [-1.4', '() => height, [-1.4')
    .replace('resolution: 8', 'dataKey: () => height, resolution: 8')
    .replaceAll('fillOpacity: 1', 'fillOpacity: () => alpha');
(async () => {
    const browser = await chromium.launch({executablePath: process.env.CHROMIUM,
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
    try {
        for (const [kind, explicit] of [['A',true], ['B',true], ['B-auto',true], ['B-auto',false]]) {
            const p = await browser.newPage({viewport: {width: 1000, height: 900}});
            const errors = [];
            p.on('pageerror', e => errors.push(String(e)));
            await p.route('**/*', r => {
                const name = new URL(r.request().url()).pathname;
                if (name === '/test/future/surface.html') return r.fulfill({body: html, contentType: 'text/html'});
                if (!['/distrib/jsxgraph.css','/distrib/jsxgraphcore.js','/distrib/jsxgraph-gl3d.js'].includes(name)) return r.abort();
                return r.fulfill({path: path.join(root, name)});
            });
            await p.goto('http://localhost/test/future/surface.html?page=' + kind[0] + (explicit ? '&explicit' : ''));
            if (errors.length) throw Error(errors.join(', '));
            await p.waitForFunction(() => view.glLayer(false)?.live, null, {timeout: 8000});
            await p.exposeFunction('png', async () => (await p.screenshot({clip: {x:155,y:501,width:10,height:10}})).toString('base64'));
            const result = await p.evaluate(async kind => {
                const l = view.glLayer(false);
                if (kind === 'B-auto') {
                    // Diagnostic only. Apply the same change to replacement batches.
                    const add = l.add;
                    l.add = function (d) {
                        if (d.kind === 'surface') d.occluder = 'auto';
                        return add.call(this, d);
                    };
                    for (const d of l.drawables) if (d.kind === 'surface') d.occluder = 'auto';
                }
                const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                async function sample() {
                    const img = new Image();
                    img.src = 'data:image/png;base64,' + await window.png();
                    await img.decode();
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    const rgb = [...ctx.getImageData(5,5,1,1).data].slice(0,3);
                    const W = board.canvasWidth, H = board.canvasHeight;
                    const point = view.project3DTo2D([1, 0, 0, height]);
                    const xy = [board.origin.scrCoords[1] + board.unitX*point[1], board.origin.scrCoords[2] - board.unitY*point[2]];
                    return { rgb, size: [W,H], mode:l.mode, opacity:l.drawables.map(d=>d.opacity), n:l.occluders().length,
                        hidden: Math.round(line.occlusionStats.hidden*100)/100, behind: view.isOccluded([0,0,-0.7]),
                        pick: view.pick(xy)?.element === surface };
                }
                board.update();
                await frames();
                const out = [];
                for (const [a,z,w,h] of [[1,0],[0.749,0],[0.75,0],[1,0],[1,-0.45],[1,0.45],[1,0],
                        [1,0,760,380],[1,-0.45,600,600],[1,0]]) {
                    alpha = a;
                    height = z;
                    if (w) board.resizeContainer(w,h);
                    else board.update();
                    await frames();
                    const first = await sample();
                    board.update();
                    await frames();
                    out.push({a,z,first,repeat:await sample()});
                }
                return out;
            }, kind);
            console.log(JSON.stringify({kind,explicit,result,errors}));
            await p.close();
        }
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
