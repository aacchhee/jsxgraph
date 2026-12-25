// WP6 browser tests: the explorer's 3D panel (panel3d.js) inside the explorer, on index.html and
// on lessons mounted with mountSurfaceLesson. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/explorer.browser.js'
/* global figure, fig, JXG, SurfaceExplorer, SurfaceScene, mountSurfaceLesson */ // page globals, read inside page.evaluate
// index.html declares `const figure`; a top-level const cannot be reassigned from page.evaluate,
// so the tests address the current figure as `window.fig`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

let server, browser;
before(async () => {
    if (skipUnlessPlaywright({ skip() {} })) return;
    server = await serve();
    browser = await launch();
});
after(async () => {
    await browser?.close();
    await server?.close();
});

// index.html, optionally remounted as a lesson; resolves once the GL layer has left 'pending'.
async function open(t, { lesson = null, attrs = {}, init, viewport, dpr = 1 } = {}) {
    const p = await page(browser, null, { init, dpr, ...(viewport ? { viewport } : {}) });
    t.after(() => p.context().close());
    await p.goto(server.url + '/extensions/surface/index.html');
    await p.waitForFunction(() => typeof figure !== 'undefined');
    await p.evaluate(() => (window.fig = figure));
    if (lesson)
        await p.evaluate(
            ([name, a]) => {
                fig.destroy();
                window.fig = mountSurfaceLesson(document.querySelector('#figure'), name, a);
            },
            [lesson, attrs]
        );
    await ready(p);
    return p;
}
const ready = (p) =>
    p
        .waitForFunction(() => fig.inspect().mode !== 'pending', null, { timeout: 15000 })
        .then(() => settle(p));
// Two animation frames and the renderer's deferred attribute writes.
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
const inspect = (p) =>
    p.evaluate(() => {
        const i = fig.inspect();
        return JSON.parse(JSON.stringify(i));
    });
// Page px of a world point on the 3D panel.
const screenOf = (p, xyz) =>
    p.evaluate((q) => {
        const r = document.querySelector('.sx-view').getBoundingClientRect(),
            s = fig.inspect().project(q);
        return [r.left + s[0], r.top + s[1]];
    }, xyz);
const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

test('the interpreted formula typesets the plotted expression and keeps source editable', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { viewport: { width: 360, height: 780 } });
    const input = p.locator('input[name=formula]');
    const label = p.locator('.sx-interpreted');
    const math = label.locator('math');
    assert.equal(await input.inputValue(), '7xy/e^(x^2+y^2)');
    assert.equal(await math.count(), 1);
    assert.equal(await math.locator('mfrac').count(), 1);
    assert.equal(await math.locator('msup').count(), 3);
    assert.equal(await math.locator('mfrac > :first-child').textContent(), '7·x·y');
    assert.ok(await label.evaluate((node) => node.scrollHeight <= node.clientHeight), 'unclipped fraction');
    const plot = async (source) => {
        await input.fill(source);
        await input.press('Enter');
    };
    await plot('sqrt(x^2+y^2)+sin(pi*x)');
    assert.equal(await math.locator('msqrt msup').count(), 2);
    assert.match(await math.textContent(), /sin\(π·x\)/);
    await plot('(-x)^2-x^2^3');
    assert.equal(await math.textContent(), '(−x)2−x23');
    assert.equal(await math.locator('msup > msup').count(), 1);
    const previous = await label.innerHTML();
    await plot('<img src=invalid>');
    assert.equal(await label.innerHTML(), previous);
    assert.ok(await p.locator('.sx-error').innerText());
    await plot('x+y+'.repeat(30) + '1');
    assert.equal(await math.locator('mi').count(), 60);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    noErrors(p);
});

test('the interpreted formula retains operator text without MathML support', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: () => Object.defineProperty(window, 'MathMLElement', { value: undefined }) });
    assert.equal(await p.locator('.sx-interpreted span:last-child').textContent(), '7·x·y/e^(x^2+y^2)');
    noErrors(p);
});

test('mount, remount and destroy: two boards, one live GL context, nothing left after destroy', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        const out = {},
            G = JXG.GL3D,
            count = () => ({ boards: Object.keys(JXG.boards).length, live: G.GLBudget.live() });
        out.mounted = { ...count(), mode: fig.inspect().mode, canvas: !!document.querySelector('.sx-view canvas') };
        const view = document.querySelector('.sx-view');
        out.attrs = [view.getAttribute('role'), view.tabIndex, !!view.ariaLabel, view.dataset.gl];
        const layer = fig.view3d.glLayer(false);
        fig.destroy();
        out.destroyed = { ...count(), layer: layer.destroyed === true, html: document.querySelector('#figure').innerHTML };
        fig.destroy(); // idempotent
        const paper = new Set(), media = window.matchMedia;
        window.matchMedia = (query) => {
            const list = media.call(window, query), add = list.addEventListener, remove = list.removeEventListener;
            if (query === 'print') {
                list.addEventListener = (type, f) => { paper.add(f); add.call(list, type, f); };
                list.removeEventListener = (type, f) => { paper.delete(f); remove.call(list, type, f); };
            }
            return list;
        };
        window.fig = SurfaceExplorer.mount('#figure', { expression: 'x^2-y^2', point: [0.5, 0.5] });
        const t0 = performance.now();
        while (fig.inspect().mode === 'pending' && performance.now() - t0 < 10000) await new Promise(requestAnimationFrame);
        out.remounted = { ...count(), mode: fig.inspect().mode };
        out.paper = [paper.size > 0];
        fig.destroy();
        out.paper.push(paper.size);
        out.again = count();
        return out;
    });
    assert.deepEqual(r.mounted, { boards: 2, live: 1, mode: 'webgl2', canvas: true });
    assert.deepEqual(r.attrs, ['img', 0, true, 'webgl2']);
    assert.deepEqual(r.destroyed, { boards: 0, live: 0, layer: true, html: '' });
    assert.deepEqual(r.remounted, { boards: 2, live: 1, mode: 'webgl2' });
    assert.deepEqual(r.again, { boards: 0, live: 0 });
    assert.deepEqual(r.paper, [true, 0]);
    noErrors(p);
});

