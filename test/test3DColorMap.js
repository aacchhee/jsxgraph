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

describe("Face colors on 3D surfaces and planes", function () {
    var container, board, view;

    beforeEach(function () {
        var wall = { visible: false, type: "none" };

        container = document.createElement("div");
        container.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {
            renderer: "svg",
            boundingbox: [-4, 4, 4, -4],
            resize: { enabled: false },
            showCopyright: false,
            showNavigation: false
        });
        view = board.create("view3d", [[-2, -2], [4, 4], [[-2, 2], [-2, 2], [-2, 2]]], {
            axesPosition: "none",
            xPlaneRear: wall,
            yPlaneRear: wall,
            zPlaneRear: wall,
            xPlaneFront: wall,
            yPlaneFront: wall,
            zPlaneFront: wall
        });
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    function options() {
        return {
            type: "colormap",
            tiling: "rectangle",
            stepsU: 2,
            stepsV: 1,
            colormap: { min: [-1, 240], max: [1, 0], s: 1, v: 1 }
        };
    }

    function fills(element) {
        return element.polyhedron.faces.map(function (face) {
            return face.element2D.visPropOld.fillcolor;
        });
    }

    it("converts a fixed palette once while following the live height of each face", function () {
        var shift = 0,
            convert = spyOn(JXG, "hsv2hsl").and.callThrough(),
            graph = view.create("functiongraph3d", [
                function (x, y) { return x + shift; }, [-1, 1], [-1, 1]
            ], options()),
            initial = ["hsl(180 100% 50%)", "hsl(60 100% 50%)"];

        board.update();
        expect(fills(graph)).toEqual(initial);
        expect(convert).toHaveBeenCalledTimes(1);
        convert.calls.reset();
        view.setView(0.8, 0.4);
        expect(fills(graph)).toEqual(initial);
        expect(convert.calls.count()).toBe(0);
        shift = 0.25;
        board.update();
        expect(fills(graph)).toEqual(["hsl(150 100% 50%)", "hsl(30 100% 50%)"]);
        expect(convert).not.toHaveBeenCalled();
    });

    it("updates a moving plane after it becomes visible without repeating the conversion", function () {
        var height = 0,
            point = view.create("point3d", [0, 0, function () { return height; }]),
            plane = view.create("plane3d", [
                point, [1, 0, 0], [0, 1, 0], [-1, 1], [-1, 1]
            ], options()),
            convert = spyOn(JXG, "hsv2hsl").and.callThrough();

        board.update();
        expect(fills(plane)).toEqual(["hsl(120 100% 50%)", "hsl(120 100% 50%)"]);
        plane.setAttribute({ visible: false });
        height = 0.5;
        board.update();
        expect(plane.polyhedron.faces[0].element2D.visPropCalc.visible).toBe(false);
        plane.setAttribute({ visible: true });
        expect(plane.polyhedron.faces[0].element2D.visPropCalc.visible).toBe(true);
        expect(fills(plane)).toEqual(["hsl(60 100% 50%)", "hsl(60 100% 50%)"]);
        expect(convert).not.toHaveBeenCalled();
    });

    it("still evaluates dynamic palette callbacks in order at unchanged heights", function () {
        var attr = options(),
            params = attr.colormap,
            calls = [],
            graph, curve;

        attr.colormap = {};
        Object.keys(params).forEach(function (key) {
            attr.colormap[key] = function () {
                calls.push(key);
                return params[key];
            };
        });
        graph = view.create("functiongraph3d", [
            function () { return 0; }, [-1, 1], [-1, 1]
        ], attr);
        board.update();
        curve = graph.polyhedron.faces[0].element2D;
        expect(curve.evalVisProp("fillcolor")).toBe("hsl(120 100% 50%)");
        calls.length = 0;
        params.s = 0;
        params.v = 0.5;
        expect(curve.evalVisProp("fillcolor")).toBe("hsl(120 0% 50%)");
        expect(calls).toEqual(["max", "min", "s", "v"]);
        params.max = [1, 120];
        expect(curve.evalVisProp("fillcolor")).toBe("hsl(180 0% 50%)");
    });
});
