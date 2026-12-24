// One WebGL canvas per View3D (C7). Owner WP2.
//
// GLLayer.of(view) mounts a canvas in the board's SVG layer selected by
// view.webglLayer. The foreignObject passes hit tests through to JSXGraph.
//
// Lifecycle (mode, announced as board event 'glmode' with (mode, layer)):
//   pending   no context yet; acquired on the first IntersectionObserver hit
//   webgl2    WebGL2 context
//   webgl1    WebGL1 (+ OES_standard_derivatives when present, else per-vertex normals)
//   cpu       no WebGL or waiting for a slot; depth() rasterises on the CPU
//   lost      the browser took the context (board event 'glcontextlost'); waits for
//             'webglcontextrestored', then rebuilds from the drawables ('glcontextrestored')
//   released  the layer gave its context back (budget, 30 s offscreen) and shows
//             img.jxg-gl-snapshot; it reacquires when it scrolls back into view
// depth() answers in every mode: GPU readback when a context with highp exists,
// else the CPU rasteriser of depth.js, in the same DepthBuffer format.
import { viewState, glMatrix, meshOrigin, cameraKey } from './projection.js';
import { unpackGPU, rasterize } from './depth.js';
import { createRenderer, isOccluder } from './renderer.js';
import { syncCones } from './cones.js';

const SVGNS = 'http://www.w3.org/2000/svg',
    CONTEXT = { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, alpha: true },
    // Also undoes what page styles often give every canvas or img.
    FILL = 'width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;pointer-events:none;',
    IN_SVG = 'position:static;display:block;' + FILL,
    OVERLAY = 'position:absolute;left:0;top:0;' + FILL,
    MAX_ID = 254;

// Every layer that has not been destroyed (one registry per window and bundle).
const layers = new Set();
let maxContexts = 6;
let dprTimer = null;

// Finish the frame with the board's render pass, before public update listeners.
// Several views can share a board and be removed in any order.
const renderHooks = new WeakMap();

function attachRedraw(layer) {
    const board = layer.board;
    let views = renderHooks.get(board);
    if (!views) {
        const original = board.updateRenderer,
            own = Object.prototype.hasOwnProperty.call(board, 'updateRenderer');
        views = new Set();
        function redraw(...args) {
            // Return near walls before the core sorts this frame by depth.
            for (const item of views) if (item._host?.parentNode) item._syncBackdrop();
            const result = original.apply(this, args);
            for (const item of views) item._update();
            return result;
        }
        views.restore = () => {
            if (board.updateRenderer !== redraw) return;
            if (own) board.updateRenderer = original;
            else delete board.updateRenderer;
        };
        board.updateRenderer = redraw;
        renderHooks.set(board, views);
    }
    views.add(layer);
    return () => {
        views.delete(layer);
        if (!views.size) {
            views.restore();
            renderHooks.delete(board);
        }
    };
}

// Chromium can change devicePixelRatio without firing resize or a media query
// change. Share a slow fallback check, only while there are live contexts.
function syncDprTimer() {
    if (!GLBudget.live()) {
        clearInterval(dprTimer);
        dprTimer = null;
    } else {
        dprTimer ??= setInterval(() => {
            for (const layer of layers) {
                if (!layer.live) continue;
                if (layer._watchedDpr !== layer.window.devicePixelRatio) layer._onDpr();
                // CSS transforms (including fullscreen) do not fire resize events.
                else if (layer.dpr !== layer._dpr(true)) layer._update();
            }
        }, 500);
    }
}

// A lost context keeps its slot: the browser may restore it at any time.
const holders = () => Array.from(layers).filter((layer) => layer.gl);

function resumeWaiting() {
    for (const layer of layers) {
        if (layer._waiting && layer._visible) layer._acquire();
    }
}

/** Context budget per window. `max` and `offscreenMs` may be changed at run time. */
export const GLBudget = {
    get max() {
        return maxContexts;
    },
    set max(value) {
        if (!(value >= 0)) return;
        maxContexts = Math.floor(value);
        // Frames can return slots to a parent synchronously, including the last one.
        const active = holders();
        active.sort((a, b) => Number(a._visible) - Number(b._visible) || a._lastVisible - b._lastVisible);
        for (const layer of active.slice(0, Math.max(0, active.length - maxContexts))) {
            if (layer.live && !layer._visible && !layer._printing) layer._release();
            else layer._waitForSlot();
        }
        resumeWaiting();
    },
    offscreenMs: 30000,
    live() {
        let n = 0;
        for (const layer of layers) if (layer.live) n++;
        return n;
    }
};

function now() {
    return globalThis.performance ? performance.now() : Date.now();
}

// A board can host several View3Ds. Share one export wrapper per renderer so
// removing views out of creation order never restores a destroyed layer's wrapper.
const exportHooks = new WeakMap();

