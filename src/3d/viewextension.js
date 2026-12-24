/**
 * Optional pictures in a View3D. Only a renderer with active extensions
 * retains a list. All resources owned by a picture end with its view.
 */
import JXG from '../jxg.js';
import View3D from './view3d.js';

var factories = Object.create(null);

/**
 * Register a named factory for {@link JXG.View3D#extension}. Registration
 * neither activates a view nor selects a renderer. Names are unique.
 * @param {String} name Extension name
 * @param {Object} factory An object with api: 1 and attach(view, host).
 * @returns {Boolean} False for duplicate names or unsupported factories.
 */
JXG.registerView3DExtension = function (name, factory) {
    if (typeof name !== "string" || !name || factories[name] || !factory ||
        factory.api !== 1 || typeof factory.attach !== "function") {
        JXG.warn("Unsupported or duplicate View3D extension.");
        return false;
    }
    factories[name] = factory;
    return true;
};

/** @private */
function mount(entry, node, options) {
    var board = entry.view.board, renderer = board.renderer, container = board.containerObj,
        root, handle;

    function setLayer(layer) {
        var group, next;
        if (root && renderer.type === "svg") {
            group = renderer.layer[Math.max(0, Math.min(renderer.layer.length - 1, Math.floor(layer) || 0))];
            if (root.parentNode !== group) {
                next = group.firstChild;
                while (next && next._viewPicture) {
                    next = next.nextSibling;
                }
                group.insertBefore(root, next);
            }
        }
    }

    if (!entry.live || !container || !renderer || (renderer.type !== "svg" && renderer.type !== "canvas")) {
        return null;
    }
    if (renderer.type === "svg") {
        root = container.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
        root._viewPicture = true;
        root.setAttribute('width', '100%');
        root.setAttribute('height', '100%');
        root.setAttribute('aria-hidden', 'true');
        root.style.pointerEvents = 'none';
        root.appendChild(node);
        setLayer(options.layer);
    } else {
        root = node;
        root.style.position = "absolute";
        root.style.left = root.style.top = "0";
        root.style.pointerEvents = "none";
        if (!renderer.canvasRoot.style.position) {
            renderer.canvasRoot.style.position = "relative";
            entry.list.positioned = true;
        }
        container.insertBefore(node, container.firstChild);
        if (!renderer._pictureNotice) {
            renderer._pictureNotice = true;
            JXG.warn("Canvas board exports omit View3D pictures.");
        }
    }
    // Inserting a custom element can synchronously call host.release().
    if (!entry.live) {
        if (root.parentNode) {
            root.parentNode.removeChild(root);
        }
        return null;
    }
    handle = {
        node: function () { return root; },
        exportOptions: options,
        setLayer: setLayer,
        remove: function () {
            if (root) {
                var node = root;
                root = null;
                entry.mounts.splice(entry.mounts.indexOf(handle), 1);
                if (node.parentNode) {
                    node.parentNode.removeChild(node);
                }
                if (handle.pending) {
                    handle.pending.forEach(function (finish) { finish(null); });
                }
            }
        }
    };
    entry.mounts.push(handle);
    return handle;
}

/** @private */
function exportPicture(view, handle, mayWait) {
    var board = view.board, exportNode, result, finish;

    function missing() {
        if (!handle.warned) {
            handle.warned = true;
            JXG.warn("View3D picture omitted from export.");
        }
        return null;
    }

    function copy(node) {
        if (!handle.node() || node === null) {
            return null;
        }
        if (node && node.namespaceURI === "http://www.w3.org/2000/svg" && node.nodeType === 1) {
            return board.containerObj.ownerDocument.importNode(node, true);
        }
        return missing();
    }

    if (handle.exporting || !handle.node()) {
        return null;
    }
    try {
        handle.exporting = true;
        exportNode = handle.exportOptions.exportNode;
        if (typeof exportNode !== "function") {
            return missing();
        }
        result = exportNode({
            camera: view.camera(), width: board.canvasWidth, height: board.canvasHeight, mayWait: mayWait
        });
        if (result && typeof result.then === "function") {
            if (!mayWait || !handle.node()) {
                result.then(null, function () {});
                return missing();
            }
            // A removed picture must not hold up an export, even if its
            // own promise never settles.
            handle.pending = handle.pending || new Set();
            return new Promise(function (resolve, reject) {
                finish = resolve;
                handle.pending.add(finish);
                Promise.resolve(result).then(resolve, reject);
            }).then(copy).catch(missing).then(function (node) {
                handle.pending.delete(finish);
                return node;
            });
        }
        return copy(result);
    } catch (err) {
        return missing();
    } finally {
        handle.exporting = false;
    }
}

