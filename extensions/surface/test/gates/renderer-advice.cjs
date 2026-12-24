// node renderer-advice.cjs --gates <tools checkout> --base <scene checkout> --head <built advice checkout>
// Optional --set scripts|pages, --dim 2|3, --renderer canvas (scripts only), --only <substring>.
// JSON lines on stdout. Full examples keep the original HTML, including input fields.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const options = {};
for (let i = 2; i < process.argv.length; i += 2) options[process.argv[i].slice(2)] = process.argv[i + 1];
const base = path.resolve(options.base), head = path.resolve(options.head);
const tools = path.resolve(options.gates, 'test/gates');
const { load, open, PAGE } = require(path.join(tools, 'scenes.cjs'));
const origin = 'http://gates.invalid/';
const cameras = [[0.3, 0.2], [2.5, 0.9], [5.1, 1.4]];

function scenes() {
    const result = [];
    if (options.set !== 'pages') {
        for (const item of load(base)) result.push({ ...item, set: 'scripts' });
    }
    if (options.set !== 'scripts') {
        const files = fs.readdirSync(path.join(base, 'examples'), { recursive: true }).sort();
        for (const name of files.filter(f => f.endsWith('.html'))) {
            const id = 'examples/' + name;
            const html = fs.readFileSync(path.join(base, id), 'utf8');
            result.push({ id, dim: /view3d/i.test(html) ? 3 : 2, set: 'pages' });
        }
    }
    return result.filter(row => (!options.dim || row.dim === +options.dim) &&
        (!options.only || row.id.includes(options.only)));
}

async function example(page, id) {
    // No requests leave the browser. Only local contents under these two directories are served.
    await page.route(origin + '**', async route => {
        const url = new URL(route.request().url());
        const parts = decodeURIComponent(url.pathname).split('/').slice(1);
        if (parts[0] !== 'examples' && parts[0] !== 'distrib') return route.abort();
        const source = parts[0] === 'examples' ? base : head;
        const dir = path.join(source, parts[0]) + path.sep;
        const file = path.resolve(source, ...parts);
        if (file.startsWith(dir) && fs.existsSync(file) && fs.realpathSync(file).startsWith(dir) && fs.statSync(file).isFile())
            return route.fulfill({ path: file });
        return route.abort();
    });
    await page.goto(origin + id, { waitUntil: 'load' });
    return page.evaluate(() => Object.keys(window.JXG?.boards || {}).length);
}

async function inspect(page, camera) {
    if (camera) {
        await page.evaluate(PAGE.camera, camera);
        await page.evaluate(() => window.__run(200));
    }
    const before = await page.evaluate(PAGE.pixels);
    const results = await page.evaluate(() =>
        Object.values(JXG.boards).flatMap(b =>
            b.objectsList.filter(e => e.elType === 'view3d').map(view => JXG.GL3D.suggestRenderer(view))));
    const after = await page.evaluate(PAGE.pixels);
    return { camera, unchanged: before === after, results };
}

async function run(browser, item) {
    const { id, dim, set } = item;
    const page = await open(browser, head);
    const row = { set, id, dim, views: 0 };
    let stage = 'setup';
    try {
        const boards = set === 'pages'
            ? await example(page, id)
            : await page.evaluate(PAGE.draw, [item.ids, item.js]);
        if (!boards) throw Error('no board');
        await page.evaluate(() => window.__run(200));
        row.views = await page.evaluate(() => Object.values(JXG.boards).reduce((n, b) =>
            n + b.objectsList.filter(e => e.elType === 'view3d').length, 0));
        if (!row.views) {
            row.reason = 'no 3D view';
            return row;
        }
        stage = 'suggestion';
        await page.addScriptTag({ path: path.join(head, 'distrib/jsxgraph-gl3d.js') });
        row.measurements = [];
        for (const camera of [null, ...cameras]) {
            const result = await inspect(page, camera);
            row.measurements.push(result);
            if (!result.unchanged || result.results.length !== row.views ||
                result.results.some(a => !Number.isInteger(a.rule) || a.rule < 0 || a.rule > 10 ||
                    !a.renderer || !a.reason || !a.inputs)) row.failed = true;
        }
    } catch (error) {
        row.reason = stage + ' ' + String(error).split('\n')[0].slice(0, 220);
        if (stage !== 'setup') row.failed = true;
    } finally {
        if (!row.views) {
            row.rule = null;
            row.inputs = { views: 0 };
            // Two extracted scripts require form controls present only on the original page.
            if (dim === 3 && !(set === 'scripts' && /^examples\/(intersection_sphere_sphere|trackball)\.html$/.test(id) &&
                row.reason?.includes("null (reading 'value')"))) row.failed = true;
        }
        const errors = page.said.filter(s => s.startsWith('uncaught:'));
        if (errors.length) row.errors = errors.slice(0, 3);
        await page.context().close();
    }
    return row;
}

(async function main() {
    require(path.join(tools, 'build.cjs'))(head);
    const items = scenes();
    if (!items.length) throw Error('Empty selection');
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM || undefined,
        args: ['--no-sandbox', '--disable-accelerated-2d-canvas', '--use-gl=angle',
            '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    });
    try {
        for (const item of items) {
            const row = await run(browser, item);
            console.log(JSON.stringify(row));
            if (row.failed) process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
