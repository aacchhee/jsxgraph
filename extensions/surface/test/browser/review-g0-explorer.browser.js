// Review fixes (group 0): the explorer and its lessons. Run `make surface` first; the pages load
// distrib/jsxgraphcore.js and distrib/jsxgraph-surface.js.
// Run: node --test --test-concurrency=1 'extensions/surface/test/browser/review-g0-explorer.browser.js'
/* global mountSurfaceLesson, lesson, liveChanges, liveCount */ // page globals, read inside page.evaluate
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

const HTML = (lang = 'en') => `<!DOCTYPE html><html lang="${lang}"><meta charset="utf-8">
<link rel="stylesheet" href="/distrib/jsxgraph.css"><link rel="stylesheet" href="/extensions/surface/explorer.css">
<style>body{margin:0;padding:16px;font-family:system-ui} #lesson{width:900px}</style>
<div id="lesson"></div>
<script src="/distrib/jsxgraphcore.js"></script>
<script src="/distrib/jsxgraph-surface.js"></script>`;

let pages = 0;
async function open(t, { lang = 'en', locale } = {}) {
    const p = await page(browser, null, locale ? { locale } : {});
    t.after(() => p.context().close());
    const name = '/__review_g0_explorer_' + ++pages + '.html';
    await p.route('**' + name, (r) => r.fulfill({ contentType: 'text/html', body: HTML(lang) }));
    await p.goto(server.url + name);
    return p;
}
async function mountLesson(p, name, attrs = {}) {
    await p.evaluate(
        ([n, a]) => {
            window.lesson?.destroy?.();
            window.lesson = mountSurfaceLesson(document.querySelector('#lesson'), n, a);
        },
        [name, attrs]
    );
    await p.waitForFunction(() => lesson.inspect().mode !== 'pending', null, { timeout: 15000 });
    await settle(p);
}
const settle = (p) =>
    p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))));
const setSlider = (p, v) =>
    p.evaluate((value) => {
        const input = document.querySelector('.sx-slide input');
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, v);
const slider = (p) =>
    p.evaluate(() => [document.querySelector('.sx-slide input').value, document.querySelector('.sx-slide output').textContent]);

test('EXPL-5: share links of the slider lessons restore the slider (angle, path and level lessons)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    const roundTrip = async (name, value) => {
        await mountLesson(p, name);
        await setSlider(p, value);
        await settle(p);
        const state = await p.evaluate(() => lesson.shareState());
        await mountLesson(p, name);
        const r = await p.evaluate((s) => {
            const changes = { n: 0 };
            lesson.onChange(() => changes.n++);
            const res = lesson.applyShareState(s);
            return { res, again: lesson.shareState(), changes: changes.n };
        }, state);
        await settle(p);
        return { state, ...r, slider: await slider(p) };
    };

    const slope = await roundTrip('slope', 120);
    assert.equal(slope.state.s, 120);
    assert.deepEqual(slope.res.rejected, []);
    assert.deepEqual(slope.slider, ['120', '120°']);
    assert.equal(slope.again.a, 120);
    assert.equal(slope.again.s, 120);
    assert.equal(slope.changes, 0, 'applyShareState never notifies onChange');

    const road = await roundTrip('road', 1.5);
    assert.deepEqual(road.state.p, [1.5, 0.5]);
    assert.deepEqual(road.res.rejected, [], 'the shared point on the path is accepted');
    assert.deepEqual(road.again.p, [1.5, 0.5]);
    assert.deepEqual(road.slider, ['1.5', '1.5 km']);

    const level = await roundTrip('level', 2);
    assert.equal(level.state.s, 2);
    assert.deepEqual(level.res.rejected, []);
    assert.equal(level.again.s, 2);
    assert.deepEqual(level.slider, ['2', '2']);
    assert.deepEqual(p.errors, []);
});

test('A11Y-3: a decimal comma in the x/y fields is read as a decimal; an unreadable number is an error', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lang: 'nb', locale: 'nb-NO' });
    await mountLesson(p, 'explorer', { lang: 'nb' });
    const typeInto = async (name, text) => {
        await p.click(`.sx-coords [name=${name}]`);
        await p.keyboard.press('Control+A');
        await p.keyboard.type(text);
    };
    await typeInto('x', '0,1');
    await typeInto('y', '-0,2');
    await p.click('.sx-coords button');
    await settle(p);
    const first = await p.evaluate(() => ({
        answer: lesson.answer(),
        fields: [...document.querySelectorAll('.sx-coords input')].map((n) => n.value),
        inputmode: document.querySelector('.sx-coords [name=x]').getAttribute('inputmode'),
        error: document.querySelector('.sx-error').textContent
    }));
    assert.deepEqual(first.answer.point, [0.1, -0.2]);
    assert.deepEqual(first.fields, ['0,1', '-0,2'], 'the fields print the decimal comma');
    assert.equal(first.inputmode, 'decimal');
    assert.equal(first.error, '');

    await typeInto('x', '0,1,5');
    await p.click('.sx-coords button');
    await settle(p);
    const bad = await p.evaluate(() => ({
        answer: lesson.answer(),
        error: document.querySelector('.sx-error').textContent,
        x: document.querySelector('.sx-coords [name=x]').value
    }));
    // Typing started a draft (no answer); the unreadable number is not read as another one.
    assert.equal(bad.answer.point, null);
    assert.equal(bad.x, '0,1,5', 'the field keeps what was typed');
    assert.equal(bad.error, 'Skriv et tall, for eksempel 0,5 eller 0.5.');
    assert.deepEqual(p.errors, []);
});

