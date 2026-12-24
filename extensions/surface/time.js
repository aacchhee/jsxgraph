// 2D time lessons (EM §5). They load only the ordinary JSXGraph runtime and the
// board helper (B3): no surface, map or WebGL code. Owner WP5.
// The boards hold persistent curves and points whose data are functions of the
// slider values; an input only updates the boards and the summary.
import { board } from './boards.js';
import scenes from './scenes.json' with { type: 'json' };

const FIXED = { fixed: true, highlight: false, withLabel: false };
const POINT = {
    ...FIXED,
    name: '',
    size: 5,
    strokeColor: 'white',
    strokeWidth: 2.5,
    fillColor: '#db285d'
};
const TEAL = '#077479';
const TEXT = { display: 'internal' };
// The key of scene.js: a scene from another script on the same host is found only by it.
const OWNER = Symbol.for('JSXGraph.SurfaceScene.owner.v1');

function curve(b, data) {
    const c = b.create('curve', [[0], [0]], {
        ...FIXED,
        strokeColor: TEAL,
        strokeWidth: 3,
        doAdvancedPlot: false
    });
    c.updateDataArray = function () {
        const path = data();
        this.dataX = path.map((p) => (p ? p[0] : NaN));
        this.dataY = path.map((p) => (p ? p[1] : NaN));
    };
    return c;
}
function axis(b, to, name) {
    const a = b.create('axis', [[0, 0], to], {
        ...FIXED,
        name,
        withLabel: true,
        label: { ...TEXT, position: 'last', offset: to[0] ? [-18, 13] : [12, -16] },
        ticks: { label: TEXT, minTicksDistance: 10 }
    });
    for (const node of [
        a.label?.rendNode,
        ...(a.defaultTicks?.labels ?? []).map((l) => l?.rendNode)
    ])
        node?.setAttribute('aria-hidden', 'true');
    return a;
}

// attrs.lang (the Quarto block or document) selects the UI strings of scenes.json `labels` and
// the number format, as for the surface lessons (CRIT-6). Other languages read English.
function language(lang) {
    const all = scenes.labels ?? {};
    return typeof lang === 'string' &&
        lang !== 'en' &&
        Object.prototype.hasOwnProperty.call(all, lang)
        ? { lang, labels: all[lang] }
        : { lang: 'en', labels: {} };
}

export function mountTimeLesson(root, name, attrs = {}) {
    const clock = name === 'clock',
        end = clock ? 5 : 2 * Math.PI;
    const { lang, labels } = language(attrs.lang);
    const tr = (s) => labels[s] || s;
    const fixed = (v) =>
        (+v.toFixed(2) || 0).toLocaleString(lang, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
            useGrouping: false
        });
    const titles = scenes.scenes[clock ? 'clock' : 'circuit'].titles.map(tr);
    root[OWNER]?.destroy?.();
    root.className = 'sx';
    root.innerHTML = '<div class="sx-pair"></div><div class="sx-controls"></div>';
    const inputs = {};
    const value = (key) => +inputs[key]?.value;
    const voltage = (x) => 5 - 5 * Math.exp(-x) * (Math.sin(x) + Math.cos(x));
    const current = (x) => 10 * Math.exp(-x) * Math.sin(x);
    // Plot i: clock (shift by a on the second plot) or circuit ((t, V) then (V, I)).
    const offset = (i) => (i ? value('a') : 0);
    const signal = (i) => {
        const t = value('t'),
            a = value('a');
        return t >= a && t < 4 ? t - offset(i) : 0;
    };
    const xy = (i, x) => (i ? [voltage(x), current(x)] : [x, voltage(x)]);
    // Sliders first, so the function-valued elements read real values from the start.
    for (const key of clock ? ['a', 't'] : ['t']) {
        const label = document.createElement('label');
        label.className = 'sx-slide';
        label.innerHTML = key + '<input type="range" step="0.01" min="0"><output></output>';
        root.lastChild.append(label);
        const el = (inputs[key] = label.querySelector('input'));
        if (!clock) el.step = end / 1000;
        el.max = key === 'a' ? 3.99 : end;
        el.value = attrs[key] ?? (key === 'a' ? 1 : 2);
        el.oninput = draw;
    }
    const plots = titles.map((title, i) => {
        const section = document.createElement('div');
        section.className = 'sx-panel';
        section.innerHTML = '<h3></h3><div class="sx-map"><div class="sx-board"></div></div>';
        section.firstChild.textContent = title;
        root.firstChild.append(section);
        // The title also names the board for assistive technology (its aria-label, A11Y-10).
        const g = board(
            section.querySelector('.sx-board'),
            clock ? [-1.2, 5.5, 5, -1] : [-1, 7, 7, -1.5],
            { title }
        );
        const b = g.b;
        b.suspendUpdate();
        axis(b, [1, 0], clock || !i ? 't' : 'V');
        axis(b, [0, 1], clock ? 'z' : i ? 'I' : 'V');
        if (clock) {
            const a = () => value('a');
            curve(b, () => [
                [-1, 0],
                [a(), 0],
                null,
                [a(), a() - offset(i)],
                [4, 4 - offset(i)],
                null,
                [4, 0],
                [5, 0]
            ]);
            // The left end belongs to the rising segment, the right end to zero.
            const ring = { ...POINT, strokeColor: TEAL, fillColor: 'white', size: 3 };
            b.create('point', [a, 0], ring);
            b.create('point', [4, () => 4 - offset(i)], ring);
            b.create('point', [a, () => a() - offset(i)], { ...ring, fillColor: TEAL });
            b.create('point', [4, 0], { ...ring, fillColor: TEAL });
            b.create('point', [() => value('t'), () => signal(i)], POINT);
        } else {
            const samples = Array.from({ length: 251 }, (_, j) => xy(i, (end * j) / 250));
            curve(b, () => samples);
            b.create('point', [() => xy(i, value('t'))[0], () => xy(i, value('t'))[1]], POINT);
        }
        b.unsuspendUpdate();
        return g;
    });
    const live = document.createElement('output');
    root.lastChild.append(live);
    function draw() {
        for (const el of Object.values(inputs)) {
            el.nextSibling.value = clock ? fixed(+el.value) :
                (+el.value).toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
        }
        for (const g of plots) g.b.update();
        const values = plots.map((_, i) => (clock ? signal(i) : xy(i, value('t'))[1]));
        live.value =
            (clock ? tr('Signals') : '(V, I)') + ' = (' + values.map(fixed).join(lang === 'nb' ? '; ' : ', ') + ')';
    }
    draw();
    const handle = {
        destroy() {
            if (root[OWNER] !== handle) return;
            delete root[OWNER];
            if (Object.getOwnPropertyDescriptor(root, 'explorer')?.value === handle) delete root.explorer;
            plots.forEach((g) => g.destroy());
            root.replaceChildren();
        }
    };
    if (!('explorer' in root)) root.explorer = handle;
    Object.defineProperty(root, OWNER, { value: handle, configurable: true });
    return handle;
}
