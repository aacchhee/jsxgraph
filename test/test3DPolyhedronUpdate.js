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

describe("Polyhedron3D updates", function () {
    var container, board, view;

    beforeEach(function () {
        container = document.createElement("div");
        container.style.cssText = "width: 500px; height: 500px;";
        document.body.appendChild(container);
        board = JXG.JSXGraph.initBoard(container, {
            renderer: "svg",
            boundingbox: [-8, 8, 8, -8],
            showCopyright: false,
            showNavigation: false
        });
        view = board.create("view3d", [[-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]]);
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        container.remove();
    });

    it("propagates inherited face visibility only when a visit has work to do", function () {
        var graph = view.create("functiongraph3d", [function (x, y) {
                return x * y;
            }, [-1, 1], [-1, 1]], {type: "shader", stepsU: 2, stepsV: 2}),
            face = graph.polyhedron.faces[0],
            curve = face.element2D,
            visible = curve.visPropCalc.visible,
            writes = 0;

        Object.defineProperty(curve.visPropCalc, "visible", {
            get: function () { return visible; },
            set: function (value) { writes++; visible = value; }
        });
        board.update();
        expect(writes).toBe(0);

        graph.setAttribute({visible: false});
        expect(curve.visPropCalc.visible).toBeFalse();
        graph.setAttribute({visible: true});
        expect(curve.visPropCalc.visible).toBeTrue();
        view.setAttribute({visible: false});
        expect(curve.visPropCalc.visible).toBeFalse();
        view.setAttribute({visible: true});
        expect(curve.visPropCalc.visible).toBeTrue();

        curve.needsUpdate = false;
        face.prepareUpdate().updateVisibility();
        expect(curve.needsUpdate).toBeTrue();
        spyOn(curve, "updateVisibility").and.callThrough();
        face.updateVisibility();
        expect(curve.updateVisibility).toHaveBeenCalledWith(true);
    });

    it("reuses a depth shade until its local or view inputs change", function () {
        var face = view.create("functiongraph3d", [function (x, y) {
                return x * y;
            }, [-1, 1], [-1, 1]], {type: "shader", stepsU: 2, stepsV: 2}).polyhedron.faces[0],
            style = face.visProp.shader,
            curve = face.element2D,
            shade, color, hue;

        style.enabled = true;
        style.type = "zIndex";
        style.hue = 200;
        style.minlightness = 10;
        style.maxlightness = 80;
        face.zIndex = 1;
        view.zIndexMin = 0;
        view.zIndexMax = 2;
        face.shader();
        shade = face._depthShade;
        color = curve.visProp.fillcolor;
        expect(shade).toBeDefined();
        curve.visProp.fillcolor = "red";
        face.shader();
        expect(curve.visProp.fillcolor).toBe(color);
        expect(face._depthShade).toBe(shade);
        view.zIndexMax = 3;
        face.shader();
        expect(curve.visProp.fillcolor).not.toBe(color);
        hue = jasmine.createSpy("hue").and.returnValue(40);
        style.hue = hue;
        face.shader();
        face.shader();
        expect(hue.calls.count()).toBe(2);
        expect(curve.visProp.fillcolor).toContain("hsl(40,");
    });

    it("updates a plain face path and fill without reapplying its stroke", function () {
        var graph = view.create("functiongraph3d", [function (x, y) {
                return x * y;
            }, [-1, 1], [-1, 1]], {type: "shader", stepsU: 2, stepsV: 2}),
            curve = graph.polyhedron.faces[0].element2D,
            node = curve.rendNode,
            renderer = board.renderer,
            path, clip;

        board.update();
        path = node.getAttribute("d");
        clip = node.style.clipPath;
        node.setAttribute("d", "M 1 2");
        node.style.clipPath = "none";
        node.setAttribute("marker-start", "url(#old)");
        node.setAttribute("stroke-dasharray", "3,3");
        spyOn(JXG, "isFunction").and.callThrough();
        curve.visProp.fillcolor = "#225588";
        renderer.updateCurve(curve);
        expect(JXG.isFunction).not.toHaveBeenCalledWith(curve.visProp.shadow);
        expect(node.getAttribute("d")).toBe(path);
        expect(node.style.clipPath).toBe(clip);
        expect(node.hasAttribute("marker-start")).toBeFalse();
        expect(node.hasAttribute("stroke-dasharray")).toBeFalse();
        expect(curve.visPropOld.fillcolor).toBe("#225588");

        curve.visProp.dash = function () {
            curve.visProp.cssclass = "edge";
            return 2;
        };
        renderer.updateCurve(curve);
        expect(node.getAttribute("class")).toBe("edge");
        expect(node.hasAttribute("stroke-dasharray")).toBeTrue();
        curve.visProp.dash = 0;
        curve.visProp.cssclass = "";
        curve.visProp.strokecolor = function () { return "#998877"; };
        curve.visProp.lastarrow = true;
        curve.visProp.aria.enabled = true;
        curve.visProp.aria.label = "surface";
        renderer.updateCurve(curve);
        expect(curve.visPropOld.strokecolor).toBe("#998877");
        expect(node.getAttribute("aria-label")).toBe("surface");
        expect(node.hasAttribute("marker-end")).toBeTrue();
        curve.visProp.aria.enabled = false;
        curve.visProp.strokecolor = "#998877";
        curve.visProp.lastarrow = false;
        renderer.updateCurve(curve);
        expect(node.hasAttribute("marker-end")).toBeFalse();
        expect(node.hasAttribute("aria-label")).toBeFalse();
    });

    it("respects both the inherited renderer entry point and individual setters", function () {
        var curve = view.create("functiongraph3d", [function (x, y) {
                return x * y;
            }, [-1, 1], [-1, 1]], {type: "shader", stepsU: 2, stepsV: 2}).polyhedron.faces[0].element2D,
            renderer = board.renderer,
            base = JXG.AbstractRenderer.prototype,
            original = base.updateCurve;

        board.update();
        try {
            base.updateCurve = function (el) {
                original.call(this, el);
                el.rendNode.setAttribute("data-custom", "drawn");
            };
            renderer.updateCurve(curve);
            expect(curve.rendNode.getAttribute("data-custom")).toBe("drawn");
        } finally {
            base.updateCurve = original;
        }
        spyOn(renderer, "setObjectStrokeColor").and.callThrough();
        renderer.updateCurve(curve);
        expect(renderer.setObjectStrokeColor).toHaveBeenCalled();
    });

    it("uses changes from a custom fill setter in the same face update", function () {
        var graph = view.create("functiongraph3d", [function (x, y) {
                return x * y;
            }, [-1, 1], [-1, 1]], {type: "shader", stepsU: 2, stepsV: 2}),
            curve = graph.polyhedron.faces[0].element2D,
            renderer = board.renderer,
            fill = renderer.setObjectFillColor;

        board.update();
        renderer.setObjectFillColor = function (el) {
            fill.apply(this, arguments);
            if (el === curve) {
                el.visProp.dash = 2;
                el.visProp.firstarrow = true;
            }
        };
        renderer.updateCurve(curve);
        expect(curve.rendNode.hasAttribute("stroke-dasharray")).toBeTrue();
        expect(curve.rendNode.hasAttribute("marker-start")).toBeTrue();
    });

    it("samples each vertex of a tiled graph once on regular and full updates", function () {
        var slope = 0,
            height = jasmine.createSpy("height").and.callFake(function (x, y) {
                return slope * x * y;
            }),
            graph = view.create("functiongraph3d", [height, [-1, 1], [0, 1]], {
                type: "colormap", tiling: "rectangle", stepsU: 2, stepsV: 1
            }),
            mesh = graph.polyhedron.def;

        height.calls.reset();
        slope = 1;
        board.update();
        expect(height).toHaveBeenCalledTimes(6);
        expect(mesh.coords[5]).toEqual([1, 1, 1, 1]);

        height.calls.reset();
        slope = -1;
        board.fullUpdate();
        expect(height).toHaveBeenCalledTimes(6);
        expect(mesh.coords[5]).toEqual([1, 1, 1, -1]);
        expect(mesh.coords2D[5]).toEqual(view.project3DTo2D(mesh.coords[5]));
    });

    it("uses the same transformed coordinates for projection and face normals", function () {
        var height = 0,
            vertex = function () {
                return [0, 1, ++height];
            },
            poly = view.create("polyhedron3d", [
                [[0, 0, 0], [1, 0, 0], vertex, [1, 1, 0]],
                [[0, 1, 2], [1, 3, 2]]
            ]),
            shift = view.create("transform3d", [0, 0, 0.25], { type: "translate" }),
            face = poly.faces[0];

        poly.addTransform(poly, shift);
        height = 0;
        board.update();
        expect(height).toBe(1);
        expect(poly.def.coords[2]).toEqual([1, 0, 1, 1.25]);
        expect(poly.def.coords2D[2]).toEqual(view.project3DTo2D(poly.def.coords[2]));
        expect(face.normal[2]).toBeCloseTo(-Math.SQRT1_2, 12);
        expect(face.normal[3]).toBeCloseTo(Math.SQRT1_2, 12);
    });

    it("updates the parent visibility and still forwards explicit updates to its faces", function () {
        var visible = true,
            z = 0,
            poly = view.create("polyhedron3d", [
                [[0, 0, 0], [1, 0, 0], [0, 1, function () { return z; }]],
                [[0, 1, 2]]
            ], { visible: function () { return visible; } }),
            update = spyOn(poly.faces[0], "update").and.callThrough();

        visible = false;
        board.prepareUpdate().updateElements();
        expect(poly.visPropCalc.visible).toBe(false);
        expect(poly.faces[0].element2D.visPropCalc.visible).toBe(false);
        expect(update).toHaveBeenCalledTimes(1);

        z = 1;
        update.calls.reset();
        expect(poly.prepareUpdate().update()).toBe(poly);
        expect(update).toHaveBeenCalledTimes(1);
        expect(poly.def.coords[2][3]).toBe(1);

        visible = true;
        board.update();
        expect(poly.visPropCalc.visible).toBe(true);
        expect(poly.faces[0].element2D.visPropCalc.visible).toBe(true);
    });

    it("keeps a custom polyhedron update in the board traversal", function () {
        var poly = view.create("polyhedron3d", [
            [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
            [[0, 1, 2]]
        ]);

        poly.update = jasmine.createSpy("custom update").and.returnValue(poly);
        board.update();
        expect(poly.update).toHaveBeenCalledTimes(1);
    });

    it("shades faces whose first vertices coincide or are collinear", function () {
        var poly = view.create("polyhedron3d", [
                [[0, 0, 1], [0, 0, 1], [1, 0, 1], [2, 0, 1], [2, 2, 1], [0, 2, 1]],
                [
                    [0, 1, 4, 5],    // First two vertices coincide
                    [2, 0, 1, 5],    // Vertices 2 and 3 coincide
                    [0, 2, 3, 4, 5], // First three vertices are collinear
                    [0, 3, 4, 5]
                ]
            ], { shader: { enabled: true } }),
            i;

        board.update();
        for (i = 0; i < 4; i++) {
            expect(Math.abs(poly.faces[i].normal[3])).toBeCloseTo(1, 12);
            expect(Math.abs(poly.faces[i].d)).toBeCloseTo(1, 12);
        }
        expect(poly.faces[0].element2D.evalVisProp("fillcolor"))
            .toBe(poly.faces[3].element2D.evalVisProp("fillcolor"));
    });

    it("shades both poles of a parametric sphere", function () {
        var sphere = view.create("parametricsurface3d", [
                function (u, v) { return Math.sin(u) * Math.cos(v); },
                function (u, v) { return Math.sin(u) * Math.sin(v); },
                function (u, v) { return Math.cos(u); },
                [0, Math.PI], [0, 2 * Math.PI]
            ], { type: "shader", tiling: "rectangle", stepsU: 4, stepsV: 4 });

        sphere.polyhedron.faces.forEach(function (face) {
            expect(JXG.Math.norm(face.normal)).toBeCloseTo(1, 12);
        });
    });
});
