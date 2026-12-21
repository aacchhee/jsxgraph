/* global describe, it, beforeAll, afterAll, afterEach, expect, JXG */
// Import the scene into a separate core so GL3D installation stays local to this suite.
describe("SurfaceScene", function () {
    let frame, win, jxg, mount, root, scene;

    beforeAll(async function () {
        frame = document.createElement("iframe");
        frame.width = "440";
        frame.height = "400";
        frame.style.cssText = "position:fixed;top:0;left:0";
        const loaded = new Promise(function (resolve) {
            frame.onload = resolve;
        });
        frame.srcdoc = `<!doctype html>
            <style>.sx-view, #other { position:relative; width:400px; height:320px }</style>
            <div id="scene"></div><div id="other"></div>
            <script src="/base/distrib/jsxgraphsrc.js"></script>
            <script type="module">
                import { install } from '/base/extensions/surface/gl3d/index.js';
                import { mount } from '/base/extensions/surface/scene.js';
                install(window.JXG);
                window.mountScene = mount;
            </script>`;
        document.body.appendChild(frame);
        await loaded;
        win = frame.contentWindow;
        jxg = win.JXG;
        root = win.document.getElementById("scene");
        mount = win.mountScene;
        if (!mount) throw new Error("Karma did not load the scene modules");
    });

    afterAll(function () {
        frame.remove();
    });

    function spec() {
        return {
            box: [
                [-1, 1],
                [-1, 1],
                [-1, 1]
            ],
            resolution: 16,
            params: [{ name: "a", min: -1, max: 1, step: 0.25, value: 0 }],
            objects: [
                { id: "P", type: "point", at: { on: "graph", uv: [0, 0] } },
                { id: "graph", type: "graph", z: "a", x: [-1, 1], y: [-1, 1] }
            ]
        };
    }

    afterEach(function () {
        scene?.destroy();
        scene = null;
        expect(Object.keys(jxg.boards)).toEqual([]);
    });

    function input(slider, value) {
        slider.value = String(value);
        slider.dispatchEvent(new win.Event("input", { bubbles: true }));
    }

    it("updates the mesh and its glider in place when the slider changes", function () {
        scene = mount(root, spec());
        const graph = scene.object("graph"),
            point = scene.object("P"),
            slider = root.querySelector('input[name="param-a"]');
        expect(point.slide).toBe(graph);
        expect(graph.mesh().positions[2]).toBe(0);
        expect(scene.answer().points.P[2]).toBeCloseTo(0, 6);
        input(slider, 0.5);
        expect(scene.object("graph")).toBe(graph);
        expect(scene.object("P")).toBe(point);
        expect(graph.mesh().positions[2]).toBeCloseTo(0.5, 6);
        expect(scene.answer().points.P[2]).toBeCloseTo(0.5, 6);
        scene.params().set("a", -0.25);
        expect(slider.value).toBe("-0.25");
        expect(scene.answer().points.P[2]).toBeCloseTo(-0.25, 6);
    });

    it("keeps keyboard input and answer listeners local to each scene", function () {
        const config = spec(),
            other = win.document.getElementById("other"),
            answers = [],
            second = mount(other, config);
        try {
            scene = mount(root, config);
            const stop = scene.onChange((answer) => answers.push(answer.points.P)),
                point = scene.object("P").element2D.rendNode;
            function move() {
                point.dispatchEvent(
                    new win.KeyboardEvent("keydown", {
                        key: "ArrowRight",
                        bubbles: true,
                        cancelable: true
                    })
                );
            }
            move();
            expect(answers.length).toBe(1);
            expect(answers[0][0]).toBeGreaterThan(0);
            expect(second.answer().points.P[0]).toBeCloseTo(0, 6);
            stop();
            move();
            expect(answers.length).toBe(1);
            expect(scene.answer().points.P[0]).toBeGreaterThan(answers[0][0]);
            scene.params().set("a", 0.5);
            expect(second.params().get("a")).toBe(0);
            expect(second.object("graph").mesh().positions[2]).toBe(0);
        } finally {
            second.destroy();
        }
    });

    it("reports a missing reference before allocating a board and accepts a corrected spec", function () {
        const invalid = spec();
        invalid.objects[0].at.on = "missing";
        scene = mount(root, invalid);
        expect(scene.view).toBeNull();
        expect(scene.board).toBeNull();
        expect(Object.keys(jxg.boards)).toEqual([]);
        expect(root.querySelector('[role="alert"]').textContent).toContain("objects[0].at.on");
        const previous = scene;
        scene = mount(root, spec());
        previous.destroy();
        expect(root.contains(scene.board.containerObj)).toBe(true);
        expect(scene.view.board).toBe(scene.board);
        expect(root.querySelector('[role="alert"]').textContent).toBe("");
    });

    it("frees the previous board, layer and input listeners on remount", function () {
        scene = mount(root, spec());
        const first = scene,
            layer = first.view.glLayer(),
            slider = root.querySelector('input[name="param-a"]');
        scene = mount(root, spec());
        expect(layer.destroyed).toBe(true);
        expect(layer.canvas.isConnected).toBe(false);
        expect(Object.keys(jxg.boards)).toEqual([scene.board.id]);
        input(slider, 0.75);
        expect(first.params().get("a")).toBe(0);
        expect(scene.params().get("a")).toBe(0);
        scene.destroy();
        scene.destroy();
        expect(root.childElementCount).toBe(0);
    });

    it("leaves an ordinary SVG board usable across scene creation and teardown", function () {
        const board = jxg.JSXGraph.initBoard("other", {
            renderer: "svg",
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
        try {
            let x = 1;
            const point = board.create("point", [() => x, 0]);
            scene = mount(root, spec());
            expect(scene.view.board).not.toBe(board);
            expect(JXG.GL3D).toBeUndefined();
            x = 2;
            board.update();
            expect(point.X()).toBe(2);
            scene.destroy();
            x = 3;
            board.update();
            expect(point.X()).toBe(3);
            expect(point.rendNode.isConnected).toBe(true);
            expect(board.containerObj.querySelector(".jxg-gl")).toBeNull();
        } finally {
            jxg.JSXGraph.freeBoard(board);
        }
    });

    it("picks the updated surface with no WebGL slots", async function () {
        const budget = jxg.GL3D.GLBudget,
            max = budget.max;
        budget.max = 0;
        try {
            scene = mount(root, spec());
            let state, hit;
            const layer = scene.view.glLayer(),
                wire = scene.object("graph").element2D.rendNode;
            if (layer.mode === "pending")
                await new Promise((resolve) => scene.board.on("glmode", resolve));
            expect(layer.mode).toBe("cpu");
            scene.params().set("a", 0.5);
            state = scene.inspect();
            hit = state.pick(state.project([0, 0, 0.5]));
            expect(hit.id).toBe("graph");
            expect(hit.xyz[2]).toBeCloseTo(0.5, 5);
            expect(wire.getTotalLength()).toBeGreaterThan(0);
        } finally {
            scene?.destroy();
            budget.max = max;
        }
    }, 15000);
});
