/**
 * Optional pictures owned by a View3D. The board has no picture list until
 * the first extension attaches. A failed picture cannot stop native drawing.
 */
import JXG from '../jxg.js';
import View3D from './view3d.js';

var extensions = Object.create(null);

/**
 * Register a lazy per-view factory. Version 1 calls attach(view, host)
 * once and expects an object with api, render(camera) and detach(reason).
 * @param {String} name Unique extension name
 * @param {Object} factory Extension descriptor with api: 1
 * @returns {Boolean} Whether registration succeeded
 */
JXG.registerView3DExtension = function (name, factory) {
    if (!name || extensions[name] || !factory || factory.api !== 1 ||
            typeof factory.attach !== 'function') {
        JXG.warn("Unsupported or duplicate View3D extension: " + name);
        return false;
    }
    extensions[name] = factory;
    return true;
};

/** @private */
function mount(entry, node, options) {
    var board = entry.view.board, renderer = board.renderer,
        container = board.containerObj, group, root, handle;

    if (!entry.live || !renderer || !container ||
            (renderer.type !== 'svg' && renderer.type !== 'canvas')) {
        return null;
    }

    function setLayer(layer) {
        var next, index;
        if (!entry.live || !root || renderer.type !== 'svg') {
            return;
        }
        index = Math.min(renderer.layer.length - 1, Math.max(0, Math.floor(layer) || 0));
        group = renderer.layer[index];
        if (root.parentNode === group) {
            return;
        }
        next = group.firstChild;
        while (next && next._viewPicture) {
            next = next.nextSibling;
        }
        group.insertBefore(root, next);
    }

    if (renderer.type === 'svg') {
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
        container.insertBefore(node, container.firstChild);
        if (!renderer._pictureNotice) {
            renderer._pictureNotice = true;
            JXG.warn("Canvas board exports omit View3D pictures.");
        }
    }

    handle = {
        setLayer: setLayer,
        remove: function () {
            if (root) {
                root.remove();
                entry.mounts.splice(entry.mounts.indexOf(handle), 1);
                root = null;
            }
        },
        node: function () { return root; },
        exportNode: options.exportNode
    };
    entry.mounts.push(handle);
    return handle;
}

/** @private */
function release(entry, reason, error) {
    var board = entry.view.board, list = board._viewPictures;

    if (!entry.live) {
        return;
    }
    entry.live = false;
    list.entries.splice(list.entries.indexOf(entry), 1);
    if (entry.frame) {
        entry.win.cancelAnimationFrame(entry.frame);
    }
    try {
        if (entry.instance && entry.instance.detach) {
            entry.instance.detach(reason);
        }
    } catch (err) {
        error = error || err;
    }
    entry.mounts.slice().forEach(function (m) { m.remove(); });
    if (error) {
        JXG.warn("View3D extension " + entry.name + ": " + error);
    }
    if (!list.entries.length) {
        delete board._viewPictures;
        delete board.renderer._viewPictures;
        if (board.containerObj && board.containerObj._viewPictures === list) {
            delete board.containerObj._viewPictures;
        }
    }
}

/** @private */
function render(entry) {
    var camera;
    if (entry.live && entry.instance && entry.instance.render && !entry.drawing) {
        try {
            entry.drawing = true;
            camera = entry.view.camera();
            if (camera) {
                entry.instance.render(camera);
            }
        } catch (err) {
            release(entry, 'error', err);
        } finally {
            entry.drawing = false;
        }
    }
}

/**
 * Gather contributions while every live node is still in the document.
 * Never leave a substitute mounted across an asynchronous boundary.
 * @private
 */
