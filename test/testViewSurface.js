describe("Native surface wishes", function () {
    var board, div, view, r = [-1, 1];

    beforeEach(function () {
        div = document.createElement("div");
        div.id = "surfaceWish";
        div.style.cssText = "width:310px;height:310px";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div.id, {showNavigation: false});
        view = board.create("view3d", [[-2, -2], [4, 4], [r, r, r]]);
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    it("keeps the native type and warns once for an unsupported renderer", function () {
        var opts = {renderer: "webgl"}, graph, param;
        spyOn(JXG, "warn");
        graph = view.create("functiongraph3d", [function (x, y) { return x * y; }, r, r], opts);
        param = view.create("parametricsurface3d", [
            function (u, v) { return [u, v, u]; }, r, r
        ], opts);
        expect(graph.elType).toBe("functiongraph3d");
        expect(param.elType).toBe("surface3d");
        expect(graph.element2D.rendNode.isConnected).toBe(true);
        expect(JXG.warn.calls.count()).toBe(1);
        expect(JXG.warn.calls.first().args[0]).toContain("webgl");
    });

    it("identifies the explicit surface for the requested drawing operations", function () {
        var message;
        spyOn(JXG, "warn");
        view.create("functiongraph3d", [function (x, y) { return x + y; }, r, r], {
            renderer: "webgl", stepsU: 5, stepsV: 5
        });
        message = JXG.warn.calls.first().args[0];
        expect(message).toContain("glsurface3d");
        expect(message).toContain("contour3d");
        expect(message).toContain("setData");
        expect(message).toContain("mesh");
        expect(message).toContain("view.pick");
    });

    it("refuses a non-native transform source before allocating the copy", function () {
        var mock = {elType: "external3d", range_u: r, range_v: r},
            shift = view.create("transform3d", [0, 0, 1], {type: "translate"}),
            count = board.objectsList.length;
        expect(function () {
            view.create("parametricsurface3d", [mock, shift]);
        }).toThrowError(/transform.*external3d/i);
        expect(board.objectsList.length).toBe(count);
    });
});