test('the explorer and a scene from another script release each other on one host', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(() => {
        fig.destroy();
        const host = document.querySelector('#figure'),
            spec = { objects: [{ type: 'graph', z: 'x+y' }] },
            boards = () => Object.values(JXG.boards),
            out = [];
        // The scene bundle on its own does not know host.explorer, so take that away between the mounts.
        for (const [first, second] of [
            [() => SurfaceScene.mount(host, spec), () => SurfaceExplorer.mount(host, { preset: 'saddle' })],
            [() => SurfaceExplorer.mount(host, { preset: 'saddle' }), () => SurfaceScene.mount(host, spec)]
        ]) {
            const old = first(),
                before = boards();
            delete host.explorer;
            const current = second(),
                leaked = boards().filter((b) => before.includes(b)).length;
            old.destroy();
            const views = host.querySelectorAll('.sx-view').length;
            current.destroy();
            out.push({ leaked, views, left: [boards().length, host.childElementCount] });
        }
        return out;
    });
    const clean = { leaked: 0, views: 1, left: [0, 0] };
    assert.deepEqual(r, [clean, clean]);
    noErrors(p);
});

for (const [name, viewport] of [
    ['desktop', null],
    ['phone', { width: 360, height: 780 }]
]) {
    test(`B9 (${name}): box corners within 1 px of the legacy projection`, async (t) => {
        if (skipUnlessPlaywright(t)) return;
        const p = await open(t, { viewport });
        const r = await p.evaluate(() => {
            const view = fig.view3d,
                board = view.board,
                W = board.canvasWidth,
                H = board.canvasHeight,
                { azimuth, elevation } = fig.inspect().camera,
                s = Math.min(W / 3.31, H / 3.05),
                c = Math.cos(azimuth),
                sn = Math.sin(azimuth),
                h = Math.cos(elevation),
                v = Math.sin(elevation),
                right = [c, sn, 0].map((x) => (2 * x * s) / W),
                up = [-sn * v, c * v, h].map((x) => (2 * x * s) / H),
                [[a, b], [cc, d], [lo, hi]] = view.bbox3D;
            let worst = 0;
            for (const x of [a, b])
                for (const y of [cc, d])
                    for (const z of [lo, hi]) {
                        const n = [(2 * (x - a)) / (b - a) - 1, (2 * (y - cc)) / (d - cc) - 1, 1.48 * ((z - lo) / (hi - lo) - 0.5)],
                            dot = (e) => e[0] * n[0] + e[1] * n[1] + e[2] * n[2],
                            legacy = [((1 + dot(right)) * W) / 2, ((1 - dot(up)) * H) / 2],
                            svg = fig.inspect().project([x, y, z]);
                        worst = Math.max(worst, Math.hypot(svg[0] - legacy[0], svg[1] - legacy[1]));
                    }
            return { worst, W, H, camera: fig.inspect().camera };
        });
        assert.ok(r.worst <= 1, JSON.stringify(r));
        close(r.camera.azimuth, -0.55, 1e-9, 'default azimuth');
        close(r.camera.elevation, 0.52, 1e-9, 'default elevation');
        assert.equal(r.camera.zoom, 1);
        noErrors(p);
    });
}

test('the near side follows horizontal drags and arrow keys', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    // The default camera looks toward the origin from the negative x, negative y quadrant.
    const frontX = async () => (await screenOf(p, [-1, -1, 0]))[0];
    const b = await p.locator('.sx-view').boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    for (const [dx, key] of [[30, 'ArrowRight'], [-30, 'ArrowLeft']]) {
        const start = await frontX();
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + dx, y, { steps: 6 });
        await p.mouse.up();
        const dragged = await frontX();
        assert.ok((dragged - start) * dx > 0, `drag ${dx}px moved the near point from ${start} to ${dragged}`);
        await p.locator('.sx-view').press(key);
        const keyed = await frontX();
        assert.ok((keyed - dragged) * dx > 0, `${key} moved the near point from ${dragged} to ${keyed}`);
    }
    noErrors(p);
});

test('B8 keys and drag, then Reset', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const cam = async () => (await inspect(p)).camera;
    const c0 = await cam();
    await p.focus('.sx-view');
    for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowUp');
    const up = await cam();
    close(up.elevation, c0.elevation + 0.6, 1e-9, 'ArrowUp×6 raises the elevation by 0.6');
    await p.keyboard.press('ArrowLeft');
    const left = await cam();
    close(left.azimuth, c0.azimuth + 0.12, 1e-9, '← raises the azimuth');
    await p.keyboard.press('+');
    close((await cam()).zoom, 1.1, 1e-12, '+ zooms');
    await p.keyboard.press('-');
    close((await cam()).zoom, 1, 1e-12, '- zooms back');
    // PageUp/PageDown are swallowed (no View3D preset views).
    await p.keyboard.press('PageUp');
    close((await cam()).azimuth, left.azimuth, 1e-12, 'PageUp changes nothing');
    // Drag +100 px: azimuth −1.2 (−dx·0.012), elevation unchanged.
    const box = await p.locator('.sx-view').boundingBox(),
        x = box.x + box.width / 2,
        y = box.y + box.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 100, y, { steps: 10 });
    await p.mouse.up();
    await settle(p);
    const dragged = await cam();
    close(dragged.azimuth, left.azimuth - 1.2, 1e-9, 'drag +100 px');
    close(dragged.elevation, up.elevation, 1e-12, 'horizontal drag keeps the elevation');
    assert.equal((await inspect(p)).mode, 'webgl2');
    assert.equal(await p.evaluate(() => fig.view3d.glLayer(false).pickScale), 1, 'pick scale restored after the drag');
    assert.deepEqual(
        await p.evaluate(() => {
            const L = fig.view3d.glLayer(false);
            return [L.renderScale, L.canvas.width === Math.round(L.board.canvasWidth * Math.min(2, devicePixelRatio))];
        }),
        [1, true],
        'full-resolution colour pass restored after the drag'
    );
    await p.click('.sx-reset');
    const reset = await cam();
    close(reset.azimuth, c0.azimuth, 1e-9, 'Reset azimuth');
    close(reset.elevation, c0.elevation, 1e-9, 'Reset elevation');
    assert.equal(reset.zoom, 1);
    noErrors(p);
});

