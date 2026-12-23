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

describe("Minor grid", function () {
    it("draws when added to a visible board", function () {
        var div = document.createElement("div"), board, grid, path;

        div.style.cssText = "width: 400px; height: 400px;";
        document.body.appendChild(div);
        board = JXG.JSXGraph.initBoard(div, {});
        grid = board.create("grid", [], {minorElements: 1, minor: {face: "line"}});
        path = grid.minorGrid.rendNode.getAttribute("d");
        board.fullUpdate();
        expect(path).toBe(grid.minorGrid.rendNode.getAttribute("d"));
        expect(path.length).toBeGreaterThan(10);
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });
});
