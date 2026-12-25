import { RAMP } from './gl3d/colors.js';
import { createSurfacePanel } from './panel3d.js';
import { createContourMap, createProfile } from './map.js';
import { parse, freeParameters, hasOnlyDecimalCommas } from './explorer-math.js';
import { formulaLabel } from './formula-label.js';
import { normalizeParams, createParams } from './params.js';
import { createParamControls } from './param-controls.js';
import { criticalPoints, constrainedExtrema } from './analysis.js';
import * as S from './state.js';

// The explorer DOM shell: builds the DOM, wires events to the pure reducers of
// state.js and writes each derived Scene into the page, the 3D panel and the
// map (C9, C10). All answer and note logic lives in state.js. Parameters (U1),
// the analysis overlays (U4, U5) and the share handle (U10) are FEATURES §3.5,
// §6 and §4.2.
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
// Analysis runs this long after the last formula, parameter or level change (not per frame).
const ANALYSIS_DELAY = 150;
// While a parameter plays the surface is sampled at most this fine (FEATURES §3.5).
const PLAY_RESOLUTION = 32;
const SHARE_THROTTLE = 250;
// The screen reader hears P, f(P) and the notes once they rest this long (A11Y-7).
const ANNOUNCE_MS = 400;
const MARK_VARS = { max: '--max', min: '--min', saddle: '--saddle', degenerate: '--flat', extremum: '--star' };

// The key of scene.js: a scene from another script on the same host is found only by it.
const OWNER = Symbol.for('JSXGraph.SurfaceScene.owner.v1');

