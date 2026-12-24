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
});
