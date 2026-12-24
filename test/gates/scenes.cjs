// Draws the documentation scenes with two built cores and compares the page text after each step.
//   node scenes.cjs --base <checkout> --head <checkout> [--dim 2|3] [--renderer canvas] [--calls 1] [--only a,b] [--core jsxgraphsrc.js] [--out rows.jsonl]
// Both checkouts need a built distrib/. Exit code 1: a difference. Playwright comes from NODE_PATH, CHROMIUM may name an executable.
//
// What makes the text repeatable: a new page for each scene and core, a seeded Math.random, an own clock (timers, frames, Date),
// no network, and the scenes of the base checkout for both sides (examples in the head may differ).
const { chromium } = require('playwright'),
    fs = require('fs'),
    path = require('path');
const o = { core: 'jsxgraphcore.js' };
for (let i = 2; i < process.argv.length; i += 2) o[process.argv[i].slice(2)] = process.argv[i + 1];
const ORIGIN = 'http://gates.invalid/',
    // Large triangulations with call tracing can exceed five minutes on a shared host.
    // This watchdog is independent of the clock and steps inside each page.
    LIMIT = 1200000;

function load(root) {
    const files = [],
        items = [],
        ids = (js) => [...new Set([...js.matchAll(/initBoard\(\s*['"]([^'"]+)['"]/g)].map((x) => x[1]))];
    (function walk(d) {
        for (const f of fs.readdirSync(d).sort()) {
            const p = path.join(d, f);
            if (fs.statSync(p).isDirectory()) walk(p);
            else if (p.endsWith('.js')) files.push(p);
        }
    })(path.join(root, 'src'));
    for (const f of files) {
        const t = fs.readFileSync(f, 'utf8');
        for (const m of t.matchAll(/<script type=['"]text\/javascript['"]>([\s\S]*?)<\/script>/g)) {
            const js = m[1]
                .replace(/^[ \t]*\*[ ]?/gm, '')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>');
            items.push({
                id: path.relative(root, f) + ':' + t.slice(0, m.index).split('\n').length,
                js,
                dim: /view3d/.test(js) ? 3 : 2,
                ids: ids(js)
            });
        }
    }
    // The 3D pages of examples/: their scripts only, so two of them fail for want of an input field.
    for (const f of fs.readdirSync(path.join(root, 'examples')).sort()) {
        const t = f.endsWith('.html') ? fs.readFileSync(path.join(root, 'examples', f), 'utf8') : '';
        if (!/view3d/.test(t)) continue;
        const js = [...t.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)]
            .map((x) => x[1])
            .join('\n');
        items.push({ id: 'examples/' + f, js, dim: 3, ids: ids(js) });
    }
    return items;
}

// Runs before every script of the page.
function repeatable() {
    let a = 1;
    window.__seed = () => {
        a = 1;
    };
    Math.random = () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const raf = window.requestAnimationFrame.bind(window),
        t0 = Date.UTC(2026, 0, 1, 12),
        RealDate = Date;
    let q = [],
        now = t0,
        id = 0,
        dirty = false;
    const add = (f, d, args, every) => {
        q.push({ id: ++id, t: now + Math.max(1, +d || 0), f, args, every });
        dirty = true;
        return id;
    };
    const del = (i) => {
        const k = q.findIndex((x) => x.id === i);
        if (k >= 0) q.splice(k, 1);
    };
    window.setTimeout = (f, d, ...args) => add(f, d, args);
    window.setInterval = (f, d, ...args) => add(f, d, args, Math.max(1, +d || 0));
    window.clearTimeout = window.clearInterval = window.cancelAnimationFrame = del;
    window.requestAnimationFrame = (f) => add(() => f(now - t0), 16 - ((now - t0) % 16), []);
    window.Date = class extends RealDate {
        constructor(...x) {
            if (x.length) super(...x);
            else super(now);
        }
        static now() {
            return now;
        }
    };
    performance.now = () => now - t0;
    // The core writes changed colours in timers of 1 ms: nothing is final before this has run.
    window.__run = async (ms) => {
        await new Promise((d) => raf(() => raf(d))); // resize and intersection observers report first
        const end = now + ms;
        for (;;) {
            if (dirty) {
                q.sort((x, y) => x.t - y.t || x.id - y.id);
                dirty = false;
            }
            const x = q[0];
            if (!x || x.t > end) break;
            q.shift();
            now = x.t;
            if (x.every) {
                x.t = now + x.every;
                q.push(x);
                dirty = true;
            }
            try {
                if (typeof x.f === 'function') x.f(...x.args);
            } catch (e) {
                (window.__errs = window.__errs || []).push(String(e));
            }
            if (!q[0] || q[0].t > now) await null;
        }
        now = end;
    };
}

// Records each call of a method of an exported class, and each write to the page. Method names survive minification.
function record() {
    let count = Object.create(null),
        calls = 0,
        order = 0;
    const L = {
        push(n) {
            calls++;
            count[n] = (count[n] || 0) + 1;
            for (let i = 0; i < n.length; i++) order = (Math.imul(order, 31) + n.charCodeAt(i)) | 0;
            order = Math.imul(order, 31);
        }
    };
    window.__take = () => {
        const result = { calls, order, count };
        count = Object.create(null);
        calls = order = 0;
        return result;
    };
    const wrap = (P, name, ks) => {
        for (const k of ks) {
            const d = Object.getOwnPropertyDescriptor(P, k);
            if (k === 'constructor' || !d || typeof d.value !== 'function' || !d.writable || d.value.__rec)
                continue;
            const f = d.value,
                w = function (...x) {
                    L.push(name + '.' + k);
                    return f.apply(this, x);
                };
            Object.assign(w, f);
            w.__rec = true;
            P[k] = w;
        }
    };
    for (const k of Object.keys(JXG))
        if (typeof JXG[k] === 'function' && JXG[k].prototype)
            wrap(JXG[k].prototype, k, Object.getOwnPropertyNames(JXG[k].prototype));
    wrap(Node.prototype, 'DOM', ['appendChild', 'insertBefore', 'removeChild', 'replaceChild']);
    wrap(Element.prototype, 'DOM', [
        'setAttribute',
        'setAttributeNS',
        'removeAttribute',
        'removeAttributeNS',
        'remove',
        'replaceChildren',
        'append',
        'prepend',
        'insertAdjacentHTML'
    ]);
    wrap(EventTarget.prototype, 'DOM', ['addEventListener', 'removeEventListener']);
    wrap(Document.prototype, 'DOM', ['createElement', 'createElementNS', 'createTextNode']);
    wrap(HTMLCanvasElement.prototype, 'DOM', ['getContext']);
    wrap(
        CanvasRenderingContext2D.prototype,
        'canvas',
        Object.getOwnPropertyNames(CanvasRenderingContext2D.prototype)
    );
}

const PAGE = {
    draw: ([ids, js]) => {
        window.__seed();
        document.body.innerHTML = ids
            .map((i) => `<div id="${i}" class="jxgbox" style="width:500px;height:500px"></div>`)
            .join('');
        (0, eval)('(function(){' + js + '\n})()');
        return Object.values(JXG.boards).length;
    },
    text: () => document.body.innerHTML,
    pixels: () =>
        [...document.querySelectorAll('canvas')]
            .map((c) => c.width + 'x' + c.height + ':' + c.toDataURL())
            .join('|') + document.body.innerHTML,
    camera: ([az, el]) => {
        for (const b of Object.values(JXG.boards))
            for (const v of Object.values(b.objects)) if (v.elType === 'view3d') v.setView(az, el);
    },
    point: () => {
        for (const b of Object.values(JXG.boards)) {
            const r = b.containerObj.getBoundingClientRect();
            for (const e of b.objectsList)
                if (
                    e.elementClass === JXG.OBJECT_CLASS_POINT &&
                    e.visPropCalc.visible &&
                    e.isDraggable &&
                    !e.evalVisProp('fixed') &&
                    e.isReal
                ) {
                    const c = e.coords.scrCoords;
                    if (c[1] > 5 && c[2] > 5 && c[1] < r.width - 5 && c[2] < r.height - 5)
                        return [r.left + c[1], r.top + c[2]];
                }
        }
        return null;
    },
    // The first objects of a 3D scene are its walls and axes, the last ones are what the author drew.
    colour: () => {
        for (const b of Object.values(JXG.boards))
            for (const e of new Set([...b.objectsList.slice(0, 60), ...b.objectsList.slice(-60)]))
                try {
                    e.setAttribute({
                        strokeColor: '#123456',
                        fillColor: '#abcdef',
                        strokeOpacity: 0.5,
                        fillOpacity: 0.3
                    });
                } catch (x) {
                    (window.__errs = window.__errs || []).push(String(x));
                }
    },
    // Not the view itself: a hidden view leaves an empty picture for all later steps.
    hide: () => {
        for (const b of Object.values(JXG.boards))
            [...new Set([...b.objectsList.slice(0, 60), ...b.objectsList.slice(-60)])].forEach((e, i) => {
                if (i % 3 === 0 && e.elType !== 'view3d')
                    try {
                        e.setAttribute({ visible: false });
                    } catch (x) {
                        (window.__errs = window.__errs || []).push(String(x));
                    }
            });
    },
    remove: () => {
        for (const b of Object.values(JXG.boards)) {
            const e = [...b.objectsList]
                .reverse()
                .find((x) => x.elType !== 'view3d' && !/axis|ticks|label/.test(x.elType));
            if (e) b.removeObject(e);
        }
    },
    empty: () => {
        const r = Object.values(JXG.boards)[0].containerObj.getBoundingClientRect();
        return [r.left + 12, r.top + 12];
    },
    key: (key) => {
        const box = Object.values(JXG.boards)[0].containerObj;
        box.dispatchEvent(
            new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })
        );
    },
    // Only through the 3D elements: their faces and 2D parts must follow by themselves.
    colour3d: () => {
        for (const b of Object.values(JXG.boards))
            for (const v of b.objectsList.filter((x) => x.elType === 'view3d'))
                for (const e of Object.values(v.objects)
                    .filter((x) => x.is3D && x.elType !== 'face3d')
                    .slice(-20))
                    try {
                        e.setAttribute({ strokeColor: '#654321', fillColor: '#fedcba', fillOpacity: 0.6 });
                    } catch (x) {
                        (window.__errs = window.__errs || []).push(String(x));
                    }
    },
    // The documented way to remove a 3D element, then the whole view, then the board.
    remove3d: () => {
        for (const b of Object.values(JXG.boards))
            for (const v of b.objectsList.filter((x) => x.elType === 'view3d')) {
                const e = Object.values(v.objects)
                    .reverse()
                    .find((x) => x.elType !== 'face3d' && !/axis|axes|ticks|mesh|plane/.test(x.elType));
                if (e) v.removeObject(e);
            }
    },
    removeView: () => {
        for (const b of Object.values(JXG.boards))
            for (const v of b.objectsList.filter((x) => x.elType === 'view3d')) b.removeObject(v);
    },
    free: () => {
        for (const b of Object.values(JXG.boards)) JXG.JSXGraph.freeBoard(b);
    },
    file: () =>
        Object.values(JXG.boards)
            .map((b) => {
                const u = b.renderer.dumpToDataURI(false),
                    i = u.indexOf(',');
                return /;base64/.test(u.slice(0, i))
                    ? decodeURIComponent(escape(atob(u.slice(i + 1))))
                    : decodeURIComponent(u.slice(i + 1));
            })
            .join('\n')
};

