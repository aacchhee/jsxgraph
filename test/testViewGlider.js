describe("Glider host contract", function () {
    var box, board, view, s = Math.SQRT1_2, r = [-2, 2],
        f = function (x, y) { return x * y / 3; };

    beforeEach(function () {
        box = document.createElement("div");
        box.id = "gliderHost";
        box.style.cssText = "width:500px;height:500px";
        document.body.appendChild(box);
        board = JXG.JSXGraph.initBoard(box.id, {boundingbox: [-8, 8, 8, -8]});
        view = board.create("view3d", [[-6, -4], [9, 9], [[-3, 3], [-3, 3], [-3, 3]]]);
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });

    function check(type, parents, start, options, label) {
        it("preserves an on-host point on " + (label || type), function () {
            var host = view.create(type, parents, options || {}),
                g = view.create("point3d", start.concat([host])), i;

            for (i = 0; i < 3; i++) {
                board.update();
                expect(g.X()).toBeCloseTo(start[0], 5);
                expect(g.Y()).toBeCloseTo(start[1], 5);
                expect(g.Z()).toBeCloseTo(start[2], 5);
            }
        });
    }

    check("line3d", [[0, 0, 0], [1, 1, 1]], [0.5, 0.5, 0.5]);
    check("plane3d", [[0, 0, 0], [1, 0, 0], [0, 1, 0], r, r], [0.5, -1, 0]);
    check("curve3d", [Math.cos, Math.sin, function (t) { return t / 3; }, [0, 6]],
        [Math.cos(2), Math.sin(2), 2 / 3]);
    check("circle3d", [[0, 0, 0], [0, 0, 1], 1], [s, s, 0]);
    check("sphere3d", [[0, 0, 0], 1], [s, 0, s]);
    check("sphere3d", [[1, 0, 0], 1], [1 + s, 0, s], {}, "a translated sphere");
    check("functiongraph3d", [f, r, r], [1, 1, 1 / 3], {type: "wireframe"}, "a wireframe");
    check("functiongraph3d", [f, r, r], [1, 1, 1 / 3],
        {type: "shader", stepsU: 4, stepsV: 4}, "a shaded graph");

    function refuses(type, parents) {
        it("reports that " + type + " has no projection", function () {
            var host = view.create(type, parents);
            expect(function () {
                view.create("point3d", [0.2, 0.2, 0, host]);
            }).toThrowError("JSXGraph: " + type + " cannot host a 3D glider.");
        });
    }

    refuses("polygon3d", [[0, 0, 0], [2, 0, 0], [0, 2, 0]]);
    refuses("polyhedron3d", [
        [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
        [[0, 1, 2], [0, 1, 3], [1, 2, 3], [0, 2, 3]]
    ]);
});