// Collect while every live picture is still mounted. Replace only in this
// export's copy, preserving SVG paint order across concurrent requests.
function capture(list, mayWait) {
    var frames = new Map();
    list.entries.slice().forEach(function (entry) {
        entry.mounts.slice().forEach(function (handle) {
            frames.set(handle.node(), exportPicture(entry.view, handle, mayWait));
        });
    });
    return function (root, encode) {
        var copy = root.cloneNode(true), slots = copy.querySelectorAll("foreignObject"),
            waiting = [];
        root.querySelectorAll("foreignObject").forEach(function (node, i) {
            var frame = frames.get(node);
            function replace(image) {
                if (image) {
                    slots[i].parentNode.replaceChild(image, slots[i]);
                } else {
                    slots[i].remove();
                }
            }
            if (node._viewPicture) {
                if (frame && typeof frame.then === "function") {
                    waiting.push(frame.then(replace));
                } else {
                    replace(frame);
                }
            }
        });
        return waiting.length ? Promise.all(waiting).then(function () { return encode(copy); }) : encode(copy);
    };
}

/** @private */
function release(entry, reason) {
    var list = entry.list, renderer = entry.view.board.renderer;

    if (!entry.live) {
        return;
    }
    entry.live = false;
    entry.reason = reason;
    list.entries.splice(list.entries.indexOf(entry), 1);
    if (entry.frame !== null) {
        entry.win.cancelAnimationFrame(entry.frame);
    }
    try {
        if (entry.instance && entry.instance.detach) {
            entry.instance.detach(reason);
        }
    } catch (err) {
        reason = "error";
    }
    entry.mounts.slice().forEach(function (m) { m.remove(); });
    if (!list.entries.length) {
        if (list.observer) {
            list.observer.disconnect();
        }
        if (renderer && renderer._viewPictures === list) {
            if (list.positioned) {
                renderer.canvasRoot.style.position = "";
            }
            if (renderer.type === "svg") {
                renderer._canDetachSVG = true;
            }
            delete renderer._viewPictures;
        }
    }
    if (reason === "error") {
        JXG.warn("View3D extension " + entry.name + " failed.");
    }
}

/** @private */
function draw(entry) {
    var camera;
    if (!entry.live || !entry.instance || entry.drawing || entry.view.board.isSuspendedUpdate) {
        return;
    }
    try {
        entry.drawing = true;
        camera = entry.view.camera();
        if (camera && entry.instance.render) {
            entry.instance.render(camera);
        }
    } catch (err) {
        release(entry, "error");
    } finally {
        entry.drawing = false;
    }
}

/** @private */
function pictures(board) {
    var container = board.containerObj, win = container && container.ownerDocument.defaultView,
        root = board.renderer.svgRoot || board.renderer.canvasRoot,
        list = {
            entries: [],
            capture: function (mayWait) { return capture(list, mayWait); },
            next: 0,
            render: function () {
                if (!list.drawing && !board._creatingElement && !board.isSuspendedUpdate) {
                    list.drawing = true;
                    try {
                        list.entries.slice().forEach(draw);
                    } finally {
                        list.drawing = false;
                    }
                }
            },
            end: function (reason, view, start) {
                if (reason === "board" || reason === "reuse" || reason === "container") {
                    board.renderer._picturesEnded = reason;
                }
                list.entries.slice().forEach(function (entry) {
                    if ((!view || view === entry.view) && entry.id >= (start || 0)) {
                        release(entry, reason);
                    }
                });
            }
        };

    // A page may empty the container without calling freeBoard. A temporary
    // detach for layout or printing ends before this notification.
    if (win && win.MutationObserver) {
        list.observer = new win.MutationObserver(function () {
            if (root && !container.contains(root)) {
                list.end("container");
                return;
            }
            list.entries.slice().forEach(function (entry) {
                if (entry.mounts.some(function (m) { return !container.contains(m.node()); })) {
                    release(entry, "container");
                }
            });
        });
        list.observer.observe(container, {childList: true});
    }
    // Mounted widgets can replace their container during redraw. Keep
    // the SVG attached until the last picture has been released.
    if (board.renderer.type === "svg") {
        board.renderer._canDetachSVG = false;
    }
    board.renderer._viewPictures = list;
    return list;
}

