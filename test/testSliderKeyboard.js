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

describe("Arrow keys on snapping sliders", function () {
    var div, board;

    beforeEach(function () {
        div = document.createElement("div");
        div.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, {boundingbox: [-5, 5, 5, -5]});
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    function arrow(slider, code) {
        var event = new KeyboardEvent("keydown", {bubbles: true, cancelable: true});
        Object.defineProperty(event, "keyCode", {value: code});
        slider.rendNode.dispatchEvent(event);
        return slider.Value();
    }

    [5, 12.5, 50].forEach(function (max) {
        it("moves one step in either direction for a " + (250 / max) + " pixel step", function () {
            var s = board.create("slider", [[-3, 3], [2, 3], [0, 1, max]], {snapWidth: 1, tabIndex: 0});
            expect(arrow(s, 39)).toBeCloseTo(2, 8);
            expect(arrow(s, 39)).toBeCloseTo(3, 8);
            expect(arrow(s, 37)).toBeCloseTo(2, 8);
        });
    });

    it("goes to the adjacent snap value on a vertical slider", function () {
        var s = board.create("slider", [[0, -3], [0, 2], [0, 1, 8]], {
            snapValues: [6, 1, 3, 8], tabIndex: 0
        });
        expect(arrow(s, 38)).toBeCloseTo(3, 8);
        expect(arrow(s, 40)).toBeCloseTo(1, 8);
    });
});