function exportHook(renderer) {
    // Swap live nodes only for the synchronous serialization step.
    const method = typeof renderer?._serializeSvg === 'function' ? '_serializeSvg' : 'dumpToDataURI';
    if (typeof renderer?.[method] !== 'function') return null;
    const existing = exportHooks.get(renderer);
    if (existing) return existing;

    const members = new Set(),
        original = renderer[method],
        own = Object.prototype.hasOwnProperty.call(renderer, method);
    const wrapper = function () {
        if (!members.size) return original.apply(this, arguments);
        // Taking a snapshot may wake a view and update the board. Finish that
        // work before touching the tree. A canvas cannot be serialized, even
        // when the view is using its SVG wireframe instead of a GL context.
        const frames = [], swaps = [];
        // A glmode listener can add another view as a pending layer wakes.
        // Iterate the live set so the new canvas is exported as well.
        for (const layer of members) {
            if (layer._host?.parentNode) frames.push([layer, layer._exportImage()]);
        }
        try {
            for (const [layer, image] of frames) {
                if (!layer._host?.parentNode) continue;
                const node = image || layer.document.createTextNode('');
                layer._host.replaceWith(node);
                swaps.push([layer, node]);
            }
            return original.apply(this, arguments);
        } finally {
            // A nested export must only restore hosts it replaced itself.
            for (const [layer, node] of swaps) {
                if (layer.destroyed) node.remove();
                else node.replaceWith(layer._host);
            }
        }
    };
    const hook = {
        members,
        remove(layer) {
            members.delete(layer);
            if (members.size) return;
            exportHooks.delete(renderer);
            // Preserve any later third-party wrapper. Ours is now a pass-through.
            if (renderer[method] !== wrapper) return;
            if (own) renderer[method] = original;
            else delete renderer[method];
        }
    };
    renderer[method] = wrapper;
    exportHooks.set(renderer, hook);
    return hook;
}

export class GLLayer {
    /** The layer of `view` (view._glLayer); created unless `create` is false. */
    static of(view, { create = true } = {}) {
        if (!view) return null;
        const layer = view._glLayer;
        if (layer && !layer.destroyed) return layer;
        return create ? new GLLayer(view) : null;
    }

    constructor(view) {
        if (!view || !view.board) throw Error('GLLayer needs a View3D');
        this.view = view;
        this.board = view.board;
        this.mode = 'pending';
        this.drawables = [];
        this.gl = null;
        this.renderer = null;
        this.caps = null;
        this.state = null;
        this.dpr = 1;
        /** Buffer pixels per CSS pixel of depth(); 0.5 makes readbacks 4× cheaper. */
        this.pickScale = 1;
        /** Factor on the colour canvas' backing store (× min(2, devicePixelRatio)); 0.5 during drags. */
        this.renderScale = 1;
        this.motion = false;
        this.previewDepth = false;
        this._fences = [];
        this._settling = false;
        this.snapshotURL = null;
        this.destroyed = false;
        this.error = null;
        this._ids = new Map();
        this._epoch = 0;
        this._dirty = true;
        this._depth = this._previewDepth = null;
        this._visible = false;
        this._waiting = false;
        this._lastVisible = -Infinity;
        this._timer = null;
        this._canvasUsed = false;
        this._printing = false;
        this._deferOutputDraw = false;

        const container = this.board.containerObj;
        this.document = container.ownerDocument;
        this.window = this.document.defaultView || globalThis;
        this.canvas = this._makeCanvas();
        // Older views predate installDefaults. Core accepts setAttribute only
        // for keys already present on the element.
        if (view.visProp) view.visProp.webgllayer ??= 0;
        // The selector itself can call view.glLayer(). Publish this instance
        // before evaluating it, but allow a retry if the selector throws.
        view._glLayer = this;
        try {
            this._mount(this.canvas);
        } catch (error) {
            delete view._glLayer;
            throw error;
        }
        this.img = null;

        this._detachRedraw = attachRedraw(this);
        // Moving between displays can change the backing size without resizing the board.
        this._onDpr = () => {
            if (this.destroyed) return;
            this._watchDpr();
            this._update();
        };
        this._watchDpr();
        this._exportHook = exportHook(this.board.renderer);
        this._exportHook?.members.add(this);
        // Print shows a fresh frame as an <img>: a canvas without preserveDrawingBuffer may
        // print blank.
        this._beforePrint = () => {
            this._printing = true;
            this._printFrame();
        };
        this._afterPrint = () => {
            this._printing = false;
            if (this.mode !== 'released') this._hideSnapshot();
            if (this.live && !this._visible) this._scheduleRelease();
        };
        this.window.addEventListener('beforeprint', this._beforePrint);
        this.window.addEventListener('afterprint', this._afterPrint);
        this._onLost = (e) => this._lost(e);
        this._onRestored = () => this._restored();
        layers.add(this);

        // JXG.JSXGraph.freeBoard empties the container: give the context back right away.
        const MO = this.window.MutationObserver;
        if (MO) {
            this._mutations = new MO(() => {
                if (!this.destroyed && !this._boardAlive()) this.destroy();
            });
            this._mutations.observe(container, { childList: true });
        }

        const IO = this.window.IntersectionObserver;
        if (IO) {
            this._observer = new IO((entries) => this._intersect(entries[entries.length - 1]), {
                rootMargin: '200px'
            });
            this._observer.observe(container);
        } else {
            this._visible = true;
            this._lastVisible = Infinity;
            this._acquire();
        }
    }

