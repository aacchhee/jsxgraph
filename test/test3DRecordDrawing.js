describe("Drawing native fills from a face record", function () {
    var board, box;

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });

    ["svg", "canvas"].forEach(function (renderer) {
        it("draws the supplied corners, depth and paint on " + renderer, function (done) {
            var view, area, face, curve, xy,
                row = {
                    corners: [[1, -1, -1, 0], [1, 1, -1, 0], [1, 0, 1, 0]],
                    color: "#2255cc", opacity: 1, depth: 1.5, visible: true
                };

            box = document.createElement("div");
            box.style.cssText = "width: 400px; height: 400px";
            document.body.appendChild(box);
            board = JXG.JSXGraph.initBoard(box, {
                renderer: renderer, boundingbox: [-5, 5, 5, -5],
                resize: { enabled: false }, showCopyright: false, showNavigation: false
            });
            view = board.create("view3d", [
                [-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]
            ], { axesPosition: "none" });
            view.setView(0.3, 1);
            area = view.create("polyhedron3d", [
                [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]
            ], { fillColor: "#cc3311", fillOpacity: 0.3 });
            face = area.faces[0];
            curve = face.element2D;
            spyOn(face, "_faceRecord").and.returnValue(row);
            board.update();
            xy = view.project3DTo2D(row.corners[0]);
            expect(curve.dataX[0]).toBe(xy[1]);
            expect(curve.dataY[0]).toBe(xy[2]);
            expect(face.zIndex).toBe(row.depth);
            setTimeout(function () {
                var canvas, pixel;
                if (renderer === "svg") {
                    expect(curve.rendNode.getAttribute("fill")).toBe(row.color);
                    expect(curve.rendNode.getAttribute("fill-opacity")).toBe("1");
                } else {
                    canvas = box.querySelector("canvas");
                    pixel = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
                    expect(Array.from(pixel.data)).toEqual([34, 85, 204, 255]);
                }
                done();
            }, 30);
        });
    });
});
