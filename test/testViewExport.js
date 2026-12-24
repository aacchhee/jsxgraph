describe("View3D picture export", function () {
    var container, board, view, target, id = 0;

    function makeView() {
        return board.create("view3d", [[-2, -2], [4, 4], [[-1, 1], [-1, 1], [-1, 1]]]);
    }

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width: 250px; height: 250px";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {
            renderer: "svg", showNavigation: false, showCopyright: false
        });
        view = makeView();
        target = document.createElement("canvas");
        target.id = "pictureTarget";
        document.body.appendChild(target);
    });

    afterEach(function () {
        if (board.renderer) {
            JXG.JSXGraph.freeBoard(board);
        }
        container.remove();
        target.remove();
    });

    function picture(v, exportNode, options) {
        var name = "exportPicture" + (++id);
        JXG.registerView3DExtension(name, {
            api: 1,
            attach: function (owner, host) {
                host.mount(document.createElement("canvas"), options || {layer: 0, exportNode: exportNode});
                return {api: host};
            }
        });
        return v.extension(name);
    }

    function rect(color) {
        var node = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        node.setAttribute("width", "25");
        node.setAttribute("height", "25");
        node.setAttribute("fill", color);
        return node;
    }

    function svg() {
        var uri = board.renderer.dumpToDataURI();
        expect(typeof uri).toBe("string");
        return atob(uri.split(",")[1]);
    }

    function pixel(canvas) {
        return Array.from(canvas.getContext("2d").getImageData(5, 5, 1, 1).data);
    }

    it("exports each picture in its layer without moving live nodes or changing inputs", function () {
        var other = makeView(), input, initial, context, root, observer, output;
        board.create("input", [0, 0, "before", "f"]);
        input = container.querySelector("input");
        initial = input.defaultValue;
        input.value = "after";
        picture(view, function (c) { context = c; return rect("#123456"); });
        picture(view, function () { return rect("#234567"); });
        picture(other, function () { return rect("#345678"); });
        root = container.querySelector("canvas").parentNode;
        observer = new MutationObserver(function () {});
        observer.observe(root.parentNode, {childList: true});
        output = svg();
        expect(observer.takeRecords().length).toBe(0);
        observer.disconnect();
        expect(context).toEqual({camera: view.camera(), width: 250, height: 250, mayWait: false});
        expect(output).toMatch(/#123456.*#234567.*#345678/);
        expect(output).not.toContain("<canvas");
        expect(output).toContain('value="after"');
        expect(input.defaultValue).toBe(initial);
        expect(container.querySelectorAll("canvas").length).toBe(3);
    });

    it("skips missing, invalid, throwing and asynchronous pictures in a synchronous dump", function () {
        var output;
        spyOn(JXG, "warn");
        picture(view);
        expect(picture(view, null, {
            get exportNode() { throw new Error("unavailable"); }
        })).toBeTruthy();
        picture(view, function () { return {}; });
        picture(view, function () { throw new Error("missing"); });
        picture(view, function () { return Promise.reject(new Error("missing")); });
        picture(view, function () { return rect("#123456"); });
        output = svg();
        expect(output).toContain("#123456");
        expect(output).not.toContain("<canvas");
        expect(svg()).toBe(output);
        expect(JXG.warn.calls.count()).toBe(5);
        expect(function () { board.update(); }).not.toThrow();
    });

    it("does not insert the result of a picture that releases itself", function () {
        var host = picture(view, function () {
            host.release();
            return rect("#123456");
        });
        expect(svg()).not.toContain("#123456");
        expect(container.querySelector("canvas")).toBeNull();
    });

    it("keeps a pending canvas export independent of the next two dumps", async function () {
        var finish, pending, original, next = document.createElement("canvas");
        picture(view, function (c) {
            if (!c.mayWait) {
                return rect("#123456");
            }
            if (finish) {
                return Promise.resolve(rect("#0011ff"));
            }
            return new Promise(function (resolve) { finish = resolve; });
        });
        original = container.querySelector("canvas");
        pending = board.renderer.dumpToCanvas(target.id, 250, 250);
        expect(svg()).toContain("#123456");
        expect(original.isConnected).toBe(true);
        next.id = "pictureTarget2";
        document.body.appendChild(next);
        try {
            await board.renderer.dumpToCanvas(next.id, 250, 250);
            expect(pixel(next)).toEqual([0, 17, 255, 255]);
        } finally {
            next.remove();
        }
        finish(rect("#f70515"));
        await pending;
        expect(pixel(target)).toEqual([247, 5, 21, 255]);
        expect(container.querySelector("canvas")).toBe(original);
    });

    it("still draws the other pictures when a promise rejects", async function () {
        spyOn(JXG, "warn");
        picture(view, function () { return Promise.reject(new Error("unavailable")); });
        picture(view, function () { return rect("#f70515"); });
        await board.renderer.dumpToCanvas(target.id, 250, 250);
        expect(pixel(target)).toEqual([247, 5, 21, 255]);
        expect(JXG.warn.calls.count()).toBe(1);
    });

    it("stops waiting for a picture when the board is freed", async function () {
        var pending;
        picture(view, function () { return rect("#f70515"); });
        picture(view, function () { return new Promise(function () {}); });
        pending = board.renderer.dumpToCanvas(target.id, 250, 250);
        JXG.JSXGraph.freeBoard(board);
        await pending;
        expect(pixel(target)).toEqual([247, 5, 21, 255]);
        expect(container.childNodes.length).toBe(0);
    });

    it("keeps two overlapping screenshots separate even with identical random IDs", async function () {
        var first = document.createElement("img"), second = document.createElement("img"),
            count, pending, finish, context = target.getContext("2d");

        function take(img) {
            return new Promise(function (resolve, reject) {
                img.onload = resolve;
                img.onerror = reject;
                expect(board.renderer.screenshot(board, img.id, true)).toBe(board.renderer);
            });
        }

        first.id = "firstScreenshot";
        second.id = "secondScreenshot";
        document.body.appendChild(first);
        document.body.appendChild(second);
        try {
            picture(view, function () {
                if (finish) {
                    return Promise.resolve(rect("#0011ff"));
                }
                return new Promise(function (resolve) { finish = resolve; });
            });
            spyOn(Math, "random").and.returnValue(0.5);
            count = document.querySelectorAll("canvas").length;
            pending = take(first);
            await take(second);
            context.drawImage(second, 0, 0, 250, 250);
            expect(pixel(target)).toEqual([0, 17, 255, 255]);
            expect(document.querySelectorAll("canvas").length).toBe(count);
            finish(rect("#f70515"));
            await pending;
            context.drawImage(first, 0, 0, 250, 250);
            expect(pixel(target)).toEqual([247, 5, 21, 255]);
            expect(document.querySelectorAll("canvas").length).toBe(count);
        } finally {
            first.remove();
            second.remove();
        }
    });

    it("closes an unfinished screenshot when the board is freed", async function () {
        var renderer = board.renderer, next = container.nextSibling, overlay, pending;
        picture(view, function () { return new Promise(function () {}); });
        spyOn(renderer, "dumpToCanvas").and.callThrough();
        renderer.screenshot(board, "", true);
        overlay = container.nextSibling;
        pending = renderer.dumpToCanvas.calls.mostRecent().returnValue;
        JXG.JSXGraph.freeBoard(board);
        await pending;
        expect(container.nextSibling).toBe(next);
        if (overlay !== next) {
            overlay.remove();
        }
    });

    it("does not open an empty screenshot over a hidden board", function () {
        var next = container.nextSibling;
        picture(view, function () { return rect("#f70515"); });
        container.style.display = "none";
        board.renderer.screenshot(board);
        expect(container.nextSibling).toBe(next);
        if (container.nextSibling !== next) {
            container.nextSibling.remove();
        }
    });

    it("does not restore navigation after the exporter frees its board", async function () {
        var renderer, next = container.nextSibling, overlay;
        JXG.JSXGraph.freeBoard(board);
        board = JXG.JSXGraph.initBoard(container, {renderer: "svg", showNavigation: true});
        view = makeView();
        renderer = board.renderer;
        expect(document.getElementById(renderer.uniqName("navigationbar"))).not.toBeNull();
        picture(view, function () {
            JXG.JSXGraph.freeBoard(board);
            return null;
        });
        spyOn(renderer, "dumpToCanvas").and.callThrough();
        renderer.screenshot(board, "", true);
        overlay = container.nextSibling;
        await renderer.dumpToCanvas.calls.mostRecent().returnValue;
        expect(container.firstChild).toBeNull();
        expect(container.nextSibling).toBe(next);
        if (overlay !== next) {
            overlay.remove();
        }
    });

    it("uses the replacement instead of converting images in a live widget", function () {
        var host = picture(view, function () { return null; }), widget = document.createElement("div"),
            image = document.createElementNS("http://www.w3.org/2000/svg", "image");
        widget.appendChild(image);
        host.mount(widget, {exportNode: function () { return rect("#28515d"); }});
        expect(svg()).toContain("#28515d");
        expect(image.parentNode).toBe(widget);
        expect(image.attributes.length).toBe(0);
    });

    it("closes a waiting screenshot on reuse even if its last picture was released", async function () {
        var host = picture(view, function () { return new Promise(function () {}); }),
            renderer = board.renderer, next = container.nextSibling, overlay, replacement;
        spyOn(renderer, "dumpToCanvas").and.callThrough();
        renderer.screenshot(board, "", true);
        overlay = container.nextSibling;
        host.release();
        replacement = JXG.JSXGraph.initBoard(container, {renderer: "svg"});
        try {
            await renderer.dumpToCanvas.calls.mostRecent().returnValue;
            expect(container.nextSibling).toBe(next);
            expect(replacement.renderer.svgRoot.isConnected).toBe(true);
        } finally {
            if (overlay !== next) {
                overlay.remove();
            }
            JXG.JSXGraph.freeBoard(replacement);
        }
    });
});
