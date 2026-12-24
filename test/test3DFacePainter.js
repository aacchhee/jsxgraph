describe("Painting face sets without a board renderer extension", function () {
    var board, box, view, painter;

    beforeEach(function () {
        box = document.createElement("div");
        box.style.cssText = "width: 400px; height: 400px";
        document.body.appendChild(box);
        board = JXG.JSXGraph.initBoard(box, {
            boundingbox: [-5, 5, 5, -5], showCopyright: false, showNavigation: false
        });
        view = board.create("view3d", [
            [-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]
        ]);

        // This painter can retain frames. It has no access to the board or its DOM.
        painter = {
            frames: [],
            draw: function (sets) {
                var frame = {};
                sets.forEach(function (set) {
                    frame[set.id] = set.faces.filter(function (face) {
                        return face.visible;
                    }).sort(function (a, b) { return a.depth - b.depth; });
                });
                this.frames.push(frame);
                return frame;
            }
        };
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });

    it("delivers a turned view with its back walls and transformed faces", function () {
        var shape = view.create("polyhedron3d", [
                [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 2], [0, 1, 3]]
            ], { fillColorArray: ["#003377", "#ff8833"], fillOpacity: 0.5 }),
            move = view.create("transform3d", [0, 0, 0.5], { type: "translate" }),
            frame, first;

        shape.addTransform(shape, move);
        view.setView(0.3, 1);
        board.update();
        frame = painter.draw(view.faceSets());
        ["x", "y", "z"].forEach(function (axis) {
            var wall = view.defaultAxes[axis + "PlaneRear"].polyhedron;
            expect(frame[wall.id].length).toBeGreaterThan(0);
        });
        first = frame[shape.id][0];
        expect(first.corners).toEqual([[1, 0, 0, 0.5], [1, 1, 0, 0.5], [1, 0, 1, 0.5]]);
        expect(first.color).toBe("#003377");
        expect(first.opacity).toBe(0.5);
        expect(first.depth).toBeLessThan(frame[shape.id][1].depth);
        shape.faces[0].setAttribute({ fillColor: "#008855" });
        frame = painter.draw(view.faceSets());
        expect(frame[shape.id][0].color).toBe("#008855");
        expect(painter.frames[0][shape.id][0].color).toBe("#003377");
        view.removeObject(shape);
        expect(painter.draw(view.faceSets())[shape.id]).toBeUndefined();
    });
});
