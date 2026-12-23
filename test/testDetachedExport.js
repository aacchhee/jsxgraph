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


describe("DetachedExport", function () {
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

    it("exports expanded details without inserting copies in the live page", function () {
        var details, observer, exported;
        init();
        details = document.createElement("details");
        details.setAttribute("name", "export-group");
        details.open = true;
        div.appendChild(details);
        observer = new MutationObserver(function () {});
        observer.observe(board.renderer.foreignObjLayer, {childList: true});
        exported = window.atob(board.renderer.dumpToDataURI().split(",")[1]);
        expect(observer.takeRecords().length).toBe(0);
        observer.disconnect();
        expect(exported).toMatch(/<details[^>]* open=/);
        expect(details.open).toBe(true);
    });

    it("removes the helper canvas and popup when screenshot conversion fails", function () {
        var count, reject;
        init();
        count = div.parentNode.childElementCount;
        spyOn(JXG, "warn");
        spyOn(board.renderer, "dumpToCanvas").and.returnValue({
            then: function (success, failure) { reject = failure; }
        });
        board.renderer.screenshot(board);
        expect(typeof reject).toBe("function");
        if (reject) {
            reject(new Error("image load failed"));
        }
        expect(div.parentNode.childElementCount).toBe(count);
        expect(JXG.warn).toHaveBeenCalled();
    });
});
