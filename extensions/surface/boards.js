// Board helper shared by the contour map, the profile, the time lessons and the
// 3D panel (C10). Owner WP5. It imports only gl3d/namespace.js (no surface code):
// jsxgraph-time.js carries it without any surface code (B3), and it reads JXG only
// when called, from the namespace the bundle bound (GLRT-4).
import { namespace } from './gl3d/namespace.js';

/**
 * The first id `linked-jxg-N` free in the node's document (A10.4). The surface
 * and time bundles each carry their own copy of this module and may share a page,
 * so a module counter alone could collide.
 */
function freeId(node) {
    const doc = node.ownerDocument;
    for (let n = 1; ; n++) {
        const id = 'linked-jxg-' + n;
        const other = doc.getElementById(id);
        if (!other || other === node) return id;
    }
}

/**
 * A JSXGraph board in `node` (an element, never an id string). `box` is a bounding
 * box [l, t, r, b] or a function (width, height) → box, re-evaluated whenever the
 * node is resized. Returns {b, destroy(), refit()}.
 */
export function board(node, box, attrs = {}, JXG = namespace()) {
    const fit = typeof box === 'function' ? box : () => box;
    node.id = freeId(node);
    const b = JXG.JSXGraph.initBoard(node, {
        boundingbox: fit(node.clientWidth, node.clientHeight),
        axis: false,
        showNavigation: false,
        showCopyright: false,
        showInfobox: false,
        pan: { enabled: false },
        zoom: { enabled: false, wheel: false },
        resize: { enabled: false },
        keyboard: { enabled: false },
        registerEvents: true,
        ...attrs
    });
    function refit() {
        const w = node.clientWidth,
            h = node.clientHeight;
        if (!w || !h) return;
        // setBoundingBox reads the current container dimensions and does the full update.
        // resizeContainer would first fit the previous box and paint a throwaway frame.
        if (w !== b.canvasWidth || h !== b.canvasHeight) b.renderer.resize(w, h);
        b.setBoundingBox(fit(w, h), false);
    }
    const resize = new ResizeObserver(refit);
    resize.observe(node);
    // A board without core events needs a synchronous fit during print layout.
    // ResizeObserver alone can fire after the browser has captured the page.
    const paper = attrs.registerEvents === false && node.ownerDocument.defaultView?.matchMedia?.('print');
    if (paper) paper.addEventListener('change', refit);
    let alive = true;
    return {
        b,
        refit,
        destroy() {
            if (!alive) return;
            alive = false;
            resize.disconnect();
            if (paper) paper.removeEventListener('change', refit);
            // The page has freed the board itself.
            if (JXG.boards[b.id] !== b) return;
            // freeBoard visits the baseline first. Its glider is the slider itself,
            // whose remove() would remove the same baseline while it is being freed.
            b.suspendUpdate();
            for (const el of Object.values(b.objects)) {
                if (el.elType === 'view3d_slider' && b.objects[el.id] === el) b.removeObject(el);
            }
            JXG.JSXGraph.freeBoard(b);
        }
    };
}

/**
 * Coalesces calls to one per animation frame, run with the latest arguments.
 * wrapped.flush() runs a pending call now and returns its result;
 * wrapped.cancel() drops it; wrapped.pending() tells whether one waits.
 */
export function batched(fn) {
    let args = null,
        frame = 0;
    const raf = (cb) =>
        globalThis.requestAnimationFrame
            ? globalThis.requestAnimationFrame(cb)
            : setTimeout(cb, 16);
    const caf = (id) =>
        globalThis.cancelAnimationFrame ? globalThis.cancelAnimationFrame(id) : clearTimeout(id);
    function run() {
        frame = 0;
        if (!args) return undefined;
        const next = args;
        args = null;
        return fn(...next);
    }
    function wrapped(...next) {
        args = next;
        if (!frame) frame = raf(run);
    }
    wrapped.flush = () => {
        if (frame) caf(frame);
        return run();
    };
    wrapped.cancel = () => {
        if (frame) caf(frame);
        frame = 0;
        args = null;
    };
    wrapped.pending = () => args !== null;
    return wrapped;
}
