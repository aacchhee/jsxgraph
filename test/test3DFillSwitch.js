describe("A view with an optional fill painter", function () {
    var box, board, accept, frames;

    beforeAll(function () {
        JXG.registerView3DExtension("fills", {
            api: 1,
            attach: function (view) {
                return {
                    api: {},
                    render: function (camera) {
                        view.paintFills(function (sets) {
                            frames.push({ camera: camera, sets: sets });
                            return accept;
                        });
                    }
                };
            }
        });
    });

    beforeEach(function () {
        box = document.createElement("div");
        box.id = "fillHost";
        box.style.cssText = "width:420px;height:420px";
        document.body.appendChild(box);
        accept = false;
        frames = [];
        jasmine.clock().install();
    });

    function close() {
        JXG.JSXGraph.freeBoard(board);
        board = null;
        box.innerHTML = "";
    }

    afterEach(function () {
        if (board) {
            close();
        }
        box.remove();
        jasmine.clock().uninstall();
    });

    function init(mode) {
        board = JXG.JSXGraph.initBoard(box.id, {
            id: "fillSwitchBoard",
            boundingbox: [-5, 5, 5, -5], showNavigation: false, showCopyright: false,
            resize: { enabled: false }, keyboard: { enabled: true }
        });
        return board.create("view3d", [
            [-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]
        ], { fills: mode, axesPosition: "none" });
    }

    function solid(view) {
        return view.create("polyhedron3d", [
            [[-1, -1, 0], [1, -1, 0], [0, 1, 1]], [[0, 1, 2]]
        ], { fillColorArray: ["#228844"], fillOpacity: 1 });
    }

    function cycle(mode) {
        var view = init(mode), area = solid(view), face = area.faces[0],
            curve = face.element2D, node = curve.rendNode,
            point = view.create("point3d", [1, 1, 1], { name: "P", withLabel: false }),
            text = view.create("text3d", [[-1, 1, 1], "T"], { display: "internal", fixed: false }),
            hits = 0, mark, svg, i, last;

        curve.on("down", function () { hits++; });
        view.setAttribute({ fills: mode === "webgl" ? "native" : "webgl" });
        for (i = 0; i < 10; i++) {
            mark = (i % 2 ? text : point).element2D.rendNode;
            mark.focus();
            expect(document.activeElement).toBe(mark);
            accept = true;
            face.setAttribute({ fillColor: i % 2 ? "#dd2200" : "#003388" });
            board.update();
            jasmine.clock().tick(200);
            expect(board.objects[curve.id]).toBe(curve);
            expect(view.objects[face.id]).toBe(face);
            expect(curve.rendNode).toBe(node);
            expect(curve.visPropCalc.visible).toBeTrue();
            expect(node.getAttribute("opacity")).toBe(mode === "webgl" ? "0" : null);
            expect(document.activeElement).toBe(mark);
            if (mode === "webgl") {
                last = frames[frames.length - 1].sets.filter(function (set) { return set.id === area.id; })[0];
                expect(last.faces[0].color).toBe(i % 2 ? "#dd2200" : "#003388");
            }
            accept = false;
            board.update();
            jasmine.clock().tick(200);
            expect(node.getAttribute("opacity")).toBeNull();
            expect(document.activeElement).toBe(mark);
            curve.triggerEventHandlers(["down"], []);
        }
        expect(hits).toBe(10);
        svg = board.renderer.svgRoot.outerHTML;
        close();
        return svg;
    }

    it("keeps ids, handlers and keyboard focus through ten acceptances and refusals", function () {
        var original = cycle("native");
        expect(frames.length).toBe(0);
        expect(cycle("webgl")).toBe(original);
    });

    it("hands back the whole view with a single warning for unsupported fills", function () {
        var view = init("webgl"), area = solid(view), node = area.faces[0].element2D.rendNode;
        spyOn(JXG, "warn");
        accept = true;
        board.update();
        expect(node.getAttribute("opacity")).toBe("0");
        [
            ["sphere3d", [[0, 0, 0], 0.5]],
            ["circle3d", [[0, 0, 0], [0, 0, 1], 1]],
            ["polygon3d", [[0, 0, 0], [1, 0, 0], [0, 1, 0]]],
            ["plane3d", [[0, 0, 0], [1, 0, 0], [0, 1, 0]]]
        ].forEach(function (spec) {
            var el = view.create(spec[0], spec[1], { fillColor: "#224488", fillOpacity: 1 });
            board.update();
            board.update();
            expect(node.getAttribute("opacity")).toBeNull();
            view.removeObject(el);
            board.update();
            expect(node.getAttribute("opacity")).toBe("0");
        });
        expect(JXG.warn).toHaveBeenCalledTimes(1);
    });
});
