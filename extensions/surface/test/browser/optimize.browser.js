// U4/U5 browser tests (FEATURES §6, §9): critical points and the Lagrange explorer, on index.html
// remounted with the `critical` and `lagrange` presets of §8.3 (inlined here, verbatim). Also the
// explorer's share state (U10) round trip. Run `make surface` first.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/optimize.browser.js'
/* global figure, fig, JXG, SurfaceExplorer */ // page globals, read inside page.evaluate
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

const CRITICAL = {
    expression: 'x^3-3x-y^3+3y',
    domain: [
        [-2, 2],
        [-2, 2]
    ],
    point: [0.5, 0.25],
    controls: ['critical', 'gradient', 'plane'],
    overlays: ['critical'],
    params: [{ name: 'a', min: -1, max: 1, value: 0.5, step: 0.05 }],
    autoParams: true,
    examples: {
        'Two saddles': 'x^3-3x-y^3+3y',
        Hills: '7xy/e^(x^2+y^2)',
        'Egg crate': 'sin(x)cos(y)',
        'Monkey saddle': 'x^3-3xy^2',
        'Flat bowl': 'x^4+y^4',
        'Fold family': 'x^3-3a*x+y^2'
    }
};
const LAGRANGE = {
    expression: 'xy',
    domain: [
        [-1.6, 1.6],
        [-1.6, 1.6]
    ],
    point: [1, 0],
    constraint: { g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c' },
    controls: ['constraint', 'levelf', 'gradients', 'extrema'],
    overlays: ['constraint', 'levelf', 'gradients'],
    editable: true,
    movable: true
};
const R = Math.SQRT1_2;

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

// index.html remounted with `options`; resolves once the GL layer has left 'pending'.
async function open(t, options) {
    const p = await page(browser, null, {});
    t.after(() => p.context().close());
    await p.goto(server.url + '/extensions/surface/index.html');
    await p.waitForFunction(() => typeof figure !== 'undefined');
    await mount(p, options);
    return p;
}
async function mount(p, options) {
    await p.evaluate((o) => {
        (window.fig ?? figure).destroy();
        window.fig = SurfaceExplorer.mount('#figure', o);
        window.changes = 0;
        fig.onChange(() => window.changes++);
    }, options);
    await p.waitForFunction(() => fig.inspect().mode !== 'pending', null, { timeout: 15000 });
    await settle(p);
}
// Two animation frames and the renderer's deferred attribute writes.
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
const inspect = (p) => p.evaluate(() => JSON.parse(JSON.stringify(fig.inspect())));
// Waits until the debounced analysis (150 ms) has produced `n` points of `kind`, then two frames.
async function analysed(p, kind, n) {
    await p.waitForFunction(([k, m]) => fig.inspect().analysis[k]?.length === m, [kind, n], { timeout: 10000 });
    await settle(p);
    return inspect(p);
}
const readout = (p) => p.evaluate(() => document.querySelector('.sx-readout').textContent.replace(/\u2212/g, '-'));
// data-type of the visible markers on the map and on the surface, sorted.
const markTypes = (p) =>
    p.evaluate(() => {
        const types = (nodes) =>
            [...nodes]
                .filter((n) => n.dataset.type && n.style.display !== 'none' && n.style.visibility !== 'hidden')
                .map((n) => n.dataset.type)
                .sort();
        const mapMarks = [...document.querySelectorAll('.sx-map .sx-mark')];
        return {
            map: types(mapMarks),
            titles: mapMarks.map((n) => n.querySelector('title')?.textContent ?? null),
            view: types(document.querySelectorAll('.sx-view [data-type]'))
        };
    });
// Page px of a world point (x, y) on the contour map.
const mapScreen = (p, xy) =>
    p.evaluate(([x, y]) => {
        const el = document.querySelector('.sx-map'),
            b = Object.values(JXG.boards).find((bd) => el.contains(bd.containerObj)),
            r = b.containerObj.getBoundingClientRect();
        return [r.left + b.origin.scrCoords[1] + x * b.unitX, r.top + b.origin.scrCoords[2] - y * b.unitY];
    }, xy);
const setSlider = (p, name, value) =>
    p.evaluate(
        ([n, v]) => {
            const input = document.querySelector(`input[name="${n}"]`);
            input.value = String(v);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        },
        [name, value]
    );
const visible = (p, selector) =>
    p.evaluate((s) => {
        const n = document.querySelector(s);
        return !!n && n.getClientRects().length > 0;
    }, selector);
const pickExample = (p, formula) => p.selectOption('.sx-head select', formula);
const noErrors = (p) => assert.deepEqual(p.errors, [], 'page errors');
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

test('critical preset: four classified points, marked on the map and the surface, and the readout', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, CRITICAL);
    const i = await analysed(p, 'critical', 4);
    const want = [
        [-1, -1, 'saddle'],
        [-1, 1, 'max'],
        [1, -1, 'min'],
        [1, 1, 'saddle']
    ];
    i.analysis.critical.forEach((q, k) => {
        close(q.x, want[k][0], 1e-6, 'x' + k);
        close(q.y, want[k][1], 1e-6, 'y' + k);
        close(q.z, q.x ** 3 - 3 * q.x - q.y ** 3 + 3 * q.y, 1e-9, 'z' + k);
        assert.equal(q.type, want[k][2]);
    });
    assert.deepEqual(i.analysis.marks, { map: 4, view: 4 });
    assert.deepEqual(
        i.marks.map((m) => m.type),
        want.map((w) => w[2])
    );
    const types = await markTypes(p);
    assert.deepEqual(types.map, ['max', 'min', 'saddle', 'saddle']);
    assert.deepEqual(types.view, ['max', 'min', 'saddle', 'saddle']);
    assert.ok(types.titles.every((s) => typeof s === 'string' && s.length > 0), 'every map mark has a <title>');
    assert.equal(await readout(p), 'Critical points: max (-1, 1); min (1, -1); saddle (-1, -1), (1, 1).');
    // The declared parameter a is not used by this formula: its slider is hidden.
    assert.equal(await visible(p, 'input[name="param-a"]'), false);
    // The overlay can be switched off: the marks go, the readout empties.
    await p.click('.sx-checks input[name=critical]');
    await settle(p);
    assert.deepEqual((await markTypes(p)).map, []);
    assert.deepEqual((await markTypes(p)).view, []);
    assert.equal(await readout(p), '');
    assert.equal(await p.evaluate(() => window.changes), 0, 'overlays do not notify onChange');
    noErrors(p);
});

