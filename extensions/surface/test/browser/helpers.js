/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Shared Playwright helpers. Build the core and the extension bundles before running.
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

// Browser tests must fail when the selected engine or its driver is missing.
export async function launch() {
    const engine = process.env.JXG_BROWSER || 'chromium';
    const pw = createRequire(import.meta.url)('playwright');
    return pw[engine].launch({
        executablePath: process.env[engine.toUpperCase()],
        args: engine === 'chromium' ? CHROMIUM_ARGS : [],
        headless: engine !== 'firefox' || !process.env.DISPLAY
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
    { dpr = 1, viewport = { width: 1100, height: 900 }, hasTouch = false, init } = {}
) {
    const context = await browser.newContext({
        viewport,
        hasTouch,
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