    /** True while the layer holds a usable WebGL context. */
    get live() {
        return !this.destroyed && !!this.gl && (this.mode === 'webgl2' || this.mode === 'webgl1');
    }

    /** Number of drawables. */
    get count() {
        return this.drawables.length;
    }

    /** Check before allocating an element and again when committing its id. */
    checkCapacity() {
        if (this.count >= MAX_ID) throw Error('GLLayer: at most ' + MAX_ID + ' drawables per view');
    }

    /** Registers a drawable and returns its id (1..254), also stored as drawable.id. */
    add(drawable) {
        if (this.drawables.includes(drawable)) return drawable.id;
        this.checkCapacity();
        let id = 1;
        while (this._ids.has(id)) id++;
        drawable.id = id;
        this._ids.set(id, drawable);
        this.drawables.push(drawable);
        this.drawables.sort((a, b) => a.id - b.id);
        this._changed();
        return id;
    }

    remove(drawable) {
        this.detachCones?.();
        const i = this.drawables.indexOf(drawable);
        if (i < 0) return;
        this.drawables.splice(i, 1);
        this._ids.delete(drawable.id);
        if (this.renderer) this.renderer.release(drawable);
        this._changed();
    }

    /** The drawable with this id, or null. */
    drawable(id) {
        return this._ids.get(id) || null;
    }

    /** Drawables that enter the depth and uv passes (C7 occluder rule). */
    occluders() {
        return this.drawables.filter(isOccluder);
    }

    /** Marks the colour frame stale; the next updateRenderer pass redraws it. */
    invalidate() {
        this._dirty = true;
    }

    /**
     * The union of the visible drawables' data bounds (drawable.bounds(), surfaces), or null:
     * the depth range of the matrix covers them (projection.js depthRadius).
     */
    dataBounds() {
        let out = null;
        for (const d of this.drawables) {
            if (typeof d.bounds !== 'function' || !d.visible) continue;
            const b = d.bounds();
            if (!b) continue;
            out ??= [
                [Infinity, -Infinity],
                [Infinity, -Infinity],
                [Infinity, -Infinity]
            ];
            for (let k = 0; k < 3; k++) {
                out[k][0] = Math.min(out[k][0], b[k][0]);
                out[k][1] = Math.max(out[k][1], b[k][1]);
            }
        }
        return out;
    }

    /** The current ViewState (C4). */
    viewState() {
        return viewState(this.view);
    }

    /** The GL matrix of the current camera (column-major Float32Array(16)). */
    matrix(state = this.viewState()) {
        return glMatrix(state, { origin: meshOrigin(state.bbox3D) });
    }

    /** cameraKey(viewState(view), dataVersion): changes with the camera, the data and the occluder set. */
    key(state = this.viewState()) {
        return cameraKey(state, this._dataVersion());
    }

    /** Short-lived navigation/animation preview. The full frame is due on the next update after release. */
    setMotion(active, { overlayOnly = false } = {}) {
        if (active && !this.previewDepth) {
            this._savedScales = { renderScale: this.renderScale, pickScale: this.pickScale };
        }
        if (this.motion && (!active || overlayOnly)) {
            // The newest draw may not even have been submitted yet. Check a
            // draw two frames back, once, without waiting for the GL queue.
            const gl = this.gl;
            this._settling = this._fences.length === 3 && !gl.isContextLost() &&
                gl.clientWaitSync(this._fences[0], 0, 0) === gl.TIMEOUT_EXPIRED;
            this._clearFences();
        }
        this.motion = active && !overlayOnly;
        this.previewDepth = active;
        if (active) {
            this.renderScale = this.motion ? 0.5 : this._savedScales.renderScale;
            this.pickScale = 0.25;
        } else if (this._savedScales) {
            Object.assign(this, this._savedScales);
            this._savedScales = this._previewDepth = null;
        }
    }

    _clearFences() {
        if (this.gl && !this.gl.isContextLost()) {
            for (const sync of this._fences) this.gl.deleteSync(sync);
        }
        this._fences.length = 0;
    }

