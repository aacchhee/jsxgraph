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

describe("SVG circles at high zoom", function () {
    [0, 2].forEach(function (dash) {
        it("draws only the visible arc and zooms back out, dash " + dash, function () {
            var div = document.createElement("div"), board, circle, h = 0.0002, node;

            div.style.cssText = "width: 500px; height: 500px;";
            document.body.appendChild(div);
            board = JXG.JSXGraph.initBoard(div, {boundingbox: [-2, 2, 2, -2]});
            circle = board.create("circle", [[0, 0], 1], {dash: dash, strokeWidth: 3});
            board.setBoundingBox([-h, 1 + h, h, 1 - h]);
            node = circle.rendNode;
            expect(node.tagName).toBe("path");
            expect(node.getBBox().y).toBeCloseTo(250, 0);
            expect(node.getBBox().width).toBeLessThan(1000);
            if (dash) {
                expect(node.getAttribute("stroke-dasharray")).toBeTruthy();
            }
            board.setBoundingBox([-2, 2, 2, -2]);
            expect(circle.rendNode.tagName).toBe("ellipse");
            expect(+circle.rendNode.getAttribute("rx")).toBeCloseTo(125, 5);
            JXG.JSXGraph.freeBoard(board);
            div.remove();
        });
    });
});
