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
                window.sceneReady = import('/base/extensions/surface/index-scene.js');
                window.mountScene = mount;
            </script>`;
        document.body.appendChild(frame);
        await loaded;
        win = frame.contentWindow;
        await win.sceneReady;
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

    it("applies a whole camera in one full update and respects an outer suspension", function () {
        scene = mount(root, { ...spec(), camera: { trackball: false } });
        const board = scene.view.board, updates = [];
        board.on("update", () => updates.push(board.needsFullUpdate));
        const next = { zoom: 1.3, projection: "central", trackball: true, azimuth: 0.8, elevation: -0.2, bank: 0.3 };
        scene.setCamera(next);
        expect(scene.camera().azimuth).toBeCloseTo(next.azimuth, 8);
        expect(scene.camera().elevation).toBeCloseTo(next.elevation, 8);
        expect(scene.camera().bank).toBeCloseTo(next.bank, 8);
        expect(updates).toEqual([true]);
        board.suspendUpdate();
        scene.setCamera({ trackball: false, azimuth: 0.4, zoom: 1.5, elevation: 0.6, bank: -0.2 });
        expect(board.isSuspendedUpdate).toBeTrue();
        expect(updates).toEqual([true]);
        board.unsuspendUpdate();
        expect(scene.camera().azimuth).toBeCloseTo(0.4, 8);
        expect(scene.camera().elevation).toBeCloseTo(0.6, 8);
        expect(scene.camera().bank).toBeCloseTo(-0.2, 8);
        expect(updates).toEqual([true, true]);
    });

    it("redraws once when its container changes size", async function () {
        scene = mount(root, spec());
        const el = scene.board.containerObj,
            // Observers report in the order of their creation, so the scene has reacted before.
            reported = () => new Promise((done) => {
                const observer = new win.ResizeObserver(() => {
                    observer.disconnect();
                    done();
                });
                observer.observe(el);
            });
        await reported();
        // The first WebGL frame is a redraw, too. It comes when the browser reports the scene as visible.
        while (scene.view.glLayer().mode === "pending") await new Promise((done) => win.setTimeout(done, 10));
        let updates = 0;
        scene.board.on("update", () => updates++);
        el.style.width = "300px";
        await reported();
        expect(updates).toBe(1);
        expect(scene.board.canvasWidth).toBe(300);
        expect(scene.board.renderer.svgRoot.getAttribute("width")).toBe("300");
    });

    it("mounts again after the page has freed the board", function () {
        scene = mount(root, spec());
        jxg.JSXGraph.freeBoard(scene.board);
        scene = mount(root, spec());
        expect(Object.keys(jxg.boards)).toEqual([scene.board.id]);
        expect(root.querySelectorAll(".sx-view").length).toBe(1);
    });

    it("frees its board also if another board has taken its place in JXG.boards", function () {
        scene = mount(root, spec());
        const board = scene.board;
        delete jxg.boards[board.id];
        scene.destroy();
        expect(board.renderer).toBeFalsy();
    });

    it("keeps negative elevations when orbiting without a trackball and restoring a camera", function () {
        scene = mount(root, { ...spec(), camera: { trackball: false, elevation: -0.45 } });
        expect(scene.camera().elevation).toBeCloseTo(-0.45, 9);
        scene.setCamera({ elevation: -0.3 });
        expect(scene.shareState().cam.elevation).toBeCloseTo(-0.3, 9);
        scene.applyShareState({ v: 1, k: "scene", cam: { elevation: -0.2 } });
        expect(scene.camera().elevation).toBeCloseTo(-0.2, 9);
        scene.setCamera({ trackball: true });
        scene.setCamera({ trackball: false });
        expect(scene.view.angles.el).toBeCloseTo(-0.2, 9);
    });

    it("continues an orbit through a key press and a different pointer's release", async function () {
        scene = mount(root, { ...spec(), camera: { trackball: false } });
        const el = scene.board.containerObj,
            layer = scene.view.glLayer(),
            pointer = (type, x, id = 1) => el.dispatchEvent(new win.PointerEvent("pointer" + type, {
                pointerId: id, pointerType: "mouse", isPrimary: id === 1, button: 0, buttons: type === "up" ? 0 : 1,
                screenX: x, screenY: 130, clientX: x, clientY: 130, bubbles: true, cancelable: true
            }));
        let keyed, rotated;
        pointer("down", 100);
        pointer("move", 120);
        expect(layer.motion).toBe(true);
        el.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
        keyed = scene.camera().azimuth;
        pointer("move", 140);
        rotated = scene.camera().azimuth;
        expect(rotated).not.toBeCloseTo(keyed, 6);
        pointer("up", 150, 2);
        await Promise.resolve();
        expect(layer.motion).toBe(true);
        pointer("move", 160);
        expect(scene.camera().azimuth).not.toBeCloseTo(rotated, 6);
        pointer("up", 160);
        await Promise.resolve();
        expect(layer.motion).toBe(false);
    });

    it("stops turning when a second finger lands, wherever the first one goes", function () {
        for (const trackball of [false, true]) {
            scene = mount(root, { ...spec(), camera: { trackball } });
            const el = scene.board.containerObj,
                pose = () => JSON.stringify(scene.view.matrix3DRot),
                touch = (target, type, x, id = 1) => target.dispatchEvent(new win.PointerEvent("pointer" + type, {
                    pointerId: id, pointerType: "touch", isPrimary: id === 1, button: type === "move" ? -1 : 0,
                    buttons: type === "up" ? 0 : 1, screenX: x, screenY: 130, clientX: x, clientY: 130,
                    bubbles: true, cancelable: true
                }));
            const start = pose();
            touch(el, "down", 100);
            touch(el, "move", 120);
            touch(el, "move", 140);
            const turned = pose();
            expect(turned).not.toEqual(start);
            touch(el, "down", 200, 2);
            touch(el, "move", 160);
            touch(win.document.body, "move", 180);
            touch(win.document.body, "move", 200);
            expect(pose()).toEqual(turned);
            touch(win.document.body, "up", 200);
            touch(el, "up", 200, 2);
            // The next finger turns the scene again.
            touch(el, "down", 100);
            touch(el, "move", 120);
            touch(el, "move", 140);
            expect(pose()).not.toEqual(turned);
            touch(el, "up", 140);
            scene.destroy();
        }
        scene = null;
    });

    it("shares unused playback parameters without lowering or repainting the scene", function () {
        const config = spec();
        config.params.push({ name: "b", min: 0, max: 1, step: 0.1, value: 0 });
        scene = mount(root, { ...config, resolution: 80 });
        let updates = 0,
            layer = scene.view.glLayer(),
            mesh = scene.object("graph").mesh();
        scene.board.on("update", () => updates++);
        scene.params().set("b", 0.5, { source: "play" });
        expect(scene.shareState().par.b).toBe(0.5);
        expect(layer.motion).toBe(false);
        expect(scene.object("graph").mesh()).toBe(mesh);
        expect(updates).toBe(0);
        scene.params().set("a", 0.5, { source: "play" });
        expect(layer.motion).toBe(true);
        expect(updates).toBe(1);
        expect(scene.answer().points.P[2]).toBeCloseTo(0.5, 9);
    });

    it("updates the board only once per visibility or opacity edit", function () {
        scene = mount(root, spec());
        let updates = 0;
        scene.board.on("update", () => updates++);
        scene.setVisible("graph", false);
        expect(updates).toBe(1);
        expect(scene.shareState().vis.graph).toBe(false);
        scene.setVisible("graph", true);
        expect(updates).toBe(2);
        scene.setOpacity("graph", 0.45);
        expect(updates).toBe(3);
        expect(scene.object("graph").getAttribute("fillOpacity")).toBe(0.45);
    });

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

    it("keeps the last valid surface and its dependents when a parameter reverses a range", function () {
        const config = spec();
        config.params[0] = { name: "a", min: -1, max: 1, step: 0.1, value: 0.5 };
        config.params.push({ name: "b", min: 0, max: 1 });
        config.objects[0].at.uv = [0.25, -0.25];
        config.objects[1].x = [0, "a"];
        config.objects[1].z = "a*x";
        config.objects.push(
            { id: "C", type: "curve", on: "graph", u: "t", v: 0, t: [0, 0.25] },
            { id: "N", type: "normal", of: "graph", at: "P" },
            { id: "B", type: "point", at: [0, "b", 0] }
        );
        scene = mount(root, config);
        let graph = scene.object("graph"),
            slider = root.querySelector('[name="param-a"]'),
            error = root.querySelector(".sx-error"),
            initial = graph.mesh(),
            result;
        function check(a) {
            const mesh = graph.mesh();
            expect(scene.shareState().par.a).toBe(a);
            expect(graph.paramRange()[0][1]).toBe(a);
            expect(graph.F(a, 0)[2]).toBeCloseTo(a * a, 7);
            expect(mesh.positions[3 * mesh.nu + 2]).toBeCloseTo(a * a, 6);
            expect(scene.answer().points.P[2]).toBeCloseTo(a / 4, 6);
            expect(scene.object("C").samples().filter(Boolean).at(-1).p[2]).toBeCloseTo(a / 4, 6);
            expect(scene.inspect().objects.N.normal[0]).toBeCloseTo(-a / Math.hypot(a, 1), 6);
        }
        check(0.5);
        input(slider, -0.5);
        expect(scene.inspect().params.a).toBe(-0.5);
        expect(slider.getAttribute("aria-invalid")).toBe("true");
        expect(error.textContent).toContain("objects[1].x");
        expect(graph.mesh() === initial).toBe(true);
        check(0.5);
        scene.params().set("b", 0.4);
        expect(scene.answer().points.B[1]).toBeCloseTo(0.4, 6);
        expect(scene.shareState().par.b).toBe(0.4);
        scene.setResolution(20);
        expect(graph.mesh().nu).toBe(20);
        expect(error.textContent).toContain("objects[1].x");
        check(0.5);
        scene.params().set("a", 0.6);
        expect(error.textContent).toBe("");
        expect(slider.hasAttribute("aria-invalid")).toBe(false);
        check(0.6);
        result = scene.applyShareState({ k: "scene", v: 1, par: { a: -0.5 } });
        expect(result.rejected).toEqual(["par.a"]);
        expect(result.applied).not.toContain("par.a");
        check(0.6);
    });

    it("validates the whole parameter edit before updating an earlier graph", function () {
        const config = spec();
        config.params.push({ name: "b", min: -1, max: 1, step: 0.25, value: 0.5 });
        config.objects.push({ id: "Q", type: "point", at: ["sqrt(b)", 0, "a"] });
        scene = mount(root, config);
        let graph = scene.object("graph"),
            mesh = graph.mesh();
        scene.params().setValues({ a: 0.75, b: -0.25 });
        expect(graph.mesh() === mesh).toBe(true);
        expect(graph.F(0, 0)[2]).toBe(0);
        expect(scene.answer().points.P[2]).toBeCloseTo(0, 6);
        expect(scene.shareState().par).toEqual({ a: 0, b: 0.5 });
        scene.params().set("b", 0.25);
        expect(scene.shareState().par).toEqual({ a: 0.75, b: 0.25 });
        expect(scene.answer().points.P[2]).toBeCloseTo(0.75, 6);
        expect(scene.answer().points.Q).toEqual([0.5, 0, 0.75]);
    });

    it("restores a paused animation between slider steps without resnapping the scene", function () {
        scene = mount(root, {
            ...spec(),
            params: [{ name: "a", min: 0, max: 1, step: 0.1, value: 0.2, animate: true }]
        });
        scene.play();
        scene.params().setValues({ a: 0.243 }, { snap: false, source: "play" });
        scene.pause();
        const saved = JSON.parse(JSON.stringify(scene.shareState()));
        expect(saved.par.a).toBe(0.243);
        scene.params().set("a", 0.9);
        expect(scene.applyShareState(saved).rejected).toEqual([]);
        expect(scene.params().get("a")).toBe(0.243);
        expect(scene.shareState().par).toEqual(saved.par);
        expect(scene.object("graph").mesh().positions[2]).toBeCloseTo(0.243, 6);
        expect(scene.answer().points.P[2]).toBeCloseTo(0.243, 6);
        expect(root.querySelector(".sx-param output").textContent).toBe("0.243");
        expect(scene.inspect().playing).toBe(false);
        expect(scene.params().set("a", 0.243)).toBe(0.2);
        function restore(a) {
            return scene.applyShareState({ k: "scene", v: 1, par: { a } });
        }
        expect(restore(NaN).rejected).toEqual(["par.a"]);
        restore(2);
        expect(scene.params().get("a")).toBe(1);
    });

    it("shows custom resolutions from the API and shared state in the resolution menu", function () {
        scene = mount(root, { ...spec(), controls: ["resolution"], resolution: 20 });
        const menu = root.querySelector('select[name="resolution"]'),
            initial = menu.length;
        function check(value, text) {
            expect(menu.value).toBe(String(value));
            expect(menu.selectedOptions[0]?.text).toBe(text);
            expect(scene.inspect().resolution).toBe(value);
            if (value !== "auto") expect(scene.object("graph").mesh().nu).toBe(value);
        }
        check(20, "20");
        scene.setResolution(48);
        check(48, "48");
        scene.applyShareState({ k: "scene", v: 1, ctl: { resolution: 50 } });
        check(50, "50");
        scene.setResolution(48);
        expect(menu.length).toBe(initial + 1);
        menu.value = "20";
        menu.dispatchEvent(new win.Event("change"));
        check(20, "20");
        scene.setResolution("auto");
        check("auto", "Auto");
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
        let previous = scene;
        scene = mount(root, spec());
        previous.destroy();
        expect(root.contains(scene.board.containerObj)).toBe(true);
        expect(scene.view.board).toBe(scene.board);
        expect(root.querySelector('[role="alert"]').textContent).toBe("");
    });

    it("draws levels with just the mesh and tick helpers required by the scene", function () {
        const gl = jxg.GL3D,
            { MAX_STEPS, detectWrap } = gl.mesh,
            config = spec();
        config.objects[1].z = "x";
        config.objects.push({ id: "L", type: "levels", of: "graph", levels: [0.25] });
        try {
            jxg.GL3D = {
                ...gl,
                mesh: { MAX_STEPS, detectWrap },
                contour: { niceStep: gl.contour.niceStep }
            };
            expect(() => {
                scene = mount(root, config);
            }).not.toThrow();
            if (scene) {
                const path = scene.object("L").path("surface", 0);
                expect(path.filter(Boolean).length).toBeGreaterThan(1);
            }
        } finally {
            jxg.GL3D = gl;
        }
    });

    it("checks the renderer before replacing a mounted scene", function () {
        scene = mount(root, spec());
        const gl = jxg.GL3D,
            mesh = gl.mesh;
        try {
            gl.mesh = { ...mesh, MAX_STEPS: NaN };
            expect(() => mount(root, spec()).destroy()).toThrowError(/GL3D/);
            expect(root.contains(scene.board.containerObj)).toBe(true);
            expect(Object.keys(jxg.boards)).toEqual([scene.board.id]);
        } finally {
            gl.mesh = mesh;
        }
    });

    it("keeps a saved scene API on its own core for boards and keyboard input", async function () {
        const saved = jxg.SurfaceScene.mount,
            script = win.document.createElement("script");
        script.src = "/base/distrib/jsxgraphsrc.js";
        try {
            await new Promise((resolve, reject) => {
                script.onload = resolve;
                script.onerror = reject;
                win.document.head.appendChild(script);
            });
            const second = win.JXG,
                gl = jxg.GL3D.install(second),
                angles = gl.fromViewAngles;
            let calls = 0, before;
            gl.fromViewAngles = (arg) => {
                calls++;
                return angles(arg);
            };
            expect(() => jxg.GL3D.install({})).toThrow();
            scene = saved(root, spec());
            expect(jxg.boards[scene.board.id] === scene.board).toBe(true);
            expect(Object.keys(second.boards)).toEqual([]);
            before = scene.camera().azimuth;
            scene.board.containerObj.dispatchEvent(
                new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
            );
            expect(scene.camera().azimuth).not.toBeCloseTo(before, 4);
            expect(calls).toBe(0);
        } finally {
            script.remove();
            win.JXG = jxg;
            jxg.GL3D.install(jxg);
        }
    });

    it("removes only scene nodes on teardown, including after validation failure", function () {
        for (const config of [spec(), { objects: [] }]) {
            scene = mount(root, config);
            const sibling = win.document.createElement("aside");
            root.append(sibling);
            scene.destroy();
            expect(root.contains(sibling)).toBe(true);
            sibling.remove();
            expect(root.childElementCount).toBe(0);
        }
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

    it("keeps a folded glider on the requested sheet at creation and restore", function () {
        let saved;
        const config = spec(),
            setU = (u) => scene.applyShareState({ v: 1, k: "scene", pts: { P: [u, 0.3] } });
        config.objects = [
            { id: "S", type: "parametric", x: "u^2", y: "v", z: "u/10", u: [-1, 1], v: [-1, 1] },
            { id: "P", type: "point", at: { on: "S", uv: [-0.7, 0.3] } },
            { id: "N", type: "normal", of: "S", at: "P" }
        ];
        scene = mount(root, config);
        function checkSheet(u) {
            const xyz = scene.answer().points.P,
                state = scene.inspect().objects.N;
            expect(xyz[0]).toBeCloseTo(u * u, 6);
            expect(xyz[1]).toBeCloseTo(0.3, 6);
            expect(xyz[2]).toBeCloseTo(u / 10, 6);
            expect(scene.shareState().pts.P[0]).toBeCloseTo(u, 6);
            expect(state.normal[2]).toBeCloseTo((2 * u) / Math.hypot(0.1, 2 * u), 6);
        }
        checkSheet(-0.7);
        setU(-0.7);
        saved = JSON.parse(JSON.stringify(scene.answer()));
        expect(saved.uv?.P).toEqual([-0.7, 0.3]);
        setU(0.7);
        checkSheet(0.7);
        expect(scene.restore(saved)).toBe(true);
        checkSheet(-0.7);
        setU(0.7);
        expect(scene.restore({ points: saved.points })).toBe(true);
        checkSheet(-0.7);
        expect(scene.restore({ points: { P: [0.49, 0.3, 0] } })).toBe(false);
        expect(scene.restore({ points: saved.points, uv: { P: [0.7, 0.3] } })).toBe(false);
        expect(scene.restore({ points: { P: [4, 0.3, 0.2] }, uv: { P: [2, 0.3] } })).toBe(false);
        checkSheet(-0.7);
    });

    it("holds the glider's chosen parameters as the surface changes", function () {
        const config = spec();
        config.objects = [
            { id: "S", type: "spherical", rho: "1+a" },
            { id: "P", type: "point", at: { on: "S", uv: ["a+0.1", 1.8] } }
        ];
        scene = mount(root, config);
        expect(scene.shareState().pts.P).toEqual([0.1, 1.8]);
        scene.applyShareState({ v: 1, k: "scene", pts: { P: [0.2, 1.5] } });
        scene.params().set("a", 0.5);
        expect(scene.shareState().pts.P).toEqual([0.2, 1.5]);
        expect(scene.answer().points.P).toEqual(scene.object("S").F(0.2, 1.5));
    });

    it("evaluates the authored glider coordinates only at mount", function () {
        const config = spec();
        config.params[0].value = 0.25;
        config.objects[0].at.uv = ["sqrt(a)", 0];
        config.objects[1].z = "a*x";
        scene = mount(root, config);
        expect(scene.answer().points.P).toEqual([0.5, 0, 0.125]);
        scene.applyShareState({ v: 1, k: "scene", pts: { P: [0.25, -0.5] } });
        scene.params().set("a", -0.5);
        expect(root.querySelector(".sx-error").textContent).toBe("");
        expect(scene.shareState().par.a).toBe(-0.5);
        expect(scene.answer().points.P).toEqual([0.25, -0.5, -0.125]);
        config.params[0].value = -0.5;
        scene = mount(root, config);
        expect(scene.view).toBeNull();
        expect(root.querySelector(".sx-error").textContent).toContain("objects[0].at.uv[0]");
    });

    it("rejects edits that put a glider in a hole and recovers at the same UV", function () {
        let mesh, saved, alert;
        const config = spec(),
            uv = [0, 0.25];
        config.params[0].value = 0.5;
        config.objects[0].at.uv = uv;
        config.objects[1].z = "sqrt(x+a)";
        config.objects.push({ id: "Q", type: "point", at: ["a", 0, 0] });
        scene = mount(root, config);
        mesh = scene.object("graph").mesh();
        saved = scene.answer();
        alert = root.querySelector(".sx-error");
        scene.params().set("a", -0.5);
        expect(scene.params().get("a")).toBe(-0.5);
        expect(alert.textContent).toContain("objects[0].at");
        expect(scene.object("graph").mesh() === mesh).toBe(true);
        expect(scene.shareState().par.a).toBe(0.5);
        expect(scene.answer()).toEqual(saved);
        scene.setResolution(24);
        expect(scene.answer()).toEqual(saved);
        scene.params().set("a", 0.25);
        expect(alert.textContent).toBe("");
        expect(scene.shareState().pts.P).toEqual(uv);
        expect(scene.answer().points.P).toEqual([0, 0.25, 0.5]);
        expect(scene.answer().points.Q).toEqual([0.25, 0, 0]);
    });

    it("validates shared parameters with the incoming glider position", function () {
        let original, saved, rejected;
        const config = spec(),
            shared = { v: 1, k: "scene", par: { a: -0.5 }, pts: { P: [0.75, 0.25] } };
        config.params[0].value = 0.5;
        config.objects[1].z = "sqrt(x+a)";
        scene = mount(root, config);
        original = scene.shareState();
        expect(scene.applyShareState(shared).rejected).toEqual([]);
        expect(scene.answer().points.P).toEqual([0.75, 0.25, 0.5]);
        saved = JSON.parse(JSON.stringify(scene.shareState()));
        scene.applyShareState(original);
        // The incoming position works on the old surface only.
        rejected = scene.applyShareState({ ...shared, pts: { P: [0.25, 0.25] } });
        expect(rejected.rejected).toEqual(["par.a", "pts.P"]);
        expect(scene.shareState().pts.P).toEqual(original.pts.P);
        // The parameter in the saved state matches the rejected slider value.
        // The saved point is valid even though the current point would disappear.
        scene.params().set("a", -0.5);
        expect(scene.shareState().par.a).toBe(0.5);
        expect(scene.applyShareState(saved).rejected).toEqual([]);
        expect(root.querySelector(".sx-error").textContent).toBe("");
        expect(scene.shareState().par.a).toBe(-0.5);
        expect(scene.answer().points.P).toEqual([0.75, 0.25, 0.5]);
    });

    it("keeps the plane and its glider when an edit would empty the cut", function () {
        let before, result;
        const config = spec();
        config.objects[0].at.uv = [0.5, 2];
        config.objects[1] = {
            type: "plane",
            id: "graph",
            point: [0, 0, "2a"],
            normal: [0, 0, 1]
        };
        scene = mount(root, config);
        before = scene.answer();
        result = scene.applyShareState({ v: 1, k: "scene", par: { a: 1 } });
        expect(result.rejected).toEqual(["par.a"]);
        expect(scene.answer()).toEqual(before);
        expect(scene.inspect().objects.graph.area).toBe(4);
        scene.params().set("a", 0.25);
        expect(scene.answer().uv.P).toEqual([0.5, 2]);
        expect(scene.answer().points.P[2]).toBeCloseTo(0.5, 8);
    });

    it("clamps a glider to the proposed domain before checking its height", function () {
        const config = spec();
        config.params[0].value = 1;
        config.objects[0].at.uv = [0.75, 0];
        config.objects[1].x = [0, "a"];
        config.objects[1].z = "sqrt(a-x)";
        scene = mount(root, config);
        scene.params().set("a", 0.5);
        expect(root.querySelector(".sx-error").textContent).toBe("");
        expect(scene.answer().points.P).toEqual([0.5, 0, 0]);
    });

    it("draws a tangency once and leaves a disjoint step empty in both orders", function () {
        const config = spec(),
            graph = (id, z) => ({ id, type: "graph", z, x: [-1, 1], y: [-1, 1] }),
            cut = (id, a, b) => ({ id, type: "intersection", of: [a, b], resolution: 16 });
        config.objects = [
            graph("A", 0),
            graph("B", "x^2"),
            graph("C", "(x-0.123)/abs(x-0.123)"),
            cut("AB", "A", "B"),
            cut("BA", "B", "A"),
            cut("AC", "A", "C"),
            cut("CA", "C", "A")
        ];
        scene = mount(root, config);
        let { AB, BA, AC, CA } = scene.inspect().objects;
        for (const line of [AC, CA]) {
            expect(line.pieces).toBe(0);
            expect(line.vertices).toBe(0);
            expect(line.stats.visible + line.stats.hidden).toBe(0);
        }
        for (const line of [AB, BA]) {
            expect(line.pieces).toBe(1);
            expect(line.vertices).toBe(17);
            expect(line.stats.visible + line.stats.hidden).toBeGreaterThan(0);
        }
    });

    function mountCut(first, second, resolution = 16) {
        const config = spec();
        config.objects = [
            { id: "A", ...first },
            { id: "B", ...second },
            { id: "I", type: "intersection", of: ["A", "B"], resolution }
        ];
        scene = mount(root, config);
        return scene.inspect().objects.I;
    }

    it("breaks a plane cut at a jump along the graph", function () {
        const line = mountCut(
                { type: "graph", z: "(y-0.123)/abs(y-0.123)", x: [-1, 1], y: [-1, 1] },
                { type: "plane", normal: [1, 0, 0] }
            ),
            samples = scene.object("I").samples();
        expect(line.pieces).toBe(2);
        expect(line.stats.visible + line.stats.hidden).toBeGreaterThan(0);
        expect(samples.every((p, i) => !p || !samples[i - 1] || p.p[2] === samples[i - 1].p[2])).toBe(true);
    });

    it("keeps a graph cut by a plane on the top face of the box", function () {
        const line = mountCut(
            { type: "plane", normal: [0, 0, 1], point: [0, 0, 1] },
            { type: "graph", z: "1.123*x+y", x: [-1, 1], y: [-1, 1] }
        );
        expect(line.pieces).toBe(1);
        expect(line.stats.visible + line.stats.hidden).toBeGreaterThan(0);
        expect(line.points.every(([x, y, z]) => Math.abs(z - 1) + Math.abs(z - 1.123 * x - y) < 1e-6)).toBe(true);
    });

    it("draws no line between coincident planes with proportional normals", function () {
        const line = mountCut({ type: "plane", normal: [1, 1, 3] }, { type: "plane", normal: [3, 3, 9] }, 160);
        expect(line.vertices).toBe(0);
        expect(line.stats.visible + line.stats.hidden).toBe(0);
    });

    it("draws the entire cut of a small plane square at two steps", function () {
        const line = mountCut(
            { type: "plane", normal: [1, 0, 0] },
            { type: "plane", normal: [0, 0, 1], size: 0.25 },
            2
        );
        expect(line.pieces).toBe(1);
        expect(line.stats.visible + line.stats.hidden).toBeGreaterThan(0);
        expect(line.points.map((p) => p[1]).sort((a, b) => a - b)).toEqual([-0.25, 0, 0.25]);
    });

    it("retains every clipped plane corner when a parameter changes the edge count", function () {
        const config = spec();
        config.objects = [{ id: "P", type: "plane", normal: ["a", "a", 1], resolution: 2 }];
        scene = mount(root, config);
        function checkCorners(count) {
            const polygon = scene.inspect().objects.P.polygon,
                { positions, indices } = scene.object("P").mesh();
            expect(polygon.length).toBe(count);
            for (const p of polygon) {
                const drawn = indices.some((i) =>
                    p.every((x, k) => Math.abs(positions[3 * i + k] - x) < 1e-6)
                );
                expect(drawn).withContext(p.join(", ")).toBe(true);
            }
        }
        checkCorners(4);
        scene.params().set("a", 1);
        checkCorners(6);
        scene.params().set("a", 0);
        checkCorners(4);
    });

    it("hides the normal at a cone apex and a ridge and restores it on a smooth bowl", function () {
        const config = spec(),
            normal = () => scene.inspect().objects.N;
        config.objects = [
            { id: "S", type: "graph", z: "a*sqrt(x^2+y^2)+(1-a)*(x^2+y^2)" },
            { id: "N", type: "normal", of: "S", at: [0, 0] },
            { id: "R", type: "graph", axis: "y", y: "abs(x)" },
            { id: "ridge", type: "normal", of: "R", at: [0, 0.25] }
        ];
        scene = mount(root, config);
        expect(scene.inspect().objects.ridge.normal).toBeNull();
        expect(normal().normal).toEqual([0, 0, 1]);
        scene.params().set("a", 1);
        expect(normal().normal).toBeNull();
        expect(normal().from).toBeNull();
        expect(normal().to).toBeNull();
        expect(scene.object("N").head.numberPoints).toBe(0);
        scene.params().set("a", 0);
        expect(normal().normal).toEqual([0, 0, 1]);
        expect(scene.object("N").head.numberPoints).toBeGreaterThan(0);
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