test('tap pick selects the surface point under the pointer (within 1e-3); inspect() shape', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const f = (x, y) => (7 * x * y) / Math.exp(x * x + y * y);
    const [x, y] = await screenOf(p, [1, 0.5, f(1, 0.5)]);
    await p.mouse.click(x, y);
    await settle(p);
    const i = await inspect(p);
    close(i.point.xyz[0], 1, 1e-3, 'x');
    close(i.point.xyz[1], 0.5, 1e-3, 'y');
    close(i.point.xyz[2], f(i.point.xyz[0], i.point.xyz[1]), 1e-9, 'z = f(x, y)');
    const fns = await p.evaluate(() => {
        const s = fig.inspect();
        return ['isOccluded', 'pick', 'project'].map((k) => typeof s[k]);
    });
    assert.deepEqual(fns, ['function', 'function', 'function']);
    assert.deepEqual(
        Object.keys(i).sort(),
        ['analysis', 'arrow', 'boards', 'camera', 'gl', 'lines', 'map', 'marks', 'mode', 'params', 'playing', 'point'].sort()
    );
    assert.deepEqual(i.gl, { renderScale: 1, pickScale: 1 });
    assert.deepEqual(Object.keys(i.analysis).sort(), ['constraint', 'critical', 'extrema', 'lambda', 'marks']);
    assert.deepEqual([i.params, i.playing, i.analysis.constraint], [{}, false, null]);
    assert.deepEqual(Object.keys(i.camera).sort(), ['azimuth', 'elevation', 'projection', 'zoom']);
    assert.deepEqual(Object.keys(i.point).sort(), ['occluded', 'screen', 'xyz']);
    assert.equal(i.boards, 2);
    assert.equal(i.point.occluded, false);
    const box = await p.locator('.sx-view').boundingBox();
    assert.ok(Math.hypot(i.point.screen[0] - (x - box.x), i.point.screen[1] - (y - box.y)) < 3, 'P is drawn at the tap');
    assert.equal(typeof i.lines, 'object');
    assert.ok(i.map && typeof i.map === 'object', 'map part');
    // pick() answers the same as a tap, project() inverts it.
    const back = await p.evaluate(([sx, sy]) => {
        const r = document.querySelector('.sx-view').getBoundingClientRect();
        return fig.inspect().pick([sx - r.left, sy - r.top]);
    }, [x, y]);
    close(back[0], 1, 1e-3, 'pick x');
    close(back[1], 0.5, 1e-3, 'pick y');
    noErrors(p);
});

test('a tap selects the point under the pointer on a scaled page', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const f = (x, y) => (7 * x * y) / Math.exp(x * x + y * y);
    for (const [outer, inner, x, y] of [
        ['', '', 1, 0.5],
        ['', 'transform: scale(0.6)', 0.5, 0.9],
        ['', 'transform: scale(1.5); transform-origin: 0 0', 1, 0.5],
        ['zoom: 1.5', '', 0.5, 0.9],
        ['position: absolute; left: 50%; transform: translate(-50%, 20px) scale(0.8)', 'transform: scale(1.3, 0.9)', 1, 0.5]
    ]) {
        await p.evaluate(([outer, inner]) => {
            const figure = document.querySelector('#figure');
            figure.parentElement.style.cssText = outer;
            figure.style.cssText = inner;
            figure.querySelector('.sx-view').scrollIntoView({ block: 'center' });
        }, [outer, inner]);
        await settle(p);
        // The browser itself tells where a pixel of the view is on the screen.
        const at = await p.evaluate((q) => {
            const mark = document.createElement('i'), [left, top] = fig.inspect().project(q);
            mark.style.cssText = `position: absolute; left: ${left - 1}px; top: ${top - 1}px; width: 2px; height: 2px`;
            document.querySelector('.sx-view').append(mark);
            const r = mark.getBoundingClientRect();
            mark.remove();
            return [r.left + r.width / 2, r.top + r.height / 2];
        }, [x, y, f(x, y)]);
        await p.mouse.click(...at);
        await settle(p);
        const { point } = await p.evaluate(() => fig.answer()), name = `${outer} ${inner}`;
        close(point[0], x, 0.01, 'x with ' + name);
        close(point[1], y, 0.01, 'y with ' + name);
    }
    noErrors(p);
});

// On the bowl x² + y² at c = 1 the far arc of the level circle is visible at the default camera
// and the left part is hidden by the near wall, until the view is raised (ArrowUp×6). The world
// points are checked against a ray cast through the displayed box (z is squashed by boxAspect):
// [1, 0, 1] (far arc) is visible, [-1, 0, 1] (left) hidden. [0, 1, 1], named in the spec's M9, is
// also hidden at reset: its sight line re-enters the surface near the corner (-1.70, -1.77).
test('level lesson: world-space occlusion at reset and from above; rim hidden length', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'level' });
    const points = [
        [1, 0, 1],
        [-1, 0, 1],
        [0, 1, 1]
    ];
    const state = () =>
        p.evaluate((pts) => {
            const s = fig.inspect(),
                view = fig.view3d,
                e = view.matrix3DRot[3],
                S = view.getDisplayScale(),
                d = [e[1] / S[0], e[2] / S[1], e[3] / S[2]],
                n = Math.hypot(...d);
            // Ray cast truth: does the sight line from p dip below z = x² + y² inside the domain?
            const truth = (q) => {
                for (let k = 1; k < 4000; k++) {
                    const t = (k * 0.002) / 1,
                        x = q[0] + (t * d[0]) / n,
                        y = q[1] + (t * d[1]) / n,
                        z = q[2] + (t * d[2]) / n;
                    if (Math.abs(x) > 2 || Math.abs(y) > 2) return false;
                    if (z < x * x + y * y - 1e-6) return true;
                }
                return false;
            };
            return {
                occluded: pts.map((q) => s.isOccluded(q)),
                truth: pts.map(truth),
                rim: s.lines.rim,
                camera: s.camera
            };
        }, points);
    const s0 = await state();
    assert.deepEqual(s0.occluded, [false, true, true], JSON.stringify(s0));
    assert.deepEqual(s0.truth, s0.occluded, 'agrees with the ray cast');
    assert.ok(s0.rim && s0.rim.hidden > 0, JSON.stringify(s0.rim));
    await p.focus('.sx-view');
    for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowUp');
    await settle(p);
    const s1 = await state();
    assert.deepEqual(s1.occluded, [false, false, false], JSON.stringify(s1));
    assert.deepEqual(s1.truth, s1.occluded, 'agrees with the ray cast');
    assert.equal(s1.rim.hidden, 0);
    assert.match(await p.textContent('.sx-rotate'), /Drag to rotate/);
    await p.click('.sx-reset');
    await settle(p);
    const s2 = await state();
    assert.deepEqual(s2.occluded, s0.occluded);
    close(s2.camera.elevation, s0.camera.elevation, 1e-9, 'Reset');
    noErrors(p);
});

