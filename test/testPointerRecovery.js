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


describe("PointerRecovery", function () {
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

    function fire(type, x, id, primary) {
        var rect = div.getBoundingClientRect();
        board.touchMoveLast = 0;
        div.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerType: id ? "touch" : "mouse",
            pointerId: id || 1, isPrimary: primary !== false, button: 0,
            buttons: type === "pointerup" ? 0 : 1, clientX: rect.left + x, clientY: rect.top + 200
        }));
    }

    it("recovers when a primary touch ends outside the document", function () {
        init();
        board.create("point", [-3, 0]);
        board.create("point", [3, 0]);
        fire("pointerdown", 80, 11);
        fire("pointerdown", 320, 12);
        fire("pointerup", 320, 12);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
        expect(board.touches.length).toBe(0);
    });

    it("releases every target of a redirected pointer", function () {
        var p, redirect;
        init();
        p = board.create("point", [-3, 0]);
        redirect = function (e) {
            board.off("down", redirect);
            board.pointerDownListener(e, p);
        };
        board.on("down", redirect);
        fire("pointerdown", 80);
        fire("pointerup", 80);
        expect(board.touches.length).toBe(0);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
    });

    it("does not start a drag after a pinch with dragging disabled", function () {
        var q;
        init({drag: {enabled: false}});
        board.create("point", [-3, 0]);
        q = board.create("point", [3, 0]);
        fire("pointerdown", 80, 11);
        fire("pointerdown", 320, 12, false);
        fire("pointerup", 80, 11);
        fire("pointermove", 270, 12, false);
        fire("pointerup", 270, 12, false);
        expect(q.X()).toBeCloseTo(3, 6);
    });

    it("keeps the earlier point draggable if two points have the same id", function () {
        var p;
        init();
        p = board.create("point", [-3, 0], {id: "duplicate"});
        board.create("point", [3, 0], {id: "duplicate"});
        fire("pointerdown", 80);
        fire("pointermove", 120);
        fire("pointerup", 120);
        expect(p.X()).toBeCloseTo(-2, 6);
    });

    it("keeps the first finger's offset when the second one leaves", function () {
        var p;
        init();
        p = board.create("point", [-3, 0], {size: 24});
        fire("pointerdown", 70, 11);
        fire("pointerdown", 90, 12, false);
        fire("pointerup", 90, 12, false);
        fire("pointermove", 72, 11);
        fire("pointerup", 72, 11);
        expect(p.X()).toBeCloseTo(-2.95, 6);
    });
});
