// Contour map and profile (WP5). The map is mounted from the ES module sources
// (A1.6); the one bundle-level check is "exactly one notify after flush" on the
// explorer page. Run `make surface` first.
/* global figure */ // the explorer page's handle, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, nextFrame, skipUnlessPlaywright } from './helpers.js';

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

// The board helper replaces the container ids (linked-jxg-N), so the page marks
// its containers with data-test. A page that loads core as a classic script and map.js/explorer-math.js as modules.
const HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:20px;font-family:system-ui} .sx{width:900px}</style>
<div id="linked-jxg-1" hidden></div>
<div class="sx"><div class="sx-pair">
  <section><div class="sx-map" data-test="map"></div></section>
  <section><div class="sx-map" data-test="profile"></div></section>
</div></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script type="module">
import { createContourMap, createProfile } from '/extensions/surface/map.js';
import { sample, parse, at, unit, section } from '/extensions/surface/explorer-math.js';
const domain = [[-2, 2], [-2, 2]];
const fmt = (n, k = 3) => String(+n.toFixed(k) || 0);
const log = (window.log = { select: [], turn: [], frames: 0 });
(function tick() { log.frames++; requestAnimationFrame(tick); })();
const f = parse('x^2+y^2').f;
const grid = (window.grid = sample(f, domain));
window.makeMap = (options = {}) => {
    window.mapHandle?.destroy();
    const map = (window.mapHandle = createContourMap(document.querySelector('[data-test=map]'), {
        domain, fmt, movable: true, snap: false,
        select: (p) => { log.select.push({ p, frame: log.frames }); window.show(p); return true; },
        turn: (deg) => { log.turn.push({ deg, frame: log.frames }); window.angle = deg; window.show(window.point); },
        ...options
    }));
    map.load(grid);
    return map;
};
window.angle = 45;
window.show = (p) => {
    window.point = p;
    const u = unit(window.angle), g = p && at(f, p).gradient;
    window.mapHandle.update(p ? { p, u, g } : { p: null });
};
window.profileHandle = createProfile(document.querySelector('[data-test=profile]'), { fmt });
window.showProfile = (p, angle) => {
    const u = unit(angle), { z, gradient } = at(f, p);
    window.profileHandle.update({ path: section(f, grid, p, u, [-2, 2]), range: [-2, 2], lo: grid.lo, hi: grid.hi,
        z, slope: gradient[0] * u[0] + gradient[1] * u[1] });
};
makeMap();
show([1, 1]);
window.ready = true;
</script></html>`;

async function mapPage() {
    const url = server.url + '/__map__.html';
    const p = await page(browser, null);
    await p.route(url, (route) => route.fulfill({ body: HTML, contentType: 'text/html' }));
    await p.goto(url);
    await p.waitForFunction(() => window.ready === true);
    await nextFrame(p);
    return p;
}
// Screen position (page px) of a domain point, through the field image, which spans the domain.
async function pixel(p, x, y) {
    const r = await p.locator('[data-test=map] [data-sx=field]').boundingBox();
    return [r.x + (r.width * (x + 2)) / 4, r.y + (r.height * (2 - y)) / 4];
}
const lastSelect = (p) => p.evaluate(() => window.log.select.at(-1)?.p ?? null);
const clearLog = (p) => p.evaluate(() => Object.assign(window.log, { select: [], turn: [] }));

test('a full map load requests the complete set of levels once', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    t.after(() => p.context().close());
    const result = await p.evaluate(() => {
        const grid = window.grid, batches = [];
        const single = grid.contour;
        let singles = 0;
        window.mapHandle.load({
            ...grid,
            contour(z) {
                singles++;
                return single(z);
            },
            contours(levels) {
                batches.push(levels.length);
                return levels.map(single);
            }
        });
        return { singles, batches };
    });
    assert.equal(result.singles, 0);
    assert.equal(result.batches.length, 1);
    assert.ok(result.batches[0] >= 6);
    assert.deepEqual(p.errors, []);
});

test('the heat field is a board image that export keeps', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    const info = await p.evaluate(() => {
        const field = document.querySelector('[data-test=map] [data-sx=field]');
        const dump = atob(window.mapHandle.board.renderer.dumpToDataURI().split(',')[1]);
        return {
            tag: field?.tagName,
            href: field?.getAttribute('href')?.slice(0, 22),
            inSvg: !!field?.closest('svg'),
            dumped: dump.includes('data-sx="field"') && /<image[^>]+data:image\/png/.test(dump),
            contours: document.querySelectorAll('[data-test=map] [data-sx=contour]').length,
            canvases: document.querySelectorAll('[data-test=map] canvas').length,
            P: document.querySelector('[data-test=map] [data-sx=map-P]')?.getAttribute('tabindex'),
            hiddenTexts: [...document.querySelectorAll('[data-test=map] svg text')].every(
                (t) => t.getAttribute('aria-hidden') === 'true'
            ),
            ticks: [...document.querySelectorAll('[data-test=map] svg text')].map(
                (t) => t.textContent
            )
        };
    });
    assert.equal(info.tag, 'image');
    assert.equal(info.href, 'data:image/png;base64,');
    assert.ok(info.inSvg);
    assert.ok(info.dumped, 'dumpToDataURI keeps the heat field');
    assert.ok(info.contours >= 6, 'one curve per level: ' + info.contours);
    assert.equal(info.canvases, 0);
    assert.equal(info.P, '0');
    assert.ok(info.hiddenTexts);
    for (const tick of ['-2', '-1', '0', '1', '2', 'x', 'y'])
        assert.ok(info.ticks.includes(tick), tick);
    // The field spans the domain exactly: the board box is [a − .12w, d + .09h, b + .09w, c − .12h].
    const map = await p.locator('[data-test=map]').boundingBox();
    const field = await p.locator('[data-test=map] [data-sx=field]').boundingBox();
    assert.ok(Math.abs(field.width / map.width - 1 / 1.21) < 2e-3);
    assert.ok(Math.abs((field.x - map.x) / map.width - 0.12 / 1.21) < 2e-3);
    assert.ok(Math.abs((field.y - map.y) / map.height - 0.09 / 1.21) < 2e-3);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('inspect gives P and the handle in container px; handle at (1.622, 1.622)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    const info = await p.evaluate(() => window.mapHandle.inspect());
    assert.equal(info.side, 1);
    const map = await p.locator('[data-test=map]').boundingBox();
    const [hx, hy] = await pixel(p, 1.622, 1.622);
    assert.ok(
        Math.abs(info.handle[0] + map.x - hx) < 1 && Math.abs(info.handle[1] + map.y - hy) < 1,
        JSON.stringify(info)
    );
    const [px, py] = await pixel(p, 1, 1);
    assert.ok(Math.abs(info.p[0] + map.x - px) < 1 && Math.abs(info.p[1] + map.y - py) < 1);
    // Near the right edge the handle flips to −u.
    await p.evaluate(() => window.show([1.9, 0]));
    await p.evaluate(() => {
        window.angle = 0;
        window.show([1.9, 0]);
    });
    const flipped = await p.evaluate(() => ({
        side: window.mapHandle.inspect().side,
        label: [...document.querySelectorAll('[data-test=map] svg text')].some(
            (t) => t.textContent === '−u' && t.getAttribute('display') !== 'none'
        )
    }));
    assert.deepEqual(flipped, { side: -1, label: true });
    await p.context().close();
});

test('P drag selects clamped points; a tap teleports P', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    await clearLog(p);
    // Tap somewhere else: P jumps there and is selected on pointerup.
    const [x0, y0] = await pixel(p, -1, -0.5);
    await p.mouse.click(x0, y0);
    const tapped = await lastSelect(p);
    assert.ok(Math.abs(tapped[0] + 1) < 0.02 && Math.abs(tapped[1] + 0.5) < 0.02, String(tapped));
    // Drag P beyond the right edge: the selection is clamped to the domain.
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    const [x1, y1] = await pixel(p, 3, 0.5);
    await p.mouse.move(x1, y1, { steps: 6 });
    await p.mouse.up();
    const dragged = await lastSelect(p);
    assert.equal(dragged[0], 2);
    assert.ok(Math.abs(dragged[1] - 0.5) < 0.02, String(dragged));
    const pos = await p.evaluate(() => {
        const P = window.mapHandle.board.select(
            document.querySelector('[data-test=map] [data-sx=map-P]').id.split('_').pop()
        );
        return [P.X(), P.Y()];
    });
    assert.equal(pos[0], 2);
    // Outside the domain (the margin) nothing is selected.
    await clearLog(p);
    const box = await p.locator('[data-test=map]').boundingBox();
    await p.mouse.click(box.x + 4, box.y + 4);
    await nextFrame(p);
    assert.equal(await lastSelect(p), null);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('arrow keys on the focused P select clamped points', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    await p.evaluate(() => window.show([1.95, 0]));
    await clearLog(p);
    await p.focus('[data-test=map] [data-sx=map-P]');
    await p.keyboard.press('ArrowLeft');
    await nextFrame(p);
    let q = await lastSelect(p);
    assert.ok(Math.abs(q[0] - 1.85) < 1e-9 && Math.abs(q[1]) < 1e-9, String(q));
    await p.keyboard.press('ArrowUp');
    await nextFrame(p);
    q = await lastSelect(p);
    assert.ok(Math.abs(q[0] - 1.85) < 1e-9 && Math.abs(q[1] - 0.1) < 1e-9, String(q));
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    await nextFrame(p);
    q = await lastSelect(p);
    assert.equal(q[0], 2, 'clamped at the right edge');
    // The page does not scroll: the key was handled.
    assert.equal(await p.evaluate(() => document.activeElement.dataset.sx), 'map-P');
    await p.context().close();
});

test('a handle drag turns the angle', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    await clearLog(p);
    const [hx, hy] = await pixel(p, 1.622, 1.622);
    await p.mouse.move(hx, hy);
    await p.mouse.down();
    const [tx, ty] = await pixel(p, 1.86, 1);
    await p.mouse.move(tx, ty, { steps: 5 });
    await p.mouse.up();
    const result = await p.evaluate(() => ({
        turn: window.log.turn.at(-1)?.deg,
        selects: window.log.select.length,
        point: window.point
    }));
    assert.ok(Math.abs(result.turn) < 2, 'angle ' + result.turn);
    assert.equal(result.selects, 0, 'a handle drag never moves P');
    assert.deepEqual(result.point, [1, 1]);
    // Drag down-left of P: about −135°.
    const handle = await p.evaluate(() => window.mapHandle.inspect().handle);
    const box = await p.locator('[data-test=map]').boundingBox();
    await p.mouse.move(box.x + handle[0], box.y + handle[1]);
    await p.mouse.down();
    const [bx, by] = await pixel(p, 0.5, 0.5);
    await p.mouse.move(bx, by, { steps: 4 });
    await p.mouse.up();
    const deg = await p.evaluate(() => window.log.turn.at(-1).deg);
    assert.ok(Math.abs(deg + 135) < 2, 'angle ' + deg);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('35 pointermoves in one frame: at most one select per frame', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    await clearLog(p);
    const result = await p.evaluate(async () => {
        const el = document.querySelector('[data-test=map]'),
            r = el.querySelector('[data-sx=field]').getBoundingClientRect();
        const event = (name, x, y) =>
            el.dispatchEvent(
                new PointerEvent(name, {
                    bubbles: true,
                    pointerId: 1,
                    isPrimary: true,
                    clientX: r.left + r.width * x,
                    clientY: r.top + r.height * y
                })
            );
        event('pointerdown', 0.3, 0.4);
        for (let i = 0; i < 35; i++) event('pointermove', 0.3 + i / 100, 0.4);
        const during = window.log.select.length;
        await new Promise(requestAnimationFrame);
        const afterFrame = window.log.select.length;
        // Ten frames of 35 moves each: at most one select per frame.
        for (let f = 0; f < 10; f++) {
            for (let i = 0; i < 35; i++) event('pointermove', 0.3 + f / 40 + i / 1000, 0.45);
            await new Promise(requestAnimationFrame);
        }
        const frames = window.log.select.map((s) => s.frame);
        // A last burst, released within the frame: the release flushes it at once.
        for (let i = 0; i < 35; i++) event('pointermove', 0.65 - i / 200, 0.5);
        const beforeUp = window.log.select.length;
        event('pointerup', 0.475, 0.5);
        const afterUp = window.log.select.length;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return {
            during,
            afterFrame,
            frames,
            beforeUp,
            afterUp,
            total: window.log.select.length,
            last: window.log.select.at(-1).p
        };
    });
    assert.equal(result.during, 0, 'nothing runs before the frame');
    assert.equal(result.afterFrame, 1, 'one select for 36 events');
    assert.ok(result.frames.length <= 11, 'selects: ' + result.frames.length);
    assert.equal(new Set(result.frames).size, result.frames.length, 'at most one select per frame');
    assert.equal(result.afterUp, result.beforeUp + 1, 'pointerup flushes the pending select');
    assert.equal(result.total, result.afterUp, 'nothing left after the flush');
    // The release position wins (JSXGraph drops moves above its frame rate).
    assert.ok(
        Math.abs(result.last[0] - (0.475 * 4 - 2)) < 0.03 && Math.abs(result.last[1]) < 0.03,
        String(result.last)
    );
    await p.context().close();
});

test('rejected selections restore P; non-movable maps never select', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    await p.evaluate(() =>
        window.makeMap({
            select: (q) => {
                window.log.select.push({ p: q });
                return false;
            }
        })
    );
    await p.evaluate(() => window.show([1, 1]));
    const [x, y] = await pixel(p, -1, -1);
    await p.mouse.click(x, y);
    await nextFrame(p);
    const where = await p.evaluate(() => window.mapHandle.inspect().p);
    const [px, py] = await pixel(p, 1, 1);
    const box = await p.locator('[data-test=map]').boundingBox();
    assert.ok(
        Math.abs(where[0] + box.x - px) < 1 && Math.abs(where[1] + box.y - py) < 1,
        'P went back'
    );
    await clearLog(p);
    await p.evaluate(() => window.makeMap({ movable: false }));
    await p.evaluate(() => window.show([1, 1]));
    await p.mouse.click(x, y);
    await nextFrame(p);
    assert.equal(await lastSelect(p), null);
    assert.equal(
        await p.evaluate(() =>
            document.querySelector('[data-test=map] [data-sx=map-P]').hasAttribute('tabindex')
        ),
        false
    );
    await p.context().close();
});

test('board ids are free on the page; snap rounds the selection', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    const ids = await p.evaluate(() =>
        [...document.querySelectorAll('[data-test]')].map((el) => el.id)
    );
    assert.ok(
        ids.every((id) => /^linked-jxg-\d+$/.test(id) && id !== 'linked-jxg-1'),
        ids.join()
    );
    assert.equal(new Set(ids).size, ids.length);
    await p.evaluate(() => window.makeMap({ snap: 0.5 }));
    await p.evaluate(() => window.show([1, 1]));
    await clearLog(p);
    const [x, y] = await pixel(p, -0.9, 0.6);
    await p.mouse.click(x, y);
    assert.deepEqual(await lastSelect(p), [-1, 0.5]);
    // Keyboard steps follow the snap size.
    await p.focus('[data-test=map] [data-sx=map-P]');
    await p.keyboard.press('ArrowRight');
    await nextFrame(p);
    assert.deepEqual(await lastSelect(p), [-0.5, 0.5]);
    await p.context().close();
});

test('the profile shows ticks and the tangent, and clear() leaves no visible text', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    assert.equal(await p.locator('[data-test=profile] svg text:visible').count(), 0);
    await p.evaluate(() => window.showProfile([1, 1], 45));
    await nextFrame(p);
    const texts = await p.locator('[data-test=profile] svg text:visible').allTextContents();
    assert.ok(
        texts.includes('t') && texts.includes('z') && texts.includes('-2') && texts.includes('2'),
        texts.join('|')
    );
    assert.equal(await p.locator('[data-test=profile] [data-sx=profile-P]:visible').count(), 1);
    await p.evaluate(() => window.profileHandle.clear());
    await nextFrame(p);
    assert.equal(await p.locator('[data-test=profile] svg text:visible').count(), 0);
    assert.equal(await p.locator('[data-test=profile] [data-sx=profile-P]:visible').count(), 0);
    await p.evaluate(() => {
        window.profileHandle.destroy();
        window.mapHandle.destroy();
    });
    assert.equal(await p.evaluate(() => Object.keys(JXG.boards).length), 0);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('explorer bundle: a burst of map moves notifies exactly once after flush', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, server.url + '/extensions/surface/index.html');
    await p.waitForFunction(
        () =>
            typeof figure !== 'undefined' &&
            !!figure.answer &&
            !!document.querySelector('.sx-map svg')
    );
    await nextFrame(p);
    const result = await p.evaluate(async () => {
        const el = document.querySelector('.sx-map'),
            field = el.querySelector('[data-sx=field], canvas'),
            r = field.getBoundingClientRect();
        let notes = 0;
        figure.onChange(() => notes++);
        const event = (name, x) =>
            el.dispatchEvent(
                new PointerEvent(name, {
                    bubbles: true,
                    pointerId: 1,
                    isPrimary: true,
                    clientX: r.left + r.width * x,
                    clientY: r.top + r.height * 0.3
                })
            );
        el.setPointerCapture = () => {};
        event('pointerdown', 0.3);
        for (let i = 0; i < 35; i++) event('pointermove', 0.3 + i / 125);
        const before = notes;
        event('pointerup', 0.6);
        const atUp = notes;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return {
            before,
            atUp,
            after: notes,
            point: figure.answer().point,
            field: field.tagName
        };
    });
    assert.equal(result.field, 'image');
    assert.equal(result.before, 0);
    assert.equal(result.atUp, 1);
    assert.equal(result.after, 1);
    // The release position wins.
    assert.ok(
        Math.abs(result.point[0] - (0.6 * 4 - 2)) < 0.03 && Math.abs(result.point[1] - 0.8) < 0.03,
        String(result.point)
    );
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('the movable map point announces its current coordinates', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await mapPage();
    t.after(() => p.context().close());
    const point = p.locator('[data-sx=map-P]');
    assert.equal(await point.getAttribute('role'), 'application');
    assert.equal(await point.getAttribute('aria-roledescription'), 'movable point');
    assert.equal(await point.getAttribute('aria-label'), 'Point P (1, 1)');
    await point.press('ArrowRight');
    await nextFrame(p);
    assert.equal(await point.getAttribute('aria-label'), 'Point P (1.1, 1)');
});
