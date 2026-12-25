/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { clearLines, depthLines } from './line-depth.js';
import { registerPicture } from './picture.js';
import { readCamera, active, isSvg, layerIndex, restoreBackdrop, syncBackdrop } from './port.js';
// One WebGL canvas per View3D.
//
// GLLayer.of(view) mounts a canvas in the board's SVG layer selected by
// view.webglLayer. The foreignObject passes hit tests through to JSXGraph.
//
// Lifecycle (mode, announced as board event 'glmode' with (mode, layer)):
//   pending   no context yet; acquired on the first IntersectionObserver hit
//   webgl2    WebGL2 context
//   webgl1    WebGL1 (+ OES_standard_derivatives when present, else per-vertex normals)
//   cpu       no WebGL or waiting for a slot; depth() rasterises on the CPU
//   lost      wait for 'webglcontextrestored' and rebuild from the drawables. On screen,
//             try a fresh context once if the browser does not restore the original.
//   released  the layer gave its context back (budget, 30 s offscreen) and shows
//             img.jxg-gl-snapshot; it reacquires when it scrolls back into view
// depth() answers in every mode: GPU readback when a context with highp exists,
// else the CPU rasteriser of depth.js, in the same DepthBuffer format.
import { viewState, glMatrix, meshOrigin, cameraKey } from './projection.js';
import { unpackGPU, rasterize } from './depth.js';
import { createRenderer, isOccluder } from './renderer.js';

const CONTEXT = { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true },
    // Also undoes what page styles often give every canvas or img.
    FILL = 'width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;pointer-events:none;',
    IN_SVG = 'position:static;display:block;' + FILL,
    OVERLAY = 'position:absolute;left:0;top:0;' + FILL,
    MAX_ID = 254;

// Every layer that has not been destroyed (one registry per window and bundle).
const layers = new Set();
let maxContexts = 6;
let dprTimer = null;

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

// Count lost contexts too. The browser may restore them at any time.
const holders = () => Array.from(layers).filter((layer) => layer.gl);

