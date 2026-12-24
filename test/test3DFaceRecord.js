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

describe("Polyhedron3D face records", function () {
    var container, board, view;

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
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    function solid() {
        return view.create("polyhedron3d", [
            [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 1]],
            [[0, 1, 2], [0, 2, 3]]
        ], { fillColorArray: ["#123456", "#efabdc"], fillOpacity: 0.7 });
    }

    it("keeps the transform stack on the solid and shares it with the first face", function () {
        var shape = solid(),
            move = view.create("transform3d", [0, 0, 0.5], { type: "translate" }),
            copy = view.create("polyhedron3d", [shape, move]);

        expect(copy.baseElement).toBe(shape);
        expect(copy.transformations).toEqual([move]);
        expect(copy.faces[0].transformations).toBe(copy.transformations);
        copy.faces[0].removeTransform(move);
        board.update();
        expect(copy.baseElement).toBeNull();
        expect(copy.def.coords).toEqual(shape.def.coords);
        copy.faces[0].addTransform(shape.faces[0], move);
        board.update();
        expect(copy.def.coords[0]).toEqual([1, -1, -1, 0.5]);
        copy.clearTransforms();
        expect(copy.faces[0].transformations).toBe(copy.transformations);
    });

    it("maps plane and surface heights through the same changing colour range", function () {
        var hue = 240,
            style = {
                type: "colormap", tiling: "rectangle", stepsU: 1, stepsV: 1,
                colormap: { min: [-1, 0], max: function () { return [1, hue]; }, s: 1, v: 1 }
            },
            graph = view.create("functiongraph3d", [
                function () { return 0; }, [-1, 1], [-1, 1]
            ], style),
            plane = view.create("plane3d", [
                [0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 1], [-1, 1]
            ], style);

        function check(expected) {
            [graph, plane].forEach(function (area) {
                expect(area.polyhedron.faces[0].element2D.evalVisProp("fillcolor")).toBe(expected);
            });
        }

        check("hsl(120 100% 50%)");
        hue = 120;
        board.update();
        check("hsl(60 100% 50%)");
    });
});