async function open(browser, dir) {
    const ctx = await browser.newContext({
            viewport: { width: 1000, height: 1100 },
            deviceScaleFactor: 1,
            locale: 'en-US',
            timezoneId: 'UTC',
            reducedMotion: 'reduce'
        }),
        page = await ctx.newPage();
    page.net = [];
    page.said = [];
    page.on('console', (m) => page.said.push(m.type() + ': ' + m.text().slice(0, 300)));
    page.on('pageerror', (e) => page.said.push('uncaught: ' + String(e).slice(0, 300)));
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await ctx.route('**', (r) => {
        const u = r.request().url();
        if (u === ORIGIN)
            return r.fulfill({
                contentType: 'text/html',
                body: '<!doctype html><html><head></head><body></body></html>'
            });
        if (/^(data|blob):/.test(u)) return r.continue();
        page.net.push(u);
        return r.abort();
    });
    await page.addInitScript(repeatable);
    await page.goto(ORIGIN);
    await page.addStyleTag({ path: path.join(dir, 'distrib/jsxgraph.css') });
    await page.addScriptTag({ path: path.join(dir, 'distrib', o.core) });
    if (o.calls) await page.evaluate(record);
    if (o.renderer)
        await page.evaluate((r) => {
            JXG.Options.board.renderer = r;
        }, o.renderer);
    return page;
}

