// View3D input handling shared by standalone scenes and the explorer.
import { namespace } from './gl3d/namespace.js';

export const EL_MIN = 0.06, EL_MAX = 1.56, TAP = 5;

/**
 * Keyboard orbit for a View3D (A3.1): ←/→ orbit by 0.12, ↑/↓ elevation ±0.1 within the view's range,
 * `+`/`=` and `-` call `zoom(1.1)` / `zoom(1 / 1.1)`. PageUp and PageDown are swallowed before
 * View3D's own listener cycles its preset views. preventDefault only for these keys (B8), and
 * never with Ctrl, Cmd or Alt held: Ctrl/Cmd +/− zoom the page, Alt+arrows go back and forward,
 * Ctrl+PageUp switches tabs (A11Y-5). Keys aimed at a focusable child of `el` (a scene glider)
 * are left to it. Returns a function that removes the listener.
 */
export function orbitKeys(el, view, {
    zoom = null, onChange = null, elevationRange = [EL_MIN, EL_MAX], signal, gl3d: G = namespace().GL3D
} = {}) {
    function keydown(e) {
        const modified = e.ctrlKey || e.metaKey || e.altKey;
        if (e.key === 'PageUp' || e.key === 'PageDown') {
            if (!modified) e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (modified || e.target !== el) return;
        let { azimuth, elevation } = G.fromViewAngles(view.angles),
            factor = 0;
        // View3D's az = π − azimuth. Increasing az moves the near side right
        // until the trackball rolls the view past a quarter turn.
        const azStep = Math.cos(view.angles.bank ?? 0) < 0 ? -0.12 : 0.12;
        if (e.key === 'ArrowLeft') azimuth += azStep;
        else if (e.key === 'ArrowRight') azimuth -= azStep;
        else if (e.key === 'ArrowUp') elevation = Math.max(elevation, Math.min(elevationRange[1], elevation + 0.1));
        else if (e.key === 'ArrowDown') elevation = Math.min(elevation, Math.max(elevationRange[0], elevation - 0.1));
        else if (e.key === '+' || e.key === '=') factor = 1.1;
        else if (e.key === '-') factor = 1 / 1.1;
        else return;
        e.preventDefault();
        const navigating = view.board._change3DView;
        // Legacy View3D ends a pointer gesture on any keydown, even with native
        // keyboard controls disabled. Only intercept keys handled by this orbit.
        if (navigating) e.stopImmediatePropagation();
        view.board._change3DView = false;
        try {
            if (factor) {
                if (typeof zoom === 'function') zoom(factor);
            } else {
                const a = G.toViewAngles({ azimuth, elevation });
                view.setView(a.az, a.el);
            }
            onChange?.({ azimuth, elevation });
        } finally {
            view.board._change3DView = navigating;
        }
    }
    // Capture: at the target, capture listeners run before View3D's own keydown listener.
    el.addEventListener('keydown', keydown, { capture: true, signal });
    return () => el.removeEventListener('keydown', keydown, { capture: true });
}

// The browser can deliver a few moves before claiming a vertical pan or pinch. Keep those
// away from both View3D's trackball and the explorer's orbit handler. A horizontal start
// unlocks both axes for the rest of this drag. A glider can be dragged in any direction.
export function touchOrbit(el, view, signal, cancelTap) {
    const capture = { capture: true, signal };
    let start = null;
    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        // Core marks the trackball active on down. Without a new move, a board update during
        // a pinch (e.g. the idle refresh) would replay the last delta of the previous orbit.
        view._trackball = null;
        if (!e.isPrimary) {
            start = null;
            cancelTap?.();
            // End the orbit even when the first finger has left this element.
            endOrbit(view);
            e.stopImmediatePropagation();
            return;
        }
        start = { x: e.clientX, y: e.clientY, drag: e.target.classList.contains('sx-glider') };
    }, capture);
    el.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch') return;
        if (start && e.isPrimary && !start.drag) {
            const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
            if (Math.hypot(dx, dy) > TAP) {
                if (dx > dy) start.drag = true;
                else start = null;
            }
        }
        if (!start?.drag || !e.isPrimary) e.stopImmediatePropagation();
    }, capture);
    el.addEventListener('pointercancel', (e) => {
        // View3D normally removes its document listeners only on pointerup (C9).
        if (e.pointerType === 'touch' && e.isPrimary && view.board._change3DView) view.pointerUpHandler(e);
    }, capture);
}

/**
 * The core View3D creator always builds its default axes3d (six planes, their meshes and some
 * their auxiliary elements). createSurfaceView hides them. To save work on every
 * camera frame, so they leave the regular update (`needsRegularUpdate: false`, a JSXGraph
 * attribute); a full update (resize, zoom, z range) still refreshes them.
 */
export function quietDefaultAxes(view) {
    const seen = new Set(),
        walk = (e) => {
            if (!e || typeof e !== 'object' || !e.id || seen.has(e)) return;
            seen.add(e);
            walk(e.element2D);
            walk(e.polyhedron);
            for (const k in e.childElements || {}) walk(e.childElements[k]);
            for (const c of e.inherits || []) walk(c);
        };
    for (const k in view.defaultAxes || {}) walk(view.defaultAxes[k]);
    let n = 0;
    for (const e of seen)
        if (e.visPropCalc && !e.visPropCalc.visible && e.needsRegularUpdate !== false) {
            e.needsRegularUpdate = false;
            n++;
        }
    return n;
}

// Compatibility with the core rotation and update state. Keep the scene's
// access here so a future input API has one place to replace it.
export function withFullUpdate(board, update, dragging) {
    const navigating = board._change3DView;
    board._change3DView = false;
    try {
        update();
    } finally {
        if (dragging() && navigating) board._change3DView = true;
    }
}

export const updatesSuspended = (board) => board.isSuspendedUpdate;

export function resumeScene(board, refresh) {
    board.isSuspendedUpdate = false;
    refresh();
}

export function endOrbit(view, event) {
    if (view.board._change3DView) view.pointerUpHandler(event);
}

export const rotationAngles = (view) => view.angles;
export const setRoll = (view, bank) => view.bank_slide?.setValue(bank);
export const projectedNode = (point) => point.element2D?.rendNode;