test('critical examples: monkey saddle is inconclusive; the fold family slider moves the points', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, CRITICAL);
    await analysed(p, 'critical', 4);
    await pickExample(p, 'x^3-3xy^2');
    let i = await analysed(p, 'critical', 1);
    assert.equal(i.analysis.critical[0].type, 'degenerate');
    close(i.analysis.critical[0].x, 0, 1e-2, 'x');
    close(i.analysis.critical[0].y, 0, 1e-2, 'y');
    assert.equal(await readout(p), 'Critical points: inconclusive (0, 0).');
    assert.deepEqual((await markTypes(p)).map, ['degenerate']);
    assert.deepEqual((await markTypes(p)).view, ['degenerate']);
    assert.equal(await visible(p, 'input[name="param-a"]'), false);

    await pickExample(p, 'x^3-3a*x+y^2');
    i = await analysed(p, 'critical', 2);
    assert.equal(await visible(p, 'input[name="param-a"]'), true, 'the a slider appears for the fold family');
    assert.deepEqual(i.params, { a: 0.5 });
    assert.deepEqual(
        i.analysis.critical.map((q) => q.type),
        ['saddle', 'min']
    );
    close(i.analysis.critical[1].x, Math.sqrt(0.5), 1e-6, 'min x = √a');
    assert.equal(await readout(p), 'Critical points: min (0.707, 0); saddle (-0.707, 0).');

    // a = 0: one degenerate point (x³ + y²); a < 0: none.
    await setSlider(p, 'param-a', 0);
    i = await analysed(p, 'critical', 1);
    assert.equal(i.params.a, 0);
    assert.equal(i.analysis.critical[0].type, 'degenerate');
    close(i.analysis.critical[0].x, 0, 1e-2, 'x at a = 0');
    assert.equal(await readout(p), 'Critical points: inconclusive (0, 0).');
    // The 3D point follows the new surface: z = f(P) with a = 0.
    const [x, y, z] = i.point.xyz;
    close(z, x ** 3 + y * y, 1e-9, 'P on the a = 0 surface');

    await setSlider(p, 'param-a', -0.5);
    i = await analysed(p, 'critical', 0);
    assert.equal(await readout(p), 'Critical points: none.');
    assert.deepEqual((await markTypes(p)).map, []);
    assert.equal(await p.evaluate(() => window.changes), 0, 'parameter changes do not notify onChange');
    noErrors(p);
});

