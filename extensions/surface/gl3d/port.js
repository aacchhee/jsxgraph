/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Keep the projection, box options and glider delegation together. The
// rest of the renderer consumes snapshots, never a pending transformation.
export function requireProjection(JXG) {
    if (!JXG.View3D?.prototype.camera || !JXG.View3D.prototype.getDisplayScale || !JXG.registerElement)
        throw Error('GL3D requires View3D.camera(), getDisplayScale() and element registration');
}

export const readCamera = (view) => view.camera?.();
const scaleOf = (view) => view.getDisplayScale?.() ?? [1, 1, 1];
export const fitBox = (opts) => ({ boxAspect: opts.boxAspect ?? false, fitIsotropic: true });

export function projectWorld(JXG, target, q, params) {
    return JXG.Math.Geometry.projectCoordsToParametric([1, q[0], q[1], q[2]], target, 2, params);
}

export function projectScreen(JXG, target, point, params, cyclic) {
    return JXG.GeometryElement3D.prototype.projectScreenCoords.call(target, point, params, cyclic);
}

// The only GL3D module that knows how core elements are constructed,
// how their projected children are linked, and how native decorations are
// ordered. The drawing element lives in picture.js.

export const projected = (el) => el?.element2D;
export function setProjected(el, child) {
    el.element2D = child;
    return child;
}
export const projectionLink = (owner) => ({ element3d: owner });
export const setValue = (el, k, value) => el._set(k, value);
export const suspended = (board) => board.isSuspendedUpdate;
export const updating = (board) => board.inUpdate;
export const active = (board) => !!board.renderer;
export const isSvg = (board) => !!board.renderer?.svgRoot;
export const headData = (curve) => curve.board.renderer.getArrowHeadData(curve, curve.evalVisProp('strokewidth'), '');

// A highlighted marker can change size between board updates.
export const onArrowSize = (curve, align) => curve.on('arrowsized', align);

// One synchronous export per renderer. Register only while it has pictures.
const exportGroups = new WeakMap();

export function exportPicture(picture, layer) {
    const { board, rendNode, id } = picture, exporters = board.renderer.svgExporters;
    if (!rendNode || !exporters) return;
    rendNode.setAttribute('data-jxg-picture', id);
    if (!exportGroups.has(exporters)) {
        const pictures = new Map(), prepare = () => preparePictures(pictures);
        exportGroups.set(exporters, { pictures, prepare });
        exporters.add(prepare);
    }
    const { pictures, prepare } = exportGroups.get(exporters);
    pictures.set(id, layer);
    return () => {
        pictures.delete(id);
        if (pictures.size) return;
        exporters.delete(prepare);
        exportGroups.delete(exporters);
    };
}

function preparePictures(pictures) {
    const prepared = new Set();
    // Acquisition can reveal an earlier picture, or turn it after its slot
    // was reclaimed. Revisit those once, without cycling through the budget.
    for (let pass = 0; pass < 2; pass++) {
        for (const layer of pictures.values()) {
            if (!layer.picture.visPropCalc.visible || layer._printing) continue;
            if (prepared.has(layer) && !layer._staleRelease()) continue;
            prepared.add(layer);
            layer._prepareOutput();
        }
    }
    // An update listener cannot start another board update. Bring just the
    // fallback paths up to date before copying them.
    for (const layer of pictures.values()) {
        if (updating(layer.board) && (layer.mode === 'cpu' || layer.mode === 'lost')) {
            for (const { element } of layer.drawables) {
                if (element?.elType === 'glsurface3d') element.element2D.fullUpdate();
            }
        }
    }
    return (copy) => {
        for (const host of copy.querySelectorAll('[data-jxg-picture]')) {
            const layer = pictures.get(host.getAttribute('data-jxg-picture'));
            if (!layer) continue;
            const url = layer.picture.visPropCalc.visible && layer._exportFrame();
            if (!url) {
                // SVG queues style changes on live paths. A synchronous copy
                // needs the current wire opacity before that timer runs.
                for (const { element } of layer.drawables) {
                    if (element?.elType !== 'glsurface3d' || !element._wireOn) continue;
                    const wire = element.element2D;
                    copy.getElementById(wire.rendNode.id)?.setAttribute('stroke-opacity', wire.evalVisProp('strokeopacity'));
                }
                host.remove();
                continue;
            }
            const image = copy.ownerDocument.createElementNS(SVGNS, 'image');
            image.setAttribute('width', layer.board.canvasWidth);
            image.setAttribute('height', layer.board.canvasHeight);
            image.setAttribute('preserveAspectRatio', 'none');
            image.setAttribute('href', url);
            host.replaceWith(image);
        }
    };
}

