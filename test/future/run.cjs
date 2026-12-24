/*
 * node test/future/run.cjs <control checkout> <trial checkout> <design> <1..4|control>
 * Build both checkouts (core, gl3d, scene) first. Playwright comes from NODE_PATH.
 * Set EXPLICIT=1 for the additional line3d control, or PLANT=1 for the negative control.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const [base, head, design, change] = process.argv.slice(2);
const explicit = process.env.EXPLICIT === '1';
const plant = process.env.PLANT === '1';

// CSS pixel coordinates in a 1100 x 1100 viewport at device scale factor 1.
// On A and B the first two rays cross the cone above and below the sheet,
// followed by the glider, the hidden half of the line and its visible half.
const points = {
    A: [[278, 290], [430, 340], [520, 109], [160, 506], [440, 474]],
    C: [[380, 365], [472, 345], [626, 369], [677, 308], [595, 546]]
};
points.B = points.A;
const blue = [39, 107, 178], red = [209, 48, 53], green = [17, 48, 21];

function differences(a, b) {
    return a.map((rgb, i) => Math.max(...rgb.map((v, k) => Math.abs(v - b[i][k]))));
}

function foreground(page, samples, crossing) {
    if (page === 'C') return [];
    const expected = [crossing ? red : blue, blue, [197, 143, 50], blue, green];
    return differences(samples, expected).flatMap((d, i) => d > 16 ? [i + 1] : []);
}

async function capture(browser, checkout, name, trial) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1100 }, deviceScaleFactor: 1 });
    const scene = name === 'C';
    const crossing = change === '1' && !scene;
    const variant = crossing ? trial ? '&cone' : '&mesh' : '';
    const url = scene ? 'extensions/surface/scene.html' :
        'test/future/surface.html?page=' + name + variant + (explicit ? '&explicit' : '');
    const errors = [], messages = [], result = { url, errors, messages };
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => messages.push([message.type(), message.text()]));
    await page.route('**/*', async route => {
        const request = new URL(route.request().url());
        const file = request.pathname;
        if (request.origin !== 'http://localhost' ||
            !/^\/(test\/future\/surface\.html|extensions\/surface\/scene\.(html|css)|distrib\/jsxgraph(core\.js|-(gl3d|scene)\.js|\.css))$/.test(file)) {
            return route.abort();
        }
        // Both loads use the same test page. C is the checkout's real scene.
        const source = file === '/test/future/surface.html' ? path.join(__dirname, 'surface.html') :
            path.join(checkout, file);
        if (plant && trial && file.endsWith('.html')) {
            let broken = fs.readFileSync(source, 'utf8');
            broken = broken.replace('#276bb2', '#00ff00').replace('#ffae20', '#000000')
                .replace('#113015', '#ff00ff').replace('#d13035', '#ffff00')
                .replace("type: 'graph', z: 'x^2-y^2'", "type: 'graph', color: '#ff00ff', z: 'x^2-y^2'")
                .replace('#a10e48', '#fff000').replace('#5bb7cb', '#222222');
            broken += '<script>Object.values(JXG.boards)[0].renderer.dumpToDataURI = () => ' +
                '"data:image/svg+xml;base64," + btoa(\'<svg xmlns="http://www.w3.org/2000/svg"/>\');</script>';
            return route.fulfill({ contentType: 'text/html', body: broken });
        }
        return route.fulfill({ path: source });
    });
    try {
        await page.goto('http://localhost/' + url);
        await page.evaluate(() => new Promise(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const image = (await page.screenshot()).toString('base64');
        const pixels = await page.evaluate(async ({ image, positions, scene, solid }) => {
            async function read(uri, x = 0, y = 0) {
                const img = new Image();
                img.src = uri;
                await img.decode();
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0);
                return positions.map(([sx, sy]) => Array.from(ctx.getImageData(sx - x, sy - y, 1, 1).data));
            }
            const screen = (await read('data:image/png;base64,' + image)).map(rgba => rgba.slice(0, 3));
            const output = { screen };
            try {
                const board = Object.values(JXG.boards)[0];
                const v = board.objectsList.find(obj => obj.elType === 'view3d');
                const layer = v.glLayer(false);
                output.mode = layer?.mode;
                output.occluders = layer?.occluders().length;
                if (!scene) {
                    output.sheet = surface.elType;
                    output.glider = glider.slide === surface && Math.abs(glider.Z()) < 1e-6;
                    output.line = { type: line.elType, ...line.occlusionStats };
                    if (solid) output.cone = [cone.elType, cone.faces.length];
                }
                const returned = board.renderer.dumpToDataURI();
                output.promise = returned instanceof Promise;
                const uri = await returned;
                const xml = new DOMParser().parseFromString(atob(uri.split(',')[1]), 'image/svg+xml');
                const png = Array.from(xml.querySelectorAll('image'), el => el.getAttribute('href'))
                    .filter(url => url?.startsWith('data:image/png;base64,'));
                output.pngs = png.length;
                output.canvases = xml.querySelectorAll('canvas').length;
                if (png.length) {
                    const rect = board.containerObj.getBoundingClientRect();
                    output.exported = await read(png[0], Math.round(rect.x), Math.round(rect.y));
                }
            } catch (e) {
                output.failure = e.message;
            }
            return output;
        }, { image, positions: points[name], scene, solid: crossing && trial });
        Object.assign(result, pixels);
        result.wrongFront = foreground(name, pixels.screen, crossing);
    } finally {
        await page.close();
    }
    return result;
}

