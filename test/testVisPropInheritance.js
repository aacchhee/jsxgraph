/*
    Copyright 2008-2026
        Matthias Ehmann,
        Carsten Miller,
        Andreas Walter,
        Alfred Wassermann

    This file is part of JSXGraph.

    JSXGraph is free software dual licensed under the GNU LGPL or MIT License.

    You can redistribute it and/or modify it under the terms of the GNU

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

describe("GeometryElement visual property lookup", function () {
    function element(id, props) {
        var el = Object.create(JXG.GeometryElement.prototype);
        el.id = id;
        el.visProp = props;
        el.inherits = [];
        return el;
    }

    it("normalizes a shared key once but reads fresh values from each element", function () {
        var a = element("a", { visproplookupspec: { shade: 1 } }),
            b = element("b", { visproplookupspec: { shade: 2 } }),
            lower = String.prototype.toLowerCase,
            key = "VisPropLookupSpec.Shade",
            reads = 0, values;

        spyOn(String.prototype, "toLowerCase").and.callFake(function () {
            if (String(this) === key) {
                reads++;
            }
            return lower.call(this);
        });
        values = [a.evalVisProp(key), b.evalVisProp(key)];
        a.visProp.visproplookupspec = { shade: 3 };
        values.push(a.evalVisProp(key));
        expect(values).toEqual([1, 2, 3]);
        expect(reads).toBe(1);
    });

    it("leaves the hierarchy alone for ordinary properties and reserved inherit values", function () {
        var reads = 0,
            el = element("curve", {
                strokewidth: 2,
                visible: "inherit",
                showinfobox: "inherit",
                aria: { enabled: false },
                fillcolor: function (owner) { return owner.id; }
            });

        function read() {
            reads++;
            return {};
        }

        Object.defineProperty(el, "descendants", { get: read });
        Object.defineProperty(el, "ancestors", { get: read });
        expect(el.evalVisProp("strokeWidth")).toBe(2);
        expect(el.evalVisProp("aria.enabled")).toBeFalse();
        expect(el.evalVisProp("fillColor")).toBe("curve");
        expect(el.evalVisProp("visible")).toBe("inherit");
        expect(el.evalVisProp("showInfobox")).toBe("inherit");
        expect(el.evalVisProp("missing")).toBeUndefined();
        expect(reads).toBe(0);
    });

    it("resolves nested inheritance through descendants first and then ancestors", function () {
        var el = element("curve", { nested: { color: "inherit" } }),
            child = element("child", { nested: { color: "red" } }),
            parent = element("parent", { nested: { color: "blue" } });

        el.descendants = { child: child };
        el.ancestors = { parent: parent };
        child.inherits = [el];
        parent.inherits = [el];
        expect(el.evalVisProp("Nested.Color")).toBe("red");
        child.inherits = [];
        expect(el.evalVisProp("nested.color")).toBe("blue");
        parent.inherits = [];
        expect(el.evalVisProp("nested.color")).toBe("inherit");
    });

    it("reads live nested values, keeping null and missing attributes distinct", function () {
        var owner = { id: "surface" },
            el = element("curve", {
                element3d: owner,
                shader: { light: { dir: function (item) { return item.id; } } }
            });

        expect(el.evalVisProp("Shader.Light.Dir")).toBe("surface");
        el.visProp.shader.light.dir = 0;
        expect(el.evalVisProp("shader.light.dir")).toBe(0);
        el.visProp.shader.light = null;
        expect(el.evalVisProp("shader.light.dir")).toBeNull();
        expect(el.evalVisProp("shader.unknown.dir")).toBeUndefined();
    });
});