export const moveLayer = (el, level) => el.board.renderer.setLayer(el, level);
export const samplesOf = (el) => el.points || [];
export const hasData = (el) => el.dataX || Array.isArray(el._X);
export function endsOf(el) {
    const e = el.endpoints;
    if (e?.[0] && e[1]) return [e[0].coords, e[1].coords];
    if (typeof el.getPointCoords === 'function') {
        try {
            return [el.getPointCoords(0), el.getPointCoords(1)];
        } catch {
            return [];
        }
    }
    return [];
}

// Axis lettering uses the horizontal direction before box scaling. The
// projected horizontal row also contains a viewport offset in perspective.
export const rotation = (view) => view.matrix3DRot;
export function eyeDistance(view) {
    return view.projectionType === 'central' && typeof view.getCameraDistance === 'function'
        ? Number(view.getCameraDistance()) || 1 : 1;
}

export function layerIndex(view) {
    const groups = view.board.renderer.layer,
        level = Number(view.evalVisProp?.('webgllayer'));
    return Number.isFinite(level) ? Math.max(0, Math.min(groups ? groups.length - 1 : Infinity, Math.floor(level))) : 0;
}

const copyRows = (m) => (m ? m.map((row) => Array.from(row)) : null);

/**
 * A plain-data snapshot of everything the GL matrix depends on.
 * `displayScale = view.getDisplayScale?.() ?? [1, 1, 1]`.
 * `dpr = min(2, devicePixelRatio)` of the container's window (1 without a window): the
 * backing-store ratio of the GL canvas. It is part of the camera key, not of the matrix.
 * @param {object} view a JXG.View3D after at least one update
 * @returns {object} ViewState
 */
export function viewState(view, camera = readCamera(view), includeBounds = true) {
    if (camera) {
        const { pixels, matrix, projection, box } = camera,
            bounds = includeBounds && dataBoundsOf(view),
            dpr = Number(view.board.containerObj?.ownerDocument?.defaultView?.devicePixelRatio) || 1;
        // The snapshot has already incorporated the viewport. Keep accepting
        // recorded ViewState inputs in the independent projection functions.
        return {
            projection, matrix3D: matrix, matrix3DRotShift: matrix,
            viewPortTransform: null, bbox3D: box, displayScale: scaleOf(view),
            ...(bounds ? { dataBounds: copyRows(bounds) } : {}),
            W: pixels.width, H: pixels.height, ox: pixels.originX, oy: pixels.originY,
            unitX: pixels.unitX, unitY: pixels.unitY, dpr: Math.min(2, dpr)
        };
    }
    // Plain camera fixtures and views whose first update is still pending.
    const board = view.board,
        win = board?.containerObj?.ownerDocument?.defaultView,
        central = String(view.projectionType).toLowerCase() === 'central',
        scale = scaleOf(view),
        dpr = Number(win?.devicePixelRatio) || 1,
        bounds = includeBounds && dataBoundsOf(view);
    return {
        projection: central ? 'central' : 'parallel',
        matrix3D: copyRows(view.matrix3D),
        matrix3DRotShift: copyRows(view.matrix3DRotShift),
        viewPortTransform: central ? copyRows(view.viewPortTransform) : null,
        bbox3D: copyRows(view.bbox3D),
        // The drawn GL data may leave the box (an explicit box smaller than a surface, no zClip):
        // the depth range covers it too (see depthRadius). Absent without a layer or data.
        ...(bounds ? { dataBounds: copyRows(bounds) } : {}),
        displayScale: Array.from(scale, Number),
        W: board.canvasWidth,
        H: board.canvasHeight,
        ox: board.origin.scrCoords[1],
        oy: board.origin.scrCoords[2],
        unitX: board.unitX,
        unitY: board.unitY,
        dpr: Math.min(2, dpr)
    };
}

