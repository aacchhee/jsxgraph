describe("View3D box proportions", function () {
    var board, container, parents;

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width:420px;height:310px";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, { axis: false, showNavigation: false });
        parents = [[-2, -4], [6, 5], [[-1, 3], [-2, 6], [3, 5]]];
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    function checkVector(actual, expected) {
        expected.forEach(function (v, i) {
            expect(actual[i]).toBeCloseTo(v, 11);
        });
    }

    it("fits about the original centre, follows the box and restores the viewport", function () {
        var view = board.create("view3d", parents);
        expect(view.getAttribute("fitIsotropic")).toBeFalse();
        expect(view.getAttribute("boxAspect")).toBeFalse();
        view.setAttribute({ fitIsotropic: true });
        expect(view.size).toEqual([6, 12]);
        expect(view.llftCorner).toEqual([-2, -7.5]);
        view.bbox3D[1] = [1, 3];
        board.update();
        expect(view.size).toEqual([6, 3]);
        checkVector(view.project3DTo2D([1, 2, 4]), [1, 1, -1.5]);
        view.setAttribute({ projection: "central" });
        expect(view.size).toEqual([6, 6]);
        expect(view.llftCorner).toEqual([-2, -4.5]);
        view.setAttribute({ fitIsotropic: false });
        expect(view.size).toEqual([6, 5]);
        expect(view.llftCorner).toEqual([-2, -4]);
    });

    ["parallel", "central"].forEach(function (projection) {
        it("scales " + projection + " coordinates and depth about the box centre", function () {
            var central = projection === "central",
                view = board.create("view3d", parents, {
                    projection: projection,
                    r: central ? Math.sqrt(48 / 84) : 1,
                    fitIsotropic: true
                }),
                centre = view.project3DTo2D([1, 2, 4]),
                reference = [1, 1.5, 3, 5],
                target = view.project3DTo2D(reference),
                depth = JXG.Math.innerProduct(view.matrix3DRotShift[3], reference),
                focal = central && view.worldToFocal(reference),
                point = view.create("point3d", [1.5, 4, 4.5]);

            view.setAttribute({ boxAspect: [2, 2, 2], r: 1 });
            expect(view.getDisplayScale()).toEqual([1, 0.5, 2]);
            expect(point.coords).toEqual([1, 1.5, 4, 4.5]);
            checkVector(view.project3DTo2D([1, 2, 4]), centre);
            checkVector(point.element2D.coords.usrCoords, target);
            expect(point.zIndex).toBeCloseTo(depth, 11);
            if (central) {
                expect(view.getCameraDistance()).toBeCloseTo(Math.sqrt(48), 11);
                checkVector(view.worldToFocal(point.coords), focal);
            }
        });
    });

    it("displays a cube in parallel projection and fits the displayed box", function () {
        var view = board.create("view3d", [[-3, -3], [6, 6], [[-3, 3], [0, 200], [0, 0.5]]], {
                projection: "parallel", boxAspect: [1, 1, 1]
            });

        function edge(p, q) {
            p = view.project3DTo2D(p);
            q = view.project3DTo2D(q);
            return JXG.Math.hypot(p[1] - q[1], p[2] - q[2]);
        }
        [false, true].forEach(function (fit) {
            view.setAttribute({ fitIsotropic: fit });
            // The radius of the trackball depends on this size.
            expect(view.size[1]).toBeCloseTo(6, 11);
            view.setView(0, 0);
            expect(edge([-3, 0, 0], [-3, 0, 0.5])).toBeCloseTo(edge([-3, 0, 0], [3, 0, 0]), 11);
            view.setView(0, Math.PI / 2);
            expect(edge([-3, 0, 0], [-3, 200, 0])).toBeCloseTo(edge([-3, 0, 0], [3, 0, 0]), 11);
        });
        view.setAttribute({ boxAspect: [2, 1, 1] });
        expect(view.size[1]).toBeCloseTo(3, 11);
    });

    it("keeps the lightness of shaded faces between its limits", function () {
        var view = board.create("view3d", [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [0, 0.4]]], {
                projection: "central", boxAspect: [1, 1, 1]
            }),
            surface = view.create("functiongraph3d", [function (x, y) { return 0.05 * x * y + 0.2; }, [-2, 2], [-2, 2]], {
                type: "shader", stepsU: 2, stepsV: 2, polyhedron: { shader: { enabled: true, type: "angle" } }
            });

        view.setView(1, 0.7);
        surface.polyhedron.faces.forEach(function (face) {
            var light = parseFloat(face.element2D.visProp.fillcolor.split(",")[2]);
            expect(light).toBeGreaterThanOrEqual(face.evalVisProp("shader.minlightness"));
            expect(light).toBeLessThanOrEqual(face.evalVisProp("shader.maxlightness"));
        });
    });

    it("keeps the previous scale available while evaluating a new projection", function () {
        var view = board.create("view3d", parents, { boxAspect: [2, 3, 4] }),
            before = view.getDisplayScale(),
            seen;

        expect(before).toEqual([1, 0.75, 4]);
        view.setAttribute({
            projection: "central",
            boxAspect: function (v) {
                seen = v.getDisplayScale();
                return [1, 1, 1];
            }
        });
        expect(seen).toEqual(before);
        expect(view.getDisplayScale()).toEqual([1, 0.5, 2]);
        view.setAttribute({ boxAspect: false });
        expect(view.getDisplayScale()).toEqual([1, 1, 1]);
    });

    it("reports a copy of the last applied scale and rejects unusable ratios", function () {
        var aspect = [1, 1, 1],
            view = board.create("view3d", parents, { boxAspect: function () { return aspect; } });

        view.getDisplayScale()[1] = 5;
        board.suspendUpdate();
        aspect = false;
        expect(view.getDisplayScale()).toEqual([1, 0.5, 2]);
        board.unsuspendUpdate();
        expect(view.getDisplayScale()).toEqual([1, 1, 1]);
        [
            [1], [1, -1, 1], [0, 2, 1], [1, "2", 1], [1, NaN, 1],
            [1, 1, Number.MAX_VALUE], [1, Number.MAX_VALUE, 1]
        ].forEach(function (bad) {
            aspect = bad;
            board.update();
            expect(view.getDisplayScale()).toEqual([1, 1, 1]);
        });
    });
});
