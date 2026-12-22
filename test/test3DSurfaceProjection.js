/*
    Copyright 2008-2026
        Matthias Ehmann,
        Carsten Miller,
        Andreas Walter,
        Alfred Wassermann

    This file is part of JSXGraph.

    JSXGraph is free software dual licensed under the GNU LGPL or MIT License.

    You can redistribute it and/or modify it under the terms of the

      * GNU Lesser General Public License as published by
        the Free Software Foundation, either version 3 of the License, or
        (at your option) any later version
      OR
      * MIT License: https://github.com/jsxgraph/jsxgraph/blob/master/LICENSE.MIT

    JSXGraph is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Lesser General Public License for more details.

    You should have received a copy of the GNU Lesser General Public License and
    the MIT License along with JSXGraph. If not, see <https://www.gnu.org/licenses/>
    and <https://opensource.org/licenses/MIT/>.
 */

describe("Surface3D wireframe projection", function () {
    var container, board, view, project,
        grid = [0, 1, null, 2, 3, null, 4, 5, null, 0, 2, 4, null, 1, 3, 5, null];

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {
            renderer: "svg",
            boundingbox: [-8, 8, 8, -8],
            showCopyright: false,
            showNavigation: false
        });
        view = board.create("view3d", [[-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]]);
        project = spyOn(view, "project3DTo2D").and.callThrough();
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    // Indices count across the rows of surface.points. Each line ends in NaN.
    function checkProjection(surface, order) {
        var curve = surface.element2D,
            points = surface.points.flat().map(function (p) {
                return view.project3DTo2D(p);
            });

        project.calls.reset();
        curve.updateDataArray();
        expect(project).toHaveBeenCalledTimes(points.length);
        expect(curve.dataX).toEqual(order.map(function (i) {
            return i === null ? NaN : points[i][1];
        }));
        expect(curve.dataY).toEqual(order.map(function (i) {
            return i === null ? NaN : points[i][2];
        }));
    }

    it("projects each sample once and refreshes both directions after a new view or height", function () {
        var offset = 0,
            height = jasmine.createSpy("height").and.callFake(function (x, y) {
                return x * y + offset;
            }),
            graph = view.create("functiongraph3d", [height, [-1, 1], [0, 1]], {
                type: "wireframe", stepsU: 2, stepsV: 1
            });

        board.update();
        checkProjection(graph, grid);
        view.setView(0.8, 0.35);
        checkProjection(graph, grid);
        height.calls.reset();
        offset = 0.5;
        board.update();
        expect(height).toHaveBeenCalledTimes(6);
        expect(graph.points[2][1][3]).toBe(1.5);
        checkProjection(graph, grid);
    });

    it("uses the actual row length of a transformed grid in central projection", function () {
        var base = view.create("parametricsurface3d", [
                function (u, v) { return [u, v, u * v]; }, [-1, 1], [0, 1]
            ], { type: "wireframe", stepsU: 2, stepsV: 1 }),
            shift = view.create("transform3d", [0, 0, 0.25], { type: "translate" }),
            copy = view.create("parametricsurface3d", [base, shift], {
                type: "wireframe", stepsU: 4, stepsV: 3
            });

        view.setAttribute({ projection: "central" });
        board.update();
        expect(view.projectionType).toBe("central");
        expect(copy.points[2][1][3]).toBe(1.25);
        checkProjection(copy, grid);
    });

    it("preserves the separators when either family of lines is disabled", function () {
        var graph = view.create("functiongraph3d", [
            function (x, y) { return x - y; }, [0, 1], [0, 1]
        ], { type: "wireframe", stepsU: 0, stepsV: 2 });

        board.update();
        checkProjection(graph, [null, null, 0, 3, null, 1, 4, null, 2, 5, null]);
        graph.setAttribute({ stepsU: 2, stepsV: 0 });
        checkProjection(graph, [0, 1, null, 2, 3, null, 4, 5, null, null, null]);
    });
});