test('A9: hollow P contrasts with the lit surface while occluded', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(() => {
        fig.destroy();
        window.fig = SurfaceExplorer.mount('#figure', { expression: 'x^2+y^2', point: [0, 0], overlays: [] });
    });
    await ready(p);
    assert.equal((await inspect(p)).mode, 'webgl2');
    const marker = p.locator('.sx-view [data-sx=P]');
    const rings = p.locator('.sx-view [data-sx=P], .sx-view [data-sx=P-outline]');

    for (const point of [
        [0, 0],
        [0, 1]
    ]) {
        await p.evaluate((point) => fig.restore({ point }), point);
        await settle(p);
        assert.equal((await inspect(p)).point.occluded, true);
        assert.match(await p.textContent('.sx-rotate'), /P is hidden/);
        const { x, y, width, height } = await marker.boundingBox();
        const cx = x + width / 2,
            cy = y + height / 2,
            clip = { x: Math.floor(cx) - 10, y: Math.floor(cy) - 10, width: 21, height: 21 };
        const withMarker = (await p.screenshot({ clip })).toString('base64');
        await rings.evaluateAll((nodes) => nodes.forEach((node) => (node.style.visibility = 'hidden')));
        const background = (await p.screenshot({ clip })).toString('base64');
        await rings.evaluateAll((nodes) => nodes.forEach((node) => node.style.removeProperty('visibility')));

        // Compare corresponding rendered pixels, including lighting, compositing and antialiasing.
        // Each octant needs a contrasting part of the ring and the centre must remain clear.
        const result = await p.evaluate(async ({ withMarker, background, center }) => {
            async function imageData(png) {
                const image = new Image();
                image.src = 'data:image/png;base64,' + png;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image, 0, 0);
                return ctx.getImageData(0, 0, canvas.width, canvas.height);
            }
            const [marked, bare] = await Promise.all([imageData(withMarker), imageData(background)]);
            const luminance = (pixels, i) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, channel) => {
                const c = pixels[i + channel] / 255;
                return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
            }, 0);
            const octants = Array(8).fill(1);
            let clear = true;
            for (let iy = 0; iy < marked.height; iy++) {
                for (let ix = 0; ix < marked.width; ix++) {
                    const offset = 4 * (iy * marked.width + ix),
                        dx = (ix + 0.5) / devicePixelRatio - center[0],
                        dy = (iy + 0.5) / devicePixelRatio - center[1],
                        r = Math.hypot(dx, dy),
                        a = luminance(marked.data, offset),
                        b = luminance(bare.data, offset);
                    if (r < 3) clear &&= a === b;
                    if (r < 4 || r > 9) continue;
                    const octant = Math.floor(((Math.atan2(dy, dx) + Math.PI) / Math.PI) * 4) % 8;
                    octants[octant] = Math.max(octants[octant], (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
                }
            }
            return { clear, contrast: Math.min(...octants) };
        }, { withMarker, background, center: [cx - clip.x, cy - clip.y] });
        assert.equal(result.clear, true, `P at ${point} stays hollow`);
        assert.ok(result.contrast >= 3, `P at ${point} has ${result.contrast.toFixed(2)}:1 contrast in its weakest octant`);
        t.diagnostic(`P at ${point} had at least ${result.contrast.toFixed(2)}:1 contrast in each octant`);
    }

    await p.evaluate(() => fig.camera({ elevation: 1.1 }));
    await settle(p);
    assert.equal((await inspect(p)).point.occluded, false);
    assert.equal(await marker.getAttribute('fill'), '#db285d');
    assert.equal(await p.locator('.sx-view [data-sx=P-outline]').isVisible(), false);
    assert.doesNotMatch(await p.textContent('.sx-rotate'), /P is hidden/);
    noErrors(p);
});

test('slope lesson: the arrow points along θ on screen; P and arrow colours', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'slope' });
    const side = async () => {
        const i = await inspect(p);
        return { dx: i.arrow.tip[0] - i.point.screen[0], faint: i.arrow.faint };
    };
    const at45 = await side();
    assert.ok(at45.dx > 15, 'arrow right of P at 45° ' + JSON.stringify(at45));
    assert.equal(at45.faint, false);
    await p.evaluate(() => {
        const el = document.querySelector('.sx-slide input');
        el.value = '225';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(p);
    const at225 = await side();
    assert.ok(at225.dx < -15, 'arrow left of P at 225° ' + JSON.stringify(at225));
    const colours = await p.evaluate(() =>
        ['P', 'arrow'].map((k) => document.querySelector(`.sx-view [data-sx=${k}]`)?.getAttribute('fill'))
    );
    assert.deepEqual(colours, ['#db285d', '#a10e48']);
    noErrors(p);
});

// No WebGL at all: the layer runs in mode 'cpu' (CPU depth), the surface is an SVG wireframe.
const NO_WEBGL = () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (/webgl/i.test(type)) return null;
        return get.call(this, type, ...rest);
    };
};

test('no WebGL: data-gl=cpu, wireframe drawn, tap and answer flow work, the hint says so', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { init: NO_WEBGL });
    const r = await p.evaluate(() => {
        const view = document.querySelector('.sx-view'),
            wire = view.querySelector('[data-sx=wireframe]');
        return {
            gl: view.dataset.gl,
            mode: fig.inspect().mode,
            wire: !!wire && (wire.getAttribute('d') || '').length > 100,
            canvas: view.querySelectorAll('canvas').length
        };
    });
    assert.equal(r.gl, 'cpu');
    assert.equal(r.mode, 'cpu');
    assert.ok(r.wire, 'wireframe path');
    assert.match(await p.textContent('.sx-rotate'), /wireframe/);
    // Tap on the surface: the CPU depth buffer picks it.
    const f = (x, y) => (7 * x * y) / Math.exp(x * x + y * y);
    const [x, y] = await screenOf(p, [1, 0.5, f(1, 0.5)]);
    await p.mouse.click(x, y);
    await settle(p);
    const a = await p.evaluate(() => ({ answer: fig.answer(), point: fig.inspect().point }));
    close(a.point.xyz[0], 1, 2e-2, 'cpu pick x');
    close(a.point.xyz[1], 0.5, 2e-2, 'cpu pick y');
    assert.ok(a.answer && JSON.stringify(a.answer).length > 2, 'answer ' + JSON.stringify(a.answer));
    // restore → the same point
    const restored = await p.evaluate((ans) => {
        fig.clear();
        const ok = fig.restore(ans);
        return { ok, xyz: fig.inspect().point?.xyz };
    }, a.answer);
    assert.equal(restored.ok, true);
    close(restored.xyz[0], a.point.xyz[0], 1e-9, 'restored x');
    noErrors(p);
});

test('export: the 3D board image contains the GL frame', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const uri = await p.evaluate(() => fig.board3d.renderer.dumpToDataURI(false));
    assert.ok(uri.startsWith('data:image/svg+xml'), uri.slice(0, 40));
    const svg = decodeURIComponent(escape(atob(uri.split(',')[1])));
    assert.ok(svg.includes('<image'), 'embedded GL frame');
    noErrors(p);
});