test('lagrange preset: P snaps to the circle, λ readout, extrema markers, the c slider moves the circle', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, LAGRANGE);
    let i = await inspect(p);
    assert.deepEqual(i.analysis.constraint, { g: 'x^2+y^2', c: 1 });
    assert.equal(i.analysis.lambda, 0);
    assert.equal(await readout(p), '∇f and ∇g are not parallel here (least-squares λ ≈ 0.000).');
    assert.ok(await visible(p, '.sx-map .sx-constraint'), 'constraint curve on the map');
    assert.ok(await visible(p, '.sx-map .sx-levelf'), 'level curve of f on the map');
    assert.ok(await visible(p, '.sx-map .sx-gradg'), '∇g arrow on the map');
    assert.ok(i.lines.constraint && i.lines.level, 'both curves are lifted onto the surface: ' + JSON.stringify(i.lines));

    // A tap at (0.5, 0.5) is projected radially onto x² + y² = 1.
    const [sx, sy] = await mapScreen(p, [0.5, 0.5]);
    await p.mouse.click(sx, sy);
    await settle(p);
    i = await inspect(p);
    const [x, y, z] = i.point.xyz;
    close(Math.hypot(x, y), 1, 1e-9, '|P| = 1');
    close(x, R, 2e-2, 'P.x ≈ 1/√2');
    close(y, R, 2e-2, 'P.y ≈ 1/√2');
    close(z, x * y, 1e-9, 'z = f(P)');
    assert.equal(await p.evaluate(() => window.changes), 1, 'the tap notifies once');

    // Exactly at (1/√2, 1/√2): λ = 1/2.
    await p.evaluate((r) => fig.restore({ point: [r, r] }), R);
    await settle(p);
    i = await inspect(p);
    close(i.analysis.lambda, 0.5, 1e-6, 'λ');
    assert.equal(await readout(p), 'λ = 0.500 (∇f = λ ∇g)');

    // Extrema: four stars on the map and four points on the surface.
    await p.click('.sx-checks input[name=extrema]');
    i = await analysed(p, 'extrema', 4);
    const byType = (q) => q.type;
    assert.deepEqual(i.analysis.extrema.map(byType).sort(), ['max', 'max', 'min', 'min']);
    for (const q of i.analysis.extrema) {
        close(Math.abs(q.x), R, 1e-8, 'x');
        close(Math.abs(q.y), R, 1e-8, 'y');
        close(q.lambda, q.type === 'max' ? 0.5 : -0.5, 1e-8, 'λ');
        assert.equal(Math.sign(q.x * q.y), q.type === 'max' ? 1 : -1);
    }
    const types = await markTypes(p);
    assert.deepEqual(types.map, ['constrained-max', 'constrained-max', 'constrained-min', 'constrained-min']);
    assert.deepEqual(types.view, types.map);
    assert.match(
        await readout(p),
        /^λ = 0\.500 \(∇f = λ ∇g\)\nConstrained max \(-0\.707, -0\.707\), λ = 0\.5, \(0\.707, 0\.707\), λ = 0\.5; min \(-0\.707, 0\.707\), λ = -0\.5, \(0\.707, -0\.707\), λ = -0\.5\.$/
    );

    // The c slider: the circle grows to radius √2, P is projected onto it, the extrema follow.
    const box0 = await p.locator('.sx-map .sx-constraint').first().boundingBox();
    assert.equal(await visible(p, 'input[name="param-c-level"]'), true);
    await setSlider(p, 'param-c-level', 2);
    await p.waitForFunction(() => fig.inspect().analysis.extrema?.[0] && Math.abs(Math.abs(fig.inspect().analysis.extrema[0].x) - 1) < 1e-6, null, {
        timeout: 10000
    });
    await settle(p);
    i = await inspect(p);
    assert.equal(i.analysis.constraint.c, 2);
    close(Math.hypot(i.point.xyz[0], i.point.xyz[1]), Math.SQRT2, 1e-9, '|P| = √2 after c = 2');
    for (const q of i.analysis.extrema) close(Math.hypot(q.x, q.y), Math.SQRT2, 1e-8, 'extremum on the new circle');
    const box1 = await p.locator('.sx-map .sx-constraint').first().boundingBox();
    close(box1.width / box0.width, Math.SQRT2, 0.05, 'the circle on the map is √2 times wider');
    noErrors(p);
});

