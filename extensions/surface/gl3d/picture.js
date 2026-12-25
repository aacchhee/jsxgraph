// An ordinary 2D element owns the view's drawing. In particular it is not
// marked is3D: the canvas renderer draws the projected elements, by layer.
import { requireProjection, readCamera, arrowHeads, ensureOptions, isSvg, layerIndex } from './port.js';

const owners = new WeakSet();

export function registerPicture(JXG) {
    if (owners.has(JXG)) return;
    requireProjection(JXG);
    if (JXG.elements.glpicture3d) throw Error('glpicture3d is already registered');
    JXG.Options.glpicture3d = {
        visible: true, fixed: true, highlight: false, needsRegularUpdate: true,
        withLabel: false, name: '', layer: 0
    };

    class Picture extends JXG.GeometryElement {
        constructor(board, view, layer, attrs) {
            const svg = isSvg(board), renderer = board.renderer,
                root = renderer.svgRoot || renderer.canvasRoot;
            if (!root) throw Error('GL3D needs an SVG or canvas board');
            ensureOptions(JXG, board, 'glpicture3d');
            super(board, JXG.copyAttributes(attrs, board.options, 'glpicture3d'),
                JXG.OBJECT_TYPE_IMAGE, JXG.OBJECT_CLASS_OTHER);
            this.elType = 'glpicture3d';
            this.view = view;
            this.dump = false;
            this.drawing = layer;
            this.heads = arrowHeads(view);
            this.level = this.visProp.layer;
            if (svg) {
                const node = layer.document.createElementNS(root.namespaceURI, 'foreignObject');
                node.setAttribute('width', '100%');
                node.setAttribute('height', '100%');
                node.setAttribute('aria-hidden', 'true');
                node.setAttribute('class', 'jxg-gl-layer');
                node.style.pointerEvents = 'none';
                node.appendChild(layer.canvas);
                this.rendNode = layer._host = node;
                // SVG walks a fixed length of the live object list. A draw
                // callback may remove any of its entries, including this one.
                this.flush = () => {
                    if (this.pending) this.updateRenderer(true);
                };
                board.on('update', this.flush);
            } else {
                // The canvas sort also compares the view itself. A missing
                // layer makes that comparison NaN and can disorder its neighbours.
                view.visProp.layer ??= 0;
            }
            this.observer = new layer.window.MutationObserver(() => {
                if (!board.containerObj.contains(root)) layer.destroy();
            });
            this.observer.observe(board.containerObj, { childList: true });
            board.setId(this, 'GL');
            view.objects[this.id] = this;
            layer.picture = this;
        }

        hasPoint() {
            return false;
        }

        fail(error) {
            const layer = this.drawing;
            if (!layer || layer.failed || layer.destroyed) return;
            layer._lastLevel = this.level;
            layer.failed = true;
            layer.error = error;
            // Removing objects here would splice an active board loop.
            Promise.resolve().then(() => layer.destroy());
            JXG.warn('GL3D drawing failed', error);
        }

        updateVisibility(visible) {
            super.updateVisibility(visible);
            if (!this.drawing) return this;
            // Set the numeric paint order before the canvas renderer sorts.
            // Preserve an explicit move of this element until its view moves.
            try {
                // View3D sorts faces during rendering. Return the walls to
                // their depth layer first, using this frame's camera.
                this.camera = this.rendNode && this.needsUpdate ? readCamera(this.view) : null;
                if (this.camera && this.rendNode.parentNode) this.drawing._syncBackdrop(this.camera);
                const level = layerIndex(this.view);
                if (level !== this.level) this.visProp.layer = this.level = level;
            } catch (error) {
                this.fail(error);
            }
            if (this.rendNode) this.rendNode.style.display = this.visPropCalc.visible ? 'block' : 'none';
            return this;
        }

        updateRenderer(flush = false) {
            const layer = this.drawing;
            if (!layer || layer.failed || !this.needsUpdate) return this;
            // Canvas must paint now, in its sorted position. For SVG finish
            // synchronously at the board update event, after the live loop.
            if (this.flush && this.board.inUpdate && !flush) {
                this.pending = true;
                return this;
            }
            this.pending = false;
            this.needsUpdate = false;
            try {
                if (this.rendNode) {
                    const group = this.board.renderer.layer[this.visProp.layer];
                    if (this.rendNode.parentNode !== group) {
                        let next = group.firstChild;
                        while (next?.classList?.contains('jxg-gl-layer')) next = next.nextSibling;
                        group.insertBefore(this.rendNode, next);
                    }
                }
                if (!this.visPropCalc.visible || this.board.isSuspendedUpdate) return this;
                this.heads.align();
                const camera = this.camera || readCamera(this.view);
                this.camera = null;
                if (!camera) return this;
                layer._update(camera);
                if (!this.rendNode && !layer.destroyed) {
                    // A canvas board repaints even when the cached GL frame is current.
                    if (layer.live) this.board.renderer.context.drawImage(layer.canvas, 0, 0,
                        camera.pixels.width, camera.pixels.height);
                    for (const d of layer.drawables) {
                        if (d.element?.elType === 'glsurface3d') d.element.updateRenderer();
                    }
                }
            } catch (error) {
                this.fail(error);
            }
            return this;
        }

        remove() {
            if (!this.drawing) return;
            const layer = this.drawing;
            this.drawing = null;
            this.observer.disconnect();
            if (this.flush) this.board.off('update', this.flush);
            this.heads.remove();
            delete this.view.objects[this.id];
            layer.picture = null;
            layer.destroy();
            return super.remove();
        }
    }

    JXG.registerElement('glpicture3d', (board, [view, layer], attrs) => {
        if (!layer || layer.view !== view || layer.picture) throw Error('Invalid GL3D drawing');
        return new Picture(board, view, layer, attrs);
    });
    owners.add(JXG);
}