// Fix f (FEATURES §5): a drag on the contour map picks at quarter resolution in 3D and restores
// full-resolution picking within two frames of pointerup; the 3D point then sits on the surface.
test('fix f: map drag lowers the 3D pick scale, pointerup restores it and P is on the surface', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const box = await p.locator('.sx-map').boundingBox(),
        x0 = box.x + box.width * 0.55,
        y0 = box.y + box.height * 0.45;
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    await p.waitForTimeout(500); // Longer than the announcement delay, before drag intent.
    assert.equal(await p.textContent('.sx-announce'), '', 'wait for release before announcing a point');
    await p.mouse.move(x0 + 30, y0 + 20, { steps: 6 });
    const during = (await inspect(p)).gl;
    await p.mouse.move(x0 + 40, y0 + 30, { steps: 3 });
    await p.mouse.up();
    const after = await p.evaluate(
        () =>
            new Promise((r) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => {
                        const i = fig.inspect();
                        r({ gl: i.gl, xyz: i.point.xyz });
                    })
                )
            )
    );
    assert.equal(during.pickScale, 0.25, 'quarter-resolution picking while the map is dragged');
    assert.equal(during.renderScale, 1, 'the colour pass keeps full resolution');
    assert.equal(after.gl.pickScale, 1, 'pick scale restored within two frames of pointerup');
    const [x, y, z] = after.xyz;
    close(z, (7 * x * y) / Math.exp(x * x + y * y), 1e-9, 'z = f(P)');
    assert.ok(Math.hypot(x - 0, y - 0) > 0.05, 'P moved');
    // A tap on the map is not a drag: the pick scale never leaves 1.
    await p.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6);
    await p.mouse.down();
    await settle(p);
    assert.equal((await inspect(p)).gl.pickScale, 1, 'full precision for the first overlay after a tap');
    await p.mouse.up();
    assert.equal((await inspect(p)).gl.pickScale, 1);
    noErrors(p);
});

test('a drag in the view or on the map ends when a dialog takes the release', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const state = () => p.evaluate(() => [fig.camera(), fig.answer().point]);
    for (const [target, moved, next] of [
        ['.sx-view', 20, 'move'], ['.sx-view', 0, 'move'], ['.sx-view', 20, 'click'],
        ['.sx-map', 20, 'move'], ['.sx-map', 0, 'move'],
        ['.sx-view', 20, 'click elsewhere'], ['.sx-map', 20, 'click elsewhere']
    ]) {
        const name = `${target}, ${moved} px, then ${next}`;
        await p.locator(target).scrollIntoViewIfNeeded();
        const b = await p.locator(target).boundingBox(), x = b.x + 0.4 * b.width, y = b.y + 0.4 * b.height;
        await p.mouse.move(x, y);
        await p.mouse.down();
        if (moved) await p.mouse.move(x + moved, y);
        await settle(p);
        const pressed = await state();
        if (moved) assert.ok((await inspect(p)).gl.pickScale < 1, 'preview quality: ' + name);
        const opened = p.waitForEvent('dialog');
        await p.evaluate(() => { setTimeout(() => alert('The time is up.')); });
        const dialog = await opened, released = p.mouse.up();
        await dialog.accept();
        await released;
        if (next.startsWith('click')) {
            if (next !== 'click') await p.mouse.move(2, 2);
            await p.mouse.down();
            await p.mouse.up();
        } else {
            await p.mouse.move(x + 60, y + 20);
            await p.mouse.move(x + 90, y + 20);
        }
        await settle(p);
        if (next !== 'click') assert.deepEqual(await state(), pressed, 'does not follow the mouse: ' + name);
        assert.deepEqual((await inspect(p)).gl, { renderScale: 1, pickScale: 1 }, 'full quality: ' + name);
    }
    noErrors(p);
});

test('A11Y-6: scene orbit keys reach the underside and stop at the poles', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'mobius' });
    await p.focus('.sx-view');
    for (const [elevation, key, expected] of [
        [-0.5, 'ArrowDown', -0.6],
        [0.05, 'ArrowDown', -0.05],
        [Math.PI / 2, 'ArrowUp', Math.PI / 2],
        [-Math.PI / 2, 'ArrowDown', -Math.PI / 2]
    ]) {
        await p.evaluate((el) => fig.setCamera({ elevation: el }), elevation);
        await p.keyboard.press(key);
        close(await p.evaluate(() => fig.camera().elevation), expected, 1e-9, key);
    }
    noErrors(p);
});

test('dragging the direction handle replaces the typed angle even when the field keeps focus', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'explorer', attrs: { overlays: 'direction' } });
    const angle = p.locator('[name=angle]');
    await angle.fill('60.00');
    assert.equal(await angle.inputValue(), '60.00', 'keep the draft while typing');
    const b = await p.locator('.sx-map [data-sx=handle]').boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x - 28, y - 5, { steps: 4 });
    await p.mouse.up();
    await settle(p);
    const a = await p.evaluate(() => fig.shareState().a);
    assert.ok(a > 65, 'the map turned the direction');
    close(Number(await angle.inputValue()), a, 0.005, 'angle follows the handle');
    noErrors(p);
});

test('A9: Tab reaches the labelled direction handle and the arrows turn it without moving P', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'explorer', attrs: { lang: 'nb', overlays: 'direction' } });
    const state = () => p.evaluate(() => ({ angle: fig.shareState().a, point: fig.answer().point }));
    const before = await state();
    await p.focus('.sx-view');
    await p.keyboard.press('Tab');
    const handle = p.locator('.sx-map [data-sx=handle]');
    assert.ok(await handle.evaluate((e) => e.matches(':focus-visible')));
    assert.match(await handle.getAttribute('aria-label'), /Vinkel/);
    await p.keyboard.press('ArrowUp');
    await settle(p);
    const after = await state();
    assert.ok(after.angle > before.angle);
    assert.deepEqual(after.point, before.point);
    noErrors(p);
});

