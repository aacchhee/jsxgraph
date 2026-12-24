# 2. Port

State: done

Session: s-232334-24594

Updated: 2026-12-24 19:31:04 UTC

Branch and revision: proto/port 2423592a5

Next action: None. P1 through P6 passed and all temporary changes were restored.

## Gates

Baseline build, style, Karma (950), core Node (5) and extension unit tests (212) passed. All 161 browser tests passed with zero skips. The [baseline pixel comparison and negative control](logs/port-baseline.txt) passed.

The [base inventory](logs/port-inventory-base.json) found ten replacements at load and two more on use. Calling occlude explicitly also changed the projected point setter. The static inventory found 38 names in 12 files.

## Decisions

Give the board just one optional list of picture owners. Let the view describe its own projection. Keep native gliders, SVG marks and the native label parser. Creation, redraw and highlighting have separate notifications. A core user who never creates a 3D view gets no extra renderer call. The default renderer stays SVG.

The extension asks for version 1. It has one file for references to core internals. Scene navigation remains a separate user of private input state. Moving the remaining references to a single file makes them visible for review. They can still break. The next decisions are whether to support that file long term, whether to promise canvas picture export, and how to migrate existing pages using the two removed options.

## Failures

The first implementation missed direct imports, picking on canvas, literal labels, the full native-surface warning and a container cleared without a board call. The comparisons below keep those failures. The second snapshot added arrowheads which also needed a change. Tests that used the old wrappers are [listed by case](logs/port/changed-tests.md).

## What works and how to try it

