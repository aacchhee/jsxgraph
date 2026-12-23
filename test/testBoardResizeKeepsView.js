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

describe("Board view after a resize of the container", function () {
    var div, board;

    beforeEach(function () {
        div = document.createElement("div");
        div.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(div);
    });
    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    [true, false].forEach(function (keep) {
        it("keeps the zoomed view, keepAspectRatio: " + keep, function () {
            board = JXG.JSXGraph.initBoard(div, {
                boundingbox: [-5, 5, 5, -5], keepAspectRatio: keep, resize: {enabled: false},
                showCopyright: false, showNavigation: false
            });
            board.updateContainerDims(500, 500);
            board.zoomIn();
            board.zoomIn();
            board.updateContainerDims(450, 500);
            expect(board.getBoundingBox()[0]).toBeCloseTo(-3.2, 5);
            expect(board.getBoundingBox()[2]).toBeCloseTo(3.2, 5);
        });
    });

    it("keeps a view set with setBoundingBox()", function () {
        board = JXG.JSXGraph.initBoard(div, {
            boundingbox: [-5, 5, 5, -5], resize: {enabled: false}, showCopyright: false, showNavigation: false
        });
        board.updateContainerDims(500, 500);
        board.setBoundingBox([-20, 20, 20, -20]);
        board.updateContainerDims(450, 500);
        expect(board.getBoundingBox()[0]).toBeCloseTo(-20, 5);
    });

    function resize(w, h) {
        div.style.width = w + "px";
        div.style.height = h + "px";
        board.updateContainerDims(w, h);
    }

    it("keeps a pan without an explicit box through a one-pixel resize", function () {
        board = JXG.JSXGraph.initBoard(div, {resize: {enabled: false}});
        resize(500, 500);
        board.moveOrigin(150, 175);
        resize(500, 501);
        expect(board.getBoundingBox()[0]).toBeCloseTo(-3, 6);
        expect(board.getBoundingBox()[1]).toBeCloseTo(3.5, 6);
    });

    it("keeps a zoom when the observer reports resizeContainer's size", function () {
        board = JXG.JSXGraph.initBoard(div, {resize: {enabled: false}});
        resize(500, 500);
        board.zoomIn();
        board.resizeContainer(450, 450);
        board.updateContainerDims(450, 450);
        expect(board.getBoundingBox()[0]).toBeCloseTo(-4, 6);
    });

    it("keeps the view when a fullscreen board loses its border", function () {
        div.className = "jxgbox";
        div.style.boxSizing = "border-box";
        div.style.border = "1px solid";
        board = JXG.JSXGraph.initBoard(div, {resize: {enabled: false}});
        board.updateContainerDims();
        board.zoomIn();
        div.style.border = "none";
        board.updateContainerDims();
        expect(board.getBoundingBox()[0]).toBeCloseTo(-4, 5);
    });

    it("refits the scripted box after a scrollbar appears, without accumulating padding", function () {
        var i;
        board = JXG.JSXGraph.initBoard(div, {resize: {enabled: false}});
        board.setBoundingBox([0, 100, 20, 0], true);
        for (i = 0; i < 8; i++) {
            resize(485, 500);
            resize(500, 450);
        }
        resize(485, 500);
        expect(board.getBoundingBox()[1]).toBeCloseTo(100, 6);
        expect(board.getBoundingBox()[0]).toBeCloseTo(-38.5, 6);
    });
});