test('A11Y-11: swipe vertically to scroll, horizontally to drag, pinch to zoom the page', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await browser.newPage({ viewport: { width: 360, height: 600 }, isMobile: true, hasTouch: true });
    t.after(() => p.context().close());
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(String(e)));
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    async function move(points) {
        await touch('touchStart', points(0));
        // Simulate a scene refresh while the fingers are down, before the first pinch move.
        if (points(0).length === 2) await p.evaluate(() => { fig.board?.update(); });
        for (let i = 1; i <= 5; i++) await touch('touchMove', points(i));
        // Let scrolling settle before release so there is no fling into the next gesture.
        await p.waitForTimeout(100);
        await touch('touchEnd');
        await settle(p);
    }
    await p.goto(server.url + '/extensions/surface/index.html');
    await p.evaluate(() => {
        window.fig = figure;
        document.body.style.paddingBottom = '900px';
    });
    await ready(p);
    const state = () => p.evaluate(() => ({ camera: fig.camera(), answer: fig.answer() }));
    for (const target of ['map', 'view', 'scene']) {
        if (target === 'scene') {
            await p.evaluate(() => {
                window.fig = mountSurfaceLesson(document.querySelector('#figure'), 'plot3d');
            });
            await ready(p);
        }
        const board = p.locator(target === 'map' ? '.sx-map' : '.sx-view');
        const centre = () => board.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await centre();
        const b = await board.boundingBox(),
            x = b.x + 0.37 * b.width,
            y = b.y + 0.5 * b.height;
        const initial = await state(), top = await p.evaluate(() => scrollY);
        await move((i) => [{ x, y: y - 20 * i }]);
        assert.ok((await p.evaluate(() => scrollY)) > top, target + ' allows vertical scroll');
        assert.deepEqual(await state(), initial, target + ' ignores the scroll gesture');
        await centre();
        await move((i) => [{ x: x + 16 * i, y }]);
        const dragged = await state();
        if (target === 'map') {
            assert.notDeepEqual(dragged.answer, initial.answer);
            await p.touchscreen.tap(x, y);
            const tapped = (await state()).answer;
            assert.notDeepEqual(tapped, dragged.answer, 'tap to choose P');
            // Re-read the target after the tap. Wrapping readouts can shift the board.
            await settle(p);
            const point = await p.locator('.sx-map [data-sx=map-P]').boundingBox();
            const beforeDrag = await p.evaluate(() => scrollY);
            await move((i) => [{ x: point.x + point.width / 2, y: point.y + point.height / 2 - 9 * i }]);
            assert.ok((await state()).answer.point[1] > tapped.point[1], 'P itself still drags vertically');
            assert.equal(await p.evaluate(() => scrollY), beforeDrag);
        } else {
            assert.ok(dragged.camera.azimuth < initial.camera.azimuth, 'a rightward swipe reduces azimuth');
            assert.deepEqual(dragged.answer, initial.answer, 'orbit does not pick');
        }
        const beforePinch = await state();
        await move((i) => [{ id: 1, x: x - 30 - 12 * i, y }, { id: 2, x: x + 30 + 12 * i, y }]);
        assert.ok((await p.evaluate(() => visualViewport.scale)) > 1, target + ' allows native pinch zoom');
        assert.deepEqual(await state(), beforePinch, target + ' ignores pinch');
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    }
    await p.goto(server.url + '/extensions/surface/time.html');
    const plot = p.locator('.sx-map > .sx-board').first();
    const b = await plot.boundingBox();
    await move((i) => [{ x: b.x + b.width / 2, y: b.y + b.height / 2 - 20 * i }]);
    assert.ok((await p.evaluate(() => scrollY)) > 0, 'time plot allows vertical scroll');
    noErrors(p);
});

// U1: without autoParams an undeclared letter is an error; with it the letter becomes a slider.
test('autoParams off keeps "Unknown symbol"; on, a free letter gets a [0, 2] slider', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const off = await p.evaluate(async () => {
        document.querySelector('input[name=formula]').value = 'k*x^2+y';
        document.querySelector('.sx-go').click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return {
            msg: document.querySelector('.sx-error')?.textContent ?? '',
            sliders: document.querySelectorAll('.sx-param-host input[type=range]').length,
            params: fig.params()
        };
    });
    assert.match(off.msg, /Unknown symbol/);
    assert.equal(off.sliders, 0);
    assert.equal(off.params, null);
    const on = await p.evaluate(async () => {
        fig.destroy();
        window.fig = SurfaceExplorer.mount('#figure', { expression: 'k*x^2+y', autoParams: true });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const ps = fig.params(),
            input = document.querySelector('.sx-param-host input[type=range]');
        return {
            names: ps?.names ?? null,
            value: ps?.get('k'),
            range: input ? [+input.min, +input.max, +input.step] : null,
            msg: document.querySelector('.sx-error')?.textContent ?? ''
        };
    });
    assert.deepEqual(on.names, ['k']);
    assert.equal(on.value, 1);
    assert.deepEqual(on.range, [0, 2, 0.01]);
    assert.doesNotMatch(on.msg, /Unknown symbol/);
    noErrors(p);
});

// U1 play: values advance every frame, nothing notifies onChange, share notifications are
// throttled to one per 250 ms, the analysis waits until the values rest.
test('parameter play: advances, never notifies, throttles share changes, analyses after pause', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const r = await p.evaluate(async () => {
        fig.destroy();
        window.fig = SurfaceExplorer.mount('#figure', {
            expression: 'sin(x+a)cos(y)',
            domain: [
                [-3, 3],
                [-3, 3]
            ],
            params: [{ name: 'a', min: 0, max: 6, value: 0, step: 0.01, animate: { mode: 'loop', period: 4 } }],
            controls: ['critical'],
            overlays: ['critical']
        });
        const frames = (n) => new Promise((done) => (function f(k) { k ? requestAnimationFrame(() => f(k - 1)) : done(); })(n));
        await frames(4);
        let changes = 0,
            shares = [];
        fig.onChange(() => changes++);
        fig.onShareChange(() => shares.push(performance.now()));
        const before = fig.inspect().params.a;
        const button = document.querySelector('.sx-play');
        button.click();
        const t0 = performance.now();
        // The animation caps the simulated step at 100 ms. On software GL a frame can
        // take longer, so observe both elapsed time and actual progress before pausing.
        do {
            await frames(1);
        } while (performance.now() - t0 < 1200 ||
            (performance.now() - t0 < 10000 && (fig.params().get('a') <= 0.5 || shares.length < 2)));
        const elapsed = performance.now() - t0;
        const during = fig.inspect();
        fig.pause();
        const after = fig.inspect().params.a;
        const deadline = performance.now() + 5000;
        while (!fig.inspect().analysis.critical && performance.now() < deadline) await frames(1);
        const rest = fig.inspect();
        const gaps = shares.slice(1).map((s, i) => s - shares[i]);
        return {
            visible: button.getClientRects().length > 0,
            before,
            playingA: during.params.a,
            playing: during.playing,
            critical: during.analysis.critical,
            after,
            restA: rest.params.a,
            restPlaying: rest.playing,
            restCritical: rest.analysis.critical?.length ?? null,
            changes,
            elapsed,
            shares: shares.filter((s) => s > t0).length,
            minGap: gaps.length ? Math.min(...gaps) : null
        };
    });
    assert.equal(r.visible, true, 'Play button shown for an animated parameter');
    assert.equal(r.before, 0);
    assert.ok(r.playingA > 0.5, 'a advanced: ' + r.playingA);
    assert.equal(r.playing, true);
    assert.equal(r.critical, null, 'no analysis while playing');
    assert.equal(r.restA, r.after, 'pause stops the values');
    assert.equal(r.restPlaying, false);
    assert.ok(r.restCritical > 0, 'the analysis runs once the values rest');
    assert.equal(r.changes, 0, 'parameters never notify onChange');
    assert.ok(r.shares >= 2 && r.shares <= Math.ceil(r.elapsed / 250) + 2, 'share changes throttled: ' + r.shares);
    assert.ok(r.minGap === null || r.minGap >= 200, 'share gap ' + r.minGap);
    noErrors(p);
});

