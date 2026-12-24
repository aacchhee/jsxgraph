describe("Drawing and exporting a 3D view", function () {
    var board, box, view;

    function setup(renderer) {
        box = document.createElement("div");
        box.style.cssText = "width: 400px; height: 400px;";
        document.body.appendChild(box);
        board = JXG.JSXGraph.initBoard(box, {
            renderer: renderer,
            boundingbox: [-5, 5, 5, -5],
            resize: { enabled: false },
            showNavigation: false,
            showCopyright: false
        });
        view = board.create("view3d", [
            [-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]
        ], { axesPosition: "none" });
        view.setView(0.3, 0.2);
    }

    function exported() {
        var uri = board.renderer.dumpToDataURI(false),
            svg = decodeURIComponent(escape(atob(uri.split(",")[1]))),
            doc = new DOMParser().parseFromString(svg, "image/svg+xml");

        expect(doc.querySelector("parsererror")).toBeNull();
        return doc;
    }

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        box.remove();
    });

    it("preserves the geometry, fill and stroke of a circle in the SVG file", function () {
        var circle, node;

        setup("svg");
        circle = board.create("circle", [[1, 2], 1.5], {
            strokeColor: "#173957", fillColor: "#c09361", fillOpacity: 0.5
        });
        node = exported().getElementById(circle.rendNode.id);
        expect(node.nodeName).toBe("ellipse");
        expect(+node.getAttribute("cx")).toBeCloseTo(240, 4);
        expect(+node.getAttribute("cy")).toBeCloseTo(120, 4);
        expect(+node.getAttribute("rx")).toBeCloseTo(60, 4);
        expect(+node.getAttribute("ry")).toBeCloseTo(60, 4);
        expect(node.getAttribute("stroke")).toBe("#173957");
        expect(node.getAttribute("fill")).toBe("#c09361");
        expect(+node.getAttribute("fill-opacity")).toBe(0.5);
    });

    it("exports the current projection of a 3D curve after a camera change", function () {
        var curve, path, first;

        setup("svg");
        curve = view.create("curve3d", [Math.cos, Math.sin, function (t) {
            return t / 2;
        }, [0, 2]], { strokeColor: "#4d0b92" });
        path = curve.element2D.rendNode;
        first = exported().getElementById(path.id);
        expect(first.getAttribute("d").trim()).toMatch(/^M/);
        expect(first.getAttribute("d")).toBe(path.getAttribute("d"));
        expect(first.getAttribute("stroke")).toBe("#4d0b92");
        view.setView(2.5, 0.9);
        board.update();
        expect(path.getAttribute("d")).not.toBe(first.getAttribute("d"));
        expect(exported().getElementById(path.id).getAttribute("d")).toBe(path.getAttribute("d"));
    });

    it("moves the painted point on a canvas board when the camera turns", function () {
        var point, canvas, ctx, first, second;

        function position() {
            var coords = point.element2D.coords.scrCoords;
            return [Math.round(coords[1] * canvas.width / board.canvasWidth),
                Math.round(coords[2] * canvas.height / board.canvasHeight)];
        }

        function pixel(p) {
            return Array.from(ctx.getImageData(p[0], p[1], 1, 1).data);
        }

        setup("canvas");
        canvas = box.querySelector("canvas");
        ctx = canvas.getContext("2d");
        point = view.create("point3d", [1.5, 0.2, 0.3], {
            face: "o", gradient: "none", fillColor: "#c32a57", fillOpacity: 1, size: 6, withLabel: false
        });
        board.update();
        first = position();
        expect(pixel(first)).toEqual([195, 42, 87, 255]);
        view.setView(2.5, 0.9);
        board.update();
        second = position();
        expect(second).not.toEqual(first);
        expect(pixel(second)).toEqual([195, 42, 87, 255]);
        expect(pixel(first)).not.toEqual([195, 42, 87, 255]);
        point.setAttribute({ visible: false });
        board.update();
        expect(pixel(second)).not.toEqual([195, 42, 87, 255]);
    });

    it("shows the nearer opaque face on canvas and clears the old position", function () {
        var canvas, ctx, left, right,
            red = [192, 35, 36, 255], blue = [26, 111, 219, 255],
            clear = [0, 0, 0, 0];

        function pixel(x, y) {
            return Array.from(ctx.getImageData(
                Math.round(x * canvas.width / board.canvasWidth),
                Math.round(y * canvas.height / board.canvasHeight), 1, 1
            ).data);
        }

        setup("canvas");
        box.style.backgroundColor = "white";
        canvas = box.querySelector("canvas");
        ctx = canvas.getContext("2d");
        ["x", "y", "z"].forEach(function (axis) {
            view.defaultAxes[axis + "PlaneRear"].setAttribute({ visible: false });
        });
        // The two squares have the same projection looking along either
        // direction of the y-axis. A half turn exchanges front and back.
        view.setView(0, 0);
        left = pixel(140, 182);
        right = pixel(260, 182);
        expect(left).toEqual(clear);
        expect(right).toEqual(clear);
        view.create("polyhedron3d", [
            [
                [0.5, 1, -0.2], [1.5, 1, -0.2], [1.5, 1, 0.8], [0.5, 1, 0.8],
                [0.5, -1, -0.2], [1.5, -1, -0.2], [1.5, -1, 0.8], [0.5, -1, 0.8]
            ],
            [[0, 1, 2, 3], [4, 5, 6, 7]]
        ], { fillColorArray: ["#c02324", "#1a6fdb"], fillOpacity: 1, strokeWidth: 0 });
        board.update();
        expect(pixel(140, 182)).toEqual(red);
        expect(pixel(260, 182)).toEqual(right);
        view.setView(Math.PI, 0);
        board.update();
        expect(pixel(260, 182)).toEqual(blue);
        expect(pixel(140, 182)).toEqual(left);
    });
});