// The union of the layer's drawn data bounds (GLLayer.dataBounds), read off the view; null when
// there is none. Plain field access only: this module stays free of JXG and WebGL.
function dataBoundsOf(view) {
    const layer = view?._glLayer;
    if (!layer || layer.destroyed || typeof layer.dataBounds !== 'function') return null;
    const b = layer.dataBounds();
    return Array.isArray(b) && b.length === 3 && b.every((r) => r && Number.isFinite(r[0]) && Number.isFinite(r[1])) ? b : null;
}

const flat = (m) => (m ? m.map((row) => Array.from(row).join(',')).join(';') : '-');

/**
 * A string that changes iff any ViewState number (or `extra`) changes. Numbers are written
 * with JavaScript's shortest round-trip form, so no two different values collide.
 * @param {object} state ViewState
 * @param {string} [extra] e.g. a data version
 * @returns {string}
 */
export function cameraKey(state, extra = '') {
    const s = state;
    return [
        s.projection,
        flat(s.matrix3D),
        flat(s.matrix3DRotShift),
        flat(s.viewPortTransform),
        flat(s.bbox3D),
        flat(s.dataBounds),
        Array.from(s.displayScale || [1, 1, 1]).join(','),
        [s.W, s.H, s.ox, s.oy, s.unitX, s.unitY, s.dpr].join(','),
        String(extra)
    ].join('|');
}

export function projectionRows(state) {
    return {
        M: state.matrix3D, D: state.matrix3DRotShift[3], V: state.viewPortTransform,
        ux: state.unitX, uy: state.unitY
    };
}

export function boardPoint(camera, x, y) {
    const p = camera.pixels;
    return [p.originX + p.unitX * x, p.originY - p.unitY * y];
}

/**
 * Board options for an element type registered after the board was created: copies JXG.Options[type] into board.options once.
 */
export function ensureOptions(JXG, board, type) {
    if (board.options && !board.options[type] && JXG.Options[type]) board.options[type] = JXG.deepCopy(JXG.Options[type]);
}

/**
 * A GL3D element owns its renderer settings. Keep the usual SVG attributes on the
 * core path, but read the 3D values (including callbacks) for the keys in `own`.
 * An element with no hook curve, such as contour3d, owns all of its attributes.
 */
export function defineElement(JXG, Ctor, own, proto) {
    const keys = new Set(own);
    Ctor.prototype = new JXG.GeometryElement();
    JXG.copyPrototypeMethods(Ctor, JXG.GeometryElement3D, 'constructor3D');
    const { getAttribute: get, getAttributes: getAll } = Ctor.prototype;
    JXG.extend(Ctor.prototype, {
        getAttribute(key) {
            key = key.toLowerCase();
            if (!this.element2D || keys.has(key)) return this.visProp[key];
            return get.call(this, key);
        },

        getAttributes() {
            if (!this.element2D) return JXG.GeometryElement.prototype.getAttributes.call(this);
            const attrs = getAll.call(this);
            for (const key of keys) attrs[key] = JXG.deepCopy(this.visProp[key]);
            return attrs;
        },

        setAttribute(...args) {
            return setOwnAttributes(this, args, keys);
        },

        ...proto
    });
    return Ctor;
}

