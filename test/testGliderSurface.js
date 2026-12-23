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

describe("Gliders on 3D hosts that are undefined in part of their range", function () {
    // Other tests still need the page as it is, so add a box and take it away again.
    var addBox = function () {
        var box = document.createElement('div');

        box.id = 'gliderbox';
        box.style.width = box.style.height = '500px';
        return document.body.appendChild(box);
    };

    it("starts on the surface, and a cyclic search ends", function () {
        var board, view, g, c, box = addBox();

        board = JXG.JSXGraph.initBoard(box.id, { renderer: 'svg', boundingbox: [-8, 8, 8, -8] });
        view = board.create('view3d', [[-6, -4], [9, 9], [[-3, 3], [-3, 3], [-3, 3]]]);

        c = view.create('functiongraph3d', [function (x, y) { return Math.sqrt(4 - x * x - y * y); }, [-3, 3], [-3, 3]]);
        g = view.create('point3d', [0.8, 0.5, 0.4, c]);
        expect(isFinite(g.X() + g.Y() + g.Z())).toBe(true);

        c = view.create('curve3d', [
            function (u) { return u; }, function (u) { return Math.sqrt(1 - u * u); }, function () { return 0; }, [-3, 3]
        ]);
        g = view.create('point3d', [0.5, 0.8, 0, c], { cyclic: true });
        g.element2D.coords.setCoordinates(JXG.COORDS_BY_USER, [2, 2]);
        board.update(g.element2D);
        expect(isFinite(g.X() + g.Y() + g.Z())).toBe(true);
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });
});
