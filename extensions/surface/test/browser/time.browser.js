// Time lessons (WP5): time.js from the ES module sources (A1.6) and the plain
// time.html page with distrib/jsxgraph-time.js. Run `make surface` first.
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

const HTML = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<div data-test="clock"></div><div data-test="circuit"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script type="module">
import { mountTimeLesson } from '/extensions/surface/time.js';
window.lessons = {};
for (const name of ['clock', 'circuit'])
    window.lessons[name] = mountTimeLesson(document.querySelector('[data-test=' + name + ']'), name, name === 'clock' ? {} : { t: '1' });
window.ready = true;
</script></html>`;

async function modulePage() {
    const url = server.url + '/__time__.html';
    const p = await page(browser, null);
    await p.route(url, (route) => route.fulfill({ body: HTML, contentType: 'text/html' }));
    await p.goto(url);
    await p.waitForFunction(() => window.ready === true);
    await nextFrame(p);
    return p;
}
const summary = (p, name) => p.innerText(`[data-test=${name}] .sx-controls > output`);
const setSlider = (p, name, index, value) =>
    p.evaluate(
        ([name, index, value]) => {
            const el = document.querySelectorAll(`[data-test=${name}] input[type=range]`)[index];
            el.value = value;
            el.dispatchEvent(new Event('input'));
        },
        [name, index, value]
    );

test('clock: summaries, persistent elements and the DOM contract', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    assert.equal(await summary(p, 'clock'), 'Signals = (2.00, 1.00)');
    const dom = await p.evaluate(() => {
        const root = document.querySelector('[data-test=clock]');
        return {
            className: root.className,
            titles: [...root.querySelectorAll('h3')].map((h) => h.textContent),
            boards: root.querySelectorAll('.sx-map > .sx-board > svg').length,
            sliders: [...root.querySelectorAll('label.sx-slide')].map(
                (l) => l.firstChild.textContent
            ),
            outputs: [...root.querySelectorAll('.sx-slide output')].map((o) => o.value),
            canvases: document.querySelectorAll('canvas').length,
            htmlTexts: root.querySelectorAll('.sx-board div.JXGtext').length,
            svgTexts: [...root.querySelectorAll('.sx-board svg text')].filter(
                (t) => t.getAttribute('display') !== 'none'
            ).length,
            objects: Object.values(JXG.boards).map((b) => b.objectsList.length)
        };
    });
    assert.equal(dom.className, 'sx');
    assert.deepEqual(dom.titles, ['Signal · t', 'Shifted signal · t − a']);
    assert.equal(dom.boards, 2);
    assert.deepEqual(dom.sliders, ['a', 't']);
    assert.deepEqual(dom.outputs, ['1.00', '2.00']);
    assert.equal(dom.canvases, 0, 'no canvas and no WebGL');
    assert.equal(dom.htmlTexts, 0, 'texts are SVG (A10.1)');
    assert.ok(dom.svgTexts > 4, 'axis names and tick labels: ' + dom.svgTexts);
    await setSlider(p, 'clock', 1, 4);
    assert.equal(await summary(p, 'clock'), 'Signals = (0.00, 0.00)');
    await setSlider(p, 'clock', 1, 3);
    await setSlider(p, 'clock', 0, 2.5);
    assert.equal(await summary(p, 'clock'), 'Signals = (3.00, 0.50)');
    await setSlider(p, 'clock', 1, 2);
    assert.equal(await summary(p, 'clock'), 'Signals = (0.00, 0.00)');
    // Inputs update the persistent elements; nothing is recreated.
    const objects = await p.evaluate(() =>
        Object.values(JXG.boards).map((b) => b.objectsList.length)
    );
    assert.deepEqual(objects, dom.objects);
    // The moving point follows t: (t, t) on the first plot for a ≤ t < 4.
    await setSlider(p, 'clock', 0, 1);
    await setSlider(p, 'clock', 1, 3);
    const moving = await p.evaluate(() => {
        const b = Object.values(JXG.boards)[0];
        const pts = b.objectsList.filter(
            (o) =>
                o.elType === 'point' &&
                o.visPropCalc.visible &&
                o.evalVisProp('fillcolor') === '#db285d'
        );
        return pts.map((o) => [o.X(), o.Y()]);
    });
    assert.deepEqual(moving, [[3, 3]]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('circuit: attributes, summary and destroy', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    const v = (x) => 5 - 5 * Math.exp(-x) * (Math.sin(x) + Math.cos(x));
    const i = (x) => 10 * Math.exp(-x) * Math.sin(x);
    // The range input snaps t = 1 to its step 2π/1000, as before.
    const t1 = await p.evaluate(() => +document.querySelector('[data-test=circuit] input').value);
    assert.ok(Math.abs(t1 - 1) < 0.004 && t1 !== 1);
    assert.equal(
        await summary(p, 'circuit'),
        `(V, I) = (${v(t1).toFixed(2)}, ${i(t1).toFixed(2)})`
    );
    assert.deepEqual(
        await p.evaluate(() =>
            [...document.querySelectorAll('[data-test=circuit] h3')].map((h) => h.textContent)
        ),
        ['Voltage · V(t)', 'Phase · (V, I)']
    );
    await setSlider(p, 'circuit', 0, 2);
    const t2 = await p.evaluate(() => +document.querySelector('[data-test=circuit] input').value);
    assert.equal(
        await summary(p, 'circuit'),
        `(V, I) = (${v(t2).toFixed(2)}, ${i(t2).toFixed(2)})`
    );
    const count = await p.evaluate(() => {
        window.lessons.clock.destroy();
        window.lessons.circuit.destroy();
        return [
            Object.keys(JXG.boards).length,
            document.querySelector('[data-test=clock]').childNodes.length
        ];
    });
    assert.deepEqual(count, [0, 0]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

// CRIT-6 and A11Y-10: attrs.lang selects labels.nb (titles, readout) and the decimal comma, as for
// the surface lessons; every plot board is named by its title. Other languages read English.
test('lang: Norwegian titles, readout and numbers; boards named by their titles', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    const read = (lang) =>
        p.evaluate(async (lang) => {
            const { mountTimeLesson } = await import('/extensions/surface/time.js');
            const out = {};
            for (const name of ['clock', 'circuit']) {
                const root = document.createElement('div');
                document.body.append(root);
                const lesson = mountTimeLesson(root, name, { lang, t: '2' });
                out[name] = {
                    titles: [...root.querySelectorAll('h3')].map((h) => h.textContent),
                    names: [...root.querySelectorAll('.sx-board')].map((b) => b.getAttribute('aria-label')),
                    outputs: [...root.querySelectorAll('.sx-slide output')].map((o) => o.value),
                    summary: root.querySelector('.sx-controls > output').value
                };
                lesson.destroy();
                root.remove();
            }
            return out;
        }, lang);
    const nb = await read('nb');
    assert.deepEqual(nb.clock.titles, ['Signal · t', 'Forskjøvet signal · t − a']);
    assert.deepEqual(nb.clock.names, nb.clock.titles);
    assert.deepEqual(nb.clock.outputs, ['1,00', '2,00']);
    assert.equal(nb.clock.summary, 'Signaler = (2,00; 1,00)');
    assert.deepEqual(nb.circuit.titles, ['Spenning · V(t)', 'Fasediagram · (V, I)']);
    assert.deepEqual(nb.circuit.names, nb.circuit.titles);
    assert.match(nb.circuit.summary, /^\(V, I\) = \(\d,\d\d; \d,\d\d\)$/);
    for (const lang of ['en', 'xx', undefined]) {
        const en = await read(lang);
        assert.deepEqual(en.clock.titles, ['Signal · t', 'Shifted signal · t − a'], String(lang));
        assert.deepEqual(en.clock.names, en.clock.titles, String(lang));
        assert.equal(en.clock.summary, 'Signals = (2.00, 1.00)', String(lang));
        assert.deepEqual(en.circuit.names, ['Voltage · V(t)', 'Phase · (V, I)'], String(lang));
    }
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('time.html loads only core and jsxgraph-time.js', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await page(browser, null);
    const requests = [];
    p.on('request', (r) => requests.push(new URL(r.url()).pathname));
    await p.goto(server.url + '/extensions/surface/time.html');
    await p.waitForFunction(() => document.querySelectorAll('.sx-map svg').length === 4);
    await nextFrame(p);
    assert.ok(!requests.some((u) => u.endsWith('/jsxgraph-surface.js')), requests.join(' '));
    assert.equal(requests.filter((u) => u.endsWith('/jsxgraph-time.js')).length, 1);
    assert.ok(
        !requests.some((u) => /\/(surface|explorer|map|math|time)\.js$/.test(u)),
        requests.join(' ')
    );
    assert.equal(await p.locator('canvas').count(), 0);
    assert.ok((await p.innerText('#clock .sx-controls')).includes('2.00, 1.00'));
    await p
        .locator('#clock input')
        .last()
        .evaluate((el) => {
            el.value = 4;
            el.dispatchEvent(new Event('input'));
        });
    assert.ok((await p.innerText('#clock .sx-controls')).includes('0.00, 0.00'));
    assert.equal(await p.evaluate(() => typeof window.mountSurfaceLesson), 'undefined');
    assert.deepEqual(p.errors, []);
    await p.context().close();
});

test('a circuit slider step displays the time used for V and I', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    t.after(() => p.context().close());
    const delta = await p.locator('[data-test=circuit] input').evaluate((input) => {
        input.value = input.step;
        input.dispatchEvent(new Event('input'));
        return Math.abs(Number(input.nextElementSibling.value) - input.valueAsNumber);
    });
    assert.ok(delta < 1e-6);
});

test('remounting and destroying a stale time lesson leave only the new boards', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    t.after(() => p.context().close());
    const counts = await p.evaluate(async () => {
        const { mountTimeLesson } = await import('/extensions/surface/time.js');
        const root = document.querySelector('[data-test=clock]');
        const next = mountTimeLesson(root, 'clock');
        window.lessons.clock.destroy();
        const count = () => Object.keys(window.JXG.boards).length;
        const before = [count(), root.querySelectorAll('.sx-board').length];
        next.destroy();
        return [...before, count()];
    });
    assert.deepEqual(counts, [4, 2, 2]);
});

test('a time lesson and a scene from another script release each other on one host', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    t.after(() => p.context().close());
    await p.addScriptTag({ url: '/distrib/jsxgraph-surface.js' });
    const r = await p.evaluate(async () => {
        const { mountTimeLesson } = await import('/extensions/surface/time.js');
        window.lessons.circuit.destroy();
        window.lessons.clock.destroy();
        const host = document.querySelector('[data-test=clock]'),
            time = () => mountTimeLesson(host, 'clock'),
            scene = () => window.SurfaceScene.mount(host, { objects: [{ type: 'graph', z: 'x+y' }] }),
            boards = () => Object.values(window.JXG.boards),
            out = [];
        // The scene bundle on its own does not know host.explorer, so take that away between the mounts.
        for (const [first, second] of [[scene, time], [time, scene]]) {
            const old = first(),
                before = boards();
            delete host.explorer;
            const current = second(),
                leaked = boards().filter((b) => before.includes(b)).length;
            old.destroy();
            const figures = host.querySelectorAll('.sx-pair, .sx-view').length;
            current.destroy();
            out.push({ leaked, figures, left: [boards().length, host.childElementCount] });
        }
        return out;
    });
    const clean = { leaked: 0, figures: 1, left: [0, 0] };
    assert.deepEqual(r, [clean, clean]);
    assert.deepEqual(p.errors, []);
});

test('time axes put names by the arrowheads and leave room for tick labels', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await modulePage();
    t.after(() => p.context().close());
    await p.setViewportSize({ width: 255, height: 900 });
    await nextFrame(p);
    await nextFrame(p);
    const plots = await p.locator('.sx-board').evaluateAll((nodes) => nodes.map((node, i) => {
        const box = node.getBoundingClientRect();
        const labels = [...node.querySelectorAll('text')].filter((e) => e.getBoundingClientRect().width);
        const rect = (s) => labels.find((e) => e.textContent === s).getBoundingClientRect();
        const x = rect(i === 3 ? 'V' : 't'), y = rect(i < 2 ? 'z' : i === 2 ? 'V' : 'I');
        const ticks = labels.filter((e) => /\d/.test(e.textContent)).map((e) => e.getBoundingClientRect());
        return [x.left > box.left + box.width * 0.75, y.top < box.top + box.height * 0.25,
            ticks.every((a) => ticks.every((b) => a === b || Math.abs(a.top - b.top) > 1 || a.right + 4 <= b.left || b.right + 4 <= a.left))];
    }));
    assert.deepEqual(plots, Array(4).fill([true, true, true]));
});
