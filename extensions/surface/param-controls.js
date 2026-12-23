// Slider + play controls for a ParamSet (U1, FEATURES §3.4). Owner SCENE_CORE. DOM at call time
// (import-safe, A1.7).
//
//   <div class="sx-params" role="group" aria-label="Parameters">
//     <label class="sx-param"><span>a</span><input type="range" name="param-a" …><output>1.25</output></label>
//     …
//     <button type="button" class="sx-play" aria-pressed="false">Play</button>  (only with animate)
//   </div>
//
// One requestAnimationFrame loop advances each active animated parameter (params.advance) and writes
// them with one setValues(…, {snap: false, source: 'play'}) per frame. It stops on a finished
// 'once' animation, on Pause, when the user moves a slider, when the page is hidden, on `signal`
// abort and on destroy. Autoplay runs only without prefers-reduced-motion.
import { advance } from './params.js';

const MAX_DT = 0.1; // s: a long frame (tab switch, debugger) does not jump the animation

/**
 * @param {HTMLElement} container  the element is appended to it
 * @param {object} params  ParamSet (params.js createParams)
 * @param {{tr?: Function, fmt?: Function, fmtParam?: Function, signal?: AbortSignal, onInput?: Function, onPause?: Function, active?: Set<string>}} [options]
 *   active contains the names to display and animate. Omit it to enable all controls.
 *   onInput(name, value) after a slider moved (the ParamSet has already been set).
 *   onPause(source) receives 'input' when a slider interrupted playback, or 'pause' otherwise.
 * @returns {{element: HTMLElement, setActive(names: Set<string>): void, play(): void, pause(): void, toggle(): void, playing(): boolean, destroy(): void}}
 */
export function createParamControls(container, params, { tr = (s) => s, fmt = String, fmtParam = (v) => fmt(v), signal, onInput, onPause, active } = {}) {
    const doc = container.ownerDocument,
        win = doc.defaultView ?? globalThis,
        el = (tag, attrs = {}) => {
            const node = doc.createElement(tag);
            for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
            return node;
        };
    const element = el('div', { class: 'sx-params', role: 'group', 'aria-label': tr('Parameters') });
    const inputs = new Map();
    let destroyed = false;

    const show = (name) => {
        const parts = inputs.get(name);
        if (!parts) return;
        const v = params.get(name),
            text = fmtParam(v, parts.def);
        // The slider shows the value on its step grid; the output shows the exact (playing) value.
        if (parts.input.value !== String(v)) parts.input.value = String(v);
        parts.output.textContent = text;
        parts.input.setAttribute('aria-valuetext', parts.def.label + ' = ' + text);
    };

    for (const def of params.defs) {
        const label = el('label', { class: 'sx-param' }),
            span = el('span'),
            input = el('input', {
                type: 'range',
                name: 'param-' + def.name,
                min: String(def.min),
                max: String(def.max),
                step: String(def.step),
                value: String(def.value)
            }),
            output = el('output', { 'aria-live': 'off' });
        span.textContent = def.label;
        label.append(span, input, output);
        element.append(label);
        inputs.set(def.name, { def, label, input, output });
        input.addEventListener(
            'input',
            () => {
                pause('input');
                const v = params.set(def.name, Number(input.value), { source: 'input' });
                show(def.name);
                onInput?.(def.name, v);
            },
            signal ? { signal } : undefined
        );
        show(def.name);
    }

    const animations = params.defs.filter((d) => d.animate);
    let animated = [], button = null;
    if (animations.length) {
        button = el('button', { type: 'button', class: 'sx-play', 'aria-pressed': 'false', title: tr('Play the parameter animation') });
        button.textContent = tr('Play');
        button.addEventListener('click', () => toggle(), signal ? { signal } : undefined);
        element.append(button);
    }
    container.append(element);

    const unsubscribe = params.subscribe((names) => {
        for (const name of names) show(name);
    });

    // ------------------------------------------------------------------ animation
    // `running` stays true for the whole of a step (listeners run inside setValues with frame
    // 0), so playing() is true while subscribers handle a 'play' frame (readout throttling).
    let frame = 0,
        last = 0,
        running = false;
    const direction = new Map(animations.map((d) => [d.name, 1]));
    function step(now) {
        frame = 0;
        if (destroyed) return;
        // A collapsed figure can remain in a visible document.
        if (element.getClientRects?.().length === 0 || doc.visibilityState === 'hidden') {
            pause();
            return;
        }
        const dt = last ? Math.min(MAX_DT, Math.max(0, (now - last) / 1000)) : 0;
        last = now;
        const next = {};
        let finished = animated.length > 0;
        for (const def of animated) {
            const r = advance(def, params.get(def.name), direction.get(def.name), dt);
            direction.set(def.name, r.direction);
            next[def.name] = r.value;
            if (!r.done) finished = false;
        }
        params.setValues(next, { snap: false, source: 'play' });
        if (finished) pause();
        else if (running && !destroyed) frame = win.requestAnimationFrame(step);
    }
    function setPressed(on) {
        if (!button) return;
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    function playing() {
        return running;
    }
    function play() {
        if (destroyed || !animated.length || playing()) return;
        // A finished 'once' animation starts again from min.
        const restart = {};
        for (const def of animated) if (def.animate.mode === 'once' && params.get(def.name) >= def.max) restart[def.name] = def.min;
        if (Object.keys(restart).length) params.setValues(restart, { snap: false, source: 'play' });
        last = 0;
        running = true;
        frame = win.requestAnimationFrame(step);
        setPressed(true);
    }
    function pause(source = 'pause') {
        if (frame) win.cancelAnimationFrame(frame);
        frame = 0;
        const wasRunning = running;
        running = false;
        setPressed(false);
        if (wasRunning) onPause?.(source);
    }
    function toggle() {
        if (playing()) pause();
        else play();
    }
    const hidden = () => {
        if (doc.visibilityState === 'hidden') pause();
    };
    doc.addEventListener('visibilitychange', hidden);
    function destroy() {
        if (destroyed) return;
        pause();
        destroyed = true;
        unsubscribe();
        doc.removeEventListener('visibilitychange', hidden);
        element.remove();
    }
    signal?.addEventListener('abort', destroy, { once: true });

    // Formula edits can change which controls apply without changing the ParamSet.
    // Retain values and directions while hidden, but never advance a hidden animation.
    function setActive(names) {
        const enabled = (name) => !names || names.has(name);
        for (const [name, { label }] of inputs) label.hidden = !enabled(name);
        element.hidden = !params.names.some(enabled);
        if (!button) return;

        const previous = animated;
        animated = animations.filter((d) => enabled(d.name));
        button.hidden = !animated.length;
        if (playing() && !animated.some((d) => previous.includes(d))) pause();
        // An edit retaining the same parameters must respect a manual pause.
        const reduce = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!reduce && animated.some((d) => d.animate.autoplay && !previous.includes(d))) play();
    }
    setActive(active);

    return { element, setActive, play, pause, toggle, playing, destroy };
}
