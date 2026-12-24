describe("Depth order of a dragged 3D point", function () {
    var div, board, view, near, far;

    beforeEach(function () {
        var hidden = { visible: false };

        div = document.createElement("div");
        div.style.cssText = "width: 400px; height: 400px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, {
            renderer: "svg", boundingbox: [-5, 5, 5, -5], showCopyright: false, showNavigation: false
        });
        view = board.create("view3d", [[-3, -3], [6, 6], [[-3, 3], [-3, 3], [-3, 3]]], {
            axesPosition: "none", xPlaneRear: hidden, yPlaneRear: hidden, zPlaneRear: hidden
        });
        // Two places in the plane z = 0, the first one is nearer to the viewer
        near = [1, 1, 1, 0];
        far = [1, -1, -1, 0];
        if (depth(near) < depth(far)) {
            near = [1, -1, -1, 0];
            far = [1, 1, 1, 0];
        }
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    function depth(c) {
        return JXG.Math.innerProduct(view.matrix3DRotShift[3], c);
    }

    // What a drag with the pointer does in one step
    function dragTo(p, c) {
        p.element2D.setPositionDirectly(JXG.COORDS_BY_USER, view.project3DTo2D(c).slice(1));
        board.update(p.element2D);
    }

    function isAbove(p, q) {
        return Boolean(q.element2D.rendNode.compareDocumentPosition(p.element2D.rendNode) &
            Node.DOCUMENT_POSITION_FOLLOWING);
    }

    it("follows every step of the drag", function () {
        var p = view.create("point3d", far.slice(1)),
            q = view.create("point3d", [0, 0, 0]);

        board.update();
        expect(isAbove(p, q)).toBe(false);

        dragTo(p, near);
        expect(p.zIndex).toBeCloseTo(depth(near), 8);
        expect(isAbove(p, q)).toBe(true);

        dragTo(p, far);
        expect(p.zIndex).toBeCloseTo(depth(far), 8);
        expect(isAbove(p, q)).toBe(false);
    });

    it("follows the drag of a glider", function () {
        var line = view.create("line3d", [far.slice(1), near.slice(1)]),
            p = view.create("point3d", far.slice(1).concat([line])),
            q = view.create("point3d", [0, 0, 0]);

        board.update();
        expect(isAbove(p, q)).toBe(false);
        dragTo(p, near);
        expect(p.zIndex).toBeCloseTo(depth(near), 6);
        expect(isAbove(p, q)).toBe(true);
    });

    it("keeps the keyboard focus of a point", function () {
        // Safari takes the focus from a node that is inserted again. There, the order waits.
        var p = view.create("point3d", far.slice(1), { tabindex: 0 }),
            q = view.create("point3d", [0, 0, 0]),
            hasMoveBefore = typeof div.moveBefore === "function";

        board.update();
        p.element2D.rendNode.focus();
        board.keyFocusInListener({ target: p.element2D.rendNode }); // The window may be in the background
        dragTo(p, near);
        expect(isAbove(p, q)).toBe(hasMoveBefore);
        expect(document.activeElement).toBe(p.element2D.rendNode);

        board.keyFocusOutListener({});
        board.update();
        expect(isAbove(p, q)).toBe(true);
    });

    it("follows the drag if a text has the keyboard focus", function () {
        var p = view.create("point3d", far.slice(1)),
            q = view.create("point3d", [0, 0, 0]),
            t = board.create("text", [-4, 4, "text"], { tabindex: 0 });

        board.update();
        board.keyFocusInListener({ target: t.rendNode });
        expect(board.focusObjects.length).toBe(1);
        dragTo(p, near);
        expect(isAbove(p, q)).toBe(true);
    });

    it("keeps the last depth where the coordinates are undefined", function () {
        var gap = false,
            curve = view.create("curve3d", [
                function (t) { return t; }, function (t) { return t; }, function (t) { return gap ? NaN : 0; }, [-2, 2]
            ]),
            p = view.create("point3d", far.slice(1).concat([curve]));

        dragTo(p, near);
        expect(Number.isFinite(p.zIndex)).toBe(true);
        gap = true;
        dragTo(p, [1, 0.5, 0.5, 0]);
        expect(Number.isFinite(p.zIndex)).toBe(true);
    });
});
