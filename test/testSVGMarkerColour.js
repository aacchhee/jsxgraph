/*
    Copyright 2008-2026
        Matthias Ehmann,
        Michael Gerhaeuser,
        Carsten Miller,
        Bianca Valentin,
        Alfred Wassermann,
        Peter Wilfahrt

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

describe("SVG marker colour", function () {
    it("uses the line colour on filled and outlined markers without context-stroke", async function () {
        var box = document.createElement("div"),
            supports = CSS.supports,
            board, filled, outlined;
        box.id = "svg-marker-colour";
        box.style.cssText = "width: 300px; height: 250px";
        document.body.appendChild(box);
        spyOn(CSS, "supports").and.callFake(function (property, value) {
            return value !== "context-stroke" && supports.call(CSS, property, value);
        });

        try {
            board = JXG.JSXGraph.initBoard(box, {renderer: "svg", registerEvents: false});
            filled = board.create("arrow", [[-2, 0], [2, 0]], {strokeColor: "#0011cc"});
            outlined = board.create("arrow", [[-2, 1], [2, 1]], {
                strokeColor: "#0011cc", lastArrow: {type: 7}
            });
            expect(filled.rendNodeTriangleEnd.getAttribute("fill")).toBe("#0011cc");
            expect(outlined.rendNodeTriangleEnd.getAttribute("stroke")).toBe("#0011cc");

            filled.setAttribute({strokeColor: "#aa3300"});
            outlined.setAttribute({strokeColor: "#aa3300"});
            await new Promise(function (done) { setTimeout(done, 30); });
            expect(filled.rendNodeTriangleEnd.getAttribute("fill")).toBe("#aa3300");
            expect(outlined.rendNodeTriangleEnd.getAttribute("stroke")).toBe("#aa3300");
        } finally {
            if (board) {
                JXG.JSXGraph.freeBoard(board);
            }
            box.remove();
        }
    });

    it("creates an SVG renderer for a document without a window", function () {
        var doc = document.implementation.createHTMLDocument("Detached drawing"),
            box = doc.createElement("div"), renderer;
        box.id = "detached-svg-renderer";
        doc.body.appendChild(box);
        expect(doc.defaultView).toBeNull();

        renderer = new JXG.SVGRenderer(box, {width: 300, height: 250});

        expect(renderer.svgRoot.parentNode).toBe(box);
        expect(renderer.svgRoot.ownerDocument).toBe(doc);
    });
});