/**
 * Apply the whole edit before updating the board. Calling the stock 3D setter
 * for the remaining keys would forward the same object once per key.
 */
export function setOwnAttributes(el, args, own) {
    const attrs = {},
        rest = {};
    for (const arg of args) {
        if (typeof arg === 'string') {
            const i = arg.indexOf(':');
            if (i > 0) attrs[arg.slice(0, i).trim()] = arg.slice(i + 1).trim();
        } else if (Array.isArray(arg)) attrs[arg[0]] = arg[1];
        else if (arg && typeof arg === 'object') Object.assign(attrs, arg);
    }
    for (const [k, raw] of Object.entries(attrs)) {
        const key = k.replace(/\s+/g, '').toLowerCase(),
            // Match GeometryElement.setAttribute for the string form "visible: false".
            value = key === 'visible' && (raw === 'false' || raw === 'true') ? raw === 'true' : raw;
        el._set(key, value);
        // The hook and the drawable both use visibility. The hook may initially
        // contain a wrapper around the 3D predicate, so read back the original.
        if (el.element2D && (key === 'visible' || !own.has(key))) rest[k] = value;
    }
    if (Object.keys(rest).length) el.element2D.setAttribute(rest);
    else if (!el.board.isSuspendedUpdate && Object.keys(attrs).length) el.board.update();
    return el;
}

/** Base constructor body of a 3D element. */
export function construct3D(JXG, el, view, attr, type, elType) {
    el.constructor(view.board, attr, type, JXG.OBJECT_CLASS_3D);
    el.constructor3D(view, elType);
    el.board.finalizeAdding(el);
}

/**
 * Core registers the element by name and id before evaluating its attributes. If setup
 * fails, release only this drawable and its hook, including a partially created curve.
 */
export function constructDrawable(JXG, el, view, attr, type, setup) {
    const board = view.board,
        previous = view._glLayer,
        boardObject = board.objects[attr.id],
        viewObject = view.objects[attr.id],
        boardName = board.elementsByName[attr.name],
        viewName = view.elementsByName[attr.name];
    previous?.checkCapacity();

    function rollback(error) {
        const layer = view._glLayer;
        if (layer && el.drawable) layer.remove(el.drawable);
        if (layer && layer !== previous && !layer.count) layer.destroy();
        el.layer = null;
        if (view.elementsByName[el.name] === el) delete view.elementsByName[el.name];
        if (board.elementsByName[el.name] === el) delete board.elementsByName[el.name];
        const registered = view.objects[el.id] === el,
            resume = registered && !board.isSuspendedUpdate && !board.inUpdate;
        // Curve construction can throw between board.setId and el.addChild.
        if (registered && !el.element2D) {
            const hook = board.objectsList.find((o) => o.visProp?.element3d === el);
            if (hook) {
                el.element2D = hook;
                el.addChild(hook);
            }
        }
        // removeObject updates the board. A dependent element may look up
        // the old surface by name or id as soon as that update starts.
        if (resume) board.suspendUpdate();
        try {
            if (registered) view.removeObject(el);
        } finally {
            if (boardObject) board.objects[attr.id] = boardObject;
            if (viewObject) view.objects[attr.id] = viewObject;
            if (boardName) board.elementsByName[attr.name] = boardName;
            if (viewName) view.elementsByName[attr.name] = viewName;
            if (resume) board.unsuspendUpdate();
        }
        throw error;
    }

    try {
        construct3D(JXG, el, view, attr, JXG.OBJECT_TYPE_SURFACE3D ?? 0, type);
        setup(el);
    } catch (error) {
        rollback(error);
    }
    // Board.create finishes construction with one fullUpdate outside the element factory.
    el.fullUpdate = function (...args) {
        delete el.fullUpdate;
        try {
            return el.fullUpdate(...args);
        } catch (error) {
            rollback(error);
        }
    };
    return el;
}

/**
 * Creates a 2D helper element of a 3D element: `element3d` makes it re-run while the view
 * rotates. It becomes a child of `el` (removed with it).
 */