async function one(browser, dir, it) {
    const page = await open(browser, dir),
        S = {},
        C = {};
    const step = async (k, f) => {
        let v;
        try {
            v = await f();
            await page.evaluate(() => window.__run(200));
            S[k] = await page.evaluate(o.renderer === 'canvas' ? PAGE.pixels : PAGE.text);
        } catch (e) {
            S[k] = 'ERROR ' + String(e).split('\n')[0];
        }
        if (o.calls) C[k] = await page.evaluate(() => window.__take());
        return v;
    };
    try {
        if (!(await step('created', () => page.evaluate(PAGE.draw, [it.ids, it.js]))))
            return { fail: (S.created || '').startsWith('ERROR') ? S.created.slice(0, 160) : 'no board' };
        if (it.dim === 3)
            for (const c of [
                [0.3, 0.2],
                [2.5, 0.9],
                [5.1, 1.4]
            ])
                await step('camera ' + c, () => page.evaluate(PAGE.camera, c));
        const p = await page.evaluate(PAGE.point);
        if (p) await step('hover', () => page.mouse.move(...p));
        if (p)
            await step('drag', async () => {
                await page.mouse.move(...p);
                await page.mouse.down();
                for (let i = 1; i <= 4; i++) await page.mouse.move(p[0] + 8 * i, p[1] - 5 * i);
                await page.mouse.up();
                await page.mouse.move(0, 0);
            });
        if (it.dim === 3) {
            await step('turn with the mouse', async () => {
                const e = await page.evaluate(PAGE.empty);
                await page.mouse.move(...e);
                await page.mouse.down();
                for (let i = 1; i <= 4; i++) await page.mouse.move(e[0] + 9 * i, e[1] + 6 * i);
                await page.mouse.up();
                await page.mouse.move(0, 0);
            });
            await step('turn with keys', async () => {
                for (const k of ['ArrowLeft', 'ArrowUp']) await page.evaluate(PAGE.key, k);
            });
        }
        if (it.dim === 3) await step('colour 3D', () => page.evaluate(PAGE.colour3d));
        await step('colour', () => page.evaluate(PAGE.colour));
        await step('hide', () => page.evaluate(PAGE.hide));
        if (o.renderer !== 'canvas') {
            let f;
            await step('page after export', async () => {
                f = await page.evaluate(PAGE.file);
            });
            S.file = f || 'ERROR';
        }
        if (it.dim === 3) await step('remove 3D', () => page.evaluate(PAGE.remove3d));
        await step('remove', () => page.evaluate(PAGE.remove));
        if (it.dim === 3) await step('remove view', () => page.evaluate(PAGE.removeView));
        await step('free', () => page.evaluate(PAGE.free));
        S.errors = JSON.stringify(await page.evaluate(() => window.__errs || []));
        S.said = JSON.stringify(page.said);
        return { S, C, drag: !!p, net: page.net.length };
    } finally {
        await page
            .context()
            .close()
            .catch(() => {});
    }
}