test('explorer share state: round trip into a fresh mount, never notifying onChange', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, LAGRANGE);
    const [sx, sy] = await mapScreen(p, [-0.4, 0.9]);
    await p.mouse.click(sx, sy);
    await p.click('.sx-checks input[name=extrema]');
    await setSlider(p, 'param-c-level', 1.5);
    await p.focus('.sx-view');
    for (let k = 0; k < 3; k++) await p.keyboard.press('ArrowLeft');
    await settle(p);
    const shared = await p.evaluate(() => fig.shareState());
    assert.equal(shared.v, 1);
    assert.equal(shared.k, 'explorer');
    assert.equal(shared.c, 1.5);
    assert.ok(!('f' in shared), 'the preset formula is not repeated');
    assert.deepEqual(shared.o.sort(), ['constraint', 'extrema', 'gradients', 'levelf']);
    close(Math.hypot(...shared.p), Math.sqrt(1.5), 1e-9, 'shared P is on the constraint');
    // JSON survives a round trip through text (the share link).
    const text = JSON.stringify(shared);

    await mount(p, LAGRANGE);
    const back = await p.evaluate((s) => {
        let calls = 0;
        const off = fig.onShareChange(() => calls++);
        const r = fig.applyShareState(JSON.parse(s));
        return new Promise((done) =>
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    off?.();
                    done({ r, state: fig.shareState(), changes: window.changes, calls });
                })
            )
        );
    }, text);
    assert.equal(back.r.ok, true, JSON.stringify(back.r));
    assert.deepEqual(back.r.rejected, []);
    assert.equal(back.changes, 0, 'applyShareState never notifies onChange');
    assert.equal(back.calls, 0, 'nor onShareChange');
    const { cam: c0, ...rest0 } = JSON.parse(text);
    const { cam: c1, ...rest1 } = back.state;
    rest1.o.sort();
    assert.deepEqual(rest1, rest0);
    for (const k of ['azimuth', 'elevation', 'zoom']) close(c1[k], c0[k], 1e-9, 'camera ' + k);
    assert.equal(c1.projection, c0.projection);

    // Formula and parameter in the critical preset: the fold family with a = 0.25.
    await mount(p, CRITICAL);
    await pickExample(p, 'x^3-3a*x+y^2');
    await setSlider(p, 'param-a', 0.25);
    await analysed(p, 'critical', 2);
    const fold = await p.evaluate(() => fig.shareState());
    assert.equal(fold.f, 'x^3-3a*x+y^2');
    assert.deepEqual(fold.par, { a: 0.25 });
    await mount(p, CRITICAL);
    const r2 = await p.evaluate((s) => fig.applyShareState(s), fold);
    assert.equal(r2.ok, true, JSON.stringify(r2));
    const i = await analysed(p, 'critical', 2);
    assert.deepEqual(i.params, { a: 0.25 });
    close(i.analysis.critical[1].x, 0.5, 1e-6, 'min at x = √a');
    assert.equal(await p.evaluate(() => window.changes), 0);
    // A bad field is rejected, the rest applied.
    const r3 = await p.evaluate(() => fig.applyShareState({ v: 1, k: 'explorer', p: [9, 9], a: 30 }));
    assert.deepEqual([r3.applied, r3.rejected], [['a'], ['p']]);
    noErrors(p);
});

test('lagrange preset: during a drag the map P sits on the constraint with the 3D P and the gradients (EXPL-4)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, LAGRANGE);
    const mapP = () =>
        p.evaluate(() => {
            const el = document.querySelector('.sx-map'),
                b = Object.values(JXG.boards).find((bd) => el.contains(bd.containerObj)),
                pt = Object.values(b.objects).find((o) => o.rendNode?.dataset.sx === 'map-P');
            return [pt.X(), pt.Y()];
        });
    const [sx, sy] = await mapScreen(p, [0.5, 0.5]);
    const [tx, ty] = await mapScreen(p, [0.2, 0.3]);
    await p.mouse.move(sx, sy);
    await p.mouse.down();
    for (let k = 1; k <= 10; k++) await p.mouse.move(sx + ((tx - sx) * k) / 10, sy + ((ty - sy) * k) / 10);
    await settle(p);
    const during = { map: await mapP(), answer: (await inspect(p)).point.xyz };
    await p.mouse.up();
    await settle(p);
    close(Math.hypot(...during.answer.slice(0, 2)), 1, 1e-9, 'the selection is on the circle');
    close(Math.hypot(...during.map), 1, 1e-6, 'the map P is on the circle during the drag');
    close(during.map[0], during.answer[0], 1e-9, 'map P.x = selected x');
    close(during.map[1], during.answer[1], 1e-9, 'map P.y = selected y');
    const after = await mapP();
    close(Math.hypot(...after), 1, 1e-6, 'and after the release');
    noErrors(p);
});

test('a critical marker follows the bowl depth when the camera moves above the rim', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, {
        expression: 'x^2+y^2',
        domain: [[-2, 2], [-2, 2]],
        point: [0, 1],
        controls: ['critical'],
        overlays: ['critical']
    });
    await analysed(p, 'critical', 1);
    async function check(elevation, hidden) {
        await p.evaluate((e) => fig.camera({ azimuth: -0.55, elevation: e, projection: 'parallel' }), elevation);
        await settle(p);
        const marker = await p.evaluate(() => {
            const i = fig.inspect(), m = i.marks[0];
            return [i.isOccluded(m.xyz), m.occluded];
        });
        assert.deepEqual(marker, [hidden, hidden]);
        await p.waitForFunction((opacity) => {
            const node = document.querySelector('.sx-view [data-sx=mark]');
            return node && Math.abs(Number(getComputedStyle(node).strokeOpacity) - opacity) < 0.01;
        }, hidden ? 0.35 : 1);
    }
    await check(0.52, true);
    await check(1.18, false);
    noErrors(p);
});