test('A11Y-4: lang nb translates the explorer shell (controls, headings, examples, view label)', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t, { lang: 'nb' });
    await mountLesson(p, 'critical', { lang: 'nb' });
    const r = await p.evaluate(() => {
        const text = (s) => document.querySelector(s)?.textContent.trim() ?? null;
        return {
            plot: text('.sx-go'),
            reset: text('.sx-reset'),
            headings: [...document.querySelectorAll('.sx h3')].map((h) => h.textContent.trim()),
            examples: [...document.querySelectorAll('.sx-head select option')].map((o) => o.textContent),
            view: document.querySelector('.sx-view').ariaLabel,
            checks: [...document.querySelectorAll('.sx-checks label')].map((l) => l.textContent.trim()),
            point: text('.sx-coords b'),
            set: text('.sx-coords button'),
            height: text('.sx-scale [data-label]')
        };
    });
    assert.equal(r.plot, 'Tegn');
    assert.equal(r.reset, 'Tilbakestill visning');
    assert.match(r.headings[0], /^Flate/);
    assert.match(r.headings[1], /^Konturkart/);
    assert.deepEqual(r.examples, ['Eksempler', 'To sadelpunkter', 'Åser', 'Eggekartong', 'Apesadel', 'Flat skål', 'Foldefamilie']);
    assert.equal(r.view, 'Flate. Piltastene roterer. Pluss og minus zoomer.');
    assert.deepEqual(r.checks, ['Kritiske punkter', 'Gradient', 'Tangentplan']);
    assert.equal(r.point, 'Punktet P');
    assert.equal(r.set, 'Sett punkt');
    assert.equal(r.height, 'Høyde');
    assert.deepEqual(p.errors, []);
});

test('A11Y-7: a map drag does not flood the live regions; the rest is announced once with P', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const p = await open(t);
    await mountLesson(p, 'explorer');
    // Toggling the gradient schedules its own polite announcement. Let that
    // finish before observing all live regions for the separate drag gesture.
    await p.locator('.sx-checks input[name=gradient]').click();
    await p.waitForFunction(() => document.querySelector('.sx-announce').textContent.includes('∇f ≈'));
    await p.evaluate(() => {
        window.liveChanges = [];
        // Every live region: aria-live other than off, and <output> (implicit role status).
        const live = [...document.querySelectorAll('#lesson [aria-live], #lesson output')].filter(
            (n) => n.getAttribute('aria-live') !== 'off'
        );
        window.liveCount = live.length;
        const mo = new MutationObserver((list) => {
            for (const m of list) {
                const n = m.target.nodeType === 1 ? m.target : m.target.parentElement;
                const region = live.find((r) => r.contains(n));
                if (region) liveChanges.push(region.className + ': ' + region.textContent);
            }
        });
        for (const n of live) mo.observe(n, { childList: true, characterData: true, subtree: true });
    });
    await settle(p);
    const b = await p.locator('.sx-map').boundingBox();
    const x0 = b.x + b.width * 0.55,
        y0 = b.y + b.height * 0.45;
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    for (let k = 1; k <= 30; k++) {
        await p.mouse.move(x0 + 3 * k, y0 + 2 * k);
        // A pause longer than the announce delay (slow devices, CI): still nothing until release.
        if (k === 15) await p.waitForTimeout(900);
    }
    const during = await p.evaluate(() => liveChanges.length);
    await p.mouse.up();
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => ({
        count: liveCount,
        changes: liveChanges.slice(),
        said: document.querySelector('.sx-announce').textContent,
        z: document.querySelector('.sx-z').getAttribute('aria-live')
    }));
    assert.equal(during, 0, 'nothing is announced while P moves');
    assert.equal(r.changes.length, 1, 'one announcement after the drag: ' + JSON.stringify(r.changes));
    assert.match(r.said, /^P = \(-?\d/, 'the announcement says where P is');
    assert.match(r.said, /f\(P\) = /);
    assert.match(r.said, /∇f ≈ /, 'and the notes');
    assert.equal(r.z, 'off');
    assert.deepEqual(p.errors, []);
});