export function child2D(view, el, type, parents, attrs) {
    const a = { ...attrs, element3d: el, id: null };
    if (!('name' in a)) a.name = '';
    const e = view.create(type, parents, a);
    e.view = view;
    e.dump = false;
    el.addChild(e);
    el.inherits.push(e);
    e.setParents(el);
    return e;
}

// A native curve has its own sampler. Let it finish before the helper
// computes the visible runs using the same 2D curve settings. Only the plot
// data are copied back, preserving the original element and its callbacks.
export function projectRuns(owner, path, hidden) {
    const curve = projected(owner),
        helper = hidden || child2D(owner.view, owner, 'curve', [[], []], { visible: false }),
        write = helper.updateDataArray;
    helper.updateDataArray = function () {
        path.updateCurve();
        curve.dataX = path.dataX;
        curve.dataY = path.dataY;
        curve.points = path.points;
        curve.numberPoints = path.numberPoints;
        write.call(this);
    };
}

const SVGNS = 'http://www.w3.org/2000/svg';
// Rear planes are made of individually depth-sorted SVG faces in the
// same layer as ordinary lines. Move only the view's own decorations,
// leaving the canvas and all author-selected layers in place.
export function syncBackdrop(layer, camera, geometric = false) {
    const axes = layer.view.defaultAxes;
    if (!layer._host || !axes) return;
    const active = (layer.live || layer.mode === 'released') &&
        layer.drawables.some((d) => d.kind === 'surface' && d.visible !== false);
    if (!active) return restoreBackdrop(layer);
    const { projection, matrix: [w, , , depth], box } = camera;
    // In central projection the eye is r * depth / scale² from the centre.
    // A wall is behind the surface when the eye is inside its half-space.
    const scale = scaleOf(layer.view),
        central = projection === 'central',
        r = central ? w[0] + box.reduce((d, [a, b], i) => d + w[i + 1] * (a + b) / 2, 0) : 1;
    const behind = ['x', 'y', 'z'].filter((_, i) => {
        const half = (box[i][1] - box[i][0]) / 2;
        const side = Math.sign(half) || 1;
        return side * depth[i + 1] > (central ? -Math.abs(half) * scale[i] ** 2 / r : 0);
    }).join('');
    if (layer._backdrop?.behind === behind && layer._backdrop.geometric === geometric) return;
    restoreBackdrop(layer);

    const group = layer.document.createElementNS(SVGNS, 'g'),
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
            attr = layer.view.visProp[name.toLowerCase()] || {};
        if (!plane || attr.layer !== undefined) continue;
        move(plane, 0);
        if (attr.polyhedron?.layer === undefined) {
            for (const face of plane.polyhedron?.faces || []) move(face, 12);
        }
        if (attr.mesh3d?.layer === undefined) move(plane.mesh3d, 1);
    }
    for (const [name, axis] of Object.entries(axes)) {
        if (geometric && ['xAxis', 'yAxis', 'zAxis'].includes(name)) continue;
        if (!name.endsWith('Axis') || name.includes('Front')) continue;
        if (layer.view.visProp[name.toLowerCase()]?.layer === undefined) move(axis, 12);
    }
    layer.board.renderer.layer[0].before(group);
    layer._backdrop = { group, moved, behind, geometric };
}

export function restoreBackdrop(layer) {
    if (!layer._backdrop) return;
    const { group, moved } = layer._backdrop;
    for (const [el, level] of moved) {
        // setAttribute({layer}) or removal may already have moved it out.
        const node = el.rendNode, clipGroup = layer._lineClips?.get(node)?.group;
        if (node?.parentNode !== group &&
            !(clipGroup && node?.parentNode === clipGroup && clipGroup.parentNode === group)) continue;
        el.visProp.layer = level;
        layer.board.renderer.setLayer(el, level);
    }
    group.remove();
    layer._backdrop = null;
}
