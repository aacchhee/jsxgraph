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

    it("reconstructs projected paths, paint and relative order from a record", function (done) {
        var shape = solid(),
            graph = view.create("functiongraph3d", [
                function (x, y) { return x * y; }, [-1, 1], [-1, 1]
            ], { type: "shader", stepsU: 2, stepsV: 2 }),
            origin = board.origin.scrCoords;

        function path(row) {
            return row.corners.concat([row.corners[0]]).map(function (corner, i) {
                var xy = view.project3DTo2D(corner);
                return (i ? " L " : " M ") + (origin[1] + xy[1] * board.unitX) + " " +
                    (origin[2] - xy[2] * board.unitY);
            }).join("");
        }

        function check(area) {
            var set = area.faceSet(), last;

            expect(set.id).toBe(area.id);
            expect(set.faces.length).toBe(area.faces.length);
            set.faces.slice().sort(function (a, b) {
                return a.depth - b.depth;
            }).forEach(function (row) {
                var node = area.faces[row.number].element2D.rendNode;

                expect(row.visible).toBeTrue();
                expect(node.getAttribute("d")).toBe(path(row));
                expect(node.getAttribute("fill")).toBe(row.color);
                expect(Number(node.getAttribute("fill-opacity"))).toBe(row.opacity);
                if (last && row.depth > last.depth) {
                    expect(last.node.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
                }
                last = { depth: row.depth, node: node };
            });
        }

        view.setView(0.86, 0.33);
        // SVG schedules changed colours in the next task.
        setTimeout(function () {
            check(shape);
            check(graph.polyhedron);
            done();
        }, 30);
    });

    it("reuses resolved paint and advances the revision only for a changed record", function () {
        var shape = solid(), face = shape.faces[0],
            calls = 0, color = "#004488", first, next;

        face.setAttribute({ fillColor: function () { calls++; return color; } });
        calls = 0;
        board.update();
        first = shape.faceSet();
        expect(first.faces[0].color).toBe(color);
        expect(shape.faceSet()).toBe(first);
        expect(calls).toBe(1);
        board.update();
        expect(shape.faceSet().revision).toBe(first.revision);
        color = "#228822";
        board.update();
        next = shape.faceSet();
        expect(next.revision).toBe(first.revision + 1);
        expect(first.faces[0].color).toBe("#004488");
        expect(next.faces[0].color).toBe(color);
        expect(Object.isFrozen(next.faces[0].corners[0])).toBeTrue();
    });

    it("removes a missing face without losing the other faces or sampling stale vertices", function () {
        var shape = solid(), remaining = shape.faces[1], after;

        view.removeObject(shape.faces[0]);
        shape.def.vertices[0][1] = 0.5;
        board.update();
        after = shape.faceSet();
        expect(after.faces.map(function (row) { return row.id; })).toEqual([remaining.id]);
        expect(after.faces[0].corners[0]).toEqual([1, -1, 0.5, 0]);
        expect(remaining.element2D.dataY[0]).toBe(view.project3DTo2D([-1, 0.5, 0])[2]);
        view.removeObject(shape);
        expect(view.faceSets().some(function (s) { return s.id === shape.id; })).toBeFalse();
    });

    it("leaves out a face while its vertex is missing and restores the same face", function () {
        var vertex = [0, 0, 0],
            area = view.create("polyhedron3d", [
                [function () { return vertex; }, [0, 1, 0], [1, 0, 0]],
                [[0, 1, 2]]
            ]),
            original = area.faceSet();

        vertex = false;
        board.update();
        expect(area.faceSet().faces).toEqual([]);
        vertex = [0, 0, 1];
        board.update();
        expect(area.faceSet().faces[0].id).toBe(original.faces[0].id);
        expect(area.faceSet().faces[0].corners[0]).toEqual([1, 0, 0, 1]);
    });
});