function capture(board, list, ignoreTexts, mayWait) {
    var frames = [], waiting = [], renderer = board.renderer, i, entry;

    function collect(mount, view) {
        var result, frame = {mount: mount, node: null};

        function missing() {
            if (!mount.warned) {
                mount.warned = true;
                JXG.warn("View3D picture missing from export.");
            }
        }

        if (!mount.node() || !mount.node().parentNode) {
            return;
        }
        frames.push(frame);
        if (!mount.exportNode) {
            missing();
            return;
        }
        try {
            result = mount.exportNode({
                camera: view.camera(), width: board.canvasWidth,
                height: board.canvasHeight, mayWait: mayWait
            });
            if (result && typeof result.then === 'function') {
                if (mayWait) {
                    waiting.push(Promise.resolve(result).then(function (node) {
                        frame.node = node;
                    }, missing));
                } else {
                    missing();
                    Promise.resolve(result).catch(missing);
                }
            } else {
                frame.node = result;
            }
        } catch (err) {
            missing();
        }
    }

    function serialize() {
        var swaps = [];
        try {
            list.exporting = true;
            frames.forEach(function (frame) {
                var root = frame.mount.node(), replacement;
                if (root && root.parentNode) {
                    replacement = frame.node || root.ownerDocument.createTextNode('');
                    root.parentNode.replaceChild(replacement, root);
                    swaps.push([root, replacement]);
                }
            });
            return renderer.dumpToDataURI(ignoreTexts);
        } finally {
            swaps.forEach(function (pair) {
                if (pair[1].parentNode) {
                    pair[1].parentNode.replaceChild(pair[0], pair[1]);
                }
            });
            list.exporting = false;
        }
    }

    // A contribution may wake a second view through a mode listener.
    // Collect that picture too before serializing any part of the SVG.
    for (i = 0; i < list.entries.length; i++) {
        entry = list.entries[i];
        entry.mounts.slice().forEach(function (m) { collect(m, entry.view); });
    }
    return waiting.length ? Promise.all(waiting).then(serialize) : serialize();
}

/** @private */
function pictures(board) {
    var list = {
        entries: [],
        creating: 0,
        capture: function (ignoreTexts, mayWait) {
            return capture(board, list, ignoreTexts, mayWait);
        },
        render: function () {
            list.entries.slice().forEach(render);
        },
        end: function (reason, view, previous) {
            list.entries.slice().forEach(function (entry) {
                if ((!view || entry.view === view) && (!previous || previous.indexOf(entry) < 0)) {
                    if (reason === 'board' || reason === 'reuse') {
                        entry.view._picturesEnded = true;
                    }
                    release(entry, reason);
                }
            });
        }
    };

    board._viewPictures = list;
    board.renderer._viewPictures = list;
    if (board.containerObj) {
        board.containerObj._viewPictures = list;
    }
    return list;
}

/**
 * Return the extension's public API, or null if absent. The host supplies
 * camera(), mount(node, {layer, exportNode}) and requestRender(). A mount
 * may return an SVG node or null from exportNode({camera, width, height,
 * mayWait}). A promise is accepted only when mayWait is true. The mount
 * returns setLayer(index) and remove(), or null without a renderer. SVG
 * pictures precede marks in their layer. Canvas boards put them below the
 * drawing canvas and omit them from exports. Detach reasons are view,
 * board, reuse, creation and error. The host is inert after detach.
 * @param {String} name Registered extension name
 * @returns {Object|null} The API returned by the factory
 */
View3D.prototype.extension = function (name) {
    var board = this.board, list, i, entry, host;

    if (!extensions[name] || !board.renderer || this._picturesEnded) {
        return null;
    }
    list = board._viewPictures || pictures(board);
    for (i = 0; i < list.entries.length; i++) {
        entry = list.entries[i];
        if (entry.view === this && entry.name === name) {
            return entry.instance && entry.instance.api || null;
        }
    }
    entry = {view: this, name: name, live: true, mounts: []};
    list.entries.push(entry);
    host = {
        camera: function () {
            return entry.live ? entry.view.camera() : null;
        },
        mount: function (node, options) {
            return mount(entry, node, options || {});
        },
        requestRender: function () {
            if (entry.live && !entry.frame && board.containerObj) {
                entry.win = board.containerObj.ownerDocument.defaultView;
                entry.frame = entry.win.requestAnimationFrame(function () {
                    entry.frame = null;
                    render(entry);
                });
            }
        }
    };
    try {
        entry.instance = extensions[name].attach(this, host);
        return entry.instance && entry.instance.api || null;
    } catch (err) {
        release(entry, 'error', err);
        return null;
    }
};