test('an inline explorer does not add nested slides to a Reveal deck', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    assert.equal(await p.locator('.sx-pair > *').count(), 2);
    assert.equal(await p.locator('.sx section').count(), 0);
});

test('height labels track the current range even at a large offset', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(() => {
        fig.destroy();
        window.fig = SurfaceExplorer.mount('#figure', {
            domain: [[0, 1], [0, 1]], expression: 'x(1-x)', point: null, overlays: []
        });
    });
    await ready(p);
    const heights = () => p.locator('.sx-view svg text').evaluateAll((nodes) => nodes
        .filter((node) => getComputedStyle(node).display !== 'none')
        .map((node) => node.textContent.trim().replace('−', '-'))
        .filter((s) => s && Number.isFinite(Number(s))).slice(-3).map(Number));
    assert.deepEqual(await heights(), [0, 0.125, 0.25]);
    await p.locator('[name=formula]').fill('1000+0.1x');
    await p.locator('[name=formula]').press('Enter');
    await settle(p);
    assert.deepEqual(await heights(), [1000, 1000.05, 1000.1]);
});

test('different parameter spans cannot collapse the map to a strip', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    for (const domain of [[[0, 100], [0, 1]], [[0, 1], [0, 100]]]) {
        await p.evaluate((box) => {
            fig.destroy();
            window.fig = SurfaceExplorer.mount('#figure', { expression: 'x*y', domain: box });
        }, domain);
        await ready(p);
        const { width, height } = await p.locator('.sx-map').boundingBox();
        assert.ok(Math.max(width, height) <= 3 * Math.min(width, height) + 1);
    }
});

test('a throwing explorer listener cannot block later answers or shared links', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const errors = [];
    p.on('console', (msg) => {
        if (msg.type() === 'error' && msg.text().includes('observer failed')) errors.push(msg.text());
    });
    await p.evaluate(() => {
        window.received = [];
        fig.onChange(() => { throw Error('answer observer failed'); });
        fig.onChange(({ point }) => window.received.push(['answer', point]));
        fig.onShareChange(() => { throw Error('share observer failed'); });
        fig.onShareChange(() => window.received.push(['share', fig.shareState().p]));
        fig.restore({ point: [0.25, 1] });
    });
    await settle(p);
    assert.deepEqual(await p.evaluate(() => window.received), [
        ['answer', [0.25, 1]],
        ['share', [0.25, 1]]
    ]);
    assert.equal(errors.length, 2);
    noErrors(p);
});

test('pressing the empty map preserves the initial formula error', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(() => {
        fig.destroy();
        window.fig = SurfaceExplorer.mount('#figure', { expression: 'x*(' });
    });
    await p.locator('.sx-map').first().click();
    assert.match(await p.locator('.sx-error').textContent(), /Expected/);
    assert.deepEqual(p.errors, []);
});

test('typing the circle centre explains that the point cannot be projected', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'lagrange' });
    for (const name of ['x', 'y']) await p.locator('[name=' + name + ']').fill('0');
    await p.locator('[name=y]').press('Enter');
    assert.match(await p.locator('.sx-error').textContent(), /constraint/);
});

test('the examples menu supports successive arrow keys and custom formulas', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const menu = p.locator('.sx-form + select'), formula = p.locator('[name=formula]');
    for (const index of [1, 2, 3]) {
        await menu.press('ArrowDown');
        assert.equal(await menu.evaluate((el) => el.selectedIndex), index);
        assert.equal(await formula.inputValue(), await menu.inputValue());
    }
    await formula.fill('x+y');
    assert.equal(await menu.inputValue(), '');
});

test('the height key follows its gradient on right-to-left pages', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.evaluate(() => { document.documentElement.dir = 'rtl'; });
    const [lo, hi] = await p.locator('.sx-scale span:not(:first-child)').evaluateAll(
        (labels) => labels.map((label) => label.getBoundingClientRect().left)
    );
    assert.ok(lo < hi);
});

test('Norwegian formula feedback includes the offending symbol', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'explorer', attrs: { lang: 'nb' } });
    const field = p.locator('[name=formula]');
    for (const [input, message] of [['x*(', /tall, en variabel eller en funksjon/], ['x+@', /Ukjent symbol “@”/]]) {
        await field.fill(input);
        await field.press('Enter');
        assert.match(await p.locator('.sx-error').textContent(), message);
    }
});

test('Norwegian decimal commas plot and share the same formula without guessing at pairs', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'explorer', attrs: { lang: 'nb', x: '1', y: '0' } });
    const field = p.locator('[name=formula]'), error = p.locator('.sx-error');
    const plot = async (text) => {
        await field.fill(text);
        await field.press('Enter');
    };
    await plot('0,5x^2');
    assert.equal(await error.textContent(), '');
    assert.equal(await field.inputValue(), '0.5x^2');
    assert.match(await p.locator('.sx-z').textContent(), /f\(P\) = 0,5/);
    const label = p.locator('.sx-interpreted math');
    assert.equal(await label.textContent(), '0.5·x2');
    const state = await p.evaluate(() => fig.shareState());
    assert.equal(state.f, '0.5x^2');
    for (const input of ['(1,2)', 'max(1,2)', 'atan2(x,y)', 'log(8,2)', '1,2,3', '1.2,3', '1, 2']) {
        await plot(input);
        assert.match(await error.textContent(), /punktum.*0\.5/);
        assert.equal(await label.textContent(), '0.5·x2');
        assert.equal(await p.evaluate(() => fig.shareState().f), state.f);
    }
    await plot('sin(0,5)+(x-1,25e-2)^2');
    assert.equal(await error.textContent(), '');
    assert.equal(await field.inputValue(), 'sin(0.5)+(x-1.25e-2)^2');
    const restore = (s) => p.evaluate((data) => fig.applyShareState(data).rejected, s);
    for (const f of ['(1,2)', '0,5x^2']) {
        assert.deepEqual(await restore({ ...state, f }), ['f']);
        assert.match(await error.textContent(), /punktum.*0\.5/);
        assert.equal(await field.inputValue(), 'sin(0.5)+(x-1.25e-2)^2');
    }
    await p.evaluate(() => { window.fig = mountSurfaceLesson('#figure', 'explorer', { lang: 'en' }); });
    assert.deepEqual(await restore(state), []);
    assert.equal(await field.inputValue(), '0.5x^2');
    await plot('1,000x');
    assert.match(await error.textContent(), /decimal point.*0\.5/);
    assert.equal(await p.evaluate(() => fig.shareState().f), state.f);
    noErrors(p);
});