    /** Synchronous colour draw (no-op unless the mode is webgl2 or webgl1). */
    render() {
        if (!this.live || this.gl.isContextLost()) return;
        const state = this.viewState();
        this.state = state;
        // WebKit applies zoom twice to percentage heights inside foreignObject.
        const shown = this._presentation?.canvas || this.canvas, height = this.board.canvasHeight + 'px';
        if (shown.style.height !== height) {
            shown.style.height = height;
            this._zoomSize = null;
        }
        this.dpr = this._dpr();
        const W = this.board.canvasWidth,
            H = this.board.canvasHeight,
            w = Math.round(W * this.dpr),
            h = Math.round(H * this.dpr);
        if (this.canvas.width !== w) this.canvas.width = w;
        if (this.canvas.height !== h) this.canvas.height = h;
        if (!(w > 0 && h > 0)) return;
        this.renderer.drawColor(this, this.matrix(state), w, h);
        if (this._presentation) {
            const ctx = this._presentation;
            if (ctx.canvas.width !== w) ctx.canvas.width = w;
            if (ctx.canvas.height !== h) ctx.canvas.height = h;
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(this.canvas, 0, 0);
        }
        if (this.motion && this.caps.webgl2) {
            const gl = this.gl;
            if (this._fences.length === 3) gl.deleteSync(this._fences.shift());
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            if (sync) this._fences.push(sync);
        }
        this._rendered = cameraKey(state, this._dataVersion(false)) + '|' + w + 'x' + h;
        this._dirty = false;
    }

    /** The depth/id/uv buffer for the current key (cached). */
    depth() {
        const state = this.viewState(),
            key = this.key(state),
            // Keep the stationary full-resolution buffer across a preview.
            // The key still invalidates it on camera, geometry and mode changes.
            cache = this.previewDepth ? '_previewDepth' : '_depth';
        if (this[cache]?.key === key) return this[cache];
        const m = this.matrix(state),
            scale = this.pickScale,
            W = state.W ?? this.board.canvasWidth,
            H = state.H ?? this.board.canvasHeight;
        let buf = null;
        // readPixels waits for all previous GL work. At preview size the CPU twin
        // can classify the current frame without a fence or one-frame picking lag.
        // A backlogged queue can also stall release. In that case rasterise
        // the restored mesh at full size and cache it for this pose only.
        if (!this.previewDepth && !this._settling && this.live && this.caps.highp &&
            this.caps.readback && !this.gl.isContextLost() && this.drawables.some(isOccluder)) {
            const w = Math.max(1, Math.round(W * scale)),
                h = Math.max(1, Math.round(H * scale));
            let raw = null;
            try {
                // pickPass uploads the occluders. Hidden geometry can wait until reveal.
                raw = this.renderer.readDepth(this, m, w, h);
            } catch (e) {
                // An unusable framebuffer: stay on the CPU from now on.
                this.caps.readback = false;
                this.error = e;
            }
            // Firefox with resistFingerprinting answers with random bytes: ids that no drawable has.
            if (raw?.rgbaDepthId.subarray(0, 1024).some((id, i) => i % 4 === 3 && id && !this._ids.has(id))) {
                this.caps.readback = false;
                raw = null;
            }
            if (raw && !this.gl.isContextLost()) buf = unpackGPU(raw.rgbaDepthId, raw.rgbaUV, w, h, scale, key, { W, H });
        }
        if (!buf) buf = rasterize(this._cpuItems(), m, W, H, scale, key);
        this[cache] = buf;
        return buf;
    }

    /** PNG data URL of a frame rendered now; null unless the mode is webgl2 or webgl1. */
    snapshot() {
        if (!this.live || this.gl.isContextLost()) return null;
        try {
            this.render();
            const url = this.canvas.toDataURL('image/png');
            this.snapshotURL = url;
            return url;
        } catch (e) {
            this.error = e;
            return null;
        }
    }

    /** Releases the context and removes the canvas, the snapshot, the observers and the wrappers. */
    destroy() {
        if (this.destroyed) return;
        this.detachCones?.();
        this.destroyed = true;
        if (this._observer) this._observer.disconnect();
        if (this._mutations) this._mutations.disconnect();
        this._resolution?.removeEventListener('change', this._onDpr);
        clearTimeout(this._timer);
        this._detachRedraw();
        this.window.removeEventListener('beforeprint', this._beforePrint);
        this.window.removeEventListener('afterprint', this._afterPrint);
        this._exportHook?.remove(this);
        this._exportHook = null;
        this._dropContext();
        this.canvas.remove();
        if (this.img) this.img.remove();
        this._restoreBackdrop();
        this._host?.remove();
        layers.delete(this);
        syncDprTimer();
        if (this.view._glLayer === this) delete this.view._glLayer;
        this.drawables = [];
        this._ids.clear();
        this._depth = this._previewDepth = null;
        this.mode = 'released';
        resumeWaiting();
    }

