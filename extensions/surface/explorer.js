(function () {
    'use strict';
    const M = SurfaceMath;
    const examples = {
        Hills: '7xy/e^(x^2+y^2)',
        Bowl: 'x^2+y^2',
        Saddle: 'x^2-y^2',
        Hemisphere: 'sqrt(1-x^2-y^2)',
        Cone: 'sqrt(x^2+y^2)'
    };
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
    function mount(root, options = {}) {
        if (typeof root === 'string') root = document.querySelector(root);
        root.explorer?.destroy();
        const {
            domain = [
                [-2, 2],
                [-2, 2]
            ],
            editable = true,
            movable = true,
            linked = 'contour',
            controls = Object.keys(overlays),
            labels = {},
            slider,
            path,
            describe,
            locale = 'en',
            units = '',
            profileRange = [-2, 2],
            level,
            angle = 45,
            precision = 3,
            levelPoint
        } = options;
        const tr = (s) => labels[s] || s;
        const fmt = (n, k = precision) => {
            if (!Number.isFinite(n)) return '—';
            const digits = Math.min(k, 12);
            const rounded = +n.toFixed(digits);
            // A small signed slope must not read “0 · Downhill”.
            if (rounded === 0 && Math.abs(n) > 1e-12)
                return n.toLocaleString(locale, { notation: 'scientific', maximumFractionDigits: 2 });
            return (rounded || 0).toLocaleString(locale, {
                maximumFractionDigits: digits,
                useGrouping: false
            });
        };
        const pair = (v) => '(' + v.map((n) => fmt(n)).join(', ') + ')';
        const state = {
            point: options.point === undefined ? [0.5, 0.25] : (options.point?.slice() ?? null),
            angle,
            parameter: slider?.value,
            overlays: new Set(options.overlays || [])
        };
        const has = (k) => state.overlays.has(k);
        const listeners = new Set();
        const $ = (s) => root.querySelector(s);
        const controller = new AbortController();
        const on = (el, type, fn) => el?.addEventListener(type, fn, { signal: controller.signal });
        const label = (key, text = key) => '<span data-label="' + key + '">' + text + '</span>';
        const profile = linked === 'profile';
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
              <div class="sx-view" role="img" tabindex="0"><canvas></canvas><canvas></canvas><canvas></canvas></div>
            </section>
            <section><h3>${icon('contour')}${label(profile ? 'Height profile' : 'Contour map')}<small class="sx-tip"></small></h3>
              <div class="sx-map">${profile ? '' : '<canvas></canvas>'}<div></div></div>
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
              ${options.clear ? '<button class="sx-clear">' + label('Clear') + '</button>' : ''}
            </div>
            ${controls.length ? `<div class="sx-checks">${controls.map((k) => '<label><input type="checkbox" name="' + k + '">' + label(overlays[k]) + '</label>').join('')}</div>` : ''}
            <label class="sx-angle" hidden>θ ${numeric('angle', null, 'any')}°</label>
            <div class="sx-live" aria-live="polite" aria-atomic="true"></div>
          </div>`;
        root.querySelectorAll('[data-label]').forEach((el) => (el.textContent = tr(el.dataset.label)));
        $('.sx-view').ariaLabel = tr('Surface. Arrow keys rotate. Plus and minus zoom.');
        $('.sx-scale i').style.background =
            'linear-gradient(90deg,' + SurfaceView.colors.map((c) => 'rgb(' + c + ')').join(',') + ')';
        const rotate = $('.sx-rotate');
        const hint = tr(movable ? 'Drag to rotate · Tap to select' : 'Drag to rotate');
        rotate.textContent = hint;
        function visibility(hidden, obscured) {
            const text = obscured
                ? tr('P is hidden · Drag to rotate')
                : hidden
                  ? tr('Drag to rotate · Hidden parts fade')
                  : hint;
            if (rotate.textContent !== text) rotate.textContent = text;
        }
        let view;
        try {
            view = SurfaceView.view($('.sx-view'), select, fmt, movable, options.camera, visibility);
        } catch (error) {
            $('.sx-view').textContent = tr(error.message);
            $('.sx-view').ariaLabel = tr(error.message);
            $('.sx-view').removeAttribute('tabindex');
            rotate.textContent = '';
            $('.sx-reset').disabled = true;
            view = { load() {}, overlay() {}, reset() {}, destroy() {} };
        }
        const map = profile
            ? SurfacePlots.profile($('.sx-map div'), fmt)
            : SurfacePlots.contour($('.sx-map'), domain, fmt, select, turn, movable);
        const coords = $('.sx-coords'),
            input = $('[name=formula]'),
            angleInput = $('[name=angle]');
        angleInput.ariaLabel = tr('Angle in degrees');
        let editing = false;
        const answer = () => ({ point: state.grid ? (state.point?.slice() ?? null) : null });
        function notify() {
            for (const fn of listeners) fn(answer());
        }
        function valid(p) {
            return (
                Array.isArray(p) &&
                p.length === 2 &&
                [0, 1].every(
                    (i) => Number.isFinite(p[i]) && p[i] >= domain[i][0] && p[i] <= domain[i][1]
                ) &&
                Number.isFinite(state.f(...p))
            );
        }
        function select(p, draft = false) {
            if (!state.grid) return false;
            if (p !== null && path && path(state.parameter).some((v, i) => v !== p?.[i])) return false;
            if (p !== null && !valid(p)) {
                $('.sx-error').textContent = tr('Choose a point in the domain with a finite height.');
                return false;
            }
            if ($('.sx-error').dataset.kind !== 'formula') $('.sx-error').textContent = '';
            const changed = JSON.stringify(state.point) !== JSON.stringify(p);
            state.point = p?.slice() ?? null;
            editing = draft;
            render();
            if (changed || draft) notify();
            return true;
        }
        function turn(value) {
            state.angle = value;
            render();
        }
        function plot(source) {
            let parsed, grid;
            try {
                parsed = M.parse(source);
                grid = M.sample(parsed.f, domain);
            } catch (e) {
                $('.sx-error').dataset.kind = 'formula';
                $('.sx-error').textContent = tr(e.message);
                return;
            }
            Object.assign(state, { f: parsed.f, grid });
            const lostPoint = state.point !== null && !valid(state.point);
            if (lostPoint) state.point = null;
            $('.sx-error').dataset.kind = '';
            $('.sx-error').textContent = '';
            if (input) {
                input.value = source;
                $('.sx-interpreted span:last-child').textContent = parsed.text;
            } else {
                const label = options.formulaLabel || source;
                $('.sx-fixed').replaceChildren(typeof label === 'function' ? label() : label);
            }
            $('.sx-scale span:nth-child(2)').textContent = fmt(grid.lo);
            $('.sx-scale span:last-child').textContent = fmt(grid.hi);
            view.load(grid);
            map.load?.(grid);
            render();
            if (lostPoint) {
                $('.sx-error').textContent = tr('Choose a point in the domain with a finite height.');
                notify();
            }
        }
        function render() {
            if (!state.grid) return;
            const { point: p, grid, f, angle, parameter } = state;
            const u = M.unit(angle),
                lines = [],
                notes = [];
            const data = { lines },
                mapData = { p };
            const value = p ? M.at(f, p) : {};
            const { z, gradient: g } = value;
            const finite = Number.isFinite(z);
            const validPoint = p && finite && grid.valid(z);
            const step = Math.min(...domain.map(([a, b]) => b - a));
            const directional = has('direction');
            $('.sx-angle').hidden = !(directional && controls.includes('direction'));
            if (document.activeElement !== angleInput) angleInput.value = +angle.toFixed(2);
            if (coords && !editing)
                for (const [i, name] of ['x', 'y'].entries()) {
                    const field = coords.elements[name];
                    field.value = p ? +p[i].toFixed(5) : '';
                }
            $('.sx-tip').textContent = tr(
                profile
                    ? 'Solid curve · Dashed tangent'
                    : directional && validPoint
                      ? 'Drag the direction handle'
                      : movable
                        ? 'Drag or tap to select'
                        : ''
            );
            $('.sx-z').textContent = p
                ? (movable ? '' : 'P = ' + pair(p) + '   ') +
                  'f(P) = ' +
                  fmt(z) +
                  (units ? ' ' + units : '')
                : '';
            if (editing) notes.push(tr('Press Enter or Set point to apply these coordinates.'));
            else if (!p && !level) notes.push(tr('Choose a point in either plot or enter coordinates.'));
            else if (p && !grid.valid(z)) notes.push(tr('P is outside the displayed height range.'));
            else if (p) data.point = [...p, z];
            if (grid.clipped)
                notes.push(tr('Extreme heights are clipped. Gaps are left at detected breaks.'));
            if (validPoint && !g && state.overlays.size)
                notes.push(tr('No reliable derivative here. Tangents and the plane are unavailable.'));
            if (path) {
                const road = Array.from({ length: 101 }, (_, i) =>
                    path(slider.min + ((slider.max - slider.min) * i) / 100)
                );
                mapData.road = road;
                lines.push({ path: road.map((q) => [...q, f(...q)]), color: '#16304f' });
            }
            if (
                (level && (!path || p)) ||
                (validPoint && g && has('gradient') && Math.hypot(...g) > 1e-12)
            ) {
                const height = level ? level({ z, parameter }) : z;
                const singleton = levelPoint?.(height);
                if (singleton) {
                    mapData.p = singleton;
                    data.point = [...singleton, height];
                }
                mapData.rim = grid.contour(height);
                if (level) lines.push({ path: mapData.rim, color: '#a60f51' });
            }
            if (validPoint && g && has('gradient')) {
                mapData.g = g;
                notes.push('∇f ≈ ' + pair(g));
            }
            if (validPoint && g && has('plane')) {
                const r = Math.min(
                    step * 0.16,
                    ((grid.hi - grid.lo) * 0.35) / (Math.abs(g[0]) + Math.abs(g[1]))
                );
                data.plane = [
                    [-r, -r],
                    [r, -r],
                    [r, r],
                    [-r, r],
                    [-r, -r]
                ].map(([x, y]) => [p[0] + x, p[1] + y, z + M.dot(g, [x, y])]);
                const term = (v) => (v < 0 ? ' − ' : ' + ') + fmt(Math.abs(v));
                notes.push(
                    tr('Plane') + '  z ≈ ' + fmt(g[0]) + 'x' + term(g[1]) + 'y' + term(value.plane[2])
                );
            }
            if (validPoint)
                for (const [key, dir, color] of [
                    ['x', [1, 0], '#ad3913'],
                    ['y', [0, 1], '#56209b'],
                    ['direction', u, '#a10e48']
                ]) {
                    if (!has(key)) continue;
                    const isDir = key === 'direction';
                    const section = M.section(f, grid, p, dir, profile ? profileRange : null);
                    lines.push({ path: section, color, directed: isDir });
                    const estimate = g ? M.dot(g, dir) : null;
                    const slope =
                        g && Math.abs(estimate) <= Math.max(1e-12, Math.hypot(...g) * 1e-10) ? 0 : estimate;
                    if (isDir) {
                        mapData.u = u;
                        if (profile)
                            map.update({
                                path: section,
                                range: profileRange,
                                lo: grid.lo,
                                hi: grid.hi,
                                z,
                                slope
                            });
                        notes.push('u = ' + pair(u));
                    }
                    if (!g) continue;
                    const reach = Math.min(step * 0.19, ((grid.hi - grid.lo) * 0.37) / Math.abs(slope));
                    lines.push({
                        path: [-reach, reach].map((t) => [
                            p[0] + dir[0] * t,
                            p[1] + dir[1] * t,
                            z + slope * t
                        ]),
                        color,
                        dash: [6, 4]
                    });
                    notes.push(
                        (isDir ? 'Dᵤf' : 'f' + (key === 'x' ? 'ₓ' : 'ᵧ')) +
                            ' ≈ ' +
                            (isDir && slope > 0 ? '+' : '') +
                            fmt(slope) +
                            (isDir
                                ? ' · ' +
                                  tr(
                                      slope === 0
                                          ? 'Level to first order'
                                          : slope > 0
                                            ? 'Uphill · height increases'
                                            : 'Downhill · height decreases'
                                  )
                                : '')
                    );
                }
            if (!profile) map.update(mapData);
            else if (!validPoint || !directional) map.clear();
            view.overlay(data);
            if (controls.length && validPoint && (has('x') || has('y') || directional))
                notes.push(tr('Solid section · Dashed tangent'));
            if (describe && (p || (level && !path)))
                notes.push(describe({ p, z, gradient: g, u, parameter, fmt }));
            $('.sx-live').textContent = notes.join('    ');
            $('.sx-z').ariaLabel = p ? 'P = ' + pair(p) + '  f(P) = ' + fmt(z) : '';
        }
        function slide(v) {
            state.parameter = v;
            $('.sx-slide output').textContent = fmt(v) + (slider.unit || '');
            if (slider.angle) state.angle = v;
            if (path && !state.grid) state.point = path(v);
            else if (path) select(path(v));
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
            for (const [name, f] of Object.entries(options.examples || examples))
                picker.add(new Option(tr(name), f));
            on(picker, 'change', () => {
                if (picker.value) plot(picker.value);
                picker.selectedIndex = 0;
            });
            action($('.sx-form'), () => plot(input.value));
        }
        // An in-progress edit is unanswered. Keep both fields intact until
        // the user applies them, clears the form or selects a plotted point.
        on(coords, 'input', () => {
            if (!editing) select(null, true);
        });
        action(coords, () => select(['x', 'y'].map((k) => coords.elements[k].valueAsNumber)));
        on($('.sx-clear'), 'click', () => select(null));
        on($('.sx-reset'), 'click', view.reset);
        for (const el of root.querySelectorAll('[type=checkbox]')) {
            el.checked = has(el.name);
            on(el, 'change', () => {
                state.overlays[el.checked ? 'add' : 'delete'](el.name);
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
        plot(options.expression ?? examples.Hills);
        const api = {
            answer,
            clear: () => select(null),
            restore: (data) => !!data && select(data.point),
            onChange(fn) {
                listeners.add(fn);
                return () => listeners.delete(fn);
            },
            destroy() {
                if (controller.signal.aborted) return;
                controller.abort();
                listeners.clear();
                view.destroy();
                map.destroy();
                root.replaceChildren();
                delete root.explorer;
            }
        };
        root.explorer = api;
        return api;
    }
    window.SurfaceExplorer = { mount };
})();
