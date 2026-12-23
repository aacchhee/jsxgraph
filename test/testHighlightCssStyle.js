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

describe("Attribute highlightCssStyle", function () {
    ["html", "internal"].forEach(function (display) {
        it("is removed by noHighlight(), display: " + display, function () {
            var div = document.createElement("div"), board, t;

            div.style.cssText = "width: 300px; height: 300px;";
            document.body.appendChild(div);
            board = JXG.JSXGraph.initBoard(div, {renderer: "svg", showCopyright: false, showNavigation: false});
            t = board.create("text", [0, 0, "Hi"], {
                display: display, fontSize: 30, cssStyle: "font-style: italic", highlightCssStyle: "text-decoration: underline; font-size: 15px; z-index: 20"
            });
            t.rendNode.style.zIndex = "9";
            t.highlight(true);
            expect(t.rendNode.style.textDecoration).toBe("underline");
            t.noHighlight();
            expect(t.rendNode.style.textDecoration).toBe("");
            expect(t.rendNode.style.fontStyle).toBe("italic");
            expect(t.rendNode.style.fontSize).toBe("30px");
            expect(t.rendNode.style.zIndex).toBe("9");
            t.setAttribute({cssStyle: "font-weight: bold"});
            expect(t.rendNode.style.fontStyle).toBe("");
            JXG.JSXGraph.freeBoard(board);
            div.remove();
        });
    });
});
