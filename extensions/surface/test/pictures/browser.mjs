import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const engine = process.env.ENGINE || 'chromium';
export const dist = process.env.DIST || fileURLToPath(new URL('../../../../distrib/', import.meta.url));
export const out = process.env.OUT || 'pictures';
mkdirSync(out, { recursive: true });

export async function launch() {
    const pw = createRequire(import.meta.url)('playwright');
    if (engine === 'webkit') return pw.webkit.launch();
    if (engine === 'firefox') return pw.firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } });
    return pw.chromium.launch({
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        executablePath: process.env.CHROMIUM || undefined
    });
}

export async function page(br, build = dist, gl1 = false, { size = 500, ratio = 1 } = {}) {
    const c = await br.newContext({ viewport: { width: size + 20, height: size + 20 }, deviceScaleFactor: ratio });
    const p = await c.newPage();
    await p.setContent(
        `<!doctype html><body style="margin:0;background:#fff"><div id="box" style="width:${size}px;height:${size}px;position:relative;overflow:hidden"></div>`
    );
    await p.evaluate((forced) => {
        window.errors = [];
        window.addEventListener('error', (e) => window.errors.push(e.message));
        if (!forced) return;
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (t, ...r) {
            return t === 'webgl2' ? null : get.call(this, t, ...r);
        };
        if (forced === 'nodepth') {
            const extension = WebGLRenderingContext.prototype.getExtension;
            WebGLRenderingContext.prototype.getExtension = function (name) {
                return name === 'WEBGL_depth_texture' ? null : extension.call(this, name);
            };
        }
    }, gl1);
    await p.addScriptTag({ path: build + '/jsxgraphcore.js' });
    await p.addScriptTag({ path: build + '/jsxgraph-gl3d.js' });
    await p.evaluate(() => {
        window.warnings = [];
        JXG.warn = (message) => window.warnings.push(String(message));
    });
    return {
        p,
        close: async () => {
            const errors = await p.evaluate(() => window.errors);
            await c.close();
            if (errors.length) throw Error(errors.join('\n'));
        }
    };
}
