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

describe("Shadow with function-valued attributes", function () {
    it("follows shadow.enabled", function () {
        var div = document.createElement("div"), board, c, on = false, reads = 0, blue = false, other;

        div.style.cssText = "width: 300px; height: 300px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, {renderer: "svg", showCopyright: false, showNavigation: false});
        c = board.create("circle", [[0, 0], 2], {shadow: {enabled: function () { return on; },
            color: function () { reads++; return blue ? "#0000ff" : "#ff0000"; }
        }});
        expect(c.rendNode.hasAttribute("filter")).toBe(false);
        expect(reads).toBe(0);
        on = true;
        board.update();
        expect(c.rendNode.hasAttribute("filter")).toBe(true);
        blue = true;
        reads = 0;
        board.update();
        expect(reads).toBeGreaterThan(0);
        on = false;
        board.update();
        expect(c.rendNode.hasAttribute("filter")).toBe(false);
        other = board.create("point", [1, 1], {shadow: function () {
            return {enabled: true, color: "#0000ff", blur: 3, blend: 0.1, offset: [2, 2], opacity: 1};
        }});
        expect(other.rendNode.hasAttribute("filter")).toBe(true);
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });
});
