/*
    JSXGraph unit tests: elements that are drawn as drafts.
*/
describe("Test draft elements", function () {
    var board,
        grey = "#565656";

    document.getElementsByTagName("body")[0].innerHTML = '<div id="jxgbox" style="width: 300px; height: 300px;"></div>';

    beforeEach(function () {
        board = JXG.JSXGraph.initBoard("jxgbox", {
            renderer: "svg", boundingbox: [-5, 5, 5, -5], axis: false, grid: false,
            showCopyright: false, showNavigation: false
        });
        // Colors are then set at once and not after a delay
        board.options.elements.transitionDuration = 0;
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
    });

    // Value as it is on the screen, from an attribute or a style
    function paint(el, name) {
        return window.getComputedStyle(el.rendNode).getPropertyValue(name).replace(/\s/g, "");
    }

    it("lines, curves and circles have the grey stroke of the options", function () {
        var opts = { draft: { draft: true }, strokeColor: "red", strokeWidth: 5 },
            els = [
                board.create("segment", [[0, 0], [1, 1]], opts),
                board.create("circle", [[0, 0], 2], opts),
                board.create("functiongraph", [function (x) { return x; }], opts)
            ];

        els.forEach(function (el) {
            expect(paint(el, "stroke")).toEqual("rgb(86,86,86)");
            expect(paint(el, "stroke-opacity")).toEqual("0.8");
            expect(paint(el, "stroke-width")).toEqual("1px");
            expect(paint(el, "fill-opacity")).toEqual("0");
        });
    });

    it("points, polygons and images are grey and not black or invisible", function () {
        var opts = { draft: { draft: true } },
            els = [
                board.create("point", [0, 0], opts),
                board.create("polygon", [[0, 0], [1, 0], [0, 1]], opts)
            ],
            image = board.create("image", ["data:image/gif;base64,R0lGODlhAQABAAAAACw=", [0, 0], [1, 1]], opts);

        els.forEach(function (el) {
            expect(paint(el, "fill")).toEqual("rgb(86,86,86)");
            expect(paint(el, "fill-opacity")).toEqual("0.8");
        });
        expect(paint(image, "opacity")).toEqual("0.8");
    });

    it("the options of the board are used, also with the short names", function () {
        var seg;

        board.options.elements.draft.strokeColor = "#00ff00";
        board.options.elements.draft.strokeOpacity = 0.5;
        seg = board.create("segment", [[0, 0], [1, 1]], { draft: { draft: true } });
        expect(paint(seg, "stroke")).toEqual("rgb(0,255,0)");
        expect(paint(seg, "stroke-opacity")).toEqual("0.5");

        board.options.elements.draft.color = "#0000ff";
        board.options.elements.draft.opacity = 1;
        seg = board.create("segment", [[0, 0], [1, 1]], { draft: { draft: true } });
        expect(paint(seg, "stroke")).toEqual("rgb(0,0,255)");
        expect(paint(seg, "stroke-opacity")).toEqual("1");
    });

    it("draft can be switched off again", function () {
        var seg = board.create("segment", [[0, 0], [1, 1]], { strokeWidth: 5, draft: { draft: true } });

        seg.setAttribute({ draft: { draft: false } });
        expect(seg.evalVisProp("draft")).toBeFalsy();
        expect(paint(seg, "stroke-width")).toEqual("5px");

        seg.setAttribute({ draft: { draft: true } });
        expect(seg.evalVisProp("draft")).toBeTruthy();
        expect(paint(seg, "stroke-width")).toEqual("1px");

        seg.setAttribute({ draft: { draft: function () { return false; } } });
        expect(seg.evalVisProp("draft")).toBeFalsy();
        expect(paint(seg, "stroke-width")).toEqual("5px");
    });

    it("a draft leaves grey traces", function () {
        var p = board.create("point", [0, 0], { trace: true, draft: { draft: true } }),
            key;

        p.moveTo([1, 1]);
        for (key in p.traces) {
            expect(p.traces[key].getAttribute("stroke")).toEqual(grey);
        }
        expect(p.numTraces).toBeGreaterThan(0);
    });
});