Check out the port, run `npm ci` and `make core gl3d scene`, then serve the checkout with `python3 -m http.server 8000`. Open [the moving saddle](http://localhost:8000/extensions/surface/gl3d.html), move the height slider, drag P and turn the view to see the line pass behind the surface. [The scene example](http://localhost:8000/extensions/surface/scene.html) uses the same hooks.

Use `view.create('glsurface3d', [(x,y) => x*y, [-1,1], [-1,1]], {resolution: 24})` for a height graph. Set `parametric: true` for a vector function. Pass native marks to `JXG.GL3D.occlude` explicitly. A WebGL request on a native surface warns and keeps its original drawing. Transformed copies of the explicit GL type remain unsupported. SVG exports include the picture. A synchronous export omits an asynchronous contribution with a warning. Canvas board exports omit it too.

## Core checkpoint at a39dbb628

| Focus | Before | After |
|---|---|---|
| Camera and box | [5 failures](logs/port/camera-red.txt) | [5 passed](logs/port/camera-fit.txt) |
| Picture lifecycle | [9 failures](logs/port/picture-red.txt) | [14 passed including camera](logs/port/picture-first.txt) |
| Export | [4 failures](logs/port/export-red.txt) | [13 passed including lifecycle](logs/port/export-first.txt) |
| Glider protocol | [10 failures with wrong projections and messages](logs/port/glider-red.txt) | [10 passed](logs/port/glider-first.txt) |
| Surface compatibility | [2 failures](logs/port/surface-red.txt) | [2 passed](logs/port/surface-first.txt) |

The board sends the render signal just before its renderer loop. This also reaches views skipped by canvas depth sorting. Creation and SVG highlighting signal after writing the mark. The supported API is version 1. The extension sees view, board, reuse, creation or error as the reason for detachment. Canvas export omits mounted pictures. The disabled box aspect is false because setAttribute ignores null defaults. Applying a scale to the input before projection retained exact coordinates at the centre of a displaced box. The glider changes only document and test existing behaviour.

### P6 passed at f5a55968e

[Size relative to gates](logs/port/size.txt) across src and test is +1102 −41 in 16 files. Box and fit account for 148 changed lines, the glider contract for 65 and the picture hooks including tests and documentation for 930. Box and hooks total 1,078.

[Existing test changes](logs/port/changed-tests.md) cover the retired wrappers and explicit alternatives. No case was removed. The GL3D controls had [five failures](logs/port/gl-red.txt), then [two](logs/port/gl-first.txt), then [none](logs/port/gl-second.txt). One failure showed that the set of mounted pictures may grow during export. Capturing that new view before serialization kept it in the export. After the port cleanup [81 focused tests](logs/port/port-isolated.txt) passed. The additional rotating line test [failed alone on M05](logs/port/M05-target.txt) and [passed on the clean build](logs/port/link-good.txt).

### P2 passed at f5a55968e

The [live inventory](logs/port/replaced.json) found zero replacements on loading and zero on use, across 23 existing objects and the registries and prototypes. Explicit occlusion on a point guards only the projected child's setAttribute. The [static inventory](logs/port/metrics.json) sees 33 distinct names. GL3D has 28 in one file, gl3d/port.js. This includes the previous camera format for recorded fixtures. Live pictures get the depth row from the view. The camera and box hooks add 7,330 bytes together with the host and export changes to the built core.

SurfaceScene now opts in at scene-objects/frame.js 94–97 and scene-objects/point.js 73–84. In scene.js the input helpers are imported at 21–24 and used at 363, 376, 383, 627, 663, 712, 881 and 1247. Lines 1173–1174 use the public pixel snapshot. Its unit names also match the static scan. Private input access stays in navigation.js, including _change3DView at 38–52 and 125–142, isSuspendedUpdate at 134–137, and pointerUpHandler at 92 and 142. The scene no longer needs to replace the release handler.

The complete SVG 3D comparison matched 59 of 59 runnable examples at all 626 states. The two examples missing their inputs failed in the same way on both cores. Canvas and 2D comparisons are in progress.

### Snapshot transition

The initial port passed all 989 Karma cases. The first [3D SVG](logs/port/base1-3svg-complete.jsonl) and [3D canvas](logs/port/base1-3canvas.jsonl) comparisons matched all 59 runnable scenes, at 626 and 508 states respectively. The first attempt lacked the stylesheet on the first scene and was replaced by the entire SVG pass. I interrupted the old 2D job to repeat all four groups against the second snapshot.

The [direct import and slider controls](logs/port/regressions-before.txt) exposed two regressions. Direct users of GLLayer needed lazy picture registration. Canvas skips 3D updateRenderer calls, so a depth query between frames consumed the next data key before the slider moved. [Three direct layer checks](logs/port/layer-second.txt) and [all three slider configurations](logs/port/canvas-trial.txt) passed after the changes.

[Initial demo screenshots](logs/port/port-pixel-first.txt) differed in 12 pixels on the first scene load, then [one pixel](logs/port/isolated-pixels.txt). All nine other pairs matched. [Four repetitions](logs/port/repeat.txt) gave both initial image hashes on both builds with one camera. With GPU rasterization disabled for page composition [all eight loads were identical](logs/port/repeat-cpu.txt). WebGL still uses the same software backend. Exact comparisons continue with that setting on both sides.

### P2 and P6 passed again at cca297204

The second snapshot is integrated in 2a402e7c6. The six conflicts concerned the retired wrappers, labels, canvas sizing, wall placement, camera fit and box wireframe layer. Rear walls now use the snapshot's central eye distance and signed box extents with the public depth row. Keep the new box and zoom behaviour. GL3D and scene defaults stay opt-in.

The [inventory](logs/port/second/replaced.json) still finds no replacements on load or use. Explicit point occlusion guards its projected setter. The new arrowhead implementation in the snapshot replaced updateRenderer, highlight and noHighlight on the native curve. A new [test failed on all three identities](logs/port/second/arrow-red.txt). It now [passes together with 52 other cases](logs/port/second/arrow-clean.txt). Anchors follow board and picture notifications instead. The [static inventory](logs/port/second/metrics.json) lists names and locations.

The [size](logs/port/second/size2.txt) relative to dd6eca56e is +1116 −41 across 16 files. Hooks account for 944, box and fit for 148 and glider documentation and tests for 65. Hooks and box total 1,092. [Frozen bundle hashes](logs/port/second/sha.txt) match a fresh build.

The [first browser suite](logs/port/second/first-browser.txt) had 26 failures on the first snapshot. 24 were direct layer mounts, one was a stale canvas pick and one was a literal point label. New cases also [exercised the retired native options](logs/port/second/tests-new-before.txt). All [14 targeted checks](logs/port/second/tests-new-after.txt) passed with explicit labels, occlusion and restored arrow positioning. The [migration list](logs/port/changed-tests.md) includes the additional tests.

The second snapshot's [first self-comparison](logs/port/second/identity2-first.txt) differed at four pixels on the initial saddle. With a shared seed and partial tile redraws disabled, [ten pairs matched exactly](logs/port/second/identity2.txt) and the [negative control](logs/port/second/negative2.txt) only differed on the two deliberately changed drag states.

### Integrated comparisons at cca297204

The built core, distributed source and stylesheet agree byte for byte with the frozen comparison inputs. Both [SVG](logs/port/second/3svg.jsonl) and [canvas](logs/port/second/3canvas.jsonl) matched across all 59 runnable 3D scenes and 36 drags per renderer. The SVG run compared 626 states and the canvas run compared 508. No ids changed and no steps failed. The two pages that require external inputs failed identically before the first step. The 2D comparisons use the same tool in four disjoint sets of source files.

[All ten demo pairs](logs/port/second/pixels.txt) have equal cameras and zero different pixels. The [two probes](logs/port/second/probes.txt) show that the line ends agree through a turn and that removing even an empty layer drops its context. The old point option in a composite is ignored on both builds of the port. [Build, lint, 1,016 Karma, 5 Node and 215 unit cases](logs/port/second/suites.txt) passed.

### Port at 85c7856a6

The [previous suite](logs/port/final/prior-suite.txt) exposed two problems. Clearing a container before freeing its board left GL resources allocated. A [new removal case and the resource check](logs/port/final/mount-before.txt) failed. The board now watches the lifetime of the mounted picture even when the caller removes it directly. [Five lifecycle cases](logs/port/final/mount-after.txt) passed after cbde9aaea. A warning for a native surface also lost the migration instructions. The new [message check](logs/port/final/warning-red.txt) failed and [all three checks](logs/port/final/warning-clean.txt) passed with the explicit type and operations named. [Three browser cases](logs/port/final/both-after.txt) passed together.

P2 passed. The [live inventory](logs/port/final/replaced.json) found no methods replaced on load or use. Only explicitly opting into point occlusion changes the projected point setter. See [source locations and totals](logs/port/final/metrics.json). The [two example pages](logs/port/final/pixels2.txt) still match the second baseline at all ten positions, including the cameras. The [comparison inputs](logs/port/final/sha.txt) match an independent build.

P6 passed. The [size check](logs/port/final/size3.txt) gives 959 lines of picture hooks including tests and documentation, 148 of box and fit, and 65 of glider contracts. Hooks and fit total 1,107.

### P4 passed at 85c7856a6

[All 1,017 Karma tests and lifecycle browser checks](logs/port/final/lifecycle.txt) passed. The dummy in testViewPicture.js covers a throwing render, a failed creation, reuse before clearing, removal and canvas placement. The real layer in testGL3D.js exercises a throwing draw with one warning and wireframe recovery, container reuse and rollback. The browser cases include twenty context loss cycles, two removal orders, freed boards and direct container replacement. [Resource probes](logs/port/final/probes.txt) found no context or canvas after view removal, with or without a surface.

The final [3D SVG comparison](logs/port/final/3svg.jsonl) matched all 626 states. One [chart timed out](logs/port/final/first-chart.jsonl) under load on both sides of the preceding comparison. Running [all six chart examples on both renderers](logs/port/final/isolated-charts.jsonl) by themselves succeeded at the original limit. The fourth example has the same event error in each build.

### P5 passed at 85c7856a6

The [final checks](logs/port/final/suites.txt) passed, including the builds, lint, 1,017 Karma tests, 5 core Node tests and 215 extension unit tests. In a [concurrent browser run](logs/port/final/loaded-browser.txt) 178 of 179 passed. Playback had started but the first parameter was still 1 after 500 ms. The [complete run in isolation](logs/port/final/browser.txt) passed all 179 with the same code and the same 500 ms check. Nothing was skipped. The [ten paired screenshots and cameras](logs/port/final/pixels2.txt) match exactly. Scene changes and retained private input methods are listed above.

The [3D canvas run](logs/port/final/3canvas.jsonl) matched 508 states including 36 drags. The same two examples as in SVG need page inputs. The 2D comparison and isolated core changes are still in progress.

### Isolated changes

The [per-change logs](logs/port/faults/index.md) distinguish an assertion from a visible defect. Each change starts in a separate checkout of 85c7856a6. No planted change is published. A focused run of 84 Karma cases found M03, M05, M10, M11 and M15. M05 only failed the new rotation test. The projected end points moved away from the native line on the turn. The M10 output includes asynchronous exceptions and timeouts. M11 also broke the glider contract on planes, circles and curves. M15 failed rollback.

M04 now changes both the fallback serializer and the waiting path in the shared capture function. The existing failure injection in testExportFormElements.js spies on the public serializer and no longer intercepts that path. In M16 the sampling tests read the renamed points directly.

M12 first [broke a camera test](logs/port/faults/early-camera.txt) by leaving an internal name unchanged in the test. I extended the rename to testViewCamera.js only. The full core suite then passed after one disconnected run. Two extension browser tests still read size directly at view3d.browser.js lines 396 and 1017. In M01 two more read the old matrix in their depth helper at line 87. All twenty extra image checks for these two changes matched. Neither test dependency is evidence of a changed demo.

The line probe uses explicit occlusion. The other probe still tries the retired option on a composite, so its negative result on the clean port is expected. The direct creator calls in M07 have no native occlusion option left to bypass.

### SVG and call order

The [2D SVG run with tracing](logs/port/final/2svg.jsonl) found no call or picture difference in 343 runnable examples, 2,633 states and 232 drags. The error on events at chart.js:1194 and the removal error at transformation.js:1329 matched. The same seven examples could not start in either build. No scene differed only in ids.

Of the [17 trials](logs/port/faults/index.md), M02 and M07 passed all tests, both probes and ten camera and image pairs each. Moving the update event earlier in M13 broke two core canvas cases. A prior Karma run disconnected. M14 kept the renderer on a freed board. The cleanup in testBoardTimers.js:51 then freed the board twice, after which the test clock was still installed. The 12 failures include that cascade.

### P1 passed at 85c7856a6

The [complete comparison](logs/port/final/comparisons.txt) against 99b0ef43c with dd6eca56e covered 5,708 states and 535 drags. There were no picture, id-only or 2D call differences. Both cores used the same examples and every comparison process exited successfully. The [build hashes](logs/port/final/sha.txt) still matched at completion.

| Mode | Ran | States | Drags | Matched step errors |
|---|---:|---:|---:|---:|
| [3D SVG](logs/port/final/3svg.jsonl) | 59/61 | 626 | 36 | 0 |
| [3D canvas](logs/port/final/3canvas.jsonl) | 59/61 | 508 | 36 | 0 |
| [2D SVG with calls](logs/port/final/2svg.jsonl) | 343/350 | 2,633 | 232 | 2 |
| [2D canvas with calls](logs/port/final/2canvas.jsonl) | 342/350 | 1,941 | 231 | 2 |

The two failed 3D setups are intersection_sphere_sphere.html and trackball.html. In 2D, composition.js:1458 made no board. The four jxg.js cases, mono_thin.js:65 and svg.js:2314 failed during setup. Canvas also lacked the expected node at foreignobject.js:417. Both modes had the same failed event and removal steps listed above.

### P3 passed at 85c7856a6

[All 17 changes](logs/port/faults/index.md) were tried separately and undone. Five were caught by the focused Karma run, four more by full Karma and three by the extension browser suite. M02, M06, M07, M08 and M17 passed 1,017 Karma, 5 core Node, 215 extension unit and 179 browser cases each. Both probe outputs and ten camera and screenshot pairs per change matched exactly.

M09 broke three checks that inspect or call the old camera distance method directly in view3d.browser.js at lines 101, 197 and 218. In the first run the playback check also failed. [In isolation](logs/port/faults/M09-isolated.txt) playback passed and the three method dependencies still failed. Ten extra demo comparisons matched. Counting test failures alone would overstate the risk to pictures.

For M17 the [first run](logs/port/faults/M17-loaded.txt) saw only one readout change during playback. The [complete repeat](logs/port/faults/M17.txt) passed in isolation with the same code, time limits and assertions. Neither playback failure counts as a detection.

### Additional checks

The preceding P1 result is for dd6eca56e. The new controls for author edits, removal and pointer input require the updated tools in package 1, currently held by the session also running R1 and R3. P1 will run again. The counts in the first inventory are for GL3D alone and exclude scene installation. They use the earlier fixed name list.

### Expanded P2 passed at 85c7856a6

Repeated both inventories with proto/gates 1892e583f. See [builds](logs/port/expanded/builds.txt), [base methods](logs/port/expanded/base2-methods.json) and [port methods](logs/port/expanded/port-methods.json). Loading the extension, first use, explicit point occlusion and mounting a scene gave 10/2/1/3 replacements on base-2 and 0/0/1/0 on the port. Two replacements on the separate scene board repeat those on first use. The third is view.pointerUpHandler. The port retains only the explicitly requested change on the projected point.

The [new base scan](logs/port/expanded/base2-size.json) and [new port scan](logs/port/expanded/port-size.json) each find 56 distinct matches with private names and 80 with other instance fields. This is a name comparison. It includes unrelated properties and local definitions. On the port the core point coordinate access is in gl3d/port.js line 48. The other _X, _Y, _Z uses in glsurface3d.js and _fill in glbox3d.js belong to the extension. The scene reads _change3DView and _trackball in navigation.js. The earlier inventory remains above for comparison.

### Expanded P1 at 85c7856a6

With proto/gates 1892e583f the 3D pictures matched at every compared state. [SVG](logs/port/expanded/3svg.jsonl) compared 1,075 states and [canvas](logs/port/expanded/3canvas.jsonl) compared 957. Both had 59 equal scenes, 36 drags, zero identifier-only differences and zero errors in the compared states. The same two examples as before needed HTML inputs absent from the script extraction on both sides, intersection_sphere_sphere.html and trackball.html. The expanded steps cover changes to the author's objects, input in progress, view motion, export, removal and board teardown.

The [expanded SVG 2D run](logs/port/expanded/2svg.jsonl) matched 343 runnable examples at 3,551 states with 232 drags, including the method and page write order. Seven scripts did not initialise on either side. Five recorded errors were equal on the two builds. There were no identifier-only differences.

The [expanded canvas 2D run](logs/port/expanded/2canvas.jsonl) matched 342 runnable examples at 2,856 states with 231 drags and the same calls in the same order. Eight scripts failed to initialise on both builds, including the SVG foreign object case on canvas. Five recorded errors matched here too.

P1 passed. [All four modes and every exception](logs/port/expanded/modes.txt) give 803 matching runs out of 822 inputs, 19 identical setup failures, 8,439 compared states, 535 drags, no changed scenes and no identifier-only differences. The 2D comparisons traced calls and page writes. The 3D comparisons checked pictures and errors. All four lists of input paths match the first pass exactly, including scripts that did not initialise. All twelve comparison jobs returned zero. The earlier 5,708-state run remains above.

## Third snapshot at 2423592a5

P6 passed. The [raw difference](logs/port-three/size.txt) from 08bc9bf44 is 23 files (+1,185/−298), including seven subsequent tool and test changes that did not enter this branch. From the shared tool revision the port changes 16 files (+1,131/−41). The hooks account for 959 lines, box fitting for 148 and glider checks for 65. Hooks and fitting together account for 1,107.

The [merge](logs/port-three/merge.txt) keeps the old board wrapper retired. Both marks in the new arrow test request occlusion explicitly. All original assertions remain.

## Third inventory at 2423592a5

P2 passed. At load, first use, explicit occlusion and scene creation the [inventory](logs/port-three/inventories.txt) measured 10/2/1/3 on the base and 0/0/1/0 on the port. The sole remaining method change is the projected point setter on explicit request. Both sets contain 56 private name matches and 80 other field matches. See the [base inventory](logs/port-three/base-3-size.json), [port inventory](logs/port-three/port-size.json), [base methods](logs/port-three/base-3-methods.json) and [port methods](logs/port-three/port-methods.json).

The [first unit invocation](logs/port-three/port-unit.txt) was interrupted after reporting files as tests. The unrestricted reruns counted [215 unit](logs/port-three/complete-unit.txt) and [5 Node tests](logs/port-three/complete-node.txt), all passed. [Input checks](logs/port-three/inputs.txt) compare both snapshots before the independent P1 repeat.

## Third port checks

All [1,017 Karma cases](logs/port-three/complete-karma.txt) passed. The [resource and projection probes](logs/port-three/probes.txt) match the earlier port, including zero remaining canvases and live contexts after removal. The [procedure](logs/port-three/method.txt) lists the exact migration points and isolated changes.

## Third screenshot controls

The [base compared with itself](logs/port-three/identity-pixels.txt) matched all ten 990,000-pixel frames. [Deliberately changing the two dragged pictures](logs/port-three/negative-pixels.txt) produced exactly two differences. The [script invocations](logs/port-three/pixels-commands.txt) include the clean comparison. The [migrated arrow check](logs/port-three/port-check-es2021-es2021.txt) caught the missing ES2021 support on the old port.

## Third P4 at 2423592a5

P4 passed. The [lifecycle checks](logs/port-three/lifecycle.txt) cover a failed or throwing painter, both view removal orders, clearing and reusing the board container, twenty losses and restores and the release of live resources. The isolated [owner link rename](logs/port-three/faults/M05.txt) again failed the four endpoint comparisons.

## Third P5 at 2423592a5

P5 passed. [All ten frames](logs/port-three/actual-pixels.txt) from gl3d.html and scene.html matched, including the three rotations and the drag on each page. Across 9,900,000 pixel comparisons the largest channel difference was zero. [Build, both style checks, 1,017 Karma, 5 Node and 215 unit cases](logs/port-three/suites.txt) passed. All [184 required browser tests](logs/port-three/complete-browser.txt) passed with no skips. The migrated arrow case failed with Object.hasOwn missing on the old port and passed here.

## Isolated third port changes

Nine isolated changes triggered existing core checks. The [setter rename](logs/port-three/faults/M10.txt) was confirmed directly in an existing browser test in addition to its indirect failure in Karma. The [timer cleanup](logs/port-three/faults/M14.txt) case was run alone to isolate it from later examples. The [individual logs](logs/port-three/faults/) include file counts and bundle hashes.

## Third P1 comparisons

Comparisons used the third base 24792d42d and tools 08bc9bf44 with Chromium 158. The two 2D modes include the order of calls. Errors count steps with the same error on both sides. Each table includes setup failures.

| Run | Mode | Ran | States | Drags | Changed | Only ids | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| port | [3svg](logs/third-port/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| port | [3canvas](logs/third-port/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| port | [2svg](logs/third-port/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| port | [2canvas](logs/third-port/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |

## Third P3 at 2423592a5

P3 passed. [Nine isolated changes](logs/port-three/faults/index.md) were detected in Karma and three more in the browser suite. The three browser failures involved the test code reading renamed internals. All five other changes passed 1,421 tests each, both probes, and ten exact camera and image pairs. [Results by change](logs/port-three/result.txt). All the isolated changes were undone.

All six gates passed on this branch. In P1 the 2D call sequences were identical. The two 3D picture comparisons ran without tracing calls, as required for a design that changes how these views draw.
