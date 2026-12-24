describe("View picture", function () {
    var board, container, view, calls, api, host, handle, factory, name,
        serial = 0, ends;

    function makeView() {
        return board.create("view3d", [[-2, -2], [4, 4], [[-1, 1], [-1, 1], [-1, 1]]]);
    }

    function init(renderer) {
        board = JXG.JSXGraph.initBoard(container.id, {
            renderer: renderer, axis: false, showNavigation: false
        });
        view = makeView();
    }

    beforeEach(function () {
        container = document.createElement("div");
        container.id = "viewPictures";
        container.style.cssText = "width:360px;height:360px";
        document.body.appendChild(container);
        calls = [];
        ends = [];
        name = "picture" + (++serial);
        api = {};
        factory = {
            api: 1,
            attach: function (v, h) {
                host = h;
                handle = h.mount(document.createElement("canvas"), {layer: 3});
                return {
                    api: api,
                    render: function (c) { calls.push([v, c]); },
                    detach: function (reason) { ends.push(reason); }
                };
            }
        };
        init("svg");
    });

    afterEach(function () {
        if (board.renderer) {
            JXG.JSXGraph.freeBoard(board);
        }
        container.remove();
    });

    it("checks versions and names and attaches lazily once", function () {
        spyOn(JXG, "warn");
        expect(view.extension(name)).toBeNull();
        expect(JXG.registerView3DExtension(name, {api: 2, attach: factory.attach})).toBe(false);
        expect(JXG.registerView3DExtension(name, factory)).toBe(true);
        expect(JXG.registerView3DExtension(name, factory)).toBe(false);
        expect(JXG.warn.calls.count()).toBe(2);
        expect(container.querySelector("canvas")).toBeNull();
        expect(view.extension(name)).toBe(api);
        expect(view.extension(name)).toBe(api);
        expect(host.camera()).toEqual(view.camera());
        expect(container.querySelectorAll("canvas").length).toBe(1);
    });

    it("places a node under its peers and changes layers", function () {
        var point = board.create("point", [0, 0], {layer: 3}), node;
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        node = container.querySelector("canvas").parentNode;
        expect(node.localName).toBe("foreignObject");
        expect(point.rendNode.parentNode.firstChild).toBe(node);
        handle.setLayer(5);
        expect(board.renderer.layer[5].firstChild).toBe(node);
        handle.remove();
        expect(node.isConnected).toBe(false);
    });

    it("renders once before updated marks and after creation and highlight", function () {
        var p, original;
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        p = board.create("point", [1, 2], {name: ""});
        expect(calls.length).toBe(1);
        p.highlight();
        expect(calls.length).toBe(2);
        p.noHighlight();
        expect(calls.length).toBe(3);
        original = p.updateRenderer;
        p.updateRenderer = function () {
            expect(calls.length).toBe(4);
            return original.apply(this, arguments);
        };
        board.update();
        expect(calls.length).toBe(4);
        expect(calls[3][1]).toEqual(view.camera());
        p.updateRenderer = original;
    });

    it("coalesces render requests and ignores a released host", function (done) {
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        host.requestRender();
        host.requestRender();
        expect(calls.length).toBe(0);
        window.requestAnimationFrame(function () {
            expect(calls.length).toBe(1);
            board.removeObject(view);
            expect(ends).toEqual(["view"]);
            expect(host.camera()).toBeNull();
            expect(host.mount(document.createElement("canvas"), {layer: 0})).toBeNull();
            expect(container.querySelector("canvas")).toBeNull();
            done();
        });
    });

    it("ends each mounted view once before the container is reused", function () {
        var old = board;
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        makeView().extension(name);
        init("svg");
        expect(ends).toEqual(["reuse", "reuse"]);
        expect(JXG.boards[old.id]).toBe(old);
        JXG.JSXGraph.freeBoard(old);
        expect(ends.length).toBe(2);
    });

    it("releases a failed creation and keeps an earlier picture", function () {
        var second = makeView();
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        JXG.registerElement("testfailedpicture3d", function (b, parents) {
            parents[0].extension(name);
            throw new Error("after mount");
        });
        expect(function () {
            second.create("testfailedpicture3d", []);
        }).toThrowError("after mount");
        expect(ends).toEqual(["creation"]);
        expect(container.querySelectorAll("canvas").length).toBe(1);
        board.update();
        expect(calls[calls.length - 1][0]).toBe(view);
    });

    it("discards a throwing picture once and keeps updating SVG", function () {
        var p = board.create("point", [0, 0]);
        spyOn(JXG, "warn");
        spyOn(factory, "attach").and.callFake(function (v, h) {
            h.mount(document.createElement("canvas"), {layer: 0});
            return {
                render: function () { throw new Error("lost"); },
                detach: function (reason) { ends.push(reason); }
            };
        });
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        board.update();
        board.update();
        expect(ends).toEqual(["error"]);
        expect(JXG.warn.calls.count()).toBe(1);
        expect(container.querySelector("canvas")).toBeNull();
        expect(p.rendNode.isConnected).toBe(true);
    });

    it("renders both views below a canvas board and warns once about export", function () {
        var second, canvas;
        if (board.renderer) {
            JXG.JSXGraph.freeBoard(board);
        }
        init("canvas");
        second = makeView();
        canvas = container.querySelector("canvas");
        spyOn(JXG, "warn");
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        second.extension(name);
        board.update();
        expect(calls.map(function (item) { return item[0].id; })).toEqual([view.id, second.id]);
        expect(container.firstChild.nextSibling.nextSibling).toBe(canvas);
        expect(JXG.warn.calls.count()).toBe(1);
        if (board.renderer) {
            JXG.JSXGraph.freeBoard(board);
        }
        expect(ends).toEqual(["board", "board"]);
        init("svg");
    });

    it("does not mount without a renderer", function () {
        if (board.renderer) {
            JXG.JSXGraph.freeBoard(board);
        }
        init("no");
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        expect(handle).toBeNull();
    });
    it("rolls back the first picture and preserves the original exception", function () {
        var error = new Error("failed creator"), caught;
        JXG.registerView3DExtension(name, factory);
        JXG.registerElement("testfirstpicture3d", function (b, parents) {
            parents[0].extension(name);
            throw error;
        });
        try {
            view.create("testfirstpicture3d", []);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBe(error);
        expect(ends).toEqual(["creation"]);
        expect(container.querySelector("canvas")).toBeNull();
        expect(view.extension(name)).toBe(api);
    });

    it("releases a partial mount if attaching fails", function () {
        spyOn(JXG, "warn");
        JXG.registerView3DExtension(name, {
            api: 1,
            attach: function (v, h) {
                h.mount(document.createElement("canvas"));
                throw new Error("attach");
            }
        });
        expect(view.extension(name)).toBeNull();
        board.update();
        expect(container.querySelector("canvas")).toBeNull();
    });

    it("can release itself and cancel its pending frame even if detach throws", function () {
        var win = container.ownerDocument.defaultView;
        spyOn(JXG, "warn");
        spyOn(win, "cancelAnimationFrame").and.callThrough();
        JXG.registerView3DExtension(name, {
            api: 1,
            attach: function (v, h) {
                h.mount(document.createElement("canvas"));
                return {
                    render: function () {
                        h.requestRender();
                        h.release();
                    },
                    detach: function () {
                        ends.push("released");
                        throw new Error("detach");
                    }
                };
            }
        });
        view.extension(name);
        board.update();
        board.update();
        expect(ends).toEqual(["released"]);
        expect(win.cancelAnimationFrame).toHaveBeenCalled();
        expect(container.querySelector("canvas")).toBeNull();
    });

    it("allows a drawing callback to remove its view", function () {
        var point = board.create("point", [0, 0]);
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        JXG.registerView3DExtension(name + "remove", {
            api: 1,
            attach: function (v) {
                return {render: function () { board.removeObject(v); }};
            }
        });
        view.extension(name + "remove");
        board.update();
        expect(ends).toEqual(["view"]);
        expect(container.querySelector("canvas")).toBeNull();
        expect(point.rendNode.isConnected).toBe(true);
        expect(view.extension(name)).toBeNull();
    });

    it("allows a drawing callback to free its board", function () {
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        JXG.registerView3DExtension(name + "free", {
            api: 1,
            attach: function () {
                return {render: function () { JXG.JSXGraph.freeBoard(board); }};
            }
        });
        view.extension(name + "free");
        board.update();
        expect(ends).toEqual(["board"]);
        expect(board.renderer).toBeUndefined();
        expect(container.firstChild).toBeNull();
    });

    it("can create a point and a second picture while drawing without recursion", function () {
        var point, count = 0;
        JXG.registerView3DExtension(name, factory);
        JXG.registerView3DExtension(name + "first", {
            api: 1,
            attach: function (v) {
                return {render: function () {
                    count++;
                    if (!point) {
                        point = board.create("point", [1, 1]);
                        v.extension(name);
                    }
                }};
            }
        });
        view.extension(name + "first");
        board.suspendUpdate();
        board.update();
        expect(count).toBe(0);
        board.unsuspendUpdate();
        expect(count).toBe(1);
        expect(point.rendNode.isConnected).toBe(true);
        board.update();
        expect(calls.length).toBe(1);
        expect(count).toBe(2);
    });

    it("survives a hidden container and ends when the page empties it", function (done) {
        container.style.display = "none";
        JXG.registerView3DExtension(name, factory);
        view.extension(name);
        board.update();
        container.style.display = "";
        board.update();
        expect(ends).toEqual([]);
        container.textContent = "";
        window.requestAnimationFrame(function () {
            expect(ends).toEqual(["container"]);
            expect(host.mount(document.createElement("canvas"))).toBeNull();
            done();
        });
    });
});
