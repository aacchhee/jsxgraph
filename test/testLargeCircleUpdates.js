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


describe("LargeCircleUpdates", function () {
    var div, board;

    function init(options, w, h) {
        div = document.createElement("div");
        div.style.cssText = "width:" + (w || 400) + "px;height:" + (h || 400) + "px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, Object.assign({
            boundingbox: [-5, 5, 5, -5], resize: {enabled: false},
            showCopyright: false, showNavigation: false
        }, options));
        return board;
    }

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    function zoom() {
        board.setBoundingBox([-0.0005, 0.0005, 0.0005, -0.0005]);
    }

    it("uses the colour requested during a zoom", function (done) {
        var c;
        init();
        c = board.create("circle", [[0, 0], 1], {strokeColor: "#0000ff"});
        c.setAttribute({strokeColor: "#ff0000"});
        zoom();
        setTimeout(function () {
            expect(c.rendNode.getAttribute("stroke")).toBe("#ff0000");
            done();
        }, 30);
    });

    it("retains focus, title and listeners across a zoom cycle", function () {
        var c, title, calls = 0;
        init();
        c = board.create("circle", [[0, 0], 1], {tabIndex: 0});
        title = document.createElementNS("http://www.w3.org/2000/svg", "title");
        c.rendNode.appendChild(title);
        c.rendNode.addEventListener("example", function () { calls++; });
        c.rendNode.focus();
        zoom();
        expect(document.activeElement === c.rendNode).toBe(true);
        expect(title.parentNode === c.rendNode).toBe(true);
        board.setBoundingBox([-5, 5, 5, -5]);
        c.rendNode.dispatchEvent(new Event("example"));
        expect(calls).toBe(1);
    });

    ["linear", "radial"].forEach(function (kind) {
        it("keeps the " + kind + " gradient relative to the whole circle", function () {
            var c, matrix;
            init();
            c = board.create("circle", [[0, 0], 1], {gradient: kind, fillColor: "#ffffff"});
            zoom();
            matrix = c.gradNode.gradientTransform.baseVal.consolidate();
            expect(matrix && matrix.matrix.a).toBe(800000);
            expect(matrix && matrix.matrix.e).toBe(-399800);
            board.setBoundingBox([-5, 5, 5, -5]);
            expect(c.gradNode.hasAttribute("gradientTransform")).toBe(false);
        });
    });

    it("leaves room for the shadow and highlight outside the viewport", function () {
        var c;
        init();
        c = board.create("circle", [[0, 0], 1], {
            shadow: {enabled: true, offset: [20, 20], blur: 5}, highlightStrokeWidth: 40
        });
        zoom();
        expect(c.rendNode.getBBox().x).toBeLessThan(-55);
    });

    it("keeps finite path data with an empty width and an infinite radius", function () {
        var c, radius = 1;
        init();
        c = board.create("circle", [[0, 0], function () { return radius; }], {
            strokeWidth: function () { return null; }
        });
        zoom();
        expect(c.rendNode.outerHTML).not.toMatch(/NaN|Infinity/);
        radius = Infinity;
        board.update();
        expect(c.rendNode.outerHTML).not.toMatch(/NaN|Infinity/);
    });
});
