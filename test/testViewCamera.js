describe("View camera", function () {
    var board, box, view, container;

    beforeEach(function () {
        container = document.createElement("div");
        container.id = "viewCamera";
        container.style.cssText = "width:420px;height:310px";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container.id, {axis: false, showNavigation: false});
        box = [[-1, 3], [-4, 4], [0, 2]];
        view = board.create("view3d", [[-2, -4], [6, 5], box], {r: 1});
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    it("fits around the same centre as the box or projection changes", function () {
        expect(view.size).toEqual([6, 5]);
        view.setAttribute({fitIsotropic: true});
        board.update();
        expect(view.size).toEqual([6, 12]);
        expect(view.llftCorner).toEqual([-2, -7.5]);
        view.bbox3D[1] = [-1, 1];
        board.update();
        expect(view.size).toEqual([6, 3]);
        view.setAttribute({projection: "central"});
        board.update();
        expect(view.size).toEqual([6, 6]);
        expect(view.llftCorner).toEqual([-2, -4.5]);
        view.setAttribute({fitIsotropic: false});
        board.update();
        expect(view.size).toEqual([6, 5]);
    });

    it("scales projection and focal coordinates around an off-centre box", function () {
        var centre = view.project3DTo2D([1, 0, 1]),
            expected = view.project3DTo2D([1, 1, 2]), focal;
        view.setAttribute({boxAspect: [1, 1, 1]});
        board.update();
        expect(view.project3DTo2D([1, 0, 1])).toEqual(centre);
        expect(view.project3DTo2D([1, 2, 1.5])).toEqual(expected);
        view.setAttribute({projection: "central"});
        board.update();
        expect(view.getCameraDistance()).toBeCloseTo(Math.sqrt(48), 10);
        focal = view.worldToFocal([1, 1, 2, 1.5]);
        view.setAttribute({boxAspect: [1, 2, 0.5], r: Math.sqrt(48 / 84)});
        board.update();
        expect(view.worldToFocal([1, 1, 1, 2])).toEqual(focal);
    });

    it("is absent until the first projection and copies every row and pixel value", function () {
        var c = view.camera(), next;
        expect(JXG.View3D.prototype.camera.call({})).toBeNull();
        c.matrix[0][0] = 111;
        c.depthRow[0] = 222;
        c.box[1][0] = 333;
        c.boxScale[0] = 444;
        c.pixels.width = 555;
        board.update();
        next = view.camera();
        expect(next.revision).toBe(c.revision);
        expect(next.matrix[0][0]).toBe(1);
        expect(next.depthRow[0]).toBe(view.matrix3DRotShift[3][0]);
        expect(next.box).toEqual(box);
        expect(next.boxScale).toEqual([1, 1, 1]);
        expect(next.pixels.width).toBe(420);
        expect(next.pixels.height).toBe(310);
        expect(next.pixels.originX).toBe(board.origin.scrCoords[1]);
        expect(next.pixels.originY).toBe(board.origin.scrCoords[2]);
        expect(next.pixels.unitX).toBe(board.unitX);
        expect(next.pixels.unitY).toBe(board.unitY);
        board.unitX += 1;
        expect(view.camera().revision).toBeGreaterThan(next.revision);
    });

    ["central", "parallel"].forEach(function (projection) {
        it("tracks the " + projection + " projection and increases revision only on change", function () {
            var c, prev, p = [1, 0.25, 3, -1], projected, q;
            view.setAttribute({projection: projection, boxAspect: [1, 1, 1]});
            board.update();
            prev = view.camera();
            board.update();
            expect(view.camera()).toEqual(prev);
            view.setView(2.3, 0.75);
            c = view.camera();
            expect(c.revision).toBeGreaterThan(prev.revision);
            expect(c.projection).toBe(projection);
            expect(c.boxScale).toEqual([1, 0.5, 2]);
            expect(c.matrix.length).toBe(4);
            expect(c.matrix[3]).toEqual(c.depthRow);
            q = JXG.Math.matVecMult(c.matrix, p);
            projected = view.project3DTo2D(p);
            expect(q[1] / q[0]).toBeCloseTo(projected[1], 12);
            expect(q[2] / q[0]).toBeCloseTo(projected[2], 12);
            expect(q[3]).toBeCloseTo(JXG.Math.matVecMult(view.matrix3DRotShift, p)[3], 12);
        });
    });
});
