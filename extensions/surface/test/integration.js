/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global describe, it, beforeAll, afterAll, beforeEach, afterEach, expect */
// Keep a second JSXGraph namespace free of new registrations and view methods.
describe("GL3D in View3D", function () {
    let frame, jxg, gl3d, board, view;

    beforeAll(async function () {
        frame = document.createElement("iframe");
        frame.width = "440";
        frame.height = "400";
        frame.style.cssText = "position:fixed;top:0;left:0";
        const loaded = new Promise(function (resolve) {
            frame.onload = resolve;
        });
        frame.srcdoc = `<!doctype html>
            <style>#board, #stock {width:400px;height:360px;position:relative}</style>
            <div id="board"></div><div id="stock"></div>
            <script src="/distrib/jsxgraphsrc.js"></script>
            <script type="module">
                import { install } from '/extensions/surface/gl3d/index.js';
                import { namespace } from '/extensions/surface/gl3d/namespace.js';
                install(window.JXG);
                window.installedNamespace = namespace;
            </script>`;
        document.body.appendChild(frame);
        await loaded;
        jxg = frame.contentWindow.JXG;
        gl3d = jxg.GL3D;
        if (!gl3d) throw new Error("Failed to load the standalone GL3D modules");
    });

    afterAll(function () {
        frame.remove();
    });

    async function withSecondCore(check) {
        const script = frame.contentDocument.createElement("script");
        script.src = "/distrib/jsxgraphsrc.js";
        try {
            await new Promise((resolve, reject) => {
                script.onload = resolve;
                script.onerror = reject;
                frame.contentDocument.head.appendChild(script);
            });
            const second = frame.contentWindow.JXG;
            expect(second.GL3D).toBeUndefined();
            await check(second);
        } finally {
            script.remove();
            frame.contentWindow.JXG = jxg;
            gl3d.install(jxg);
        }
    }

    function createBoard(core, target, renderer = "svg") {
        return core.JSXGraph.initBoard(target, {
            renderer,
            boundingbox: [-2, 1.8, 2, -1.8],
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
    }

    beforeEach(function () {
        // Give each keyboard test a fresh event target.
        const node = frame.contentDocument.getElementById("board");
        node.replaceWith(node.cloneNode(false));
        board = createBoard(jxg, "board");
        view = null;
    });

    afterEach(function () {
        if (board) jxg.JSXGraph.freeBoard(board);
        board = null;
    });

    function surface(z, resolution) {
        view ??= gl3d.createSurfaceView(board);
        return view.create("glsurface3d", [z, [-1, 1], [-1, 1]], { resolution: resolution });
    }

    async function waitForMode(layer) {
        if (layer.mode === "pending")
            await new Promise((resolve) => board.on("glmode", resolve));
    }

    function pick(point) {
        const c = view.project3DTo2D(point),
            pixel = [
                board.origin.scrCoords[1] + (board.unitX * c[1]) / c[0],
                board.origin.scrCoords[2] - (board.unitY * c[2]) / c[0]
            ];
        return view.pick(pixel);
    }

    function previewDepth(layer) {
        layer.setMotion(true);
        board.update();
        return layer.depth();
    }

    it("requires a camera before registering types", function () {
        return withSecondCore(function (core) {
            core.View3D.prototype.camera = undefined;
            expect(() => gl3d.install(core)).toThrowError(/View3D.*camera/);
            expect(core.elements.glsurface3d).toBeUndefined();
        });
    });

    it("uses an ordinary picture element without replacing any registered factory or board method", function () {
        return withSecondCore(function (core) {
            const stock = createBoard(core, "stock"),
                methods = Object.entries(core.elements),
                update = stock.updateRenderer,
                dump = stock.renderer.dumpToDataURI;
            try {
                gl3d.install(core);
                const owner = core.GL3D.createSurfaceView(stock);
                owner.glLayer();
                for (const [key, f] of methods) expect(core.elements[key]).toBe(f);
                expect(stock.updateRenderer).toBe(update);
                expect(stock.renderer.dumpToDataURI).toBe(dump);
                const picture = owner.glLayer().picture;
                expect(stock.objects[picture.id]).toBe(picture);
                expect(picture.dump).toBeFalse();
                expect(picture.elType).toBe("glpicture3d");
                expect(owner.extension).toBeUndefined();
            } finally {
                core.JSXGraph.freeBoard(stock);
            }
        });
    });

    it("keeps the drawing and highlighting methods of an occluded native curve", function () {
        surface(() => 0, 8);
        const curve = view.create("curve3d", [(t) => [t, t, t], [-1, 1]], { lastArrow: true }),
            child = curve.element2D,
            draw = child.updateRenderer,
            light = child.highlight,
            dim = child.noHighlight;
        gl3d.occlude(curve);
        board.update();
        expect(child.updateRenderer).toBe(draw);
        expect(child.highlight).toBe(light);
        expect(child.noHighlight).toBe(dim);
    });

    it("keeps native setters and the projected curve sampler during explicit occlusion", function () {
        surface(() => 0, 8);
        const curve = view.create("curve3d", [(t) => [t, t, t], [-1, 1]], { lastArrow: true }),
            marks = [
                view.create("point3d", [0, 0, -0.5]),
                view.create("text3d", [[0, 0, -0.5], "T"], { display: "internal" }),
                view.create("line3d", [[-0.5, 0, -0.5], [0.5, 0, 0.5]]),
                curve
            ],
            sample = spyOn(curve.element2D, "updateDataArray").and.callThrough();

        for (const mark of marks) {
            const child = mark.element2D, set = child.setAttribute;
            gl3d.occlude(mark);
            expect(mark.element2D).toBe(child);
            expect(child.setAttribute).withContext(mark.elType).toBe(set);
        }
        sample.calls.reset();
        board.update();
        expect(curve.element2D.updateDataArray).toBe(sample);
        expect(sample).toHaveBeenCalled();
        expect(curve.occlusionStats.visible).toBeGreaterThan(0);
        expect(curve.occlusionStats.hidden).toBeGreaterThan(0);
    });

    it("updates the same native projection when hidden parts have no stroke", function () {
        surface(() => 0, 8);
        const curve = view.create("curve3d", [(t) => [t, 0, 0], [-0.5, 0.5]]),
            child = curve.element2D, sample = child.updateDataArray;

        gl3d.occlude(curve, { hide: true, test: () => true });
        board.update();
        expect(child.updateDataArray).toBe(sample);
        expect(child.numberPoints).toBe(0);
        expect(curve.hiddenCurve).toBeNull();
        const helpers = Object.keys(curve.childElements);
        view.removeObject(curve);
        for (const id of helpers) expect(board.objects[id]).toBeUndefined();
    });

    it("keeps the latest opacity and colour through occlusion and subsequent edits", function () {
        const plane = surface(() => 0, 8),
            point = gl3d.occlude(view.create("point3d", [0, 0, -0.4]), { opacity: 0.25 }),
            child = point.element2D,
            calls = [];

        child.on("attribute:fillopacity", (old, value) => calls.push(value));
        point.setAttribute({ fillColor: "#22446680" });
        expect(child.evalVisProp("fillopacity")).toBeCloseTo(0.25 * 128 / 255, 6);
        child.setAttribute(["opacity", 0.8]);
        expect(calls).toEqual([0.8]);
        expect(child.evalVisProp("strokeopacity")).toBeCloseTo(0.2, 6);
        expect(child.evalVisProp("fillopacity")).toBeCloseTo(0.2, 6);
        plane.setAttribute({ occluder: false });
        expect(child.evalVisProp("fillopacity")).toBeCloseTo(0.8, 6);
        expect(child.evalVisProp("fillcolor")).toBe("#224466");
    });

    it("warns once if a height function returns vectors instead of numbers", function () {
        spyOn(jxg, "warn");
        const s = surface((u, v) => [u, v, 1], 4);
        board.update();
        expect(s.mesh().indices.length).toBe(0);
        expect(jxg.warn.calls.count()).toBe(1);
        expect(jxg.warn.calls.first().args[0]).toContain("parametric");
    });

    it("drops its context and shows the SVG wireframe after a drawing fault", async function () {
        const s = surface(() => 0, 8), layer = view.glLayer();
        await waitForMode(layer);
        spyOn(jxg, "warn");
        layer._update = () => { throw new Error("broken frame"); };
        board.update();
        await Promise.resolve();
        board.update();
        expect(jxg.warn.calls.count()).toBe(1);
        expect(layer.gl).toBeNull();
        expect(layer.canvas.isConnected).toBe(false);
        expect(s.element2D.rendNode.getTotalLength()).toBeGreaterThan(0);
    });

    it("cleans up the old view when its board container is reused", async function () {
        surface(() => 0, 8);
        const old = view.glLayer();
        await waitForMode(old);
        const next = createBoard(jxg, "board");
        try {
            // Container replacement is delivered by the DOM mutation observer.
            await Promise.resolve();
            expect(old.destroyed).toBe(true);
            expect(old.gl).toBeNull();
            expect(old.canvas.isConnected).toBe(false);
        } finally {
            jxg.JSXGraph.freeBoard(next);
        }
    });

    it("installs once and leaves the outer JSXGraph namespace untouched", function () {
        const update = jxg.View3D.prototype.update,
            line = jxg.elements.line3d,
            graph = jxg.elements.functiongraph3d;
        expect(gl3d.install(jxg) === gl3d).toBe(true);
        expect(jxg.View3D.prototype.update).toBe(update);
        expect(jxg.elements.line3d).toBe(line);
        expect(jxg.elements.functiongraph3d).toBe(graph);
        expect(JXG.GL3D).toBeUndefined();
        expect(JXG.elements.glsurface3d).toBeUndefined();
        expect(JXG.View3D.prototype.glLayer).toBeUndefined();
    });

    it("keeps the last successful namespace when installation fails", function () {
        try {
            expect(() => gl3d.install({})).toThrow();
            expect(frame.contentWindow.installedNamespace() === jxg).toBe(true);
            expect(() => gl3d.install({ GL3D: gl3d })).toThrow();
            expect(frame.contentWindow.installedNamespace() === jxg).toBe(true);
        } finally {
            gl3d.install(jxg);
        }
    });

    function press(key) {
        const event = new frame.contentWindow.KeyboardEvent("keydown", {
            key: key,
            bubbles: true,
            cancelable: true
        });
        board.containerObj.dispatchEvent(event);
        return event.defaultPrevented;
    }

    it("ignores page keys with an explicit empty list of presets", function () {
        const errors = [],
            onError = (event) => {
                errors.push(event.message);
                event.preventDefault();
            };
        // Errors in DOM listeners reach the iframe's window, not dispatchEvent's caller.
        frame.contentWindow.addEventListener("error", onError);
        try {
            view = gl3d.createSurfaceView(board, { navigation: "own", attributes: { values: [] } });
            expect(press("PageUp")).toBe(false);
            expect(press("PageDown")).toBe(false);
            gl3d.createSurfaceView(board, {
                navigation: "own",
                attributes: { values: [], az: { keyboard: { enabled: true, key: "none" } } }
            });
            expect(press("ArrowRight")).toBe(true);
            expect(press("PageUp")).toBe(false);
            view.setAttribute({ values: [[1.25, 0.7, 1]] });
            expect(press("PageUp")).toBe(true);
            expect(view.angles.az).toBeCloseTo(1.25, 8);
            view.setAttribute({ values: [] });
            expect(press("PageDown")).toBe(false);
            expect(errors).toEqual([]);
        } finally {
            frame.contentWindow.removeEventListener("error", onError);
        }
    });

    it("leaves PageUp and PageDown to the owner without disabling a neighbouring view", function () {
        view = gl3d.createSurfaceView(board, { navigation: "own" });
        let other;
        const original = [view.angles.az, view.angles.el];
        expect(press("PageUp")).toBe(false);
        expect([view.angles.az, view.angles.el]).toEqual(original);
        expect(press("PageDown")).toBe(false);
        other = gl3d.createSurfaceView(board, {
            navigation: "own",
            attributes: { values: [[1.25, 0.7, 1]] }
        });
        expect(press("PageUp")).toBe(true);
        expect(other.angles.az).toBeCloseTo(1.25, 8);
        expect([view.angles.az, view.angles.el]).toEqual(original);
        board.removeObject(other);
        expect(press("PageDown")).toBe(false);
    });

    it("mounts a pointer-transparent canvas in the requested SVG layer and moves it in place", function () {
        const r = [-1, 1],
            groups = board.renderer.layer,
            native = board.create("view3d", [[-1, -1], [2, 2], [r, r, r]], { webglLayer: 3 }),
            layer = native.glLayer(),
            picture = layer.picture,
            canvas = layer.canvas,
            host = canvas.parentNode;
        expect(host.localName).toBe("foreignObject");
        expect(host.namespaceURI).toBe(board.renderer.svgRoot.namespaceURI);
        expect(host.parentNode === groups[3]).toBeTrue();
        expect(frame.contentWindow.getComputedStyle(host).pointerEvents).toBe("none");
        native.setAttribute({ webglLayer: 5 });
        expect(host.parentNode === groups[5]).toBeTrue();
        expect(layer.canvas === canvas && canvas.parentNode === host).toBeTrue();
        layer.destroy();
        expect(host.isConnected).toBeFalse();
        expect(board.objects[picture.id]).toBeUndefined();
        expect(native.glLayer().picture).not.toBe(picture);
        expect(native.glLayer().canvas.isConnected).toBeTrue();
    });

    for (const renderer of ["svg", "canvas"]) {
        it("moves the picture past an ordinary polygon on " + renderer, async function () {
            if (renderer === "canvas") {
                jxg.JSXGraph.freeBoard(board);
                board = createBoard(jxg, "board", renderer);
            }
            const polygon = board.create("polygon", [[-1, -1], [1, -1], [1, 1], [-1, 1]], {
                layer: 2, fillColor: "#00ff00", fillOpacity: 1,
                vertices: { visible: false }, borders: { visible: false }
            });
            view = gl3d.createSurfaceView(board, { webglLayer: 1 });
            view.setView(0, Math.PI / 2);
            const sheet = view.create("glsurface3d", [() => 0, [-1, 1], [-1, 1]], {
                resolution: 8, lighting: false, wire: { visible: false }, colorMap: "#ff0000"
            });
            const layer = view.glLayer();
            await waitForMode(layer);
            for (const level of [1, 3, 1]) {
                view.setAttribute({ webglLayer: level });
                board.update();
                expect(layer.picture.visProp.layer).toBe(level);
                if (!layer.live) {
                    expect(layer.mode).toBe("cpu");
                    expect(sheet.element2D.visProp.layer).toBe(level);
                } else if (renderer === "canvas") {
                    const { canvasRoot, context } = board.renderer;
                    const { data } = context.getImageData(canvasRoot.width / 2, canvasRoot.height / 2, 1, 1);
                    expect([...data]).toEqual(level === 3 ? [255, 0, 0, 255] : [0, 255, 0, 255]);
                } else {
                    const svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
                    const xml = new DOMParser().parseFromString(svg, "image/svg+xml");
                    const names = Array.from(xml.querySelectorAll("polygon, image"))
                        .filter((e) => e.id === polygon.rendNode.id || e.localName === "image")
                        .map((e) => e.localName);
                    expect(names).toEqual(level === 3 ? ["polygon", "image"] : ["image", "polygon"]);
                    expect(xml.querySelector("image").getAttribute("href")).toMatch(/^data:image\/png/);
                    expect(xml.querySelector("canvas")).toBeNull();
                    expect(layer.canvas.isConnected).toBeTrue();
                }
            }
        }, 15000);
    }

    it("keeps the default behind SVG elements and bounds a dynamic layer to the board", function () {
        let level = 2;
        const groups = board.renderer.layer,
            point = board.create("point", [0, 0], { layer: 0 }),
            first = gl3d.createSurfaceView(board).glLayer(),
            second = gl3d.createSurfaceView(board, { webglLayer: () => level }).glLayer();
        expect(groups[0].firstChild === first.canvas.parentNode).toBeTrue();
        expect(point.rendNode.parentNode === groups[0]).toBeTrue();
        expect(second.canvas.parentNode.parentNode === groups[2]).toBeTrue();
        level = groups.length + 4;
        board.update();
        expect(second.canvas.parentNode.parentNode === groups[groups.length - 1]).toBeTrue();
        level = -2;
        board.update();
        expect(first.canvas.parentNode.nextSibling === second.canvas.parentNode).toBeTrue();
        expect(second.canvas.parentNode.nextSibling === point.rendNode).toBeTrue();
    });

    it("allows a layer selector to inspect its own layer and recover from a failed mount", function () {
        let inspecting, fail = true;
        view = gl3d.createSurfaceView(board, {
            webglLayer: function (v) {
                if (fail) throw new Error("invalid selector");
                inspecting = v.glLayer(false);
                return 2;
            }
        });
        expect(() => view.glLayer()).toThrowError("invalid selector");
        expect(view.glLayer(false)).toBeNull();
        fail = false;
        const layer = view.glLayer();
        expect(inspecting === layer).toBeTrue();
        expect(board.renderer.layer[2].firstChild === layer.canvas.parentNode).toBeTrue();
    });

    it("updates the picture when only projected elements follow the view slider", function () {
        view = gl3d.createSurfaceView(board);
        const layer = view.glLayer(), before = view.camera().matrix;
        let frame;
        layer._update = (camera) => { frame = camera.matrix; };
        view.az_slide.setValue(view.az_slide.Value() + 0.15);
        board.update(view.az_slide);
        expect(view.camera().matrix).not.toEqual(before);
        expect(frame).toEqual(view.camera().matrix);
    });

    it("finishes the board pass before removing a failed drawing", async function () {
        const first = gl3d.createSurfaceView(board).glLayer(),
            second = gl3d.createSurfaceView(board).glLayer();
        let draws = 0;
        // The board iterates its live list. Splicing it inside updateRenderer
        // would skip another element or overrun the list.
        spyOn(jxg, "warn");
        first._update = () => { throw Error("broken drawing"); };
        second._update = () => { draws++; };
        board.update();
        expect(draws).toBe(1);
        expect(first.destroyed).toBeFalse();
        await Promise.resolve();
        expect(first.destroyed).toBeTrue();
        expect(second.destroyed).toBeFalse();
        expect(jxg.warn.calls.count()).toBe(1);
    });

    it("unwinds a layer cancelled during initial selection", function () {
        let cancel = true;
        view = gl3d.createSurfaceView(board, {
            webglLayer(v) {
                if (cancel) v.glLayer(false)?.destroy();
                return 1;
            }
        });
        expect(() => view.glLayer()).toThrowError(/cancelled/);
        expect(board.objectsList.some((el) => el.elType === "glpicture3d")).toBeFalse();
        cancel = false;
        expect(view.glLayer().picture.rendNode.isConnected).toBeTrue();
    });

    it("contains a broken layer selector and leaves other drawings usable", async function () {
        let fail = false;
        view = gl3d.createSurfaceView(board, {
            webglLayer() {
                if (fail) throw Error("selector");
                return 0;
            }
        });
        const layer = view.glLayer(), other = gl3d.createSurfaceView(board).glLayer();
        spyOn(jxg, "warn");
        fail = true;
        board.update();
        await Promise.resolve();
        expect(layer.destroyed).toBeTrue();
        expect(layer.error.message).toBe("selector");
        expect(jxg.warn.calls.count()).toBe(1);
        expect(other.canvas.isConnected).toBeTrue();
    });

    it("prepares offscreen frames for explicit export and restores them after an error", function () {
        const plane = surface(() => 0, 8), layer = plane.layer;
        expect(layer.mode).toBe("pending");
        const uri = gl3d.GLLayer.withExportFrames(board, (renderer) => renderer.dumpToDataURI());
        if (layer.live) {
            expect(atob(uri.split(",")[1])).toContain(layer.img.src);
            expect(layer.img.hidden).toBeTrue();
        }
        expect(layer.mode).not.toBe("pending");
        const error = new Error("serialization");
        expect(() => gl3d.GLLayer.withExportFrames(board, () => {
            expect(layer._printing).toBeTrue();
            gl3d.GLLayer.withExportFrames(board, () => {});
            expect(layer._printing).toBeTrue();
            throw error;
        })).toThrow(error);
        expect(layer._printing).toBeFalse();
        if (layer.live) expect(layer.img.hidden).toBeTrue();
    });

    it("keeps true proportions on switching projection for a nonsquare footprint", function () {
        view = gl3d.createSurfaceView(board, { box3D: [[-1, 1], [-2, 2], [-1, 1]] });
        for (const projection of ["central", "parallel"]) {
            view.setAttribute({ projection });
            const [, x, y] = view.camera().matrix;
            expect(Math.hypot(...x.slice(1))).toBeCloseTo(Math.hypot(...y.slice(1)), 9);
        }
    });

    for (const suspended of [false, true]) {
        it("contains a first-frame error exactly once, suspended=" + suspended, async function () {
            const plane = surface(() => 0, 8), layer = plane.layer;
            await waitForMode(layer);
            if (!layer.live) return;
            spyOn(jxg, "warn");
            const error = new Error("first frame");
            let attempts = 0;
            layer.render = function () {
                attempts++;
                throw error;
            };
            layer._dirty = true;
            if (suspended) board.suspendUpdate();
            try {
                layer._firstFrame();
                await Promise.resolve();
            } finally {
                if (suspended) board.unsuspendUpdate();
            }
            expect(attempts).toBe(1);
            expect(layer.error).toBe(error);
            expect(layer.destroyed).toBeTrue();
            expect(jxg.warn.calls.count()).toBe(1);
        });
    }

    it("unwinds a selector that fails during the picture's first update", function () {
        let calls = 0;
        const error = new Error("initial update");
        view = gl3d.createSurfaceView(board, {
            webglLayer() {
                if (++calls === 2) throw error;
                return 1;
            }
        });
        spyOn(jxg, "warn");
        expect(() => view.glLayer()).toThrow(error);
        expect(view.glLayer(false) === null).toBeTrue();
        expect(board.objectsList.some((el) => el.elType === "glpicture3d")).toBeFalse();
    });

    it("omits hidden pictures and releases their exporters when removed", function () {
        const layer = gl3d.createSurfaceView(board).glLayer(),
            renderer = board.renderer;
        expect(renderer.svgExporters.size).toBe(1);
        layer.picture.setAttribute({visible: false});
        const xml = atob(renderer.dumpToDataURI().split(",")[1]);
        expect(xml).not.toContain("jxg-gl-layer");
        expect(xml).not.toContain("data:image/png");
        expect(layer.mode).toBe("pending");
        board.removeObject(layer.picture);
        expect(renderer.svgExporters.size).toBe(0);
    });

    it("keeps live hosts mounted if serialization of the SVG copy fails", function () {
        const renderer = board.renderer,
            first = gl3d.createSurfaceView(board).glLayer(),
            second = gl3d.createSurfaceView(board, { webglLayer: 4 }).glLayer(),
            serializer = frame.contentWindow.XMLSerializer.prototype,
            serialize = serializer.serializeToString;
        serializer.serializeToString = function (svg) {
            expect(svg).not.toBe(renderer.svgRoot);
            expect(svg.querySelector("canvas.jxg-gl")).toBeNull();
            expect(first.canvas.parentNode.parentNode).toBe(renderer.layer[0]);
            expect(second.canvas.parentNode.parentNode).toBe(renderer.layer[4]);
            throw new Error("export failed");
        };
        try {
            expect(() => renderer.dumpToDataURI()).toThrowError("export failed");
        } finally {
            serializer.serializeToString = serialize;
        }
        expect(first.canvas.parentNode.parentNode === renderer.layer[0]).toBeTrue();
        expect(second.canvas.parentNode.parentNode === renderer.layer[4]).toBeTrue();
        expect(renderer.svgRoot.querySelectorAll("image").length).toBe(0);
    });

    it("recognizes layer changes on views created before installation", function () {
        return withSecondCore(function (core) {
            const stock = createBoard(core, "stock"),
                r = [-1, 1];
            try {
                let host;
                const early = stock.create("view3d", [[-1, -1], [2, 2], [r, r, r]], {});
                gl3d.install(core);
                host = early.glLayer().canvas.parentNode;
                early.setAttribute({ webglLayer: 2 });
                expect(host.parentNode === stock.renderer.layer[2]).toBeTrue();
                early.setAttribute("webglLayer:4");
                expect(host.parentNode === stock.renderer.layer[4]).toBeTrue();
            } finally {
                core.JSXGraph.freeBoard(stock);
            }
        });
    });

    it("keeps the outer SVG free of canvas nodes during a nested export", function () {
        const renderer = board.renderer,
            getImages = renderer._getImgDataURL;
        gl3d.createSurfaceView(board).glLayer();
        let inner, outer;
        renderer._getImgDataURL = function (svg) {
            renderer._getImgDataURL = getImages;
            inner = renderer.dumpToDataURI();
            return getImages.call(renderer, svg);
        };
        outer = renderer.dumpToDataURI();
        for (const uri of [inner, outer]) {
            expect(atob(uri.split(",")[1]).includes("<canvas")).toBeFalse();
        }
        expect(renderer.svgRoot.querySelectorAll("canvas.jxg-gl").length).toBe(1);
    });

    for (const duringUpdate of [false, true]) {
        it("exports a visible first CPU wireframe, duringUpdate=" + duringUpdate, function () {
            const max = gl3d.GLBudget.max;
            gl3d.GLBudget.max = 0;
            try {
                const plane = surface((x, y) => x * y, 8);
                let svg;
                function capture() {
                    board.off("update", capture);
                    svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
                }
                if (duringUpdate) {
                    board.on("update", capture);
                    board.update();
                } else capture();
                const copy = new DOMParser().parseFromString(svg, "image/svg+xml");
                const path = copy.getElementById(plane.element2D.rendNode.id);
                expect(path.getAttribute("stroke-opacity")).toBe("1");
                expect(path.getAttribute("d").length).toBeGreaterThan(100);
            } finally {
                gl3d.GLBudget.max = max;
            }
        });
    }

    it("captures the first view after a second view changes its camera", function () {
        const first = surface((x, y) => x * y, 8);
        const second = gl3d.createSurfaceView(board, { webglLayer: 3 }).glLayer();
        board.on("glmode", (mode, layer) => {
            if (layer === second) view.setView(1.1, 0.35);
        });
        const svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
        if (first.layer.live) expect(svg).toContain(first.layer.snapshot());
    });

    it("captures a view revealed while preparing another picture", function () {
        const first = surface((x, y) => x * y, 8);
        const second = gl3d.createSurfaceView(board, { webglLayer: 3 }).glLayer();
        first.layer.picture.setAttribute({ visible: false });
        board.on("glmode", (mode, layer) => {
            if (layer === second) first.layer.picture.setAttribute({ visible: true });
        });
        const svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
        expect(first.layer.mode).not.toBe("pending");
        if (first.layer.live) expect(svg).toContain(first.layer.snapshot());
    });

    it("refreshes an evicted view rotated by a second view with one slot", function () {
        const max = gl3d.GLBudget.max;
        gl3d.GLBudget.max = 1;
        try {
            const first = surface((x, y) => x * y, 8);
            const second = gl3d.createSurfaceView(board, { webglLayer: 3 }).glLayer();
            let changed = false;
            board.on("glmode", (mode, layer) => {
                if (layer === second && !changed) {
                    changed = true;
                    view.setView(1.1, 0.35);
                }
            });
            const svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
            expect(changed).toBeTrue();
            expect(gl3d.GLBudget.live()).toBeLessThanOrEqual(1);
            if (first.layer.mode !== "cpu") {
                const next = atob(board.renderer.dumpToDataURI().split(",")[1]);
                expect(svg.match(/data:image\/png[^"]+/g)).toEqual(next.match(/data:image\/png[^"]+/g));
            }
        } finally {
            gl3d.GLBudget.max = max;
        }
    });

    it("respects a mode listener hiding the picture during export", function () {
        const first = gl3d.createSurfaceView(board).glLayer();
        board.on("glmode", function (mode, layer) {
            if (layer === first) first.picture.setAttribute({visible: false});
        });
        const svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
        expect(first.picture.visPropCalc.visible).toBeFalse();
        expect(svg).not.toContain("data:image/png");
        expect(svg).not.toContain("jxg-gl-layer");
    });

    it("includes views added by a mode listener while exporting a pending layer", function () {
        const first = gl3d.createSurfaceView(board).glLayer();
        let second, svg;
        board.on("glmode", function (mode, layer) {
            if (layer === first && !second) {
                second = gl3d.createSurfaceView(board, { webglLayer: 3 }).glLayer();
            }
        });
        svg = atob(board.renderer.dumpToDataURI().split(",")[1]);
        expect(second).toBeDefined();
        expect(svg.includes("<canvas")).toBeFalse();
        expect(board.renderer.svgRoot.querySelectorAll("canvas.jxg-gl").length).toBe(2);
    });

    it("projects an ordinary SVG View3D just like the unextended core", function () {
        function draw(target) {
            const r = [-1, 1],
                plane = { type: "wireframe" },
                attrs = {
                    axesPosition: "none",
                    xPlaneRear: plane,
                    yPlaneRear: plane,
                    zPlaneRear: plane
                },
                v = target.create(
                    "view3d",
                    [
                        [-1, -1],
                        [2, 2],
                        [r, r, r]
                    ],
                    attrs
                ),
                p = v.create("point3d", [0.25, 0.5, -0.25]),
                s = v.create("functiongraph3d", [(x, y) => x * y, r, r], {
                    type: "wireframe",
                    stepsU: 4,
                    stepsV: 4
                });
            v.setView(0.8, 0.6);
            expect(s.element2D.rendNode.getTotalLength()).toBeGreaterThan(0);
            return [p.element2D.X(), p.element2D.Y(), s.element2D.rendNode.getAttribute("d")];
        }
        return withSecondCore(function (core) {
            const stock = createBoard(core, "stock");
            try {
                expect(draw(board)).toEqual(draw(stock));
                expect(board.containerObj.querySelector(".jxg-gl")).toBeNull();
            } finally {
                core.JSXGraph.freeBoard(stock);
            }
        });
    });

    it("keeps element constructors tied to their core after a second install", function () {
        return withSecondCore(function (second) {
            expect(surface(() => 0, 8) instanceof jxg.GeometryElement).toBe(true);
            gl3d.install(second);
            expect(second.GL3D.install).toBe(gl3d.install);
            const s = surface((x, y) => x * y, 8),
                ends = [
                    [0, 0, 0],
                    [1, 0, 0]
                ],
                elements = [
                    s,
                    view.create("glbox3d", []),
                    view.create("polyline3d", [ends]),
                    view.create("arrow3d", ends),
                    view.create("contour3d", [s], { levels: [0.2] })
                ];
            for (const el of elements) {
                expect(el instanceof jxg.GeometryElement)
                    .withContext(el.elType)
                    .toBe(true);
            }
        });
    });

    function registrations() {
        return {
            objects: Object.keys(board.objects).length,
            listed: board.objectsList.length,
            inView: Object.keys(view.objects).length,
            drawables: view.glLayer(false)?.count ?? 0,
            canvases: board.containerObj.querySelectorAll("canvas.jxg-gl").length
        };
    }

    function grid(n) {
        return {
            n,
            domain: [[-1, 1], [-1, 1]],
            vertices: Array((n + 1) ** 2).fill([0, 0, 0]),
            triangles: [],
            lo: 0,
            hi: 0
        };
    }

    it("rejects oversized grids before registration and leaves board updates usable", function () {
        let x = 1;
        view = gl3d.createSurfaceView(board);
        const point = board.create("point", [() => x, 0]),
            before = registrations(),
            id = board.numObjects;
        expect(() => view.create("glsurface3d", [grid(256)])).toThrow();
        expect(registrations()).toEqual(before);
        expect(board.numObjects).toBe(id);
        expect(() => board.update()).not.toThrow();
        x = 2;
        expect(() => board.update()).not.toThrow();
        expect(board.inUpdate).toBe(false);
        expect(point.X()).toBe(2);
    });

    it("checks both ranges before creating a surface and preserves live endpoints", function () {
        view = gl3d.createSurfaceView(board);
        let end = 1, s;
        const before = registrations(),
            id = board.numObjects,
            attrs = { resolution: 2 };
        for (const r of [null, [0], [0, NaN], [1, 1], () => [0, Infinity]]) {
            expect(() => view.create("glsurface3d", [() => 0, r, [0, 1]], attrs)).toThrow();
        }
        expect(registrations()).toEqual(before);
        expect(board.numObjects).toBe(id);
        s = view.create("glsurface3d", [() => 0, [0, () => end], () => [-end, 0]], attrs);
        end = 2;
        board.update();
        expect(s.mesh().uRange).toEqual([0, 2]);
        expect(s.mesh().vRange).toEqual([-2, 0]);
    });

    it("projects graph gliders inside descending ranges without reversing the mesh", function () {
        view = gl3d.createSurfaceView(board);
        const z = (x, y) => x - y,
            s = view.create("glsurface3d", [z, [1, -1], [-1, 1]], { resolution: 4 }),
            p = [0.25, 0.5, 0.9],
            glider = view.create("point3d", [p.slice(), s]),
            uv = [],
            check = () => {
                board.update();
                expect(s.projectCoords(p, uv)).toEqual([1, 0.25, 0.5, -0.25]);
                expect(uv).toEqual([0.25, 0.5]);
                expect([glider.X(), glider.Y(), glider.Z()]).toEqual([0.25, 0.5, -0.25]);
                expect(s.projectCoords([2, -3, 0], [])).toEqual([1, 1, -1, 2]);
                expect(s.projectCoords([-2, 3, 0], [])).toEqual([1, -1, 1, -2]);
            };
        check();
        expect(s.mesh().uRange).toEqual([1, -1]);
        s.setData([z, [-1, 1], () => [1, -1]]);
        check();
        expect(s.mesh().vRange).toEqual([1, -1]);
        s.setData([{
            ...grid(1),
            domain: [[1, -1], [1, -1]],
            vertices: [[1, 1, 0], [-1, 1, -2], [1, -1, 2], [-1, -1, 0]],
            triangles: [[0, 1, 2], [1, 3, 2]],
            lo: -2,
            hi: 2
        }]);
        check();
    });

    it("uses ascending limits for core parameter and screen projection on a reversed surface", function () {
        view = gl3d.createSurfaceView(board);
        const s = view.create("glsurface3d", [(u) => u, (u, v) => v, 0, [1, -1], [1, -1]], {
                resolution: 4,
                occluder: false
            }),
            screen = view.project3DTo2D([0.25, 0.5, 0]);
        for (const point of [
            s.projectCoords([0.25, 0.5, 0.9], []),
            s.projectScreenCoords([screen[1], screen[2]], [], false)
        ]) {
            expect(point[1]).toBeCloseTo(0.25, 5);
            expect(point[2]).toBeCloseTo(0.5, 5);
            expect(point[3]).toBe(0);
        }
        expect(s.paramRange()).toEqual([[1, -1], [1, -1]]);
    });

    it("refines an interior pick in the original parameterization of a reversed graph", function () {
        view = gl3d.createSurfaceView(board);
        let hit;
        const z = (x, y) => -(x * x + y * y) / 2,
            s = view.create("glsurface3d", [z, [1, -1], [1, -1]], { resolution: 6 }),
            target = [0.21, 0.1, z(0.21, 0.1)];
        view.setView(0, 1.1);
        previewDepth(s.layer);
        hit = pick(target);
        expect(hit.element).toBe(s);
        expect(hit.uv[0]).toBeCloseTo(target[0], 5);
        expect(hit.uv[1]).toBeCloseTo(target[1], 5);
    });

    it("retains the surface function and mesh if a data replacement fails", function () {
        const s = surface(() => 0.25, 4),
            mesh = s.mesh(),
            version = s.version,
            fail = () => {
                throw Error("bad grid");
            };
        for (const parents of [
            [() => 1, [-1, 1], null],
            [grid(256)],
            [{ ...grid(1), mesh: fail }],
            [{ ...grid(1), mesh: () => ({}) }]
        ]) {
            expect(() => s.setData(parents)).toThrow();
            expect(() => board.update()).not.toThrow();
            expect(board.inUpdate).toBe(false);
            expect(s.F(0, 0)).toEqual([0, 0, 0.25]);
            expect(s.mesh()).toBe(mesh);
            expect(s.version).toBe(version);
        }
        s.setData([() => 0.5, [-1, 1], [-1, 1]]);
        board.update();
        expect(s.version).toBe(version + 1);
        expect(s.mesh().positions[2]).toBe(0.5);
    });

    it("passes the live surface to attribute callbacks throughout setData", function () {
        view = gl3d.createSurfaceView(board);
        const r = [-1, 1],
            settings = new WeakMap(),
            missed = new Set(),
            read = (el, name, fallback) => {
                if (settings.has(el)) return settings.get(el)[name];
                missed.add(name);
                return fallback;
            },
            s = view.create("glsurface3d", [0, r, r], {
                dataKey: (el) => read(el, "key", 0),
                resolution: (el) => read(el, "steps", 2),
                colorRange: (el) => read(el, "colors", "auto")
            }),
            version = s.version;
        settings.set(s, { key: 1, steps: 4, colors: [-2, 2] });
        missed.clear();
        s.setData([0.25, r, r]);
        expect([...missed]).toEqual([]);
        expect(s.mesh().nu).toBe(4);
        expect(s.style().colorRange).toEqual([-2, 2]);
        board.update();
        expect(s.version).toBe(version + 1);
    });

    it("keeps the committed data visible to a callback that rejects a replacement", function () {
        view = gl3d.createSurfaceView(board);
        let reject = false, observed;
        const error = Error("bad color range"),
            r = [-1, 1],
            s = view.create("glsurface3d", [0.25, r, r], {
                resolution: 4,
                colorRange(el) {
                    if (reject) {
                        observed = el.F(0, 0);
                        throw error;
                    }
                    return "auto";
                }
            }),
            mesh = s.mesh(),
            version = s.version;
        reject = true;
        expect(() => s.setData([0.5, r, r])).toThrow(error);
        reject = false;
        board.update();
        expect(observed).toEqual([0, 0, 0.25]);
        expect(s.F(0, 0)).toEqual(observed);
        expect(s.mesh()).toBe(mesh);
        expect(s.version).toBe(version);
    });

    it("rolls back late failures without removing existing elements or their layer", function () {
        view = gl3d.createSurfaceView(board);
        let s;
        const error = Error("rejected callback"),
            fail = () => {
                throw error;
            },
            parents = [() => 0, [-1, 1], [-1, 1]],
            check = (attrs) => {
                const before = registrations(),
                    layer = view.glLayer(false),
                    attributes = { ...attrs, id: "trial", name: "failed", resolution: 2 };
                expect(() => view.create("glsurface3d", parents, attributes)).toThrow(error);
                expect(registrations()).toEqual(before);
                expect(view.glLayer(false)).toBe(layer);
                expect(board.objects.trial).toBe(s);
                expect(view.objects.trial).toBe(s);
                expect(board.elementsByName.failed).toBe(s?.element2D);
                expect(view.elementsByName.failed).toBe(s);
                expect(() => board.update()).not.toThrow();
            };
        check({ dataKey: fail });
        check({ wireframe: fail });
        check({ colorRange: fail });
        // Board.create calls fullUpdate after the element factory has returned.
        check({ dataKey: (el) => (el.element2D ? fail() : 0) });
        s = view.create("glsurface3d", parents, { id: "trial", name: "failed", resolution: 2 });
        check({ colorRange: fail });
        expect(view.glLayer().drawable(s.drawable.id)).toBe(s.drawable);
    });

    it("restores a shadowed surface name before dependent points update on rollback", function () {
        view = gl3d.createSurfaceView(board);
        const parents = [() => 0.25, [-1, 1], [-1, 1]],
            attrs = { name: "sheet", resolution: 2 },
            s = view.create("glsurface3d", parents, attrs),
            point = board.create("point", [() => view.select("sheet").Z(0, 0), 0]),
            error = Error("rejected colour range"),
            reject = () => view.create("glsurface3d", parents, {
                ...attrs,
                colorRange: () => {
                    throw error;
                }
            });
        expect(reject).toThrow(error);
        expect(board.inUpdate).toBe(false);
        expect(view.select("sheet") === s).toBe(true);
        expect(board.select("sheet") === s.element2D).toBe(true);

        board.suspendUpdate();
        expect(reject).toThrow(error);
        expect(board.isSuspendedUpdate).toBe(true);
        s.setData([() => 0.5, [-1, 1], [-1, 1]]);
        board.unsuspendUpdate();
        expect(point.X()).toBe(0.5);
    });

    it("refuses a 255th drawable before creating a surface or box", function () {
        view = gl3d.createSurfaceView(board);
        board.suspendUpdate();
        const attrs = { visible: false, resolution: 1 },
            add = () => view.create("glsurface3d", [0, [-1, 1], [-1, 1]], attrs),
            surfaces = Array.from({ length: 254 }, add),
            before = registrations(),
            id = board.numObjects;
        expect(before.drawables).toBe(254);
        expect(add).toThrow();
        expect(() => view.create("glbox3d", [])).toThrow();
        expect(registrations()).toEqual(before);
        expect(board.numObjects).toBe(id);
        view.removeObject(surfaces.pop());
        expect(add().drawable.id).toBe(254);
        board.unsuspendUpdate();
    });

    it("keeps vector-valued parametric parents when replacing surface data", function () {
        view = gl3d.createSurfaceView(board);
        const r = [-1, 1],
            s = view.create("glsurface3d", [(u, v) => [u, v, 0], r, r], {
                parametric: true,
                resolution: 4
            }),
            replacement = [(u, v) => [v, -u, 0.5], r, r],
            graph = surface(() => 0, 4);
        s.setData(replacement);
        board.update();
        expect(s.F(0.25, 0.5)).toEqual([0.5, -0.25, 0.5]);
        expect(Array.from(s.mesh().positions.slice(0, 3))).toEqual([-1, 1, 0.5]);
        expect(s.mesh().indices.length).toBe(6 * 4 * 4);

        s.setData([(u) => u, (u, v) => v, () => 0, r, r]);
        expect(s.F(0.25, 0.5)).toEqual([0.25, 0.5, 0]);
        s.setData(replacement);
        expect(s.F(0.25, 0.5)).toEqual([0.5, -0.25, 0.5]);

        graph.setData([(x, y) => x + y, r, r]);
        expect(graph.F(0.25, 0.5)).toEqual([0.25, 0.5, 0.75]);
    });

    it("keeps point and text occlusion through visibility changes", function () {
        view = gl3d.createSurfaceView(board, {
            camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        const plane = surface(() => 0, 8),
            occlusion = { hide: true },
            point = gl3d.occlude(view.create("point3d", [[0, 0, -0.2]], { withLabel: false }), occlusion),
            text = gl3d.occlude(view.create("text3d", [[0, 0, -0.2], "label"], {
                display: "internal"
            }), occlusion),
            drawn = (el) =>
                frame.contentWindow.getComputedStyle(el.element2D.rendNode).display !== "none";
        board.update();
        for (const el of [point, text]) {
            expect(el.occluded).toBe(true);
            expect(drawn(el)).toBe(false);
            el.setAttribute({ visible: false });
            el.setAttribute({ visible: true });
            expect(el.occluded).toBe(true);
            expect(drawn(el)).withContext(el.elType).toBe(false);
        }
        plane.setAttribute({ occluder: false });
        for (const el of [point, text]) {
            expect(drawn(el)).toBe(true);
            el.setAttribute({ visible: false });
            expect(drawn(el)).toBe(false);
        }
    });

    it("clips a crossing polyline before splitting visible and hidden runs", function () {
        view = gl3d.createSurfaceView(board, {
            camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        surface(() => 0, 8);
        const path = [
                [-0.75, 0, -0.75],
                [0.75, 0, 0.75]
            ],
            line = view.create("polyline3d", [path], { occlusion: { dash: [4, 3] } });
        board.update();
        let updates = 0;
        board.on("update", () => updates++);
        function expectHalves(length) {
            expect(Math.abs(line.occlusionStats.visible - length)).toBeLessThan(1);
            expect(Math.abs(line.occlusionStats.hidden - length)).toBeLessThan(1);
            expect(line.hiddenCurve.numberPoints).toBeGreaterThan(0);
        }
        expectHalves(75);
        line.setAttribute({ zClip: [-0.25, 0.25] });
        expect(updates).toBe(1);
        expectHalves(25);
        board.update();
        expectHalves(25);

        updates = 0;
        line.setAttribute({ zClip: false, halo: true, strokeWidth: 3 });
        expect(updates).toBe(1);
        expectHalves(75);
        board.suspendUpdate();
        line.setAttribute({ zClip: [-0.5, 0.5] });
        expect(updates).toBe(1);
        expectHalves(75);
        board.unsuspendUpdate();
        expect(updates).toBe(2);
        expectHalves(50);
    });

    it("joins the projected shaft to the arrowhead notch in either direction", function () {
        view = gl3d.createSurfaceView(board, {
            camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        const a = [-0.5, 0, -0.9],
            b = [0.5, 0, 0.9],
            arrows = [
                view.create("arrow3d", [a, b], { headSize: 9 }),
                view.create("arrow3d", [b, a], { headSize: 9 })
            ];
        for (const projection of ["parallel", "central"]) {
            view.setAttribute({ projection });
            board.update();
            for (const { shaft, head } of arrows) {
                const gap = Math.hypot(
                    (shaft.element2D.dataX.at(-1) - head.dataX[2]) * board.unitX,
                    (shaft.element2D.dataY.at(-1) - head.dataY[2]) * board.unitY
                );
                expect(gap).withContext(projection).toBeLessThan(0.1);
            }
        }
    });

    it("moves an explicitly occluded line with its native counterpart during rotation", async function () {
        surface(() => 0, 8);
        const create = () => view.create("line3d", [[-0.6, 0, 0.7], [0.7, 0.5, 0.7]], {
                straightFirst: false, straightLast: false
            }),
            line = gl3d.occlude(create()),
            reference = create().element2D;
        await waitForMode(view.glLayer());
        function check() {
            const x = line.runCurve.dataX.filter(Number.isFinite),
                y = line.runCurve.dataY.filter(Number.isFinite);
            expect(x.length).toBeGreaterThan(1);
            expect(x[0]).toBeCloseTo(reference.point1.X(), 5);
            expect(y[0]).toBeCloseTo(reference.point1.Y(), 5);
            expect(x[x.length - 1]).toBeCloseTo(reference.point2.X(), 5);
            expect(y[y.length - 1]).toBeCloseTo(reference.point2.Y(), 5);
        }
        board.update();
        check();
        const first = reference.point1.X();
        view.az_slide.setValue(view.az_slide.Value() + 0.8);
        board._change3DView = true;
        try {
            board.update();
            expect(reference.point1.X()).not.toBeCloseTo(first, 4);
            check();
        } finally {
            board._change3DView = false;
        }
        board.fullUpdate();
        check();
    });

    it("swaps solid and dashed halves of a line when viewed from below", function () {
        const plane = surface(() => 0, 8),
            line = gl3d.occlude(view.create("line3d", [[0, 0, -0.5], [0, 0, 0.5]]), { dash: [4, 3] }),
            solid = line.runCurve.rendNode,
            dashed = line.hiddenCurve.rendNode;
        // The same vertical segment projects to the same place from either elevation.
        view.setView(0, Math.PI / 4);
        expect(solid.getAttribute("d").match(/M/g).length).toBe(1);
        expect(dashed.getAttribute("d").match(/M/g).length).toBeGreaterThan(2);
        expect(dashed.getBBox().y).toBeGreaterThan(solid.getBBox().y);
        view.setView(0, (7 * Math.PI) / 4);
        expect(dashed.getBBox().y).toBeLessThan(solid.getBBox().y);
        expect(dashed.getTotalLength()).toBeGreaterThan(0);
        plane.setAttribute({ occluder: false });
        // An empty curve may keep its last SVG path when the renderer hides the node.
        expect(line.hiddenCurve.numberPoints).toBe(0);
        function paintedLength() {
            return frame.contentWindow.getComputedStyle(dashed).display === "none"
                ? 0
                : dashed.getTotalLength();
        }
        expect(paintedLength()).toBe(0);
        expect(line.occlusionStats.anyHidden).toBe(false);
        plane.setAttribute({ occluder: true });
        expect(line.occlusionStats.anyHidden).toBe(true);
        expect(paintedLength()).toBeGreaterThan(0);
    });

    it("reads the GL attributes and applies mixed SVG and surface edits once", function () {
        const s = surface((x) => x, 4),
            box = view.create("glbox3d", []),
            color = () => [0, 0, 255],
            opacity = () => 0.6,
            stroke = () => "#123456";
        let updates = 0, attrs;
        expect(s.getAttribute("visible")).toBe(true);
        expect(box.getAttributes().visible).toBe(true);
        board.on("update", () => updates++);

        s.setAttribute(["resolution", 8], "colorMap: blue", {
            fillOpacity: 0.4,
            visible: false,
            layer: 4
        });
        expect(updates).toBe(1);
        attrs = s.getAttributes();
        expect(attrs.resolution).toBe(8);
        expect(attrs.colormap).toBe("blue");
        expect(attrs.fillopacity).toBe(0.4);
        expect(s.getAttribute("Resolution")).toBe(8);
        expect(s.getAttribute("colorMap")).toBe("blue");
        expect(s.getAttribute("fillOpacity")).toBe(0.4);
        expect(s.element2D.getAttribute("visible")).toBe(false);
        expect(s.getAttribute("layer")).toBe(4);
        expect(s.element2D.getAttribute("layer")).toBe(4);

        board.suspendUpdate();
        s.setAttribute({ colorMap: color, fillOpacity: opacity, visible: true });
        box.setAttribute({ walls: ["x"], strokeColor: stroke, layer: 2 });
        expect(board.isSuspendedUpdate).toBe(true);
        expect(updates).toBe(1);
        board.unsuspendUpdate();
        expect(updates).toBe(2);
        expect(s.getAttribute("colorMap")).toBe(color);
        expect(s.getAttributes().fillopacity).toBe(opacity);
        expect(s.mesh().nu).toBe(8);
        expect(box.getAttribute("strokeColor")).toBe(stroke);
        attrs = box.getAttributes();
        expect(attrs.walls).toEqual(["x"]);
        expect(box.element2D.evalVisProp("strokecolor")).toBe("#123456");
        attrs.walls?.push("y");
        expect(box.getAttribute("walls")).toEqual(["x"]);
        s.setAttribute("visible: false");
        expect(s.drawable.visible).toBe(false);
        expect(s.getAttribute("visible")).toBe(false);
    });

    it("reads polyline patterns and arrow settings independently of the SVG helpers", function () {
        view = gl3d.createSurfaceView(board);
        const ends = [
                [0, 0, 0],
                [1, 1, 1]
            ],
            clip = () => [0, 1],
            width = () => 3,
            line = view.create("polyline3d", [ends], { zClip: clip, dash: [6, 3] }),
            arrow = view.create("arrow3d", ends, { headSize: 8 });
        expect(line.getAttribute("zClip")).toBe(clip);
        expect(line.getAttributes().dash).toEqual([6, 3]);
        expect(line.element2D.getAttribute("dash")).toBe(0);
        line.setAttribute({ dash: 2 });
        expect(line.getAttribute("dash")).toBe(2);
        expect(line.element2D.getAttribute("dash")).toBe(2);

        let updates = 0;
        board.on("update", () => updates++);
        arrow.setAttribute({ headSize: 12, strokeWidth: width });
        expect(updates).toBe(1);
        expect(arrow.getAttribute("headSize")).toBe(12);
        expect(arrow.getAttributes().strokewidth).toBe(width);
        expect(arrow.head.evalVisProp("strokewidth")).toBe(1);
        expect(arrow.shaft.evalVisProp("strokewidth")).toBe(3);
    });

    it("clips explicit surface levels but preserves their independent floor projection", function () {
        const s = surface((x) => x, 8),
            contour = view.create("contour3d", [s], { levels: [-0.75, 0.5, 0.75], position: "both" });
        expect(contour.path("surface", 2).length).toBeGreaterThan(0);
        s.setAttribute({ zClip: [-0.5, 0.5] });
        expect(contour.path("surface", 0)).toEqual([]);
        expect(contour.path("surface", 1).length).toBeGreaterThan(0);
        expect(contour.path("surface", 2)).toEqual([]);
        expect(contour.path("floor", 2).length).toBeGreaterThan(0);
        s.setAttribute({ zClip: false });
        expect(contour.path("surface", 2).length).toBeGreaterThan(0);
    });

    it("updates arrow occlusion, halos and tags like a fresh arrow", async function () {
        view = gl3d.createSurfaceView(board, {
            camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        surface(() => 0, 8);
        await waitForMode(view.glLayer());
        const a = [-0.7, 0, -0.5],
            b = [0.7, 0, -0.5],
            on = { occlusion: true, tag: "new", halo: true },
            off = { occlusion: false, tag: null, halo: false },
            arrow = view.create("arrow3d", [a, b], { name: "a", tag: "old", occlusion: false }),
            enabled = view.create("arrow3d", [b, a], { name: "b", ...on }),
            disabled = view.create("arrow3d", [a, b], { name: "c", ...off });
        function read(el) {
            const { shaft, head, label } = el,
                parts = [shaft.element2D, shaft.hiddenCurve, ...shaft.haloCurves, head, label];
            return {
                tip: el.tipOccluded(),
                lengths: shaft.occlusionStats,
                tags: parts.filter(Boolean).map((part) => part.rendNode.dataset.sx),
                opacity: [
                    head.evalVisProp("fillopacity"),
                    head.evalVisProp("strokeopacity"),
                    label.evalVisProp("strokeopacity"),
                    shaft.hiddenCurve?.evalVisProp("strokeopacity")
                ]
            };
        }
        board.update();
        expect(enabled.tipOccluded()).toBe(true);
        expect(enabled.shaft.occlusionStats.hidden).toBeCloseTo(129, 5);
        expect(disabled.shaft.occlusionStats.visible).toBeCloseTo(129, 5);
        let updates = 0;
        board.on("update", () => updates++);
        arrow.setAttribute(on);
        expect(updates).toBe(1);
        expect(arrow.getAttribute("occlusion")).toBe(true);
        expect(read(arrow)).toEqual(read(enabled));

        board.suspendUpdate();
        arrow.setAttribute({ occlusion: { opacity: 0.25 }, strokeOpacity: 0.8 });
        expect(updates).toBe(1);
        board.unsuspendUpdate();
        expect(updates).toBe(2);
        expect(read(arrow).opacity).toEqual([0.2, 0.2, 0.2, 0.2]);
        // The SVG renderer queues writes to existing stroke and fill attributes.
        await new Promise((resolve) => frame.contentWindow.setTimeout(resolve, 1));
        for (const part of [arrow.head, arrow.label])
            expect(part.rendNode.getAttribute("fill-opacity")).toBe("0.2");

        updates = 0;
        arrow.setAttribute({ ...off, strokeOpacity: 1 });
        expect(updates).toBe(1);
        expect(read(arrow)).toEqual(read(disabled));
        enabled.setAttribute(off);
        expect(updates).toBe(2);
        expect(read(enabled)).toEqual(read(disabled));
    }, 15000);

    it("draws new contour levels and positions in the first update", async function () {
        const s = surface((x) => x, 8),
            levels = (lo, hi) => [lo / 2, 0, hi / 2],
            contour = view.create("contour3d", [s], { levels: [0], occlusion: false });
        let updates = 0;
        board.on("update", () => updates++);
        contour.setAttribute({ levels: [-0.3, 0.3] });
        expect(updates).toBe(1);
        expect(contour.getAttribute("levels")).toEqual([-0.3, 0.3]);
        expect(contour.levels).toEqual([-0.3, 0.3]);
        expect(contour.curves.surface.length).toBe(2);
        for (const c of contour.curves.surface)
            expect(c.element2D.rendNode.getTotalLength()).toBeGreaterThan(0);
        await Promise.resolve();
        expect(updates).toBe(1);

        contour.setAttribute({ position: "both" });
        expect(updates).toBe(2);
        expect(contour.curves.floor.length).toBe(2);

        board.suspendUpdate();
        contour.setAttribute({ levels: levels, tag: "new" });
        expect(board.isSuspendedUpdate).toBe(true);
        expect(updates).toBe(2);
        board.unsuspendUpdate();
        expect(contour.getAttributes().levels).toBe(levels);
        expect(contour.curves.floor.length).toBe(3);
        for (const c of contour.curves.floor)
            expect(c.element2D.rendNode.getTotalLength()).toBeGreaterThan(0);
        await Promise.resolve();
        expect(updates).toBe(3);

        contour.setAttribute({ levels: 1 });
        contour.setAttribute({ levels: [1] });
        expect(contour.levels).toEqual([1]);
    });

    it("draws an SVG wireframe with no GL slots and frees the layer with its board", async function () {
        const max = gl3d.GLBudget.max,
            renderer = board.renderer,
            dump = renderer.dumpToDataURI;
        gl3d.GLBudget.max = 0;
        try {
            view = gl3d.createSurfaceView(board);
            const s = view.create("glsurface3d", [() => 0, [-1, 1], [-1, 1]], {
                    resolution: 8,
                    wireframe: { lines: 4 }
                }),
                layer = view.glLayer(false),
                wire = s.element2D.rendNode;
            await waitForMode(layer);
            // SVGRenderer queues changes to existing stroke attributes on a 1 ms timer.
            await new Promise((resolve) => frame.contentWindow.setTimeout(resolve, 1));
            expect(layer.mode).toBe("cpu");
            expect(layer.depth().source).toBe("cpu");
            expect(wire.getTotalLength()).toBeGreaterThan(0);
            expect(wire.getAttribute("stroke-opacity")).toBe("1");
            jxg.JSXGraph.freeBoard(board);
            board = null;
            expect(layer.destroyed).toBe(true);
            expect(layer.canvas.isConnected).toBe(false);
            expect(renderer.dumpToDataURI).toBe(dump);
        } finally {
            gl3d.GLBudget.max = max;
        }
    }, 15000);

    it("picks the front surface at the SVG projection and tests occlusion against it", async function () {
        let hit;
        const lower = surface(() => -0.25, 32),
            upper = surface(() => 0.25, 32),
            layer = view.glLayer();
        await waitForMode(layer);
        expect(["webgl2", "webgl1", "cpu"]).toContain(layer.mode);
        expect(layer.depth().source).toBe(layer.live && layer.caps.highp ? "gpu" : "cpu");
        hit = pick([0, 0, 0.25]);
        expect(hit.element).toBe(upper);
        expect(hit.xyz[0]).toBeCloseTo(0, 4);
        expect(hit.xyz[1]).toBeCloseTo(0, 4);
        expect(view.isOccluded([0, 0, 0])).toBe(true);
        upper.setAttribute({ visible: false });
        expect(view.isOccluded([0, 0, 0])).toBe(false);
        expect(view.glLayer()).toBe(lower.layer);
    }, 15000);

    it("keeps the first depth tie and honours polygon offset while moving", function () {
        view = gl3d.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
        const first = surface(() => 0, 8),
            second = surface(() => 0, 8),
            layer = view.glLayer(),
            centre = [0, 0, 0];
        expect(previewDepth(layer).source).toBe("cpu");
        for (const [offset, front, back] of [
            [0, first, second],
            [-1, second, first],
            [1, first, second]
        ]) {
            second.setAttribute({ polygonOffset: offset });
            expect(pick(centre)?.element === front).withContext("offset " + offset).toBe(true);
            expect(view.isOccluded(centre, { on: front })).toBe(false);
            expect(view.isOccluded(centre, { on: back })).toBe(true);
        }
    });

    it("keeps the bounds, wireframe and CPU picks of a plane on a decimal clip face", async function () {
        const max = gl3d.GLBudget.max;
        gl3d.GLBudget.max = 0;
        try {
            view = gl3d.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
            const plane = surface(() => 0, 8),
                layer = view.glLayer(),
                height = new Float32Array([0.1]);
            await waitForMode(layer);
            expect(layer.mode).toBe("cpu");
            // The two magnitudes round in opposite directions in Float32.
            for (const z of [0.1, -0.1, 0.7, -0.7]) {
                plane.setData([() => z, [-1, 1], [-1, 1]]);
                for (const zClip of [[-1, z], [z, 1], "auto"]) {
                    plane.setAttribute({ zClip });
                    board.update();
                    const bounds = [[-1, 1], [-1, 1], [Math.fround(z), Math.fround(z)]];
                    expect(plane.dataBounds()).toEqual(bounds);
                    expect(layer.dataBounds()).toEqual(bounds);
                    expect(plane.element2D.dataX.length).toBeGreaterThan(0);
                    expect(pick([0, 0, z])?.element === plane).toBe(true);
                    expect(view.isOccluded([0, 0, -0.9])).toBe(true);
                }
            }
            // An already-rounded sample still belongs to the decimal face.
            plane.setData([() => height[0], [-1, 1], [-1, 1]]);
            plane.setAttribute({ zClip: [-1, 0.1] });
            expect(plane.element2D.dataX.length).toBeGreaterThan(0);
            new Uint32Array(height.buffer)[0]++;
            plane.setData([() => height[0], [-1, 1], [-1, 1]]);
            board.update();
            expect(plane.element2D.dataX.length).toBe(0);
            expect(layer.dataBounds()).toBeNull();
            expect(layer.depth().id.includes(plane.drawable.id)).toBe(false);
        } finally {
            gl3d.GLBudget.max = max;
        }
    }, 15000);

    it("keeps the full mesh and restores it after a camera preview", function () {
        const s = surface((x, y) => x * y, 96),
            layer = view.glLayer(),
            full = s.mesh(),
            previous = previewDepth(layer);
        expect(s.drawable.mesh().nu).toBe(32);
        expect(previous.source).toBe("cpu");
        view.setView(view.angles.az + 0.2, view.angles.el);
        expect(layer.depth()).not.toBe(previous);
        expect(layer.depth().id.includes(s.drawable.id)).toBe(true);
        layer.setMotion(false);
        board.update();
        expect(s.drawable.mesh()).toBe(full);
        expect(layer.depth().width).toBe(board.canvasWidth);
    });

    it("previews callback colours in mesh order and refreshes them on replacement", function () {
        const s = surface(() => 0.25, [65, 67]),
            layer = view.glLayer(),
            count = s.mesh().positions.length / 3,
            rgb = [0, 0, 0];
        let calls = 0, mesh, colors, depthKey;

        function color(x, y, z) {
            calls++;
            rgb[0] = 255 * (x + 1) / 2;
            rgb[1] = 255 * (y + 1) / 2;
            rgb[2] = 255 * z;
            return rgb;
        }

        s.setAttribute({ colorMap: color });
        previewDepth(layer);
        mesh = s.drawable.mesh();
        colors = s.drawable.style().colors;
        expect(mesh.nu).toBe(32);
        expect(colors.length).toBe(3 * 33 * 33);
        expect(colors.every((c, i) =>
            c === (i % 3 === 2 ? 0.25 : Math.fround((mesh.positions[i] + 1) / 2))
        )).toBe(true);
        view.setView(view.angles.az + 0.2, view.angles.el);
        expect(s.drawable.style().colors === colors).toBe(true);
        expect(calls).toBe(count);

        depthKey = layer.depth().key;
        s.setAttribute({ colorMap: (x, y, z) => color(x, y, 1 - z) });
        expect(layer.depth().key).toBe(depthKey);
        expect(s.drawable.mesh() === mesh).toBe(true);
        expect(s.drawable.style().colors[2]).toBe(0.75);
        expect(calls).toBe(2 * count);
        s.setData([() => 0.5, [-1, 1], [-1, 1]]);
        expect(layer.depth().key).not.toBe(depthKey);
        expect(s.drawable.style().colors[2]).toBe(0.5);
        layer.setMotion(false);
        board.update();
        expect(s.drawable.mesh()).toBe(s.mesh());
        expect(s.drawable.style().colors).toBe(s.style().colors);
        expect(s.style().colors.length).toBe(3 * count);
        expect(calls).toBe(3 * count);
        s.setAttribute({ colorMap: "ramp" });
        expect(s.drawable.style().colors).toBeNull();
    });

    it("keeps a gap in the SVG wire crossing an isolated hole during motion", async function () {
        const max = gl3d.GLBudget.max;
        gl3d.GLBudget.max = 0;
        try {
            view = gl3d.createSurfaceView(board, { camera: { azimuth: 0, elevation: Math.PI / 2 } });
            const y = -1 + 6 / 64,
                s = view.create("glsurface3d", [
                    (u, v) => (u === 0 && v === y ? NaN : 0), [-1, 1], [-1, 1]
                ], { resolution: 128, occluder: false });
            await waitForMode(s.layer);
            previewDepth(s.layer);
            expect(s.layer.mode).toBe("cpu");
            expect(s.drawable.mesh().nu).toBeLessThan(128);
            checkGap(s._wf.samples);
            function checkGap(samples) {
                expect(samples.some((a) => a && a.uv[0] === 0 && a.uv[1] < y)).toBe(true);
                expect(samples.some((a) => a && a.uv[0] === 0 && a.uv[1] > y)).toBe(true);
                expect(samples.some((a, i) => {
                    const b = samples[i + 1];
                    return a && b && a.uv[0] === 0 && b.uv[0] === 0 && a.uv[1] < y && b.uv[1] > y;
                })).toBe(false);
            }
        } finally {
            gl3d.GLBudget.max = max;
        }
    });

    it("preserves missing triangles across a singularity while moving", function () {
        const s = surface((x) => 1 / x, 64),
            mesh = s.mesh();
        expect(mesh.indices.length).toBeLessThan(6 * 64 * 64);
        view.glLayer().setMotion(true);
        expect(s.drawable.mesh()).toBe(mesh);
    });

    it("extracts unsorted contour levels from the same triangles as a single level", function () {
        const mesh = surface((x, y) => x * y, 16).mesh(),
            levels = [0.25, -0.5, 0.125],
            lines = gl3d.contour.contourLinesForLevels(mesh, levels);
        levels.forEach(function (level, i) {
            expect(lines[i].length).toBe(2);
            expect(lines[i]).toEqual(gl3d.contour.contourLines(mesh, level));
        });
    });

    it("keeps the reversed edges of a Möbius strip joined during motion", function () {
        const mesh = gl3d.mesh.sampleParametric(
                (u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u),
                (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
                (u, v) => v * Math.sin(u / 2) + v * v,
                [0, 2 * Math.PI],
                [-1, 1],
                { nu: 64, nv: 33 }
            ),
            preview = gl3d.mesh.motionMesh(mesh),
            row = preview.nu + 1;
        expect(preview.nv).toBeLessThan(mesh.nv);
        for (let j = 0; j <= preview.nv; j++) {
            const left = j * row,
                right = (preview.nv - j) * row + preview.nu;
            for (let k = 0; k < 3; k++) {
                expect(preview.positions[3 * left + k]).toBeCloseTo(
                    preview.positions[3 * right + k],
                    6
                );
            }
        }
    });

    it("keeps current picks through hidden edits and uses the updated surface on reveal", function () {
        const base = surface(() => 0, 8),
            other = surface(() => -0.5, 8),
            layer = view.glLayer();
        let before;
        other.setAttribute({ visible: false });
        before = previewDepth(layer);
        other.setData([() => 0.5, [-1, 1], [-1, 1]]);
        board.update();
        expect(layer.depth() === before).toBe(true);
        expect(pick([0, 0, 0]).element === base).toBe(true);
        other.setAttribute({ visible: true });
        expect(layer.depth() === before).toBe(false);
        expect(pick([0, 0, 0.5]).element === other).toBe(true);
    });

    it("resizes all auto meshes together and releases the last layer", function () {
        const first = surface((x, y) => x * y, "auto"),
            steps = first.mesh().nu,
            second = surface(() => 0, "auto"),
            layer = view.glLayer();
        expect(first.mesh().nu).toBe(second.mesh().nu);
        expect(first.mesh().nu).toBeLessThan(steps);
        view.removeObject(second);
        expect(first.mesh().nu).toBe(steps);
        view.removeObject(first);
        expect(layer.destroyed).toBe(true);
        expect(board.containerObj.querySelector(".jxg-gl")).toBeNull();
    });
});
