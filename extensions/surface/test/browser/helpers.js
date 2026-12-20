// Shared helpers for the Node Playwright browser tests (spec §6).
// Each *.browser.js file starts one server and one browser:
//
//   const server = await serve();
//   const browser = await launch();
//   const p = await page(browser, server.url + '/extensions/surface/index.html');
//
// Pages load ../../distrib/jsxgraphcore.js and the bundle under test, so run
// `make surface` first. Everything here is deterministic: a fixed viewport,
// device scale factor 1, locale, time zone, colour scheme and reduced motion.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

// WebGL in headless Chromium through SwiftShader.
export const CHROMIUM_ARGS = [
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader'
];

const TYPES = {
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml'
};

let playwright;
// Playwright lives outside this package (NODE_PATH), which ESM ignores, so
// fall back to require. JXG_TEST_PLAYWRIGHT may name its index.mjs directly.
async function loadPlaywright() {
    if (playwright !== undefined) return playwright;
    playwright = null;
    try {
        playwright = process.env.JXG_TEST_PLAYWRIGHT
            ? await import(process.env.JXG_TEST_PLAYWRIGHT)
            : createRequire(import.meta.url)('playwright');
    } catch {
        try {
            playwright = createRequire(import.meta.url)('playwright');
        } catch {
            playwright = null;
        }
    }
    return playwright;
}

/** Static server on 127.0.0.1 with a random port. Paths resolve below `root`. */
export async function serve(root = ROOT) {
    const base = resolve(root);
    const server = createServer(async (req, res) => {
        try {
            const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
            let file = resolve(join(base, pathname));
            if (file !== base && !file.startsWith(base + sep)) throw Error('outside root');
            if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
            const body = await readFile(file);
            res.writeHead(200, {
                'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
                'Cache-Control': 'no-store'
            });
            res.end(body);
        } catch {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
        }
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    return {
        url: 'http://127.0.0.1:' + server.address().port,
        close: () =>
            new Promise((done) => {
                server.closeAllConnections?.();
                server.close(() => done());
            })
    };
}

/** Headless Chromium with SwiftShader WebGL. CHROMIUM overrides the executable. */
export async function launch() {
    const pw = await loadPlaywright();
    if (!pw) throw Error('Playwright is not available');
    const chromium = pw.chromium ?? pw.default?.chromium;
    return chromium.launch({
        args: CHROMIUM_ARGS,
        ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
    });
}

/**
 * A new page in its own context. `init` is a function or script source run
 * before any page script (Playwright addInitScript). Page errors are collected
 * in `page.errors`.
 */
export async function page(
    browser,
    url,
    { dpr = 1, viewport = { width: 1100, height: 900 }, init } = {}
) {
    const context = await browser.newContext({
        viewport,
        deviceScaleFactor: dpr,
        locale: 'en-US',
        timezoneId: 'UTC',
        colorScheme: 'light',
        reducedMotion: 'reduce'
    });
    const p = await context.newPage();
    p.errors = [];
    p.on('pageerror', (error) => p.errors.push(String(error)));
    if (init) await p.addInitScript(init);
    if (url) await p.goto(url);
    return p;
}

/** Resolves after two animation frames, so deferred SVG writes have landed. */
export function nextFrame(p) {
    return p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    );
}

/**
 * Synchronously skips the test and returns true when Playwright cannot be found.
 * With JXG_REQUIRE_BROWSER set (CI does), a missing Playwright throws instead,
 * so the suite fails rather than passing with every test skipped.
 */
export function skipUnlessPlaywright(t) {
    let found = false;
    if (process.env.JXG_TEST_PLAYWRIGHT) found = existsSync(process.env.JXG_TEST_PLAYWRIGHT);
    if (!found)
        try {
            createRequire(import.meta.url).resolve('playwright');
            found = true;
        } catch {
            found = false;
        }
    if (!found && requireBrowser())
        throw Error('Playwright is not available, and JXG_REQUIRE_BROWSER forbids skipping');
    if (!found) t.skip('Playwright is not available');
    return !found;
}

/** True when JXG_REQUIRE_BROWSER is set to anything but '' or '0'. */
function requireBrowser() {
    const value = process.env.JXG_REQUIRE_BROWSER;
    return !!value && value !== '0';
}
