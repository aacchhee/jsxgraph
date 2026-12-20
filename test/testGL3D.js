/* global describe, it, beforeAll, afterAll, beforeEach, afterEach, expect */
// Exercise the upstream View3D extension using Karma's core build. Keep the
// element registrations and prototype wrappers out of the other Jasmine suites.
describe("GL3D in View3D", function () {
    let frame, jxg, gl3d, board, view;

    beforeAll(async function () {
        frame = document.createElement("iframe");
        frame.width = "440";
        frame.height = "400";
        frame.style.cssText = "position:fixed;top:0;left:0";
        const loaded = new Promise(function (resolve) {
            frame.onload = resolve;
        });
        frame.srcdoc = `<!doctype html>
            <div id="board" style="width:400px;height:360px;position:relative"></div>
            <script src="/base/distrib/jsxgraphsrc.js"></script>
            <script type="module">
                import { install } from '/base/extensions/surface/gl3d/index.js';
                install(window.JXG);
            </script>`;
        document.body.appendChild(frame);
        await loaded;
        jxg = frame.contentWindow.JXG;
        gl3d = jxg.GL3D;
        if (!gl3d) throw new Error("Karma did not load the standalone GL3D modules");
    });

    afterAll(function () {
        frame.remove();
    });

    beforeEach(function () {
        board = jxg.JSXGraph.initBoard("board", {
            boundingbox: [-2, 1.8, 2, -1.8],
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
        view = gl3d.createSurfaceView(board, {
            box3D: [
                [-1, 1],
                [-1, 1],
                [-1, 1]
            ],
            projection: "parallel",
            navigation: "own"
        });
    });

    afterEach(function () {
        if (board) jxg.JSXGraph.freeBoard(board);
        board = null;
    });

    function surface(z, resolution) {
        return view.create("glsurface3d", [z, [-1, 1], [-1, 1]], { resolution: resolution });
    }

    function pick(point) {
        const c = view.project3DTo2D(point),
            pixel = [
                board.origin.scrCoords[1] + (board.unitX * c[1]) / c[0],
                board.origin.scrCoords[2] - (board.unitY * c[2]) / c[0]
            ];
        return view.pick(pixel);
    }

    function previewDepth(layer) {
        layer.setMotion(true);
        board.update();
        return layer.depth();
    }

    it("picks the front surface at the SVG projection and tests occlusion against it", async function () {
        let hit;
        const lower = surface(() => -0.25, 32),
            upper = surface(() => 0.25, 32),
            layer = view.glLayer();
        if (layer.mode === "pending")
            await new Promise((resolve) => board.on("glmode", resolve));
        expect(["webgl2", "webgl1", "cpu"]).toContain(layer.mode);
        expect(layer.depth().source).toBe(layer.live && layer.caps.highp ? "gpu" : "cpu");
        hit = pick([0, 0, 0.25]);
        expect(hit.element).toBe(upper);
        expect(hit.xyz[0]).toBeCloseTo(0, 4);
        expect(hit.xyz[1]).toBeCloseTo(0, 4);
        expect(view.isOccluded([0, 0, 0])).toBe(true);
        upper.setAttribute({ visible: false });
        expect(view.isOccluded([0, 0, 0])).toBe(false);
        expect(view.glLayer()).toBe(lower.layer);
    }, 15000);

    it("keeps the full mesh and restores it after a camera preview", function () {
        const s = surface((x, y) => x * y, 96),
            layer = view.glLayer(),
            full = s.mesh(),
            previous = previewDepth(layer);
        expect(s.drawable.mesh().nu).toBe(32);
        expect(previous.source).toBe("cpu");
        view.setView(view.angles.az + 0.2, view.angles.el);
        expect(layer.depth()).not.toBe(previous);
        expect(layer.depth().id.includes(s.drawable.id)).toBe(true);
        layer.setMotion(false);
        board.update();
        expect(s.drawable.mesh()).toBe(full);
        expect(layer.depth().width).toBe(board.canvasWidth);
    });

    it("invalidates preview geometry when colours require the original vertex order", function () {
        const s = surface((x, y) => x + y, 64),
            layer = view.glLayer(),
            preview = previewDepth(layer);
        s.setAttribute({ colorMap: (x, y, z, u, v) => [255 * v, 0, 0] });
        expect(s.drawable.mesh()).toBe(s.mesh());
        expect(layer.depth().key).not.toBe(preview.key);
        s.setAttribute({ colorMap: "ramp" });
        expect(s.drawable.mesh().nu).toBe(32);
    });

    it("preserves missing triangles across a singularity while moving", function () {
        const s = surface((x) => 1 / x, 64),
            mesh = s.mesh();
        expect(mesh.indices.length).toBeLessThan(6 * 64 * 64);
        view.glLayer().setMotion(true);
        expect(s.drawable.mesh()).toBe(mesh);
    });

    it("extracts unsorted contour levels from the same triangles as a single level", function () {
        const mesh = surface((x, y) => x * y, 16).mesh(),
            levels = [0.25, -0.5, 0.125],
            lines = gl3d.contour.contourLinesForLevels(mesh, levels);
        levels.forEach(function (level, i) {
            expect(lines[i].length).toBe(2);
            expect(lines[i]).toEqual(gl3d.contour.contourLines(mesh, level));
        });
    });

    it("keeps the reversed edges of a Möbius strip joined during motion", function () {
        const mesh = gl3d.mesh.sampleParametric(
                (u, v) => (2 + v * Math.cos(u / 2)) * Math.cos(u),
                (u, v) => (2 + v * Math.cos(u / 2)) * Math.sin(u),
                (u, v) => v * Math.sin(u / 2) + v * v,
                [0, 2 * Math.PI],
                [-1, 1],
                { nu: 64, nv: 33 }
            ),
            preview = gl3d.mesh.motionMesh(mesh),
            row = preview.nu + 1;
        expect(preview.nv).toBeLessThan(mesh.nv);
        for (let j = 0; j <= preview.nv; j++) {
            const left = j * row,
                right = (preview.nv - j) * row + preview.nu;
            for (let k = 0; k < 3; k++) {
                expect(preview.positions[3 * left + k]).toBeCloseTo(
                    preview.positions[3 * right + k],
                    6
                );
            }
        }
    });

    it("resizes all auto meshes together and releases the last layer", function () {
        const first = surface((x, y) => x * y, "auto"),
            steps = first.mesh().nu,
            second = surface(() => 0, "auto"),
            layer = view.glLayer();
        expect(first.mesh().nu).toBe(second.mesh().nu);
        expect(first.mesh().nu).toBeLessThan(steps);
        board.removeObject(second);
        expect(first.mesh().nu).toBe(steps);
        board.removeObject(first);
        expect(layer.destroyed).toBe(true);
        expect(board.containerObj.querySelector(".jxg-gl")).toBeNull();
    });
});
