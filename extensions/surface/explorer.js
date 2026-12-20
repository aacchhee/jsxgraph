import { RAMP } from './gl3d/colors.js';
import { createSurfacePanel } from './panel3d.js';
import { createContourMap, createProfile } from './map.js';
import * as S from './state.js';

// The explorer DOM shell: builds the DOM, wires events to the pure reducers of
// state.js and writes each derived Scene into the page, the 3D panel and the
// map (C9, C10). All answer and note logic lives in state.js.
const overlays = {
    x: 'x tangent',
    y: 'y tangent',
    plane: 'Tangent plane',
    gradient: 'Gradient',
    direction: 'Directional derivative'
};
const icons = {
    reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
    surface: '<path d="m2 8 10-5 10 5v9l-10 5-10-5zM2 8l10 5 10-5M12 13v9M7 5.5l10 5"/>',
    contour:
        '<path d="M3 11C4 3 10 2 15 3S23 9 21 14 13 22 7 20 2 16 3 11ZM7 11C9 5 16 5 17 11S6 20 7 11ZM11 11l1-1"/>',
    apply: '<path d="M4 12h16m-6-6 6 6-6 6"/>'
};
const icon = (name) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    icons[name] +
    '</svg>';
export function mount(root, options = {}) {
    if (typeof root === 'string') root = document.querySelector(root);
    root.explorer?.destroy();
    const opts = S.resolveOptions(options);
    const { domain, editable, movable, controls, slider, profile } = opts;
    const tr = S.translator(opts.labels);
    const { fmt, pair } = S.formatter(opts);
    let state = S.createState(opts);
    const listeners = new Set();
    const $ = (s) => root.querySelector(s);
    const controller = new AbortController();
    const on = (el, type, fn) => el?.addEventListener(type, fn, { signal: controller.signal });
    const label = (key, text = key) => '<span data-label="' + key + '">' + text + '</span>';
    const numeric = (name, range, step) =>
        '<input type="number" aria-label="' +
        name +
        '" name="' +
        name +
        '"' +
        (range ? ' min="' + range[0] + '" max="' + range[1] + '"' : '') +
        ' step="' +
        step +
        '" required>';
    root.classList.add('sx');
    root.innerHTML = `
      <div class="sx-head">
        <form class="sx-form">
          <span class="sx-f">f(x, y) =</span>
          ${
              editable
                  ? `<input name="formula" spellcheck="false" autocomplete="off" aria-label="f(x,y)">
          <button type="button" class="sx-go">${label('Plot')}${icon('apply')}</button>`
                  : '<strong class="sx-fixed"></strong>'
          }
        </form>
        ${editable ? `<select aria-label="Examples"><option value="">${'Examples'}</option></select>` : ''}
        <button class="sx-reset">${icon('reset')}${label('Reset view')}</button>
      </div>
      <div class="sx-error" role="alert"></div>
      ${editable ? '<div class="sx-interpreted">' + label('Interpreted as') + ' <span></span></div>' : ''}
      <div class="sx-pair">
        <section><h3>${icon('surface')}${label('Surface')}<small class="sx-rotate"></small></h3>
          <div class="sx-view" role="img" tabindex="0"></div>
        </section>
        <section><h3>${icon('contour')}${label(profile ? 'Height profile' : 'Contour map')}<small class="sx-tip"></small></h3>
          <div class="sx-map"></div>
        </section>
      </div>
      <div class="sx-scale">${label('Height')}<span></span><i></i><span></span></div>
      <div class="sx-controls">
        ${slider ? `<label class="sx-slide"><span></span><input type="range"><output></output></label>` : ''}
        <div class="sx-point">
          ${
              movable
                  ? `<form class="sx-coords"><b>${label('Point P')}</b>
          <label>x ${numeric('x', domain[0], 'any')}</label><label>y ${numeric('y', domain[1], 'any')}</label>
          <button type="button">${label('Set point')}</button></form>`
                  : ''
          }
          <output class="sx-z"></output>
          ${opts.clear ? '<button class="sx-clear">' + label('Clear') + '</button>' : ''}
        </div>
        ${controls.length ? `<div class="sx-checks">${controls.map((k) => '<label><input type="checkbox" name="' + k + '">' + label(overlays[k]) + '</label>').join('')}</div>` : ''}
        <label class="sx-angle" hidden>θ ${numeric('angle', null, 'any')}°</label>
        <div class="sx-live" aria-live="polite" aria-atomic="true"></div>
      </div>`;
    root.querySelectorAll('[data-label]').forEach((el) => (el.textContent = tr(el.dataset.label)));
    const viewEl = $('.sx-view'),
        errorEl = $('.sx-error'),
        rotate = $('.sx-rotate');
    const viewLabel = tr('Surface. Arrow keys rotate. Plus and minus zoom.');
    viewEl.ariaLabel = viewLabel;
    $('.sx-scale i').style.background =
        'linear-gradient(90deg,' + RAMP.map((c) => 'rgb(' + c + ')').join(',') + ')';
    const hint = tr(movable ? 'Drag to rotate · Tap to select' : 'Drag to rotate');
    rotate.textContent = hint;
    let shown = [false, false];
    // Hint under the surface heading (EM §2.6). Without WebGL the panel draws
    // a wireframe and says so, unless P itself is hidden.
    function visibility(hidden, obscured) {
        shown = [hidden, obscured];
        if (!panel) return;
        const text = obscured
            ? tr('P is hidden · Drag to rotate')
            : panel.mode === 'cpu'
              ? tr('Shaded surface needs WebGL. Showing a wireframe.')
              : hidden
                ? tr('Drag to rotate · Hidden parts fade')
                : hint;
        if (rotate.textContent !== text) rotate.textContent = text;
    }
    let panel = null;
    try {
        panel = createSurfacePanel(viewEl, {
            select,
            visibility,
            fmt,
            tr,
            movable,
            domain,
            camera: opts.camera,
            resolution: opts.resolution
        });
        // initBoard may rewrite the container attributes (B18).
        viewEl.setAttribute('role', 'img');
        viewEl.tabIndex = 0;
        viewEl.ariaLabel = viewLabel;
        panel.board?.on?.('glmode', () => visibility(...shown));
        visibility(...shown);
    } catch (error) {
        viewEl.textContent = tr(error.message);
        viewEl.ariaLabel = tr(error.message);
        viewEl.removeAttribute('tabindex');
        rotate.textContent = '';
        $('.sx-reset').disabled = true;
        panel = {
            load() {},
            overlay() {},
            reset() {},
            camera: () => null,
            inspect: () => null,
            destroy() {},
            board: null,
            view: null,
            mode: 'none'
        };
    }
    const map = profile
        ? createProfile($('.sx-map'), { fmt, tr })
        : createContourMap($('.sx-map'), { domain, fmt, tr, movable, snap: opts.snap, select, turn });
    const coords = $('.sx-coords'),
        input = $('[name=formula]'),
        angleInput = $('[name=angle]');
    angleInput.ariaLabel = tr('Angle in degrees');
    const answer = () => S.answer(state);
    function notify() {
        for (const fn of listeners) fn(answer());
    }
    // Store a reducer result and mirror the error line (sticky formula errors).
    function commit(next) {
        state = next;
        if (errorEl.dataset.kind !== state.error.kind) errorEl.dataset.kind = state.error.kind;
        const text = tr(state.error.text);
        if (errorEl.textContent !== text) errorEl.textContent = text;
    }
    function select(p, draft = false) {
        const result = S.selectPoint(state, opts, p, { draft });
        commit(result.state);
        if (!result.ok) return false;
        render();
        if (result.notify) notify();
        return true;
    }
    function turn(value) {
        state = S.setAngle(state, value);
        render();
    }
    function plot(source) {
        const result = S.applyFormula(state, opts, source);
        if (!result.ok) {
            commit(result.state);
            return;
        }
        // The error line is written after render, as before (lost point text).
        state = result.state;
        if (input) {
            input.value = source;
            $('.sx-interpreted span:last-child').textContent = result.parsedText;
        } else {
            const label = opts.formulaLabel || source;
            $('.sx-fixed').replaceChildren(typeof label === 'function' ? label() : label);
        }
        $('.sx-scale span:nth-child(2)').textContent = fmt(state.grid.lo);
        $('.sx-scale span:last-child').textContent = fmt(state.grid.hi);
        panel.load(state.grid);
        map.load?.(state.grid);
        render();
        commit(state);
        if (result.notify) notify();
    }
    // Write a derived Scene into the DOM, then the panel and the map (EM §2.5).
    function render() {
        const scene = S.derive(state, opts, { fmt, pair, tr });
        if (!scene) return;
        $('.sx-angle').hidden = !scene.angleFieldVisible;
        if (document.activeElement !== angleInput) angleInput.value = scene.angleValue;
        if (coords && scene.fieldValues)
            for (const [i, name] of ['x', 'y'].entries()) coords.elements[name].value = scene.fieldValues[i];
        $('.sx-tip').textContent = scene.tip;
        $('.sx-z').textContent = scene.zText;
        if (!profile) map.update(scene.map);
        else if (scene.profile) map.update(scene.profile);
        else map.clear();
        panel.overlay(scene.view);
        $('.sx-live').textContent = scene.live;
        $('.sx-z').ariaLabel = scene.zAria;
    }
    function slide(v) {
        const result = S.setParameter(state, opts, v);
        state = result.state;
        $('.sx-slide output').textContent = fmt(v) + (slider.unit || '');
        if (result.select) select(result.select);
        else render();
    }
    // Sandboxed Quarto frames cannot submit forms, including implicit Enter.
    function action(form, fn) {
        if (!form) return;
        on(form.querySelector('button'), 'click', (e) => {
            e.preventDefault();
            fn();
        });
        on(form, 'keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                fn();
            }
        });
    }
    if (input) {
        const picker = $('select');
        picker.ariaLabel = tr('Examples');
        picker.options[0].textContent = tr('Examples');
        for (const [name, f] of Object.entries(opts.examples)) picker.add(new Option(tr(name), f));
        on(picker, 'change', () => {
            if (picker.value) plot(picker.value);
            picker.selectedIndex = 0;
        });
        action($('.sx-form'), () => plot(input.value));
    }
    // An in-progress edit is unanswered. Keep both fields intact until
    // the user applies them, clears the form or selects a plotted point.
    on(coords, 'input', () => {
        if (state.editing) return;
        const result = S.beginDraft(state, opts);
        commit(result.state);
        if (!result.ok) return;
        render();
        if (result.notify) notify();
    });
    action(coords, () => select(['x', 'y'].map((k) => coords.elements[k].valueAsNumber)));
    on($('.sx-clear'), 'click', () => select(null));
    on($('.sx-reset'), 'click', () => panel.reset());
    for (const el of root.querySelectorAll('[type=checkbox]')) {
        el.checked = state.overlays.has(el.name);
        on(el, 'change', () => {
            state = S.toggleOverlay(state, el.name, el.checked);
            render();
        });
    }
    on(angleInput, 'input', () => {
        if (angleInput.validity.valid) turn(angleInput.valueAsNumber);
    });
    on(angleInput, 'blur', () => {
        if (!angleInput.validity.valid) angleInput.value = +state.angle.toFixed(2);
    });
    if (slider) {
        const el = $('.sx-slide input');
        $('.sx-slide span').textContent = tr(slider.label);
        for (const key of ['min', 'max', 'step', 'value']) el[key] = slider[key];
        on(el, 'input', () => slide(el.valueAsNumber));
        // The range input snaps authored values to its bounds and step.
        slide(el.valueAsNumber);
    }
    plot(opts.expression);
    // C11 test hooks. A panel that failed to mount (error text in .sx-view) has no 3D part.
    function inspect() {
        const part = panel.inspect?.() ?? null;
        const boards = [panel.board, map.board].filter(Boolean).length;
        const mapPart = map.inspect?.() ?? null;
        if (part) return { ...part, boards, map: mapPart };
        return {
            mode: panel.mode,
            boards,
            camera: panel.camera?.() ?? null,
            point: null,
            arrow: null,
            lines: {},
            map: mapPart
        };
    }
    const api = {
        answer,
        clear: () => select(null),
        restore: (data) => !!data && select(data.point),
        onChange(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        // Read or set the orbit camera {azimuth, elevation, zoom, projection}.
        // Never notifies.
        camera: (next) => panel.camera?.(next) ?? null,
        inspect,
        // Advanced: the JSXGraph boards and the View3D behind the figure.
        get board3d() {
            return panel.board;
        },
        get view3d() {
            return panel.view;
        },
        get mapBoard() {
            return map.board;
        },
        destroy() {
            if (controller.signal.aborted) return;
            controller.abort();
            listeners.clear();
            panel.destroy();
            map.destroy();
            root.replaceChildren();
            delete root.explorer;
        }
    };
    root.explorer = api;
    return api;
}
