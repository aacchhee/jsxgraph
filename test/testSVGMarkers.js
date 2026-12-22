/*
    Copyright 2008-2026
        Matthias Ehmann,
        Carsten Miller,
        Andreas Walter,
        Alfred Wassermann

    This file is part of JSXGraph.

    JSXGraph is free software dual licensed under the GNU LGPL or MIT License.

    You can redistribute it and/or modify it under the terms of the GNU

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

describe("SVG arrow markers", function () {
    var board, target;

    beforeEach(function () {
        target = document.createElement("div");
        target.id = "marker-box";
        target.style.cssText = "width: 400px; height: 400px;";
        document.body.appendChild(target);
        board = JXG.JSXGraph.initBoard(target.id, {
            renderer: "svg",
            boundingbox: [-5, 5, 5, -5],
            showCopyright: false,
            showNavigation: false,
            registerEvents: false
        });
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        target.remove();
    });

    it("does not remove missing markers while moving a curve", function () {
        var curve = board.create("curve", [[0, 1, 1, 0], [0, 0, 1, 0]]),
            node = curve.rendNode,
            remove = spyOn(node, "removeAttributeNS").and.callThrough(),
            before = node.getAttribute("d");

        curve.dataX[1] = 2;
        board.update();
        expect(node.getAttribute("d")).not.toBe(before);
        expect(remove).not.toHaveBeenCalledWith(null, "marker-start");
        expect(remove).not.toHaveBeenCalledWith(null, "marker-end");
    });

    it("removes real markers and their definitions when arrows change sides", function () {
        var start = true,
            line = board.create("segment", [[-2, -2], [2, 2]], {
                firstArrow: function () { return start; },
                lastArrow: function () { return !start; }
            }),
            node = line.rendNode,
            marker = line.rendNodeTriangleStart,
            remove = spyOn(node, "removeAttributeNS").and.callThrough();

        expect(node.hasAttribute("marker-start")).toBeTrue();
        start = false;
        board.update();
        expect(node.hasAttribute("marker-start")).toBeFalse();
        expect(marker.parentNode).toBeNull();
        expect(node.hasAttribute("marker-end")).toBeTrue();
        marker = line.rendNodeTriangleEnd;
        board.update();
        expect(remove).toHaveBeenCalledOnceWith(null, "marker-start");
        start = true;
        board.update();
        expect(marker.parentNode).toBeNull();
        expect(node.hasAttribute("marker-end")).toBeFalse();
        expect(node.hasAttribute("marker-start")).toBeTrue();
    });

    it("clears markers added directly to a line without arrow heads", function () {
        var line = board.create("line", [[0, 0], [1, 1]]),
            node = line.rendNode;

        node.setAttributeNS(null, "marker-start", "url(#external)");
        node.setAttributeNS(null, "marker-end", "");
        board.update();
        expect(node.hasAttribute("marker-start")).toBeFalse();
        expect(node.hasAttribute("marker-end")).toBeFalse();
    });
});