/**
 * Attach a registered picture on first use. Each view owns one instance per
 * name. The factory returns {api, render(camera), detach(reason)}. The API
 * belongs to the extension. Rendering is synchronous and a failing instance
 * is detached. The extension must release its own resources in detach.
 *
 * host.camera() reads the projection. host.mount(node, {layer, exportNode}) returns
 * {node(), setLayer(index), remove()} or null without a drawing container.
 * SVG pictures precede ordinary marks in that layer. Canvas boards place
 * pictures behind the drawing canvas.
 *
 * For an SVG board, exportNode({camera, width, height, mayWait}) supplies
 * an SVG element to copy into the same layer, or null to omit the picture.
 * Width and height are board dimensions in CSS pixels. dumpToDataURI is
 * synchronous and skips promises. When mayWait is true, dumpToCanvas and
 * screenshot can also accept a promise. Removing the mount ends the wait.
 * Missing or failing callbacks omit only that picture and warn once per mount.
 *
 * host.requestRender() coalesces requests until the next frame.
 * host.release() ends this instance. Detach reasons
 * are release, view, board, reuse, container, creation and error.
 *
 * Example: draw the projected origin on a transparent canvas. The CSS
 * coordinates and the intrinsic canvas size use the same units here.
 * <pre>
 * JXG.registerView3DExtension("origin", {
 *     api: 1,
 *     attach: function (view, host) {
 *         var canvas = document.createElement("canvas");
 *         host.mount(canvas, {layer: 2});
 *         return {
 *             render: function (camera) {
 *                 var p = camera.pixels, m = camera.matrix, w = m[0][0];
 *                 canvas.width = p.width;
 *                 canvas.height = p.height;
 *                 if (w > 0) {
 *                     canvas.getContext("2d").fillRect(p.originX + p.unitX * m[1][0] / w,
 *                         p.originY - p.unitY * m[2][0] / w, 4, 4);
 *                 }
 *             }
 *         };
 *     }
 * });
 * view.extension("origin");
 * view.board.update();
 * </pre>
 * @param {String} name Registered extension name
 * @returns {Object|null} The extension API, or null if unavailable
 */
View3D.prototype.extension = function (name) {
    var board = this.board, renderer = board.renderer, root, list, i, entry, host;

    if (!renderer || renderer._picturesEnded || this._removed || !factories[name]) {
        return null;
    }
    root = renderer.svgRoot || renderer.canvasRoot;
    if (root && board.containerObj && !board.containerObj.contains(root) &&
            !(board.inUpdate && board.attr.minimizereflow === "svg")) {
        return null;
    }
    list = renderer._viewPictures || pictures(board);
    for (i = 0; i < list.entries.length; i++) {
        entry = list.entries[i];
        if (entry.view === this && entry.name === name) {
            return entry.instance && entry.instance.api || null;
        }
    }
    entry = {id: list.next++, list: list, view: this, name: name, live: true, mounts: [], frame: null};
    list.entries.push(entry);
    host = {
        camera: function () { return entry.live ? entry.view.camera() : null; },
        mount: function (node, options) { return mount(entry, node, options || {}); },
        release: function () { release(entry, "release"); },
        requestRender: function () {
            var container = entry.view.board.containerObj;
            if (entry.live && entry.frame === null && container) {
                entry.win = container.ownerDocument.defaultView;
                entry.frame = entry.win.requestAnimationFrame(function () {
                    entry.frame = null;
                    draw(entry);
                });
            }
        }
    };
    try {
        entry.instance = factories[name].attach(this, host);
        if (!entry.instance) {
            release(entry, "error");
        } else if (!entry.live && entry.instance.detach) {
            entry.instance.detach(entry.reason);
        }
        return entry.live && entry.instance.api || null;
    } catch (err) {
        release(entry, "error");
        return null;
    }
};
