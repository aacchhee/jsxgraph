// node compare.cjs <_site> <distrib> [original|adapted]. No benchmark or HTTP server.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const [site, dist, only] = process.argv.slice(2);
const read = name => fs.readFileSync(path.join(site, name), 'utf8');
const html = read('compare.html').match(/<section id="compare"[\s\S]*?(?=<script src="distrib\/jsxgraphcore.js")/)[0];
const app = read('labs/compare.js');
const dep = 'data:text/javascript;base64,' + Buffer.from(read('labs/board-size.js')).toString('base64');
const original = app.replace("'./board-size.js'", "'" + dep + "'") +
    '\nwindow.inspectPair = () => ({ pair, spec: shapes[$("shape").value], factor });';
const adapted = original.replace("renderer: 'webgl', ", '').replace('view.create(type, spec.parents.slice(), attrs);',
    "view.create(gl ? 'glsurface3d' : type, spec.parents.slice(), attrs);");
if (adapted.includes("renderer: 'webgl'") || !adapted.includes("gl ? 'glsurface3d' : type"))
    throw Error('Comparison source changed. Check the two replacements.');
const cases = { original, adapted };

async function inspect(shape) {
    const $ = id => document.getElementById(id), frame = () => new Promise(requestAnimationFrame);
    function set(id, value, event = 'input') {
        $(id).value = value;
        $(id).dispatchEvent(new Event(event, { bubbles: true }));
    }
    if ($('shape').value !== shape) set('shape', shape, 'change');
    await frame(); await frame();
    const { pair, spec } = window.inspectPair(), [left, right] = pair;
    const layer = right.view.glLayer(false); // Never create a layer to check whether one exists.
    for (let n = 0; layer?.mode === 'pending' && n < 60; ++n) await frame();
    const [svg, el] = pair.map(p => Object.values(p.view.objects).find(e =>
        ['surface3d', 'functiongraph3d', 'parametricsurface3d', 'glsurface3d'].includes(e.elType)));
    const path = el.element2D?.rendNode;
    const wire = !!path && !!path.getAttribute('d') && path.getClientRects().length > 0 &&
        getComputedStyle(path).visibility === 'visible' && +getComputedStyle(path).strokeOpacity > 0;
    let pixels = null;
    if (layer?.live) {
        layer.render(); // Read synchronously; preserveDrawingBuffer may be false.
        const gl = layer.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const rgba = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        if (gl.getError() !== gl.NO_ERROR) throw Error(shape + ': GL readback failed');
        pixels = 0;
        for (let k = 3; k < rgba.length; k += 4) if (rgba[k]) pixels++;
    }
    const grid = s => [s.evalVisProp('stepsu'), s.evalVisProp('stepsv')].join('x');
    const parents = spec.parents, parametric = parents.length === 5;
    const row = { shape, parents: parents.length, left: svg.elType, grid: grid(svg), right: el.elType,
        label: $('gl-kind').textContent, mode: layer?.mode, live: !!layer?.live, surfaces: layer?.drawables.filter(
            d => d.kind === 'surface' && d.element === el).length, pixels, wire };
    if (el.elType !== 'glsurface3d') return { ...row, nativeGrid: grid(el) };
    const [nu, nv] = spec.grid, [[a,b],[c,d]] = parents.slice(-2);
    // Compare each mesh vertex with the page's original functions, including both 5-parent shapes.
    function matches(mesh) {
        if (mesh.nu !== nu || mesh.nv !== nv || mesh.positions.length !== 3 * (nu + 1) * (nv + 1)) return false;
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
            const u = a + (b-a)*i/nu, v = c + (d-c)*j/nv, k = 3*(j*(nu+1)+i);
            const xyz = parametric ? parents.slice(0,3).map(f => f(u,v)) : [u,v,parents[0](u,v)];
            if (!xyz.every((x,t) => Math.abs(x - mesh.positions[k+t] - (mesh.origin?.[t] || 0)) < 1e-5)) return false;
        }
        return true;
    }
    const mesh = el.mesh(), version = el.version, valid = matches(mesh), az = right.view.angles.az;
    set('az', 31);
    await frame(); await frame();
    const reused = az !== right.view.angles.az && mesh === el.mesh() && el.version === version;
    let changed = null;
    if (spec.control) {
        const before = el.evalVisProp('datakey');
        set('param', spec.control[1]);
        await frame(); await frame();
        const after = el.evalVisProp('datakey'), next = el.mesh();
        changed = before !== after && after === window.inspectPair().factor && el.version > version &&
            next.positions.some((v,i) => v !== mesh.positions[i]) && matches(next);
    }
    const pass = valid && reused && changed !== false && row.grid === spec.grid.join('x') &&
        !left.view.glLayer(false) && row.surfaces === 1 && pixels > 0 && !wire &&
        el.kind === (parametric ? 'parametric' : 'graph');
    return { ...row, kind: el.kind, mesh: mesh.nu+'x'+mesh.nv, triangles: mesh.indices.length/3, valid, reused, changed, pass };
}

async function main() {
    if (only && !Object.hasOwn(cases, only)) throw Error('Expected original or adapted');
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined,
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        for (const name of only ? [only] : Object.keys(cases)) {
            const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, offline: true, serviceWorkers: 'block' });
            const errors = [], warnings = [], rows = [];
            page.on('pageerror', e => errors.push(e.message.slice(0,180)));
            page.on('console', msg => { if (/Ignoring renderer.*webgl/i.test(msg.text())) warnings.push(msg.text()); });
            await page.route('**/*', route => route.abort());
            await page.setContent('<!doctype html><meta charset=utf-8>' + html);
            for (const css of ['distrib/jsxgraph.css', 'labs/compare.css']) await page.addStyleTag({ content: read(css) });
            for (const script of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) await page.addScriptTag({ path: path.join(dist,script) });
            await page.addScriptTag({ type: 'module', content: cases[name] });
            await page.waitForFunction(() => !!window.inspectPair, null, { timeout: 20000 })
                .catch(e => { throw Error(errors[0] || e.message); });
            for (const shape of await page.locator('#shape option').evaluateAll(nodes => nodes.map(n => n.value))) {
                const row = await page.evaluate(inspect, shape);
                console.log(JSON.stringify({ name, ...row }));
                rows.push(row);
            }
            const count = f => rows.filter(f).length;
            console.log(JSON.stringify({ dist, name, n: rows.length, liveEmptySVG: count(r => r.live && !r.surfaces && r.wire && r.pixels === 0),
                pass: count(r => r.pass), changes: count(r => r.changed), warnings: warnings.length, first: warnings[0], errors }));
            if (errors.length || rows.length !== 6 || (name === 'adapted' && (count(r => r.pass) !== 6 || count(r => r.changed) !== 4))) process.exitCode = 1;
            await page.close();
        }
    } finally { await browser.close(); }
}
if (require.main === module) main().catch(e => { console.error(e.message.slice(0,400)); process.exitCode = 1; });
