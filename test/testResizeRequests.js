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


describe("ResizeRequests", function () {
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

    ["pan", "zoom"].forEach(function (action) {
        it("retains scale across orientation changes after a " + action, function () {
            var i;
            init({keepAspectRatio: true}, 800, 400);
            for (i = 0; i < 6; i++) {
                if (action === "pan") {
                    board.moveOrigin(board.origin.scrCoords[1] + 40, board.origin.scrCoords[2]);
                } else {
                    board.zoomIn(1, 2);
                    board.zoomOut(1, 2);
                }
                div.style.width = (i % 2 ? 800 : 400) + "px";
                div.style.height = (i % 2 ? 400 : 800) + "px";
                board.updateContainerDims();
                expect(board.unitX).toBeCloseTo(40, 7);
            }
            expect(board.getBoundingBox()[0]).toBeCloseTo(action === "pan" ? -16 : -10, 7);
        });
    });

    [true, false].forEach(function (keep) {
        it("preserves explicit units and pan with keepAspectRatio " + keep, function () {
            var x, y;
            init({unitX: 40, unitY: keep ? 20 : 40, keepAspectRatio: keep});
            board.updateContainerDims(400, 400);
            div.style.width = "600px";
            board.moveOrigin(160, 150);
            board.updateContainerDims(600, 400);
            expect(board.unitX).toBeCloseTo(40, 7);
            expect(board.unitY).toBeCloseTo(keep ? 20 : 40, 7);
            expect(board.origin.scrCoords[1]).toBe(160);
            board.zoomIn();
            x = board.unitX;
            y = board.unitY;
            div.style.cssText = "width:650px;height:350px;";
            board.updateContainerDims(650, 350);
            expect(board.unitX).toBeCloseTo(x, 7);
            expect(board.unitY).toBeCloseTo(y, 7);
        });
    });

    it("remembers an explicit box even when keeping the zoom factors", function () {
        init();
        board.zoomIn();
        board.setBoundingBox([0, 10, 20, 0], false, "keep");
        div.style.cssText = "width:600px;height:300px;";
        board.updateContainerDims(600, 300);
        expect(board.getBoundingBox()).toEqual([0, 10, 20, 0]);
    });
});