test('editor borders and the outline of the white level curve have sufficient contrast', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'lagrange' });
    await p.locator('[name=x]').fill('0.3');
    await p.locator('[name=y]').fill('0.4');
    await p.locator('[name=y]').press('Enter');
    const colours = await p.evaluate(() => {
        const field = document.querySelector('[name=x]');
        const outline = document.querySelector('.sx-levelf-outline');
        return [getComputedStyle(field).borderTopColor, outline && getComputedStyle(outline).stroke];
    });
    for (const colour of colours) {
        assert.ok(colour);
        const [r, g, b] = colour.match(/\d+/g).map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4);
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        assert.ok(1.05 / (luminance + 0.05) >= 3, colour);
    }
});

test('A4 print refits the explorer without squeezing it and restores the screen size', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { viewport: { width: 1200, height: 900 } });
    const before = await p.evaluate(() => {
        const b = fig.view3d.board;
        const size = () => [b.canvasWidth, b.canvasHeight, b.containerObj.clientWidth, b.containerObj.clientHeight,
            b.unitX, b.unitY];
        window.screenSize = size;
        matchMedia('print').addEventListener('change', (event) => {
            if (event.matches) window.printSize = size();
        });
        return size();
    });
    await p.pdf({ format: 'A4' });
    const [w, h, width, height, sx, sy] = await p.evaluate(() => window.printSize);
    assert.ok(width < before[0], 'the sheet must be narrower than the screen');
    close(w, width, 1, 'paper width');
    close(h, height, 1, 'paper height');
    close(sx, sy, 1e-6, 'equal units');
    await p.waitForFunction((size) => window.screenSize()[0] === size, before[0]);
    assert.deepEqual(await p.evaluate(() => window.screenSize()), before);
    assert.deepEqual(p.errors, []);
});

async function printCopySizes(t, viewportWidth, paperWidth) {
    const p = await open(t, { viewport: { width: viewportWidth, height: 900 } });
    await p.emulateMedia({ media: 'print' });
    await p.waitForFunction(() => matchMedia('print').matches);
    await settle(p);
    const sizes = await p.evaluate((width) => {
        // A static copy is laid out at paper width without running the resize observers there.
        const copy = document.querySelector('#figure').cloneNode(true);
        copy.style.width = width + 'px';
        document.body.append(copy);
        const sizes = [...copy.querySelectorAll('.sx-view > svg, .sx-map > svg')].map((svg) => {
            const host = svg.parentElement;
            return [svg.clientWidth, svg.clientHeight, host.clientWidth, host.clientHeight,
                svg.viewBox.baseVal.width, svg.width.baseVal.value, svg.height.baseVal.value];
        });
        copy.remove();
        return sizes;
    }, paperWidth);
    assert.equal(sizes.length, 2);
    noErrors(p);
    return sizes;
}

test('a static print copy fits both explorer plots into narrower panels', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const sizes = await printCopySizes(t, 1200, 680);
    for (const [w, h, width, height, box, original] of sizes) {
        assert.ok(width < original);
        close(w, width, 1, 'paper width');
        close(h, height, 1, 'paper height');
        close(box, original, 1, 'full drawing');
    }
});

test('a static print copy keeps phone plots within the original frame height', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const sizes = await printCopySizes(t, 375, 590);
    for (const [w, h, width, , , originalWidth, originalHeight] of sizes) {
        assert.ok(width > originalWidth);
        close(w, originalWidth, 1, 'phone width');
        close(h, originalHeight, 1, 'phone height');
    }
});

test('the height colour scale keeps its gradient when background printing is disabled', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await p.emulateMedia({ media: 'print' });
    const style = await p.locator('.sx-scale i').first().evaluate((bar) => {
        const css = getComputedStyle(bar);
        return [css.printColorAdjust || css.webkitPrintColorAdjust, css.backgroundImage, bar.clientWidth];
    });
    assert.equal(style[0], 'exact');
    assert.match(style[1], /gradient/);
    assert.ok(style[2] > 0);
});

test('a shared host releases both boards when switching between Explorer and Scene', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const states = await p.evaluate(() => {
        const host = document.getElementById('figure');
        const count = () => [host.querySelectorAll('.sx-view').length, Object.keys(JXG.boards).length];
        const states = [count()];
        const scene = mountSurfaceLesson(host, 'wave');
        states.push(count());
        figure.destroy();
        states.push(count());
        const explorer = mountSurfaceLesson(host, 'explorer');
        states.push(count());
        scene.destroy();
        states.push(count());
        explorer.destroy();
        states.push(count());
        return states;
    });
    assert.deepEqual(states, [[1, 2], [1, 1], [1, 1], [1, 2], [1, 2], [0, 0]]);
    assert.deepEqual(p.errors, []);
});

test('a narrow explorer leaves room for both decimal places on height ticks', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lesson: 'explorer', attrs: { expression: '10-0.03*x^2-0.04*y^2' } });
    for (const w of [226, 186, 399]) {
        await p.locator('.sx-view').evaluate((el, width) => {
            el.style.width = width + 'px';
            el.style.height = Math.round(width / 1.2) + 'px';
        }, w);
        await settle(p);
        const labels = await p.evaluate(() => {
            const svg = document.querySelector('.sx-view svg'), box = svg.getBoundingClientRect();
            return [...svg.querySelectorAll('text')].filter((e) => /^9[.,]/.test(e.textContent)).map((e) => {
                const r = e.getBoundingClientRect();
                return [e.textContent.replace(',', '.'), Math.min(r.left - box.left, box.right - r.right)];
            });
        });
        assert.deepEqual(labels.map(([value]) => value), ['9.72', '9.86']);
        for (const [value, margin] of labels) assert.ok(margin >= 0, w + 'px: ' + value + ' margin ' + margin);
    }
    noErrors(p);
});