    // ------------------------------------------------------------------ internals

    _makeCanvas() {
        const canvas = this.document.createElement('canvas');
        canvas.className = 'jxg-gl';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = this.board.renderer?.svgRoot ? IN_SVG : OVERLAY;
        return canvas;
    }

    // The size on the page is read when the board changes its size, and by the timer: a reading in
    // every frame would force a layout after the overlay has been written.
    _dpr(fresh = false) {
        const r = this.renderScale > 0 && this.renderScale <= 1 ? this.renderScale : 1;
        const { canvasWidth: w, canvasHeight: h } = this.board,
            size = w + 'x' + h,
            rect = (fresh || this._zoomSize !== size) && (this._presentation?.canvas || this.canvas).getBoundingClientRect(),
            // The board temporarily detaches the SVG during a minimized reflow.
            zoom = w && h && rect?.width ? Math.max(1, rect.width / w, rect.height / h) : this._cssZoom || 1,
            ratio = Math.min(2, this.window.devicePixelRatio || 1);
        this._cssZoom = zoom;
        if (rect?.width) this._zoomSize = size;
        // Keep one scale for both axes, including the depth offset calculation.
        // Limit enlargement to a 4096 px edge without reducing the unscaled frame.
        return r * Math.max(ratio, Math.min(ratio * zoom, 4096 / Math.max(w, h)));
    }

    _watchDpr() {
        this._resolution?.removeEventListener('change', this._onDpr);
        this._watchedDpr = this.window.devicePixelRatio;
        this._resolution = this.window.matchMedia?.(`(resolution: ${this._watchedDpr || 1}dppx)`);
        this._resolution?.addEventListener('change', this._onDpr);
    }

    _changed() {
        this._epoch++;
        this._dirty = true;
        this._depth = this._previewDepth = null;
    }

    _dataVersion(depth = true) {
        let s = this._epoch + '|';
        if (depth) s += (!this.previewDepth && this.live && this.caps.highp && this.caps.readback ? 'g' : 'c') + this.pickScale;
        for (const d of this.drawables) {
            // cameraKey still includes the bounds of every visible drawable.
            // A translucent surface may change the projection's depth range.
            if (depth ? !isOccluder(d) : d.visible === false) continue;
            s += ';' + d.id + ':' + d.version;
            if (depth) {
                const st = d.style() || {},
                    c = st.clip;
                s += ':o' + (c ? c[0] + ',' + c[1] : '') + ':' + (st.polygonOffset || 0);
            }
        }
        return s;
    }

    _cpuItems() {
        return this.occluders().map((d) => {
            const mesh = d.mesh(),
                st = d.style() || {};
            return {
                id: d.id,
                positions: mesh.positions,
                params: mesh.params || null,
                indices: mesh.indices,
                clip: st.clip || null,
                polygonOffset: st.polygonOffset || 0
            };
        });
    }

    _setMode(mode) {
        if (this.mode === mode) return;
        this._settling = false;
        this.mode = mode;
        this._depth = this._previewDepth = null;
        syncDprTimer();
        this._emit('glmode', [mode, this]);
    }

    _emit(name, args) {
        try {
            this.board.triggerEventHandlers([name], args);
        } catch (e) {
            this.error = e;
        }
    }

    // JXG.JSXGraph.freeBoard deletes board.renderer before the observers run. Not JXG.boards:
    // a second jsxgraphcore.js loaded later replaces globalThis.JXG with an empty boards map,
    // and every layer would destroy itself on its next mutation or scroll (GLRT-4).
    _boardAlive() {
        return !this.destroyed && !!this.board.renderer;
    }

    // Redraws dependants (glsurface3d switches between GL and its CPU wireframe on mode changes).
    _refresh() {
        if (!this._boardAlive()) return;
        try {
            this.board.update();
        } catch (e) {
            this.error = e;
        }
    }

    _update() {
        this._settling = false;
        if (this.destroyed) return;
        if (this._host?.parentNode) {
            this._placeHost();
            this._syncBackdrop();
        }
        syncCones(this);
        if (!this.live || this._deferOutputDraw) return;
        const dpr = this._dpr(),
            w = Math.round(this.board.canvasWidth * dpr),
            h = Math.round(this.board.canvasHeight * dpr);
        const key = cameraKey(this.viewState(), this._dataVersion(false)) + '|' + w + 'x' + h;
        if (this._printing) {
            // Core can resize the board for paper after beforeprint. Refresh the
            // visible PNG even if the hidden canvas has already been redrawn.
            if (this._dirty || this._printKey !== key) this._printFrame();
        } else if (this._dirty || this._rendered !== key) this.render();
    }

