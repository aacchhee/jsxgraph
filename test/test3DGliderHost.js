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

describe("Point3D glider host", function () {
    var board, box, view, host;

    beforeEach(function () {
        box = document.createElement("div");
        box.style.cssText = "width: 500px; height: 400px";
        document.body.appendChild(box);
        board = JXG.JSXGraph.initBoard(box, {
            boundingbox: [-8, 8, 8, -8],
            showNavigation: false,
            showCopyright: false
        });
        view = board.create("view3d", [[-4, -4], [8, 8], [[-3, 3], [-3, 3], [-3, 3]]], { axesPosition: "none" });
        host = view.create("line3d", [[-2, 0, 0], [2, 0, 0]]);
        host.projectCoords = function (p, position) {
            position[0] = p[1];
            return [1, p[1], 0, 0];
        };
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });

    it("passes homogeneous coordinates and keeps a separate parameter array for each point", function () {
        var first, second, initial, project = host.projectCoords;

        host.projectCoords = function (p, position) {
            if (!initial) {
                initial = { coords: p.slice(), params: position.slice() };
            }
            return project(p, position);
        };
        first = view.create("point3d", [0.5, 1, -1, host]);
        expect(initial.coords).toEqual([1, 0.5, 1, -1]);
        expect(initial.params).toEqual([]);
        second = view.create("point3d", [-1, 0, 1, host]);
        board.update();
        expect(first.coords).toEqual([1, 0.5, 0, 0]);
        expect(first.position).toEqual([0.5]);
        expect(second.position).toEqual([-1]);
    });

    it("passes board user coordinates and the current parameters when dragged", function () {
        var point = view.create("point3d", [0.5, 0, 0, host], { cyclic: function () { return true; } }),
            saved = point.position;

        host.projectScreenCoords = function (xy, position, cyclic) {
            expect(xy).toEqual([1.25, -0.75]);
            expect(position).toBe(saved);
            expect(cyclic).toBe(true);
            position[0] = 1;
            return [1, 1, 0, 0];
        };
        point.element2D.coords.setCoordinates(JXG.COORDS_BY_USER, [1.25, -0.75]);
        board.update();
        expect(point.coords).toEqual([1, 1, 0, 0]);
        board.update();
        expect(point.position).toBe(saved);
        expect(point.position).toEqual([1]);
    });
});
