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
describe("Test initial 3D glider placement", function () {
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

    it("starts on the requested part of a cone, including near the seam", function () {
        var cone = view.create('parametricsurface3d', [
            function (u, v) { return [v * Math.cos(u), v * Math.sin(u), 1 - 2 * v]; },
            [0, 2 * Math.PI], [0, 1]
        ]);
        [0, 0.01, 1.7, 5.5].forEach(function (u) {
            var g = view.create('point3d', [0.5 * Math.cos(u), 0.5 * Math.sin(u), 0, cone]);
            board.update();
            expect(g.X()).toBeCloseTo(0.5 * Math.cos(u), 3);
            expect(g.Y()).toBeCloseTo(0.5 * Math.sin(u), 3);
            expect(g.Z()).toBeCloseTo(0, 3);
        });
    });

    it("selects the right turn inside the parameter interval of a helix", function () {
        var f = function (t) { return [Math.cos(t), Math.sin(t), t / 4]; },
            c = view.create('curve3d', [f, [0, 4 * Math.PI]]),
            g = view.create('point3d', [f(1), c]);
        expect(g.Z()).toBeCloseTo(0.25, 3);
    });

    it("locates a point close to the tip even when the cone is narrow", function () {
        var cone = view.create('parametricsurface3d', [
            function (u, v) { return [v * Math.cos(u), v * Math.sin(u), 1 - 2 * v]; },
            [0, 2 * Math.PI], [0, 1]
        ]), p = cone.F(5 * Math.PI / 4, 0.125),
            q = cone.projectCoords(p, []);
        expect(Math.hypot(q[1] - p[1], q[2] - p[2], q[3] - p[3])).toBeLessThan(0.01);
    });
});
