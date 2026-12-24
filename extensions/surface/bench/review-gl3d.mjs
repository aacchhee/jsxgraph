// Run with Node after `make core gl3d` in the candidate checkout.
// Usage: node extensions/surface/bench/review-gl3d.mjs [candidate checkout] [--check]
// Uses the current directory by default. --check sets exit status 1 on a mismatch.
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { launch, page } from "../test/browser/helpers.js";

const args = process.argv.slice(2);
const [checkout = "."] = args.filter((arg) => arg !== "--check");
const root = resolve(checkout);
const bundles = ["jsxgraphcore.js", "jsxgraph-gl3d.js"].map((name) =>
    resolve(root, "distrib", name)
);
await Promise.all(bundles.map((path) => access(path)));

const browser = await launch();
try {
    const p = await page(browser);
    await p.setContent(
        '<!doctype html><div id="board" style="width:320px;height:320px"></div>'
    );
    for (const path of bundles) await p.addScriptTag({ path });
    const { mode, rows } = await p.evaluate(async () => {
        const board = JXG.JSXGraph.initBoard("board", {
            renderer: "svg",
            boundingbox: [-1.6, 1.6, 1.6, -1.6],
            axis: false,
            showNavigation: false,
            showCopyright: false
        });
        const view = JXG.GL3D.createSurfaceView(board, {
            camera: { azimuth: 0, elevation: Math.PI / 2 }
        });
        const layer = view.glLayer();
        const plane = (z, radius = 1) => [() => z, [-radius, radius], [-radius, radius]];
        const surface = (colorMap) =>
            view.create("glsurface3d", plane(0), {
                resolution: 8,
                wireframe: { lines: 3 },
                lighting: false,
                wire: { visible: false },
                colorMap
            });
        const center = [160, 160];
        const rows = [];
        const report = (name, expected, measured, pass) =>
            rows.push({ name, expected, measured, pass });

        try {
            const red = surface(() => [255, 0, 0]);
            for (let frame = 0; frame < 80 && layer.mode === "pending"; frame++) {
                await new Promise(requestAnimationFrame);
            }
            board.update();
            const { gl, mode } = layer;
            if (!gl || layer.depth().source !== "gpu") {
                throw Error(`GPU depth readback is required (GL3D mode: ${mode})`);
            }
            const pixel = (x = 160, y = 160) => {
                const rgba = new Uint8Array(4);
                gl.readPixels(Math.floor(x), 319 - Math.floor(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
                return [...rgba];
            };
            const pixelIs = (rgba, rgb) =>
                rgb.every((value, i) => rgba[i] === value) && rgba[3] === 255;
            layer.render();
            const before = pixel();
            red.setAttribute({ colorMap: () => [0, 0, 255] });
            board.update();
            const after = pixel();
            layer.render();
            report(
                "R3 Colour callback",
                "Red centre turns blue after a board update",
                { before, after, forcedRender: pixel() },
                pixelIs(before, [255, 0, 0]) && pixelIs(after, [0, 0, 255])
            );
            // Away from the centre and on a slope: place and values of a pick, size and light.
            red.setData([(x, y) => 0.3 * x + 0.2 * y, [-1, 1], [-1, 1]]);
            red.setAttribute({ colorMap: "#808080", lighting: true });
            board.update();
            layer.render();
            const screen = (x, y) => {
                const [, u, v] = view.project3DTo2D(red.F(x, y));
                return new JXG.Coords(JXG.COORDS_BY_USER, [u, v], board).scrCoords.slice(1);
            };
            const pointer = [210, 130];
            const miss = (pick) => pick ? JXG.Math.Geometry.distance(screen(...pick.uv), pointer, 2) : null;
            const hit = view.pick(pointer);
            const tilted = {
                // The refinement finds the pointer on a plane from any start, so look at both.
                rawError: miss(view.pick(pointer, { refine: false })),
                pickError: miss(hit),
                pointError: hit ? Math.hypot(...red.F(...hit.uv).map((c, i) => c - hit.xyz[i])) : null,
                inside: pixel(...screen(0.95, -0.95))[3],
                outside: pixel(...screen(1.05, -1.05))[3],
                grey: pixel()[0]
            };
            // 0.80 + 0.26 |n · L| for the normal (-0.3, -0.2, 1) and the light (-0.5, -0.32, 1)
            const grey = 128 * (0.8 + (0.26 * 1.214) / Math.hypot(0.3, 0.2, 1) / Math.hypot(0.5, 0.32, 1));
            report(
                "R7 Slope away from the centre",
                `Pick within 0.1 CSS px of the pointer (1 px unrefined), painted to its edge, grey ${grey.toFixed(0)}`,
                tilted,
                hit !== null &&
                    tilted.rawError < 1 &&
                    tilted.pickError < 0.1 &&
                    tilted.pointError < 1e-9 &&
                    tilted.inside === 255 &&
                    tilted.outside === 0 &&
                    Math.abs(tilted.grey - grey) <= 2
            );
            red.setData(plane(0));
            red.setAttribute({ colorMap: "#ff0000", lighting: false });

            const point = view.create("point3d", [[0, 0, -0.2]], {
                name: "",
                withLabel: false,
                occlusion: { hide: true }
            });
            const pointState = () => ({
                occluded: point.occluded,
                display: getComputedStyle(point.element2D.rendNode).display
            });
            board.update();
            const initial = pointState();
            point.setAttribute({ visible: false });
            board.update();
            point.setAttribute({ visible: true });
            board.update();
            const enabled = pointState();
            report(
                "R4 Point visibility",
                "The occluded point stays hidden after re-enabling visibility",
                { initial, enabled },
                [initial, enabled].every((state) => state.occluded && state.display === "none")
            );

            const line = view.create(
                "polyline3d",
                [
                    [
                        [-0.75, 0, -0.75],
                        [0.75, 0, 0.75]
                    ]
                ],
                {
                    occlusion: { dash: [4, 3] }
                }
            );
            board.update();
            const full = { ...line.occlusionStats };
            line.setAttribute({ zClip: [-0.25, 0.25] });
            const afterAttribute = { ...line.occlusionStats };
            board.update();
            const clipped = line.occlusionStats;
            report(
                "R5 Polyline slab clipping",
                "About 25 CSS px each visible and hidden after setting zClip",
                { full, afterAttribute, afterUpdate: clipped },
                [afterAttribute, clipped].every(
                    ({ visible, hidden }) =>
                        Math.abs(visible - 25) < 1 && Math.abs(hidden - 25) < 1
                )
            );

            const arrow = view.create(
                "arrow3d",
                [
                    [-0.5, 0, -0.9],
                    [0.5, 0, 0.9]
                ],
                { headSize: 9 }
            );
            const arrowGap = () =>
                Math.hypot(
                    (arrow.shaft.element2D.dataX.at(-1) - arrow.head.dataX[2]) * board.unitX,
                    (arrow.shaft.element2D.dataY.at(-1) - arrow.head.dataY[2]) * board.unitY
                );
            board.update();
            const parallel = arrowGap();
            view.setAttribute({ projection: "central" });
            board.update();
            const central = arrowGap();
            report(
                "R6 Arrow shaft alignment",
                "Shaft-to-notch gap within 0.1 CSS px in both projections",
                { parallel, central },
                parallel <= 0.1 && central <= 0.1
            );

            const green = surface("#00ff00");
            const depthState = () => {
                const picked = view.pick(center)?.element;
                const depth = layer.depth();
                const id =
                    depth.id[
                        Math.floor(depth.height / 2) * depth.width + Math.floor(depth.width / 2)
                    ];
                return {
                    source: depth.source,
                    picked: picked === red ? "red" : picked === green ? "green" : null,
                    covered: id > 0,
                    behindHidden: view.isOccluded([0, 0, -0.3]),
                    redHidden: view.isOccluded(red.F(0, 0), { on: red }),
                    greenHidden: view.isOccluded(green.F(0, 0), { on: green })
                };
            };
            const measure = () => {
                board.update();
                layer.render();
                const rgba = pixel();
                const stationary = depthState();
                layer.setMotion(true);
                board.update();
                const motion = depthState();
                layer.setMotion(false);
                board.update();
                return { rgba, stationary, motion, settled: depthState() };
            };
            const depthStates = ({ stationary, motion, settled }) => [
                stationary,
                motion,
                settled
            ];
            const fromGPU = ({ stationary }) => stationary.source === "gpu";
            const foreground = (state, colour) =>
                state.covered && state.picked === colour && !state[`${colour}Hidden`];
            for (const [label, projection, redZ, greenZ, radius, offset] of [
                ["central", "central", 0, 0.01, 3, 0],
                ["close parallel", "parallel", 0.1, 0.10001, 1, 0],
                ["coplanar", "parallel", 0, 0, 1, 0],
                ["polygon offset", "parallel", 0, 0, 1, -1]
            ]) {
                view.setAttribute({ projection });
                red.setData(plane(redZ, radius));
                green.setData(plane(greenZ, radius));
                green.setAttribute({ polygonOffset: offset });
                const measured = measure();
                const painted = pixelIs(measured.rgba, [0, 255, 0])
                    ? "green"
                    : pixelIs(measured.rgba, [255, 0, 0])
                      ? "red"
                      : null;
                const coplanar = label === "coplanar";
                report(
                    `R1 Pick and overlay (${label})`,
                    coplanar
                        ? "Pick and overlay visibility agree with the centre pixel before, during and after motion"
                        : "Green centre pixel, green picked and green overlays visible before, during and after motion",
                    measured,
                    painted !== null &&
                        (coplanar || painted === "green") &&
                        fromGPU(measured) &&
                        depthStates(measured).every((state) => foreground(state, painted))
                );
            }

            green.setAttribute({ visible: false });
            red.setData(plane(0.1));
            const clippedPlaneVisible = (state) =>
                foreground(state, "red") && state.behindHidden;
            for (const [label, zClip] of [
                ["explicit", [-1, 0.1]],
                ["automatic", "auto"]
            ]) {
                red.setAttribute({ zClip });
                const measured = { ...measure(), bounds: red.dataBounds() };
                report(
                    `R2 Plane on clip boundary (${label})`,
                    "Red centre pixel and nonempty bounds, with picks and occlusion before, during and after motion",
                    measured,
                    measured.bounds !== null &&
                        pixelIs(measured.rgba, [255, 0, 0]) &&
                        fromGPU(measured) &&
                        depthStates(measured).every(clippedPlaneVisible)
                );
            }
            JXG.GL3D.GLBudget.max = 0;
            board.update();
            const fallback = {
                mode: layer.mode,
                depth: depthState(),
                wireVertices: red.element2D.dataX.length
            };
            report(
                "R2 Plane on clip boundary (CPU fallback)",
                "CPU fallback keeps the plane pickable and occluding with its SVG wireframe",
                fallback,
                fallback.mode === "cpu" &&
                    fallback.wireVertices > 0 &&
                    clippedPlaneVisible(fallback.depth)
            );
            return { mode, rows };
        } finally {
            JXG.JSXGraph.freeBoard(board);
        }
    });

    console.log(`GL3D review for ${root} (${mode}, Chromium ${browser.version()})`);
    for (const { name, expected, measured, pass } of rows.sort((a, b) =>
        a.name.localeCompare(b.name)
    )) {
        console.log(
            `${pass ? "PASS" : "FAIL"} ${name}\n  Expected  ${expected}\n  Measured  ${JSON.stringify(measured)}`
        );
    }
    if (p.errors.length) throw Error(p.errors.join("\n"));
    if (args.includes("--check") && rows.some(({ pass }) => !pass)) process.exitCode = 1;
} finally {
    await browser.close();
}
