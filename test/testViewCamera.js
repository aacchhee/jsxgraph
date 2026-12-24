describe("View3D camera", function () {
    var container, board, parents, view;

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width: 420px; height: 310px";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {resize: {enabled: false}});
        parents = [[-2, -4], [6, 5], [[-1, 3], [-4, 4], [0, 2]]];
        view = board.create("view3d", parents);
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    it("has no camera before the first projection", function () {
        var pending = new JXG.View3D(board, parents, JXG.copyAttributes({}, board.options, "view3d"));
        expect(pending.camera()).toBeNull();
    });

    ["central", "parallel"].forEach(function (mode) {
        it("maps world points to the board and pixels in " + mode + " projection", function () {
            var p = [1, 0.25, 3, -1], c, q, expected, screen;
            view.setAttribute({projection: mode});
            view.setView(2.3, 0.75);
            c = view.camera();
            expect(c.projection).toBe(mode);
            expect(c.box).toEqual(parents[2]);
            expect(c.boxScale).toEqual([1, 1, 1]);
            expect(c.matrix[3]).toEqual(c.depthRow);
            q = JXG.Math.matVecMult(c.matrix, p);
            expected = view.project3DTo2D(p);
            expect(q[1] / q[0]).toBeCloseTo(expected[1], 12);
            expect(q[2] / q[0]).toBeCloseTo(expected[2], 12);
            expect(q[3]).toBeCloseTo(JXG.Math.matVecMult(view.matrix3DRotShift, p)[3], 12);
            screen = new JXG.Coords(JXG.COORDS_BY_USER, expected, board).scrCoords;
            expect(c.pixels.originX + c.pixels.unitX * q[1] / q[0]).toBeCloseTo(screen[1], 9);
            expect(c.pixels.originY - c.pixels.unitY * q[2] / q[0]).toBeCloseTo(screen[2], 9);
        });
    });

    it("copies each row and keeps the same revision across unchanged updates", function () {
        var old = view.camera(), copy = view.camera();
        copy.matrix.forEach(function (row) { row[0] = 101; });
        copy.depthRow[0] = 102;
        copy.box[0][0] = 103;
        copy.boxScale[1] = 104;
        copy.pixels.width = 105;
        expect(view.camera()).toEqual(old);
        board.update();
        expect(view.camera()).toEqual(old);
    });

    it("keeps the completed projection while evaluating the next one", function () {
        var reads = [], old;
        view.setAttribute({projection: "central"});
        old = view.camera();
        view.setAttribute({
            projection: "parallel",
            r: function () {
                reads.push(view.camera());
                return "auto";
            }
        });
        expect(reads).toContain(old);
        reads.forEach(function (c) { expect(c.matrix.length).toBe(4); });
        expect(view.camera().projection).toBe("parallel");
    });

    it("reports the effective parallel projection for unknown names", function () {
        var old = view.camera();
        view.setAttribute({projection: "orthographic"});
        expect(view.camera()).toEqual(old);
    });

    it("observes the last projection without applying pending changes", function () {
        var other = board.create("view3d", parents), old = view.camera(), second = other.camera();
        board.suspendUpdate();
        view.setView(2.3, 0.75);
        expect(view.camera()).toEqual(old);
        board.unsuspendUpdate();
        expect(view.camera().revision).toBeGreaterThan(old.revision);
        expect(other.camera()).toEqual(second);
    });

    it("counts changes in the box and the current board mapping between reads", function () {
        var old = view.camera(), next;
        expect(old.pixels.width).toBe(420);
        expect(old.pixels.height).toBe(310);
        view.bbox3D[2][1] += 1;
        next = view.camera();
        expect(next.box[2][1]).toBe(old.box[2][1] + 1);
        expect(next.revision).toBeGreaterThan(old.revision);
        board.unitX += 0.0000000001;
        expect(view.camera().revision).toBeGreaterThan(next.revision);
        board.unitX = NaN;
        next = view.camera();
        expect(view.camera().revision).toBe(next.revision);
    });
});
