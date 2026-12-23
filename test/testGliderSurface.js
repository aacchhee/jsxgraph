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

describe("Test Geometry.projectScreenCoordsToParametric", function () {
    it("follows the pointer on a saddle that hides a part of itself", function () {
        var az = 1, el = 0.3, i, r, q = [0.4, -0.3],
            f = function (x, y) { return 0.6 * (x * x - y * y); },
            proj = function (c) {
                return [1, -Math.sin(az) * c[1] + Math.cos(az) * c[2],
                    -Math.sin(el) * (Math.cos(az) * c[1] + Math.sin(az) * c[2]) + Math.cos(el) * c[3]];
            },
            target = {
                X: function (u, v) { return u; }, Y: function (u, v) { return v; }, Z: f,
                range_u: [-1, 1], range_v: [-1, 1], view: { project3DTo2D: proj }
            },
            a = proj([1, 0.4, -0.3, f(0.4, -0.3)]), b = proj([1, 0, 0.8, f(0, 0.8)]);

        for (i = 1; i <= 10; i++) { // a drag in ten moves between the images of two points of the surface
            r = JXG.Math.Geometry.projectScreenCoordsToParametric(
                [a[1] + (b[1] - a[1]) * i / 10, a[2] + (b[2] - a[2]) * i / 10], target, q, false);
        }
        r = proj(r);
        expect(Math.hypot(r[1] - b[1], r[2] - b[2])).toBeLessThan(0.02);
    });
});