    _intersect(entry) {
        if (this.destroyed || !entry) return;
        if (!this._boardAlive()) {
            this.destroy();
            return;
        }
        this._visible = entry.isIntersecting;
        this._lastVisible = now();
        clearTimeout(this._timer);
        this._timer = null;
        if (this._visible) {
            if (this.mode === 'pending' || this.mode === 'released' || this._waiting) this._acquire();
        } else if (this.live || this.mode === 'lost') {
            this._scheduleRelease();
            resumeWaiting();
        }
    }

    // Offscreen for GLBudget.offscreenMs: a live layer gives its context back; a lost one whose
    // context never came back (Chrome does not restore a context it evicted for the per-process
    // limit, GLRT-1) drops it and becomes 'released', so it acquires a fresh canvas and context
    // when it is visible again.
    _scheduleRelease() {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => {
            this._timer = null;
            if (this._visible || this._printing) return;
            if (this.mode === 'lost') this._abandonLost();
            else this._release();
            resumeWaiting();
        }, GLBudget.offscreenMs);
    }

    _abandonLost() {
        if (this.destroyed || this.mode !== 'lost') return;
        this._dropContext();
        this._setMode('released');
        this._refresh();
    }

    _mount(canvas) {
        const { renderer, containerObj } = this.board;
        if (!renderer?.svgRoot || !renderer.layer?.length) {
            // Non-SVG boards have no layer groups.
            containerObj.insertBefore(canvas, containerObj.firstChild);
            return;
        }
        if (!this._host) {
            const host = this.document.createElementNS(SVGNS, 'foreignObject');
            host.setAttribute('class', 'jxg-gl-layer');
            host.setAttribute('width', '100%');
            host.setAttribute('height', '100%');
            host.setAttribute('aria-hidden', 'true');
            host.style.pointerEvents = 'none';
            this._host = host;
        }
        this._host.appendChild(canvas);
        this._placeHost();
    }

    // Rear planes are made of individually depth-sorted SVG faces in the
    // same layer as ordinary lines. Move only the view's own decorations,
    // leaving the canvas and all author-selected layers in place.
    _syncBackdrop() {
        const axes = this.view.defaultAxes;
        if (!this._host || !axes) return;
        const active = (this.live || this.mode === 'released') &&
            this.drawables.some((d) => d.kind === 'surface' && d.visible !== false);
        if (!active) return this._restoreBackdrop();
        const { projection, matrix3D: [w], matrix3DRotShift: { 3: depth }, bbox3D: box, displayScale } = this.viewState();
        // In central projection the eye is r * depth / scale² from the centre.
        // A wall is behind the surface when the eye is inside its half-space.
        const central = projection === 'central',
            r = central ? w[0] + box.reduce((d, [a, b], i) => d + w[i + 1] * (a + b) / 2, 0) : 1;
        const behind = ['x', 'y', 'z'].filter((_, i) => {
            const half = (box[i][1] - box[i][0]) / 2;
            const side = Math.sign(half) || 1;
            return side * depth[i + 1] > (central ? -Math.abs(half) * displayScale[i] ** 2 / r : 0);
        }).join('');
        if (this._backdrop?.behind === behind) return;
        this._restoreBackdrop();

        const group = this.document.createElementNS(SVGNS, 'g'),
            moved = new Map(),
            move = (object, layer) => {
                const el = object?.element2D || object;
                if (!el?.rendNode?.parentNode || el.visProp.layer !== layer) return;
                // Keep View3D's sorter from appending the node to layer 12 again.
                moved.set(el, layer);
                el.visProp.layer = 0;
                group.appendChild(el.rendNode);
            };
        for (const dir of behind) {
            const name = dir + 'PlaneRear', plane = axes[name],
                attr = this.view.visProp[name.toLowerCase()] || {};
            if (!plane || attr.layer !== undefined) continue;
            move(plane, 0);
            if (attr.polyhedron?.layer === undefined) {
                for (const face of plane.polyhedron?.faces || []) move(face, 12);
            }
            if (attr.mesh3d?.layer === undefined) move(plane.mesh3d, 1);
        }
        for (const [name, axis] of Object.entries(axes)) {
            if (!name.endsWith('Axis') || name.includes('Front')) continue;
            if (this.view.visProp[name.toLowerCase()]?.layer === undefined) move(axis, 12);
        }
        this.board.renderer.layer[0].before(group);
        this._backdrop = { group, moved, behind };
    }

    _restoreBackdrop() {
        if (!this._backdrop) return;
        const { group, moved } = this._backdrop;
        for (const [el, layer] of moved) {
            // setAttribute({layer}) or removal may already have moved it out.
            if (el.rendNode?.parentNode !== group) continue;
            el.visProp.layer = layer;
            this.board.renderer.setLayer(el, layer);
        }
        group.remove();
        this._backdrop = null;
    }

    layerIndex() {
        const groups = this.board.renderer.layer || [],
            level = Number(this.view.evalVisProp?.('webgllayer'));
        return Number.isFinite(level) ? Math.max(0, Math.min(groups.length - 1, Math.floor(level))) : 0;
    }

    _placeHost() {
        const group = this.board.renderer.layer[this.layerIndex()];
        if (this._host.parentNode === group) return;
        // Keep same-layer SVG elements above GL, including ones drawn first.
        // Views in a group paint in the order in which they entered it.
        let next = group.firstChild;
        while (next?.classList?.contains('jxg-gl-layer')) next = next.nextSibling;
        group.insertBefore(this._host, next);
    }

    // WebKit composites an accelerated canvas over later SVG siblings even
    // inside a foreignObject. Keep the GL context for drawing and picking,
    // but present its pixels on a non-accelerated canvas in SVG paint order.
    // getCSSCanvasContext is specific to WebKit. Other engines draw directly.
    _startPresentation() {
        if (!this._host || !this.document.getCSSCanvasContext) return;
        const front = this._makeCanvas(),
            ctx = front.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        front.className = 'jxg-gl-frame';
        this.canvas.style.display = 'none';
        this.canvas.before(front);
        this._presentation = ctx;
    }

    _stopPresentation() {
        if (!this._presentation) return;
        this._presentation.canvas.remove();
        this._presentation = null;
    }

    // Keep drawing and picking in CPU mode while the slots are occupied. Unlike a
    // permanent WebGL failure, this leaves the intersection observer connected.
    _waitForSlot() {
        if (this._waiting) return;
        this._waiting = true;
        this._dropContext();
        this._hideSnapshot();
        this._setMode('cpu');
        this._refresh();
    }

    _acquire() {
        if (this.destroyed || this.gl || (this.mode === 'cpu' && !this._waiting)) return;
        const active = holders();
        if (active.length >= GLBudget.max) {
            let victim = null;
            for (const layer of active) {
                if (layer.live && !layer._visible && !layer._printing) {
                    if (!victim || layer._lastVisible < victim._lastVisible) victim = layer;
                }
            }
            if (victim) victim._release();
            if (holders().length >= GLBudget.max) return this._waitForSlot();
        }
        this._waiting = false;
        if (this._canvasUsed) {
            const fresh = this._makeCanvas();
            if (this.canvas.parentNode) this.canvas.replaceWith(fresh);
            else this._mount(fresh);
            this.canvas = fresh;
            this._canvasUsed = false;
        }
        let gl = null,
            mode = 'cpu',
            derivatives = false;
        try {
            gl = this.canvas.getContext('webgl2', CONTEXT);
        } catch (e) {
            gl = null;
        }
        if (gl) {
            mode = 'webgl2';
            derivatives = true;
        } else {
            try {
                gl = this.canvas.getContext('webgl', CONTEXT) || this.canvas.getContext('experimental-webgl', CONTEXT);
            } catch (e) {
                gl = null;
            }
            if (gl) {
                mode = 'webgl1';
                derivatives = !!gl.getExtension('OES_standard_derivatives');
            }
        }
        if (gl) {
            this._canvasUsed = true;
            const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
            this.caps = {
                webgl2: mode === 'webgl2',
                derivatives,
                highp: mode === 'webgl2' || !!(hp && hp.precision > 0),
                readback: true
            };
            try {
                this.renderer = createRenderer(gl, this.caps);
            } catch (e) {
                // Shader or program failure: give the context back and draw like cpu.
                this.error = e;
                const ext = gl.getExtension('WEBGL_lose_context');
                if (ext) ext.loseContext();
                gl = null;
                mode = 'cpu';
            }
        }
        this.gl = gl;
        if (gl) {
            this._startPresentation();
            this.canvas.addEventListener('webglcontextlost', this._onLost);
            this.canvas.addEventListener('webglcontextrestored', this._onRestored);
        } else {
            this.caps = null;
            this.renderer = null;
            this._hideSnapshot();
            if (this._observer) this._observer.disconnect();
        }
        this._dirty = true;
        this._setMode(mode);
        if (this.live && !this._printing) this._hideSnapshot();
        this._firstFrame();
    }

    // Let overlays read depth before queuing colour work. The board draws colour at
    // the end of updateRenderer, before public update handlers. A suspended board still needs its first frame.
    _firstFrame() {
        this._refresh();
        if (this.live && this._dirty && !this._deferOutputDraw) this.render();
    }

    // Gives the context back (budget or offscreen timeout), showing the last frame instead.
    _release() {
        if (!this.live) return;
        clearTimeout(this._timer);
        this._timer = null;
        const url = this.snapshot() || this.snapshotURL;
        this._dropContext();
        this._setMode('released');
        if (url) this._showSnapshot(url);
    }

    _dropContext() {
        const gl = this.gl;
        if (!gl) return;
        this._stopPresentation();
        this._clearFences();
        this.canvas.removeEventListener('webglcontextlost', this._onLost);
        this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
        try {
            if (this.renderer && !gl.isContextLost()) this.renderer.destroy();
        } catch (e) {
            this.error = e;
        }
        this.renderer = null;
        const ext = gl.isContextLost() ? null : gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
        this.gl = null;
        this._canvasUsed = true;
    }

    _lost(e) {
        e.preventDefault();
        if (this.destroyed) return;
        this._fences.length = 0;
        this._stopPresentation();
        this.renderer = null;
        this._setMode('lost');
        this._emit('glcontextlost', [this]);
        this._refresh();
        // Waits for 'webglcontextrestored'; offscreen, it gives up after offscreenMs (see above).
        if (!this._visible) this._scheduleRelease();
    }

    _restored() {
        if (this.destroyed || !this.gl) return;
        let mode = this.caps && this.caps.webgl2 ? 'webgl2' : 'webgl1';
        // A restored context has no extensions enabled: WebGL 1 asks for the derivatives again
        // (the shaders' #extension line would not compile, GLRT-2).
        if (this.caps && !this.caps.webgl2 && this.caps.derivatives)
            this.caps.derivatives = !!this.gl.getExtension('OES_standard_derivatives');
        try {
            this.renderer = createRenderer(this.gl, this.caps);
        } catch (e) {
            this.error = e;
            this.renderer = null;
            mode = 'cpu';
            this.canvas.removeEventListener('webglcontextlost', this._onLost);
            this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
            const ext = this.gl.isContextLost() ? null : this.gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
            this.gl = null;
            this.caps = null;
        }
        this._dirty = true;
        if (this.gl) this._startPresentation();
        this._setMode(mode);
        this._emit('glcontextrestored', [this]);
        this._firstFrame();
        if (!this.live) resumeWaiting();
        if (this.live && !this._visible) this._scheduleRelease();
    }

    _printFrame() {
        const url = this._outputSnapshot();
        this._printKey = url ? this._rendered : null;
        if (url) this._showSnapshot(url);
        else this._hideSnapshot();
    }

    _showSnapshot(url) {
        if (!this.img) {
            const img = this.document.createElement('img');
            img.className = 'jxg-gl-snapshot';
            img.alt = '';
            img.setAttribute('aria-hidden', 'true');
            img.style.cssText = this._host ? IN_SVG : OVERLAY;
            this.img = img;
        }
        if (this.img.parentNode !== this.canvas.parentNode || this.img.previousSibling !== this.canvas) {
            this.canvas.after(this.img);
        }
        // A translucent surface must only be composited once, also in print.
        (this._presentation?.canvas || this.canvas).style.display = 'none';
        this.img.style.height = this.board.canvasHeight + 'px';
        this.img.src = url;
        this.img.hidden = false;
        this.img.style.display = 'block';
    }

    _hideSnapshot() {
        if (!this.img) return;
        (this._presentation?.canvas || this.canvas).style.display = 'block';
        this.img.hidden = true;
        this.img.style.display = 'none';
    }

    // A released layer's snapshot predates offscreen camera, data and style changes.
    // Acquire for a fresh draw, or use the SVG wireframe when there is no slot.
    _outputSnapshot() {
        if (this.mode === 'pending' || this.mode === 'released' || this._waiting) {
            // Rebuild the overlays now, but let snapshot() draw once after all
            // board update handlers have had a chance to change the surface.
            this._deferOutputDraw = true;
            try {
                this._acquire();
            } finally {
                this._deferOutputDraw = false;
            }
        }
        // The browser reports a lost context in a later task. Show the wireframe already now.
        if (this.live && this.gl.isContextLost()) {
            this._stopPresentation();
            this._setMode('lost');
            this._refresh();
        }
        if (this.live && !this._visible && !this._printing) this._scheduleRelease();
        return this.snapshot();
    }

    // Board export (dumpToDataURI, dumpToCanvas and screenshot) keeps the GL frame in its SVG layer.
    _exportImage() {
        const url = this._outputSnapshot();
        if (!url) return null;
        const image = this.document.createElementNS(SVGNS, 'image');
        image.setAttribute('x', '0');
        image.setAttribute('y', '0');
        image.setAttribute('width', String(this.board.canvasWidth));
        image.setAttribute('height', String(this.board.canvasHeight));
        image.setAttribute('preserveAspectRatio', 'none');
        // SVG 2 href only: the data URL is large and core's _getImgDataURL reads `href` first.
        image.setAttribute('href', url);
        return image;
    }
}