function compare(name, before, after) {
    const delta = differences(before.screen, after.screen);
    const warnings = after.messages.filter(([level, message]) =>
        (level === 'error' || level === 'warning') && !message.includes('GPU stall due to ReadPixels'));
    const absent = !after.exported || before.exported.some((rgba, i) => rgba[3] && !after.exported[i][3]);
    const failures = [];
    if (after.errors.length || after.failure) failures.push('exception');
    if (!/^webgl[12]$/.test(after.mode)) failures.push('no GL context');
    if (change === '2' && !after.promise) failures.push('no promise');
    if (name !== 'C') {
        if (!after.glider) failures.push('glider');
        if (change === '1' && (after.cone?.[0] !== 'cone3d' || after.cone[1] !== 25)) failures.push('cone');
    }
    const newFront = after.wrongFront.filter(i => !before.wrongFront.includes(i));
    const wrong = absent || delta.some(n => n > 16) || newFront.length > 0;
    const verdict = failures.length ? 'test fails' : warnings.length ? 'warning' :
        wrong ? 'silent wrong picture' : after.wrongFront.length ? 'existing silent wrong picture' : 'works';
    return { delta, absent, failures, warnings, newFront, wrong, verdict };
}

async function run() {
    if (!['base', 'port', 'native', 'hooks'].includes(design) || !/^(control|[1-4])$/.test(change)) {
        throw new Error('Expected control checkout, trial checkout, design and change');
    }
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || undefined });
    try {
        console.log(JSON.stringify({ design, change, explicit, plant, browser: browser.version(), points }));
        for (const name of ['A', 'B', 'C']) {
            if (name === 'B' && !['native', 'hooks'].includes(design)) continue;
            const before = await capture(browser, base, name, false);
            const after = await capture(browser, head, name, true);
            if (before.errors.length || before.failure || !before.exported?.some(rgba => rgba[3]) ||
                !/^webgl[12]$/.test(before.mode)) {
                throw new Error('Unusable control ' + name + ' ' + JSON.stringify(before));
            }
            const comparison = compare(name, before, after);
            console.log(JSON.stringify({ name, before, after, comparison }));
            if (comparison.verdict !== 'works') process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
}

run().catch(e => { console.error(e); process.exitCode = 2; });
