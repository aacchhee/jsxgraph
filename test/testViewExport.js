describe("View export", function () {
    var hostBox, board, view, canvas, original, makeImage, start, n = 0;

    beforeEach(function () {
        var name = "exportTest" + (++n);
        hostBox = document.createElement("div");
        hostBox.id = "viewExport";
        hostBox.style.cssText = "width:250px;height:250px";
        document.body.appendChild(hostBox);
        canvas = document.createElement("canvas");
        canvas.id = "viewTarget";
        document.body.appendChild(canvas);
        board = JXG.JSXGraph.initBoard(hostBox.id, {showNavigation: false});
        view = board.create("view3d", [[-2, -2], [4, 4], [[-1, 1], [-1, 1], [-1, 1]]]);
        original = document.createElement("canvas");
        makeImage = function () {
            var image = document.createElementNS("http://www.w3.org/2000/svg", "rect");
            image.setAttribute("id", "pictureExport");
            image.setAttribute("width", "25");
            image.setAttribute("height", "25");
            image.setAttribute("fill", "#f70515");
            return image;
        };
        start = function (contribute) {
            JXG.registerView3DExtension(name, {
                api: 1,
                attach: function (v, host) {
                    host.mount(original, {layer: 0, exportNode: contribute});
                    return {};
                }
            });
            view.extension(name);
        };
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        hostBox.remove();
        canvas.remove();
    });

    function svg() {
        var url = board.renderer.dumpToDataURI();
        expect(typeof url).toBe("string");
        return atob(url.split(",")[1]);
    }

    it("serializes the contribution in place of its canvas and restores the original", function () {
        start(function (ctx) {
            expect(ctx.mayWait).toBe(false);
            expect(ctx.camera).toEqual(view.camera());
            expect(ctx.width).toBe(250);
            expect(ctx.height).toBe(250);
            return makeImage();
        });
        expect(svg()).toContain("pictureExport");
        expect(svg()).not.toContain("<canvas");
        expect(original.isConnected).toBe(true);
    });

    it("waits for an asynchronous contribution without hiding the live picture", function (done) {
        var finish, result;
        start(function (ctx) {
            expect(ctx.mayWait).toBe(true);
            return new Promise(function (resolve) { finish = resolve; });
        });
        result = board.renderer.dumpToCanvas(canvas.id, 250, 250);
        expect(original.isConnected).toBe(true);
        finish(makeImage());
        result.then(function () {
            expect(Array.from(canvas.getContext("2d").getImageData(5, 5, 1, 1).data))
                .toEqual([247, 5, 21, 255]);
            expect(original.isConnected).toBe(true);
            done();
        }).catch(done.fail);
    });

    it("omits a promise in synchronous export with one warning", function () {
        spyOn(JXG, "warn");
        start(function () { return Promise.resolve(makeImage()); });
        expect(svg()).not.toContain("pictureExport");
        expect(svg()).not.toContain("<canvas");
        expect(JXG.warn.calls.count()).toBe(1);
        expect(original.isConnected).toBe(true);
    });

    it("still exports the board if a contribution rejects", function (done) {
        spyOn(JXG, "warn");
        start(function () { return Promise.reject(new Error("missing")); });
        board.renderer.dumpToCanvas(canvas.id, 250, 250).then(function () {
            expect(JXG.warn.calls.count()).toBe(1);
            expect(original.isConnected).toBe(true);
            done();
        }).catch(done.fail);
    });
});
