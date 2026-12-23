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

describe("Attribute draft", function () {
    it("draws elements with the colors of the option draft", function () {
        var div = document.createElement("div"), board, s, p;

        div.style.cssText = "width: 300px; height: 300px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, {renderer: "svg", showCopyright: false, showNavigation: false});
        s = board.create("segment", [[0, 0], [1, 1]], {draft: {draft: true}});
        p = board.create("point", [0, 0], {draft: {draft: true}});
        expect(s.rendNode.getAttribute("stroke")).toBe("#565656");
        expect(+s.rendNode.getAttribute("stroke-opacity")).toBe(0.8);
        expect(p.rendNode.getAttribute("fill")).toBe("#565656");
        p = board.create("point", [2, 1], {draft: {draft: true, fillColor: "#123456", strokeColor: "#abcdef"}});
        expect(p.rendNode.getAttribute("fill")).toBe("#123456");
        expect(p.rendNode.getAttribute("stroke")).toBe("#abcdef");
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });
});
