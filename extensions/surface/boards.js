// The scene supplies the JSXGraph namespace that owns the board.
import { namespace } from './gl3d/namespace.js';

/**
 * Find an unused board id even when multiple bundles share the document.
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
    let alive = true;
    return {
        b,
        refit,
        destroy() {
            if (!alive) return;
            alive = false;
            resize.disconnect();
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