// A canvas board keeps the WebGL drawing outside the DOM. Compare board
// containers and preserve registration order for views on the same board.
function priority(a, b) {
    if (a._visible !== b._visible) return a._visible ? -1 : 1;
    if (!a._visible) return b._lastVisible - a._lastVisible;
    if (a._onScreen !== b._onScreen) return a._onScreen ? -1 : 1;
    const order = a.board.containerObj.compareDocumentPosition(b.board.containerObj);
    if (!order || order & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
    return order & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

// Collect the whole batch of observer notifications before opening
// any contexts, so a reversed delivery does not open and discard a full set.
let slotTimer = null;
function scheduleSlots() {
    if (slotTimer === null) slotTimer = setTimeout(resumeWaiting, 0);
}

function resumeWaiting() {
    clearTimeout(slotTimer);
    slotTimer = null;
    const visible = Array.from(layers).filter((layer) => layer._visible);
    for (const layer of visible.sort(priority)) {
        if (layer._waiting || layer.mode === 'pending' || layer.mode === 'released') layer._acquire();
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
        const active = holders().sort(priority);
        for (const layer of active.slice(maxContexts)) {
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

export class GLLayer {
    /** The layer of `view` (view._glLayer); created unless `create` is false. */
    static of(view, { create = true } = {}) {
        if (!view) return null;
        const layer = view._glLayer;
        if (layer && !layer.destroyed) return layer;
        return create ? new GLLayer(view) : null;
    }

    /**
     * Prepare current frames for a synchronous SVG capture, including views
     * which have not yet entered the viewport. The image may decode later.
     */
    static withExportFrames(board, capture) {
        const prepared = [];
        try {
            for (const layer of layers) {
                if (layer.board !== board || !layer._host || layer._printing) continue;
                prepared.push(layer);
                layer._beforePrint();
            }
            return capture(board.renderer);
        } finally {
            for (const layer of prepared) if (!layer.destroyed) layer._afterPrint();
        }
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
        this._onScreen = false;
        this._inMargin = false;
        this._waiting = false;
        this._lastVisible = -Infinity;
        this._timer = null;
        this._retried = false;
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
            this._mount();
        } catch (error) {
            if (view._glLayer === this) delete view._glLayer;
            if (this.picture) this.board.removeObject(this.picture);
            throw error;
        }
        this.img = null;

        // Moving between displays can change the backing size without resizing the board.
        this._onDpr = () => {
            if (this.destroyed) return;
            this._watchDpr();
            this._update();
        };
        this._watchDpr();
        // Print shows a fresh frame as an <img>: printing a composited canvas can give a blank page.
        this._beforePrint = () => {
            this._printing = true;
            this._printFrame();
        };
        this._afterPrint = () => {
            this._printing = false;
            if (this.mode !== 'released') this._hideSnapshot();
            this._scheduleContextTimer();
            // A visible board may have been waiting for a printing layer.
            if (this._waiting && this._visible) scheduleSlots();
        };
        this.window.addEventListener('beforeprint', this._beforePrint);
        this.window.addEventListener('afterprint', this._afterPrint);
        this._onLost = (e) => this._lost(e);
        this._onRestored = () => this._restored();
        layers.add(this);

        // Preload within 200 px, but give the viewport first choice of slots.
        // Crossing the screen edge does not trigger the margin observer.
        const IO = this.window.IntersectionObserver;
        if (IO) {
            this._viewport = new IO((entries) => this._intersect(entries[entries.length - 1], true));
            this._margin = new IO((entries) => this._intersect(entries[entries.length - 1], false), {
                rootMargin: '200px'
            });
            this._viewport.observe(container);
            this._margin.observe(container);
        } else {
            this._onScreen = true;
            this._lastVisible = Infinity;
            scheduleSlots();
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

    /** Drawables that enter the depth and uv passes. */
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

    /** The current ViewState. */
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
    render(state, dpr) {
        if (!this.live || this.gl.isContextLost()) return;
        state ??= this.viewState();
        this.state = state;
        this.dpr = dpr ?? this._dpr();
        const { W, H } = state,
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
            W = state.W,
            H = state.H;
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
        this.destroyed = true;
        this._disconnectObservers();
        this._resolution?.removeEventListener('change', this._onDpr);
        this.window.removeEventListener('beforeprint', this._beforePrint);
        this.window.removeEventListener('afterprint', this._afterPrint);
        this._dropContext();
        this.canvas.remove();
        if (this.img) this.img.remove();
        this._restoreBackdrop();
        layers.delete(this);
        syncDprTimer();
        if (this.view._glLayer === this) delete this.view._glLayer;
        if (this.picture && !this.board._isFreeing) this.board.removeObject(this.picture);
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
        canvas.style.cssText = isSvg(this.board) ? IN_SVG : OVERLAY;
        return canvas;
    }

    // The size on the page is read when the board changes its size, and by the timer: a reading in
    // every frame would force a layout after the overlay has been written.
    _dpr(fresh = false, pixels = readCamera(this.view).pixels) {
        // WebKit applies zoom twice to percentage heights inside foreignObject.
        // Measure the new height, or a shrinking board looks like a CSS zoom.
        const shown = this._presentation?.canvas || this.canvas, height = pixels.height + 'px';
        if (shown.style.height !== height) shown.style.height = height;
        const r = this.renderScale > 0 && this.renderScale <= 1 ? this.renderScale : 1;
        const { width: w, height: h } = pixels,
            size = w + 'x' + h,
            rect = (fresh || this._zoomSize !== size) && (this.board.renderer.canvasRoot || shown).getBoundingClientRect(),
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
    // and every layer would destroy itself on its next mutation or scroll.
    _boardAlive() {
        return !this.destroyed && active(this.board);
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

    _update(camera = readCamera(this.view)) {
        this._settling = false;
        if (this.destroyed) return;
        if (this._host?.parentNode) {
            this._syncBackdrop(camera, depthLines(this, camera));
        }
        if (!this.live || this._deferOutputDraw) return;
        const state = viewState(this.view, camera),
            dpr = this._dpr(false, camera.pixels),
            w = Math.round(camera.pixels.width * dpr),
            h = Math.round(camera.pixels.height * dpr);
        const key = cameraKey(state, this._dataVersion(false)) + '|' + w + 'x' + h;
        if (this._printing) {
            // Core can resize the board for paper after beforeprint. Refresh the
            // visible PNG even if the hidden canvas has already been redrawn.
            if (this._dirty || this._printKey !== key) this._printFrame();
        } else if (this._dirty || this._rendered !== key) this.render(state, dpr);
    }

    _disconnectObservers() {
        this._viewport?.disconnect();
        this._margin?.disconnect();
    }

    // Either observer can report first.
    get _visible() {
        return this._onScreen || this._inMargin;
    }

    _intersect(entry, onScreen) {
        if (this.destroyed || !entry) return;
        if (!this._boardAlive()) {
            this.destroy();
            return;
        }
        if (onScreen) this._onScreen = entry.isIntersecting;
        else this._inMargin = entry.isIntersecting;
        this._lastVisible = now();
        this._scheduleContextTimer();
        scheduleSlots();
    }

    // A lost context may never get a restore event. Give the browser a second
    // before replacing it. If the replacement is evicted too, keep the wireframe
    // until a native restore or a normal release, avoiding a loop of evictions.
    _scheduleContextTimer() {
        clearTimeout(this._timer);
        this._timer = null;
        if (!this.gl || this.destroyed || this._printing) return;
        if (!this._visible) {
            this._timer = setTimeout(() => {
                this._timer = null;
                if (this._visible || this._printing) return;
                if (this.mode === 'lost') this._abandonLost();
                else this._release();
                resumeWaiting();
            }, GLBudget.offscreenMs);
        } else if (this._onScreen && this.mode === 'lost' && !this._retried) {
            this._timer = setTimeout(() => {
                this._timer = null;
                if (this._printing || !this._boardAlive() || !this.gl?.isContextLost()) return;
                this._dropContext();
                this._retried = true;
                this._acquire();
                if (!this.live) resumeWaiting();
            }, 1000);
        }
    }

    _abandonLost() {
        if (this.destroyed || this.mode !== 'lost') return;
        this._dropContext();
        this._setMode('released');
        this._refresh();
    }

    _mount() {
        // A layer can also be imported without installing the bundle.
        const core = this.window.JXG;
        if (core?.View3D && this.view instanceof core.View3D) registerPicture(core);
        const { board, view } = this, layer = this.layerIndex();
        const check = () => {
            if (this.failed) throw this.error;
            if (!this._boardAlive() || view._glLayer !== this || board.objects[view.id] !== view)
                throw Error('GL3D mount cancelled');
        };
        check();
        view.create('glpicture3d', [this], { layer, element3d: view });
        check();
    }

    // Before the surfaces are drawn only the walls are put in order.
    _syncBackdrop(camera, lines = !!this._lineClips) {
        syncBackdrop(this, camera, lines);
    }

    _restoreBackdrop() {
        clearLines(this);
        restoreBackdrop(this);
    }

    layerIndex() {
        return this.picture?.level ?? this._lastLevel ?? layerIndex(this.view);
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
    // permanent WebGL failure, this leaves the observers connected.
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
            // Preserve a lost context for native restoration unless an on-screen
            // view needs the slot of a board outside the viewport.
            const victim = active.filter((layer) =>
                !layer._printing && (layer.live || (this._onScreen && !layer._onScreen))
            ).sort(priority).pop();
            if (victim?.live && !victim._visible) victim._release();
            else if (victim && priority(this, victim) < 0) victim._waitForSlot();
            if (holders().length >= GLBudget.max) return this._waitForSlot();
        }
        this._waiting = false;
        if (this._canvasUsed) {
            const fresh = this._makeCanvas();
            if (this._host && this.canvas.parentNode) this.canvas.replaceWith(fresh);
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
            this._disconnectObservers();
        }
        this._dirty = true;
        this._setMode(mode);
        if (this.live && !this._printing) this._hideSnapshot();
        this._firstFrame();
    }

    // A suspended board may not have drawn yet. Never retry a failed
    // picture while its removal is queued.
    _firstFrame() {
        this._refresh();
        if (!this.live || this.failed || !this._dirty || this._deferOutputDraw) return;
        try {
            this.render();
        } catch (error) {
            this.picture?.fail(error);
        }
    }

    // Gives the context back (budget or offscreen timeout), showing the last frame instead.
    _release() {
        if (!this.live) return;
        const url = this.snapshot() || this.snapshotURL;
        this._dropContext();
        this._setMode('released');
        if (url) this._showSnapshot(url);
    }

    _dropContext() {
        clearTimeout(this._timer);
        this._timer = null;
        this._retried = false;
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
        this._scheduleContextTimer();
    }

    _restored() {
        if (this.destroyed || !this.gl) return;
        this._retried = false;
        let mode = this.caps && this.caps.webgl2 ? 'webgl2' : 'webgl1';
        // A restored context has no extensions enabled: WebGL 1 asks for the derivatives again
        // (the shaders' #extension line would not compile).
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
        resumeWaiting();
        this._scheduleContextTimer();
    }

    _printFrame() {
        this._prepareOutput();
        const url = this.snapshot();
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
        this.img.style.height = readCamera(this.view).pixels.height + 'px';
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

    _staleRelease() {
        return this.mode === 'released' && (this._dirty || !this.state ||
            cameraKey(this.state) !== cameraKey(this.viewState()));
    }

    // A later acquisition can change this camera or reclaim this slot.
    // Read live pixels only after all views on the board are ready.
    _exportFrame() {
        if (this._printing || this.mode === 'released') return this.img && !this.img.hidden && this.img.src;
        return this.snapshot();
    }

    // A released layer's snapshot predates offscreen camera, data and style changes.
    // Acquire for a fresh draw, or use the SVG wireframe when there is no slot.
    _prepareOutput() {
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
        if (this.live && !this._visible && !this._printing) this._scheduleContextTimer();
    }

}
