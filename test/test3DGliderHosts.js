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

/* global JXG, describe, beforeEach, afterEach, it, expect */
describe("Test hosts of 3D gliders", function () {
    var board, view, box;

    beforeEach(function () {
        box = document.createElement('div');
        box.id = 'jxgbox-glider-ranges';
        box.style.cssText = 'width: 500px; height: 500px;';
        document.body.appendChild(box);
        board = JXG.JSXGraph.initBoard(box.id, { renderer: 'svg', axis: false, boundingbox: [-8, 8, 8, -8], showCopyright: false, showNavigation: false });
        view = board.create('view3d', [[-6, -3], [8, 8], [[-3, 3], [-3, 3], [-3, 3]]]);
    });

    afterEach(function () {
        try { JXG.JSXGraph.freeBoard(board); } catch (e) { /* the board may be unusable after a failure */ }
        box.remove();
    });

    it("rejects unsupported hosts before registering a point", function () {
        var poly = view.create('polyhedron3d', [
            [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
            [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]
        ]);
        [poly, poly.faces[0], view.create('point3d', [0, 0, 0]),
            view.create('text3d', [[0, 0, 0], 'a']),
            view.create('polygon3d', [[0, 0, 0], [1, 0, 0], [0, 1, 0]])
        ].forEach(function (host) {
            var count = board.objectsList.length;
            expect(function () {
                view.create('point3d', [0.2, 0.2, 0, host]);
            }).toThrowError(/glider/);
            expect(board.objectsList.length).toBe(count);
            board.update();
        });
    });

    it("rejects unsupported hosts before registering a text", function () {
        var poly = view.create('polyhedron3d', [
            [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
            [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]
        ]);
        [poly, poly.faces[0], view.create('point3d', [0, 0, 0]),
            view.create('text3d', [[0, 0, 0], 'a']),
            view.create('polygon3d', [[0, 0, 0], [1, 0, 0], [0, 1, 0]]),
            view.create('curve3d', [[0, 1, 2], [0, 1, 0], [0, 0, 0]])
        ].forEach(function (host) {
            var count = board.objectsList.length;
            expect(function () {
                view.create('text3d', [0.2, 0.2, 0, 'A', host]);
            }).toThrowError(/cannot host a 3D glider/);
            expect(function () {
                view.create('text3d', [[0.2, 0.2, 0], 'A', host]);
            }).toThrowError(/cannot host a 3D glider/);
            expect(board.objectsList.length).toBe(count);
            board.update();
        });
    });

    it("uses the range of the host itself, not of the curve it is a copy of", function () {
        var t = view.create('transform3d', [0, 0, 1], { type: 'translate' }),
            f = [function (u) { return u; }, function (u) { return 0; }, function (u) { return 0; }],
            c = view.create('curve3d', f),
            d = view.create('curve3d', [c, t]),
            count = board.objectsList.length;

        c.range = [-2, 2];
        expect(function () {
            view.create('point3d', [1, 0, 1, d]);
        }).toThrowError(/data curve/);
        expect(function () {
            view.create('text3d', [1, 0, 1, 'A', d]);
        }).toThrowError(/data curve/);
        expect(board.objectsList.length).toBe(count);
        board.update();

        c.range = null;
        d.range = [-2, 2];
        expect(view.create('point3d', [1, 0, 1, d]).coords[1]).toBeCloseTo(1, 3);
        view.create('text3d', [1, 0, 1, 'A', d]);
        board.update();
    });

    it("accepts a copy of a copy of a function curve", function () {
        var t = view.create('transform3d', [0, 0, 1], { type: 'translate' }),
            c = view.create('curve3d', [function (u) { return [u, 0, 0]; }, [0, 2]]),
            host = view.create('curve3d', [view.create('curve3d', [c, t]), t]);

        [view.create('point3d', [1, 0, 0, host]), view.create('text3d', [1, 0, 0, 'A', host])].forEach(function (el) {
            expect(el.X()).toBeCloseTo(1, 3);
            expect(el.Y()).toBeCloseTo(0, 3);
            expect(el.Z()).toBeCloseTo(2, 3);
        });
    });
});