export function mount(root, options = {}) {
    if (typeof root === 'string') root = document.querySelector(root);
    root[OWNER]?.destroy();
    const opts = S.resolveOptions(options);
    const { domain, editable, movable, controls, slider, profile, constraint } = opts;
    const tr = S.translator(opts.labels);
    const { fmt, pair, fixed } = S.formatter(opts);
    let state = S.createState(opts);
    const listeners = new Set(),
        shareListeners = new Set();
    // Share notifications (U10): suppressed while a shared state is applied.
    let applying = false,
        shareFrame = 0,
        shareLast = 0,
        shareTimer = 0;
    const $ = (s) => root.querySelector(s);
    const controller = new AbortController();
    const on = (el, type, fn) => el?.addEventListener(type, fn, { signal: controller.signal });
    const label = (key, text = key) => '<span data-label="' + key + '">' + text + '</span>';
    // Text fields with a decimal keyboard: type=number drops a typed decimal comma in some
    // locales and reads '0,1' as 1 (A11Y-3). S.parseDecimal accepts '0.1' and '0,1'; the domain
    // is checked by the explorer (validPoint).
    const numeric = (name) =>
        '<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="' +
        name +
        '" name="' +
        name +
        '" required>';
    const check = (k) =>
        '<label><input type="checkbox" name="' +
        k +
        '">' +
        label(S.CONTROL_LABELS[k]) +
        (k === 'constraint' && constraint.label ? ' <span class="sx-constraint-label"></span>' : '') +
        '</label>';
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
        <span class="sx-share-slot"></span>
      </div>
      <div class="sx-error" role="alert"></div>
      ${editable ? '<div class="sx-interpreted">' + label('Interpreted as') + ' <span></span></div>' : ''}
      <div class="sx-pair">
        <div class="sx-panel"><h3>${icon('surface')}${label('Surface')}<small class="sx-rotate"></small></h3>
          <div class="sx-view" role="img" tabindex="0"></div>
        </div>
        <div class="sx-panel"><h3>${icon('contour')}${label(profile ? 'Height profile' : 'Contour map')}<small class="sx-tip"></small></h3>
          <div class="sx-map"></div>
        </div>
      </div>
      <div class="sx-scale">${label('Height')}<span></span><i></i><span></span></div>
      <div class="sx-controls">
        ${slider ? `<label class="sx-slide"><span></span><input type="range"><output></output></label>` : ''}
        <div class="sx-param-host"></div>
        <div class="sx-point">
          ${
              movable
                  ? `<form class="sx-coords"><b>${label('Point P')}</b>
          <label>x ${numeric('x')}</label><label>y ${numeric('y')}</label>
          <button type="button">${label('Set point')}</button></form>`
                  : ''
          }
          <output class="sx-z" aria-live="off"></output>
          ${opts.clear ? '<button class="sx-clear">' + label('Clear') + '</button>' : ''}
        </div>
        ${controls.length ? `<div class="sx-checks">${controls.map(check).join('')}</div>` : ''}
        <label class="sx-angle" hidden>θ ${numeric('angle')}°</label>
        <div class="sx-live"></div>
        <p class="sx-readout"></p>
        <p class="sx-sr sx-announce" aria-live="polite" aria-atomic="true"></p>
      </div>`;
    root.querySelectorAll('[data-label]').forEach((el) => (el.textContent = tr(el.dataset.label)));
    if ($('.sx-constraint-label')) $('.sx-constraint-label').textContent = constraint.label;
    const viewEl = $('.sx-view'),
        errorEl = $('.sx-error'),
        rotate = $('.sx-rotate'),
        readoutEl = $('.sx-readout');
    const viewLabel = tr('Surface. Arrow keys rotate. Plus and minus zoom.');
    viewEl.ariaLabel = viewLabel;
    $('.sx-scale i').style.background =
        'linear-gradient(90deg,' + RAMP.map((c) => 'rgb(' + c + ')').join(',') + ')';
    const hint = tr(movable ? 'Drag to rotate · Tap to select' : 'Drag to rotate');
    rotate.textContent = hint;
    // Marker colours: the CSS variables of explorer.css when the page has them.
    const colors = { ...S.MARK_COLORS };
    try {
        const css = getComputedStyle(root);
        for (const [k, v] of Object.entries(MARK_VARS)) colors[k] = css.getPropertyValue(v).trim() || colors[k];
    } catch {
        // detached root: keep the fallbacks
    }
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
            resolution: opts.resolution,
            onCamera: () => shareChanged()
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
    let mapPressed = false;
    const map = profile
        ? createProfile($('.sx-map'), { fmt, tr })
        : createContourMap($('.sx-map'), {
              domain,
              fmt,
              tr,
              movable,
              snap: opts.snap,
              select,
              turn,
              dragging: panel.dragging,
              pressed: (on) => {
                  // Suppress announcements even while waiting for the first drag movement.
                  mapPressed = on;
                  if (on) clearTimeout(announceTimer);
                  else announceLater();
              }
          });
    // Firefox can lay out a static print copy at a narrower width after
    // the boards have refitted. Scale the complete SVG, including its labels.
    on(root.ownerDocument.defaultView?.matchMedia?.('print'), 'change', ({ matches }) => {
        for (const svg of root.querySelectorAll('.sx-view > svg, .sx-map > svg')) {
            if (matches) svg.setAttribute('viewBox', `0 0 ${svg.width.baseVal.value} ${svg.height.baseVal.value}`);
            else svg.removeAttribute('viewBox');
        }
    });
    const coords = $('.sx-coords'),
        input = $('[name=formula]'),
        angleInput = $('[name=angle]');
    angleInput.ariaLabel = tr('Angle in degrees');
    const answer = () => S.answer(state);
    function notifyEach(observers, invoke) {
        for (const fn of [...observers]) {
            try {
                invoke(fn);
            } catch (error) {
                console.error('SurfaceExplorer listener failed', error);
            }
        }
    }
    function notify() {
        notifyEach(listeners, (fn) => fn(answer()));
    }
    // Keep the offending token in messages with a translated template.
    function errorText(message) {
        const translated = tr(message);
        if (translated !== message) return translated;
        for (const [pattern, template] of [
            [/^Unknown symbol “(.+)”. Use /, 'Unknown symbol “{token}”. Check the formula.'],
            [/^Use ([a-z]+)\(…\)\.$/, 'Use {token}(…).'],
            [/^Insert an operator before (.+)\.$/, 'Insert an operator before {token}.']
        ]) {
            const match = message.match(pattern);
            if (match && tr(template) !== template) return tr(template).replace('{token}', () => match[1]);
        }
        return message;
    }
    // Store a reducer result and mirror the error line (sticky formula errors).
    function commit(next) {
        state = next;
        if (errorEl.dataset.kind !== state.error.kind) errorEl.dataset.kind = state.error.kind;
        const text = errorText(state.error.text);
        if (errorEl.textContent !== text) errorEl.textContent = text;
    }

    // ------------------------------------------------------------------ parameters (U1)
    // The author's parameters, validated once; automatic ones join per formula (autoParams).
    const declared = normalizeParams(opts.params, { parse });
    const paramError = declared.ok ? '' : declared.errors[0].path + ': ' + declared.errors[0].message;
    // Keep the controls' latest values separate from the sample on screen. A rejected
    // parameter must leave the old surface, its overlays and its picks in agreement.
    const values = new Map(),
        getters = {};
    let sampled = new Map();
    const getter = (name) => (getters[name] ??= () => sampled.get(name) ?? NaN);
    let params = null,
        used = new Set(),
        paramUI = null,
        unsubscribe = null,
        previewing = false,
        lowRes = false,
        idleTimer = 0;
    const paramHost = $('.sx-param-host');
    function ensureParams(defs) {
        const names = defs.map((d) => d.name).join();
        used = new Set([...state.uses, ...(constraint ? freeParameters(constraint.g) : [])]);
        if (params && params.names.join() === names) return paramUI.setActive(used);
        unsubscribe?.();
        paramUI?.destroy();
        params = paramUI = unsubscribe = null;
        if (!defs.length) return;
        params = createParams(defs.map((d) => ({ ...d, value: values.has(d.name) ? values.get(d.name) : d.value })));
        for (const [k, v] of Object.entries(params.values())) values.set(k, v);
        unsubscribe = params.subscribe(onParams);
        paramUI = createParamControls(paramHost, params, {
            tr, fmt, signal: controller.signal, active: used,
            onPause(source) {
                if (!previewing || controller.signal.aborted) return;
                // The first slider input may leave the value unchanged, so even
                // without a parameter notification it must have an idle restore.
                if (source === 'input') settleLater();
                else settle();
            }
        });
        // The constraint slider stays last.
        if (levelUI) paramHost.append(levelUI);
    }
    function onParams(names, source) {
        for (const name of names) values.set(name, params.get(name));
        // API edits of hidden parameters are still available to sharing and later formulas.
        if (names.some((name) => used.has(name))) {
            previewing = source === 'play' || source === 'input' || !!paramUI?.playing();
            replotLater();
            if (!paramUI?.playing()) settleLater();
        }
        shareChanged(true);
    }
    function settleLater() {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(settle, ANALYSIS_DELAY);
    }
    function settle() {
        if (controller.signal.aborted || paramUI?.playing()) return;
        clearTimeout(idleTimer);
        // A narrow finite domain can disappear from the preview grid. Retry
        // the final value even when no preview frame was successfully loaded.
        const restore = previewing || lowRes || replotFrame;
        previewing = false;
        if (restore) replotNow();
        analyzeSoon(0);
    }
    let replotFrame = 0;
    function replotLater() {
        if (!replotFrame) replotFrame = requestAnimationFrame(replotNow);
    }
    function replotNow() {
        if (replotFrame) cancelAnimationFrame(replotFrame);
        replotFrame = 0;
        if (controller.signal.aborted) return;
        const previous = sampled;
        sampled = new Map(values);
        const result = S.replot(state, opts, {
            resolution: previewing ? Math.min(opts.resolution ?? 96, PLAY_RESOLUTION) : undefined
        });
        commit(result.state);
        if (!result.ok) {
            sampled = previous;
            if (previewing || !lowRes) return;
            // The last valid frame may itself be a preview. Restore full detail
            // from its values, keeping the error for the rejected controls.
            const restored = S.replot(state, opts);
            if (restored.ok) state = { ...restored.state, error: state.error };
        }
        lowRes = previewing;
        load(lowRes);
    }

    // ------------------------------------------------------------------ constraint level c (U5)
    let levelUI = null;
    if (constraint?.cRange) {
        const [lo, hi] = constraint.cRange;
        levelUI = document.createElement('div');
        levelUI.className = 'sx-params';
        levelUI.setAttribute('role', 'group');
        levelUI.ariaLabel = tr('Constraint');
        levelUI.innerHTML =
            '<label class="sx-param"><span>c</span><input type="range" name="param-c-level"><output></output></label>';
        const el = levelUI.querySelector('input');
        if (constraint.label) levelUI.querySelector('label').title = constraint.label;
        // A decimal step (0.01 for [0.25, 2]) so that round values of c are reachable.
        Object.assign(el, { min: lo, max: hi, step: 10 ** Math.floor(Math.log10((hi - lo) / 100)), value: state.c });
        const show = () => {
            levelUI.querySelector('output').textContent = fmt(state.c);
            el.setAttribute('aria-valuetext', 'c = ' + fmt(state.c));
        };
        on(el, 'input', () => {
            setLevel(el.valueAsNumber);
            show();
        });
        levelUI.show = () => {
            if (Number(el.value) !== state.c) el.value = String(state.c);
            show();
        };
        levelUI.show();
        paramHost.append(levelUI);
    }
    function setLevel(c) {
        state = S.setConstraintLevel(state, opts, c);
        // P follows the moved curve when it snaps to it.
        const p = state.point && S.snapToConstraint(state, opts, state.point);
        if (p && (p[0] !== state.point[0] || p[1] !== state.point[1])) select(p, false, { snapped: true });
        else render();
        analyzeSoon();
        shareChanged();
    }

    // ------------------------------------------------------------------ analysis (U4, U5)
    let analysisTimer = 0;
    function analyzeSoon(delay = ANALYSIS_DELAY) {
        clearTimeout(analysisTimer);
        analysisTimer = setTimeout(analyze, delay);
    }
    // Computes the results the switched-on overlays need and the surface does not have yet.
    function analyze() {
        clearTimeout(analysisTimer);
        if (controller.signal.aborted || !state.grid || previewing) return;
        const part = {},
            has = (k) => state.overlays.has(k);
        if (has('critical') && !state.analysis.critical) part.critical = criticalPoints(state.f, domain);
        if (has('extrema') && state.g && !state.analysis.extrema)
            part.extrema = constrainedExtrema(state.f, state.g, state.c, domain);
        if (!Object.keys(part).length) return;
        state = S.setAnalysis(state, part);
        render();
    }

    // ------------------------------------------------------------------ point, angle, formula
    function select(p, draft = false, { snapped = false, quiet = false } = {}) {
        // A constraint that snaps moves P onto g = c; when that fails, P stays (FEATURES §6.3).
        if (p && !draft && !snapped) {
            const q = S.snapToConstraint(state, opts, p);
            if (!q) {
                if (state.grid) commit({ ...state, error: {
                    kind: state.error.kind, text: 'Cannot project this point onto the constraint. Try another point.'
                } });
                return false;
            }
            p = q;
        }
        const result = S.selectPoint(state, opts, p, { draft });
        commit(result.state);
        if (!result.ok) return false;
        render();
        if (result.notify && !quiet) notify();
        if (result.changed) shareChanged();
        return true;
    }
    function turn(value, { typing = false } = {}) {
        state = S.setAngle(state, value);
        render();
        // A map drag can leave the text field focused. Only typing owns a draft.
        if (!typing && document.activeElement === angleInput)
            angleInput.value = S.decimalText(scene.angleValue, fmt);
        shareChanged();
    }
    function load(preview = false) {
        $('.sx-scale span:nth-child(2)').textContent = fmt(state.grid.lo);
        $('.sx-scale span:last-child').textContent = fmt(state.grid.hi);
        panel.load(state.grid, preview);
        // Place contour labels against the new gradient and point on the first paint.
        render(state.grid, preview);
    }
    function plot(source, { quiet = false, typed = false } = {}) {
        let error = paramError;
        if (typeof source === 'string' && source.length <= 256 && source.includes(',')) {
            if (typed && fmt(0.5, 1).includes(',') && hasOnlyDecimalCommas(source)) source = source.replaceAll(',', '.');
            else error = 'Use a decimal point, e.g. 0.5x^2. Enter one expression. Functions take one argument.';
        }
        const fp = error ? { error } : S.formulaParameters(opts, source, declared.params);
        if (fp.error) {
            commit({ ...state, error: { kind: 'formula', text: fp.error } });
            return false;
        }
        for (const d of fp.defs) if (!values.has(d.name)) values.set(d.name, d.value);
        const parameters = fp.defs.length ? Object.fromEntries(fp.defs.map((d) => [d.name, getter(d.name)])) : null;
        const previous = sampled;
        sampled = new Map(values);
        const result = S.applyFormula(state, opts, source, { parameters });
        if (!result.ok) {
            sampled = previous;
            commit(result.state);
            return false;
        }
        // The new formula is already fully sampled. Retire any queued update
        // for the old one before replacing its controls (which can call onPause).
        if (replotFrame) cancelAnimationFrame(replotFrame);
        replotFrame = 0;
        clearTimeout(idleTimer);
        previewing = lowRes = false;
        // The error line is written after render, as before (lost point text).
        state = result.state;
        ensureParams(fp.defs);
        if (input) {
            input.value = source;
            $('.sx-interpreted span:last-child').replaceChildren(formulaLabel(result.parsedTree, result.parsedText));
        } else {
            const label = opts.formulaLabel || source;
            $('.sx-fixed').replaceChildren(typeof label === 'function' ? label() : label);
        }
        load();
        commit(state);
        if (result.notify && !quiet) notify();
        analyzeSoon();
        shareChanged();
        return true;
    }
    // Write a derived Scene into the DOM, then the panel and the map (EM §2.5).
    let scene = null;
    // Looked up once: render runs every drag frame.
    const angleField = $('.sx-angle'),
        tipEl = $('.sx-tip'),
        zEl = $('.sx-z'),
        liveEl = $('.sx-live'),
        announceEl = $('.sx-announce');
    // The readouts above are not live regions: a drag or Play rewrites them every frame. One
    // polite region says where P is, f(P), the notes and the readout once they rest, never
    // while a parameter plays (Pause announces the result). The first render is not announced.
    let announced = null,
        announceTimer = 0;
    function announceLater() {
        clearTimeout(announceTimer);
        announceTimer = 0;
        if (!scene) return;
        const text = [scene.zAria, scene.live, scene.readout].filter(Boolean).join('. ');
        if (announced === null) announced = text;
        if (previewing || mapPressed || text === announced) return;
        announceTimer = setTimeout(() => {
            announceTimer = 0;
            if (controller.signal.aborted) return;
            announced = text;
            announceEl.textContent = text;
        }, ANNOUNCE_MS);
    }
    function render(grid = null, preview = false) {
        scene = S.derive(state, opts, { fmt, pair, tr, fixed, colors });
        if (!scene) return;
        // Unchanged text is not rewritten (each write would invalidate the layout).
        const put = (el, text) => {
            if (el.textContent !== text) el.textContent = text;
        };
        if (angleField.hidden !== !scene.angleFieldVisible) angleField.hidden = !scene.angleFieldVisible;
        const angleText = S.decimalText(scene.angleValue, fmt);
        if (document.activeElement !== angleInput && angleInput.value !== angleText) angleInput.value = angleText;
        if (coords && scene.fieldValues)
            for (const [i, name] of ['x', 'y'].entries()) coords.elements[name].value = S.decimalText(scene.fieldValues[i], fmt);
        put(tipEl, scene.tip);
        put(zEl, scene.zText);
        if (!profile) map.update(scene.map, grid, preview);
        else if (scene.profile) map.update(scene.profile);
        else map.clear();
        panel.overlay(scene.view);
        put(liveEl, scene.live);
        if (zEl.ariaLabel !== scene.zAria) zEl.ariaLabel = scene.zAria;
        if (readoutEl.textContent !== scene.readout) readoutEl.textContent = scene.readout;
        announceLater();
    }
    function slide(v) {
        const result = S.setParameter(state, opts, v);
        state = result.state;
        $('.sx-slide output').textContent = fmt(v) + (slider.unit || '');
        if (result.select) select(result.select);
        else render();
    }
    // A shared slider value (EXPL-5): the input snaps it to its range and step, and nothing
    // notifies onChange. `withPath`: a path lesson also takes the point of the path.
    function setSliderQuietly(v, withPath) {
        const input = $('.sx-slide input');
        input.value = String(v);
        const w = input.valueAsNumber,
            result = S.setParameter(state, opts, w);
        state = result.state;
        $('.sx-slide output').textContent = fmt(w) + (slider.unit || '');
        if (result.select && withPath) select(result.select, false, { snapped: true, quiet: true });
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
        });
        on(input, 'input', () => { picker.selectedIndex = 0; });
        action($('.sx-form'), () => plot(input.value, { typed: true }));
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
    action(coords, () => {
        const p = ['x', 'y'].map((k) => S.parseDecimal(coords.elements[k].value));
        if (!p.every(Number.isFinite)) {
            commit(S.rejectNumber(state));
            return;
        }
        select(p);
    });
    on($('.sx-clear'), 'click', () => select(null));
    on($('.sx-reset'), 'click', () => panel.reset());
    function setOverlays(next) {
        state = { ...state, overlays: next };
        for (const el of root.querySelectorAll('.sx-checks [type=checkbox]')) el.checked = next.has(el.name);
    }
    for (const el of root.querySelectorAll('.sx-checks [type=checkbox]')) {
        el.checked = state.overlays.has(el.name);
        on(el, 'change', () => {
            state = S.toggleOverlay(state, el.name, el.checked);
            // Switching the constraint on moves P onto it (snap).
            const p = el.name === 'constraint' && el.checked && state.point && S.snapToConstraint(state, opts, state.point);
            if (p && (p[0] !== state.point[0] || p[1] !== state.point[1])) select(p, false, { snapped: true });
            else render();
            analyze();
            shareChanged();
        });
    }
    on(angleInput, 'input', () => {
        const v = S.parseDecimal(angleInput.value);
        if (Number.isFinite(v)) turn(v, { typing: true });
    });
    on(angleInput, 'blur', () => {
        if (!Number.isFinite(S.parseDecimal(angleInput.value))) angleInput.value = S.decimalText(+state.angle.toFixed(2), fmt);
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
    analyze();

    // ------------------------------------------------------------------ share handle (U10)
    // onShareChange listeners run at most once per frame, and at most every 250 ms while a
    // parameter plays.
    function shareChanged(throttled = false) {
        if (applying || !shareListeners.size || controller.signal.aborted) return;
        if (throttled && paramUI?.playing()) {
            const wait = SHARE_THROTTLE - (performance.now() - shareLast);
            if (wait > 0) {
                if (!shareTimer)
                    shareTimer = setTimeout(() => {
                        shareTimer = 0;
                        shareChanged();
                    }, wait);
                return;
            }
        }
        if (shareFrame) return;
        shareFrame = requestAnimationFrame(() => {
            shareFrame = 0;
            // This notification covers a throttled one still waiting (a late timer).
            clearTimeout(shareTimer);
            shareTimer = 0;
            shareLast = performance.now();
            notifyEach(shareListeners, (fn) => fn());
        });
    }
    function shareState() {
        const out = S.shareStateOf(state, opts);
        if (params && params.names.length) out.par = params.values();
        const cam = panel.camera?.();
        if (cam) out.cam = cam;
        return out;
    }
    function applyShareState(share) {
        if (!share || typeof share !== 'object' || share.v !== 1 || share.k !== 'explorer')
            return { ok: false, applied: [], rejected: ['k'] };
        const ok = S.checkShare(opts, share),
            applied = [],
            rejected = [];
        const result = (key, good) => (good ? applied : rejected).push(key);
        applying = true;
        try {
            if ('f' in share) result('f', editable && ok.f !== undefined && plot(ok.f, { quiet: true }));
            if ('par' in share) {
                const good = ok.par !== undefined && !!params && Object.keys(ok.par).every((k) => params.names.includes(k));
                if (good) {
                    params.setValues(ok.par, { source: 'share' });
                    if (replotFrame) replotNow();
                }
                result('par', good);
            }
            // The lesson slider before p: a path lesson accepts only the point of its slider value.
            if ('s' in share) {
                if (ok.s !== undefined) setSliderQuietly(ok.s, !('p' in share));
                result('s', ok.s !== undefined);
            }
            if ('p' in share) {
                const good = ok.p !== undefined && (ok.p === null || S.validPoint(state, opts, ok.p));
                // The shared point was already on the constraint: no snapping, no onChange.
                result('p', good && select(ok.p, false, { snapped: true, quiet: true }));
            }
            if ('a' in share) {
                if (ok.a !== undefined) {
                    // An angle slider shows the direction (links without `s`).
                    if (slider?.angle && !('s' in share)) setSliderQuietly(ok.a, false);
                    state = S.setAngle(state, ok.a);
                }
                result('a', ok.a !== undefined);
            }
            if ('o' in share) {
                if (ok.o !== undefined)
                    setOverlays(new Set([...[...state.overlays].filter((k) => !controls.includes(k)), ...ok.o]));
                result('o', ok.o !== undefined);
            }
            if ('c' in share) {
                if (ok.c !== undefined) {
                    state = S.setConstraintLevel(state, opts, ok.c);
                    levelUI?.show();
                }
                result('c', ok.c !== undefined);
            }
            if ('cam' in share) {
                if (ok.cam !== undefined) panel.camera?.(ok.cam);
                result('cam', ok.cam !== undefined);
            }
            render();
            analyze();
        } finally {
            applying = false;
        }
        return { ok: true, applied, rejected };
    }

    // C11 test hooks. A panel that failed to mount (error text in .sx-view) has no 3D part.
    function inspect() {
        const part = panel.inspect?.() ?? null;
        const boards = [panel.board, map.board].filter(Boolean).length;
        const mapPart = map.inspect?.() ?? null;
        const a = state.analysis;
        const extra = {
            params: params ? params.values() : {},
            playing: !!paramUI?.playing(),
            analysis: {
                critical: a.critical ? a.critical.points.map(({ x, y, z, type }) => ({ x, y, z, type })) : null,
                extrema: a.extrema
                    ? a.extrema.points.map(({ x, y, z, lambda, type }) => ({ x, y, z, lambda, type }))
                    : null,
                lambda: scene?.lambda ?? null,
                constraint: constraint ? { g: constraint.g, c: state.c } : null,
                marks: { map: mapPart?.marks ?? 0, view: part?.marks?.length ?? 0 }
            }
        };
        if (part) return { ...part, boards, map: mapPart, ...extra };
        return {
            mode: panel.mode,
            boards,
            camera: panel.camera?.() ?? null,
            point: null,
            arrow: null,
            lines: {},
            map: mapPart,
            gl: null,
            ...extra
        };
    }
    const api = {
        answer,
        clear: () => select(null),
        restore: (data) => !!data && select(data.point, false, { snapped: true }),
        onChange(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        // Read or set the orbit camera {azimuth, elevation, zoom, projection}.
        // Never notifies.
        camera: (next) => panel.camera?.(next) ?? null,
        inspect,
        // U1: the ParamSet of the current formula (null without parameters), play and pause.
        params: () => params,
        play: () => paramUI?.play(),
        pause: () => paramUI?.pause(),
        // U10 (FEATURES §4.2): shareable state, never notifying onChange.
        shareState,
        applyShareState,
        onShareChange(fn) {
            shareListeners.add(fn);
            return () => shareListeners.delete(fn);
        },
        shareSlot: () => $('.sx-share-slot'),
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
            clearTimeout(analysisTimer);
            clearTimeout(idleTimer);
            clearTimeout(shareTimer);
            clearTimeout(announceTimer);
            if (replotFrame) cancelAnimationFrame(replotFrame);
            if (shareFrame) cancelAnimationFrame(shareFrame);
            unsubscribe?.();
            paramUI?.destroy();
            listeners.clear();
            shareListeners.clear();
            panel.destroy();
            map.destroy();
            if (root[OWNER] !== api) return;
            root.replaceChildren();
            delete root[OWNER];
            if (Object.getOwnPropertyDescriptor(root, 'explorer')?.value === api) delete root.explorer;
        }
    };
    if (!('explorer' in root)) root.explorer = api;
    Object.defineProperty(root, OWNER, { value: api, configurable: true });
    return api;
}
