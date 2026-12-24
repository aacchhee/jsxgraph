/*
    JSXGraph unit tests: outline of a sphere3d in views with different scales in x- and y-direction.
*/
describe("Test the outline of a sphere3d", function () {
    var container, board;

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {
            renderer: "svg", boundingbox: [-8, 8, 8, -8], showCopyright: false, showNavigation: false
        });
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    // Largest distance between the tangents of the outline and of the projected points of the sphere, in 8 directions
    function deviation(view, sphere, center, r) {
        var i, k, phi, dir, q, p = [], res = 0,
            drawn = sphere.element2D.points.map(function (point) { return point.usrCoords.slice(1); });

        for (i = 0; i < 3000; i++) {
            // Points that are evenly spread on the sphere
            q = 1 - (2 * i + 1) / 3000;
            phi = i * 2.399963229728653;
            k = r * Math.sqrt(1 - q * q);
            q = view.project3DTo2D([center[0] + k * Math.cos(phi), center[1] + k * Math.sin(phi), center[2] + r * q]);
            p.push([q[1], q[2]]);
        }
        for (i = 0; i < 8; i++) {
            dir = [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)];
            k = [drawn, p].map(function (list) {
                return list.reduce(function (max, a) {
                    var val = a[0] * dir[0] + a[1] * dir[1];
                    return val > max ? val : max;
                }, -Infinity);
            });
            res = Math.max(res, Math.abs(k[0] - k[1]));
        }
        return res;
    }

    ["parallel", "central"].forEach(function (projection) {
        it("is the outline of the projected points, " + projection, function () {
            [
                [[8, 8], [[-3, 3], [-3, 3], [-3, 3]]],
                [[8, 5], [[-3, 3], [-3, 3], [-3, 3]]],
                [[5, 8], [[-3, 3], [-3, 3], [-3, 3]]],
                [[8, 8], [[-3, 3], [-1, 6], [-2, 5]]]
            ].forEach(function (par) {
                var view = board.create("view3d", [[-6, -4]].concat(par), {
                        projection: projection, axesPosition: "none",
                        az: { slider: { start: 0.7 } }, el: { slider: { start: 0.4 } }
                    }),
                    a = view.create("sphere3d", [[0, 0, 0], 2]),
                    b = view.create("sphere3d", [[1.5, 2, -1], 1]);

                [[0.7, 0.4], [2, 1.2], [4.5, 0.1]].forEach(function (angles) {
                    view.setView(angles[0], angles[1]);
                    board.update();
                    expect(deviation(view, a, [0, 0, 0], 2)).toBeLessThan(0.02);
                    expect(deviation(view, b, [1.5, 2, -1], 1)).toBeLessThan(0.02);
                });
                board.removeObject(view);
            });
        });
    });
});