// Ids end in a running number of the board: one more element renames all that follow.
// So a text that differs is compared again with the ids numbered by their first appearance.
const plain = (t) => {
    const m = new Map();
    for (const x of t.matchAll(/\bid="([^"]+)"/g)) if (!m.has(x[1])) m.set(x[1], 'id' + m.size);
    return t.replace(/[\w-]+/g, (w, offset) => {
        if (m.has(w)) return m.get(w);
        // A gradient definition can be removed before its shape. Keep the URL,
        // including its target, relative to the surviving shape's identifier.
        if (t[offset - 1] === '#' && w.endsWith('_gradient')) {
            const owner = w.slice(0, -'_gradient'.length);
            if (m.has(owner)) return m.get(owner) + '_gradient';
        }
        return w;
    });
};
const near = (a, b) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return [a, b].map((x) => x.slice(Math.max(0, i - 60), i + 60));
};
module.exports = { load, repeatable, PAGE, plain, open };
if (require.main === module)
    (async () => {
        for (const dir of new Set([o.base, o.head])) require('./build.cjs')(dir, o.core);
        const items = load(o.base).filter(
            (x) =>
                (!o.dim || x.dim === +o.dim) && (!o.only || o.only.split(',').some((s) => x.id.includes(s)))
        );
        if (!items.length) throw new Error('No matching examples');
        const browser = await chromium.launch({
            args: [
                // Repeated PNG reads can switch the canvas rasterizer between frames.
                // Keep both pages on one 2D backend and still compare every pixel.
                ...(o.renderer === 'canvas' ? ['--disable-accelerated-2d-canvas'] : []),
                '--no-sandbox',
                '--use-gl=angle',
                '--use-angle=swiftshader',
                '--enable-unsafe-swiftshader'
            ],
            ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
        });
        const n = {
            scenes: 0,
            compared: 0,
            equal: 0,
            'other ids only': 0,
            changed: 0,
            'not run': 0,
            states: 0,
            'states with an error': 0,
            'with a drag': 0
        };
        if (o.out) fs.writeFileSync(o.out, '');
        for (const it of items) {
            const R = await Promise.all(
                [o.base, o.head].map((dir) =>
                    Promise.race([
                        one(browser, dir, it).catch((e) => ({ fail: String(e).split('\n')[0] })),
                        new Promise((d) => {
                            const t = setTimeout(d, LIMIT, { fail: 'timeout' });
                            t.unref();
                        })
                    ])
                )
            );
            const [a, b] = R,
                row = { id: it.id, dim: it.dim };
            n.scenes++;
            if (a.fail || b.fail) {
                row.fail = [a.fail || 'runs', b.fail || 'runs'];
                if (a.fail === b.fail && /^(ERROR |no board)/.test(a.fail)) n['not run']++;
                else n.changed++;
            } else {
                const ks = [...new Set([...Object.keys(a.S), ...Object.keys(b.S)])];
                const other = ks.filter((k) => a.S[k] !== b.S[k]);
                row.changed = other.filter((k) => plain(a.S[k] || '') !== plain(b.S[k] || ''));
                row.idsOnly = other.length - row.changed.length;
                row.states = ks.length;
                row.distinct = new Set(ks.map((k) => a.S[k])).size;
                row.errors = ks
                    .filter((k) => (a.S[k] || '').startsWith('ERROR'))
                    .map((k) => k + ': ' + a.S[k].slice(0, 120));
                if (a.S.errors !== '[]') row.errors.push('events: ' + a.S.errors.slice(0, 120));
                row.drag = a.drag;
                row.net = a.net;
                if (row.changed.length)
                    row.first = near(plain(a.S[row.changed[0]] || ''), plain(b.S[row.changed[0]] || ''));
                if (o.calls) {
                    row.calls = {};
                    for (const k of new Set([...Object.keys(a.C), ...Object.keys(b.C)])) {
                        const x = a.C[k] || { count: {} },
                            y = b.C[k] || { count: {} };
                        if (x.order === y.order && x.calls === y.calls) continue;
                        const d = {};
                        for (const m of new Set([...Object.keys(x.count), ...Object.keys(y.count)]))
                            if (x.count[m] !== y.count[m]) d[m] = [x.count[m] || 0, y.count[m] || 0];
                        row.calls[k] = Object.keys(d).length ? d : 'other order';
                    }
                    if (!Object.keys(row.calls).length) delete row.calls;
                }
                n.compared++;
                n.states += ks.length;
                n['states with an error'] += row.errors.length;
                n['with a drag'] += a.drag ? 1 : 0;
                if (row.changed.length || row.calls) n.changed++;
                else if (row.idsOnly) n['other ids only']++;
                else n.equal++;
            }
            if (o.out) fs.appendFileSync(o.out, JSON.stringify(row) + '\n');
            if (row.fail || row.changed.length || row.calls || row.idsOnly || row.errors.length)
                console.log(JSON.stringify(row).slice(0, 700));
        }
        await browser.close();
        console.log(n);
        process.exitCode = n.changed || !n.compared ? 1 : 0;
    })();
