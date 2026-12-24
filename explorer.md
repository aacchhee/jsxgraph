# Surface Explorer migration audit

State: done

Session: s-232344-30364

Updated: 2026-12-24 13:52:08 UTC

Branch and revision: proto/explorer at 93382fe84

Next action: Keep proto/explorer available as a candidate for main. The migration audit is complete.

## Scope

Audit compatibility using local builds. The production reference is 1f187ac6c. Keep the current public API and preserve the separate scene, WebGL and lesson bundles. No deployment.

## Decisions

Keep [the application branch](https://github.com/aacchhee/jsxgraph/tree/proto/explorer) available as a possible successor to the deployed Explorer. It is separate from the renderer experiments. Its starting point is `proto/port` at 85c7856a6. The core, SVG default and renderer sources are unchanged from that revision.

* e073398d9 restores the app, time lessons, editor, share API and tests from the deployment at 1f187ac6c. The standalone builder still uses only its own entry and modules. The application keeps its formula display, automatic parameter controls, sampling and board helpers.
* 9eec6c776 restores the editor's original `scene.html` path including existing share fragments. The standalone example now lives at `intersection.html`. The workflow builds all four extension bundles and repeats the build to check the hashes.
* 1e6ff9ece and ddf0ca5c2 bring forward numerical, interaction and content changes from the separate lesson history through ce174390b. One consequence for old formulas is that `2e-3` is scientific notation. Use `2*e-3` for twice Euler's number minus three.

## Checks

### Depth cues

The application uses native JSXGraph points. Attach `JXG.GL3D.occlude` once to the selected point when its surface exists, then once to each analysis marker on allocation. Preserve the UV function so a marker on a fold is compared with its own patch. Keep the outline plain. The drop, the hollow ring and the hidden-point hint all read the selected point's hidden flag. Surface lines and arrows already own their depth options.

The [selected point](logs/explorer/a9-red.txt) and [critical marker](logs/explorer/mark-red.txt) both failed before the registration change. [Both passed](logs/explorer/green.txt) afterwards. The raw build was a local trial using the deployed application on the port before registration. The fixed build here is e073398d9. Each row was repeated in Chromium using SwiftShader WebGL 2 and forced CPU fallback.

| Observation per backend | Deployed | Raw | Fixed |
| --- | ---: | ---: | ---: |
| Correctly reported hidden selected points | 3/3 | 0/3 | 3/3 |
| Correctly faded hidden analysis markers | 8/8 | 0/8 | 8/8 |
| Correct selected point style and drop | 10/10 | 7/10 | 10/10 |
| Selected point and marker positions aligned | 35/35 | 35/35 | 35/35 |
| Picks, labels, sections, directional arrow and plane | 10/10 | 10/10 | 10/10 |

[Probe and observations](logs/explorer/markers/) use five views of a bowl and a cubic. Four parallel bowl rays have an independent analytic depth check. Other comparisons use depth against DOM and SVG state. Each run includes two taps, two SVG exports and final cleanup. Run `node probe.cjs /path/to/distrib` and repeat with `--cpu` using Playwright and Chromium. The trial used the deployed styles.

### Lesson history

The first port of the deployed app [could leave three boards and two views on one host](logs/explorer/remount-red.txt). A stale destroy could erase the replacement. Explorer, Scene and time lessons now use the same host ownership symbol. The same first run caught the gallery path collision.

The newer lesson tests found [19 failures in 144 unit cases](logs/explorer/lessons-unit-red.txt) including false extrema, wrong point restoration after rounding and incorrect geometry at small or translated scales. [All 375 extension unit tests passed](logs/explorer/lessons-unit-all.txt) after carrying the changes over. [Two of the 35 scene Karma cases failed on the earlier build](logs/explorer/lessons-karma-red.txt), including a continued orbit after the second finger landed. The remount case also timed out in that run.

## How to try it

Run `npm ci` and `make core scene surface`, then serve the repository over HTTP. Open `extensions/surface/index.html` for the Explorer, `lessons.html` for linked plots, `scene.html` for the gallery, `time.html` for 2D lessons and `intersection.html` for the standalone scene. The core and scripts must come from one build.

### Nine physics labs

[Reproduction scripts and observations](logs/explorer/labs/) compare the generated lab pages at 866fc54ef with the same pages receiving the port's core and standalone GL3D. A third run added one in-memory change in `_jsx-3d/labs/view.js`. On creation of each pooled point, pass the point and its current depth options to `GL3D.occlude`. Leave the coordinate function and label options unchanged. Keep the point array copy. The polyline and arrow creators still handle their own depth options.

The study covered 22 scene states and 12 poses per state. Each backend produced the following [per-lab counts](logs/explorer/labs/per-lab.csv).

| Lab | Hidden point observations | Total |
| --- | ---: | ---: |
| Pendulums | 0 | 120 |
| Valley | 9 | 24 |
| Bifurcation | 13 | 24 |
| Springs | 4 | 12 |
| Flood | 18 | 36 |
| Waves | 36 | 72 |
| Scan | 0 | 36 |
| Knot | 16 | 24 |
| Railway | 72 | 180 |
| Total | 168 | 528 |

The direct swap showed all 168 hidden markers at full opacity. The helper restored all of them to 0.45 and left the visible markers at 1. Both WebGL 2 and CPU fallback matched the pinned points, labels, 972 polyline observations and 72 arrows per backend. The CPU run also checked 348 active surface wireframes per variant. The first CPU navigation to Scan timed out and passed on retry at the original limit. The kit retains the first pass and the earlier pilot that read CSS before its transitions settled.

The public pages have not changed. Adopting the smaller standalone bundle for the labs would also require changing the script tag in `scripts/labs/pages.mjs` and its guard in `scripts/build-jsx-3d.py`. Keeping the combined application bundle is another option. In both cases, the shared point factory needs explicit registration.

### Comparison page

The current comparison uses the correct renderer with the deployed scripts. With the port, all six WebGL panels kept the WebGL label and a live context, but each showed a native 30 by 30 SVG wireframe. Each empty canvas had zero nontransparent pixels and the core warned once per board. The page's context check alone would allow a misleading benchmark.

In `_jsx-3d/labs/compare.js`, keep the native type on the SVG side and use `glsurface3d` on the WebGL side. Drop `renderer: 'webgl'`. Preserve the parents, `resolution`, callbacks and `dataKey`. Check that the layer owns a surface drawable for this element before starting a comparison.

[The offline trial](logs/explorer/site/compare-port.jsonl) restored drawing on all six scenes. Every mesh matched its original functions, including both parametric examples. Camera changes reused the mesh. All four parameter edits changed its coordinates. There were no console warnings after adaptation. The [deployed control](logs/explorer/site/compare-control.jsonl) passed the same checks. The probe checks the two renderers and does not measure speed.

Run [compare.cjs](logs/explorer/site/compare.cjs) with Node and Playwright. Pass the rendered site directory, then the distribution directory. For the pinned control add `original` as the last argument. For the port omit that argument to run the unchanged and adapted scripts.

### Linked Quarto figures

The application at [047308430](https://github.com/aacchhee/jsxgraph/tree/047308430a765885716625a92ebdaaff69ac089b) passed all 20 linked hosts on the seven rendered demo pages in [WebGL 2](logs/explorer/site/linked-candidate-0.json) and again with [WebGL disabled](logs/explorer/site/linked-candidate-1.json). Each run exercised nine Explorer figures, nine scenes and two time lessons. All 18 spatial figures entered the requested mode. Both runs checked nine camera URLs, two assessment bridges and cleanup after page exit. The horizontal question returned the expected correct grade. No application warnings or page errors were recorded.

[The probe](logs/explorer/site/linked.cjs) serves local files, substitutes core, both application scripts and both stylesheets, opens the actual tabs and exercises interactive controls. Run `node linked.cjs <distribution-directory> <rendered-site>` and repeat with `PROBE_NOGL=1`. The rendered HTML, loader, lesson attributes and assessment code remain pinned to the existing demo. This isolates compatibility with those clients. The [release checklist](explorer-release.md) covers the remaining pin updates, Quarto synchronization, comparison and STACK changes before deployment.

During calibration the driver tried to reach inactive tabs and selected both an overlay checkbox and a coordinate field. Opening the tabs and selecting only the text input fixed those mistakes. Setting the circuit range directly to 1 failed because 1 lies between slider steps. The probe now presses End and checks that the signal output changes. Early runs on the deployed version also saw timeouts during concurrent testing. The same 10-second interaction limit applies to the results above.

## Review and verification

Three reproducible defects emerged during independent review. [All six focused checks](logs/explorer/validation/review-green.txt) passed on the corrected code. The first local attempt at verification rebuilt the earlier checkout by mistake. [That attempt](logs/explorer/validation/review-wrong-tree.txt) mixed earlier scripts with current module sources and is excluded. I rebuilt in a separate checkout and checked its digests against a fresh installation.

| Symptom | Prior evidence | Correction |
| --- | --- | --- |
| A page's own `explorer` getter ran during destruction. Throwing there kept both time boards alive. | [Before](logs/explorer/validation/getter-red.txt) | Check the host's own property descriptor without invoking a getter. |
| A point-only CPU view announced a wireframe. | [Before](logs/explorer/validation/hint-red.txt) | Show the explanation only for scenes with a surface. |
| A retained parameter set continued to call the destroyed scene. | [Before](logs/explorer/validation/retention-red.txt) | Unsubscribe on abort. Keep the external subscriber live. |

Other focused checks cover [inactive slider focus and old-browser diagnostics](logs/explorer/validation/compat-red.txt), [host property isolation](logs/explorer/validation/host-property-red.txt) and [switching owners](logs/explorer/validation/compat-green.txt). Replaying the extended [lesson](logs/explorer/validation/lessons-browser-red.txt) and [scene](logs/explorer/validation/scene-red.txt) files on the first trial exposed more missing behavior. Those counts include a timeout and the gallery path problem. They are not counts of distinct production bugs.

The [CI run at 047308430](https://github.com/aacchhee/jsxgraph/actions/runs/51579483648) passed 298 of 310 browser cases. Eleven map tests imported sampling from the former math module. Another expected a generic error after the lesson code had begun identifying the bad expression and parameter. The updated tests import the application helpers and require the exact message. [All 21 map and parameter tests](logs/explorer/validation/map-params.txt) then passed.

### Application at 425ad1e89

A fresh `npm ci` and `make core scene surface` followed by `make scene surface` produced identical [hashes](logs/explorer/validation/hashes-trial.txt) for the four extension scripts and the same core. The core and GL3D files match the port. Core and extension lint were clean. [Karma](logs/explorer/validation/ex-final-karma1.txt) passed all 1,020, [core Node](logs/explorer/validation/ex-final-coreunit.txt) all 5 and [extension Node](logs/explorer/validation/ex-final-unit.txt) all 375. The [GitHub run](https://github.com/aacchhee/jsxgraph/actions/runs/51582545682) passed all 375 extension unit tests and all 314 browser tests with no skips.

The pinned demo passed 20 of 20 linked hosts on [WebGL 2](logs/explorer/validation/linked-current-0.json) and [CPU](logs/explorer/validation/linked-current-1.json). The candidate passed 20 of 20 on [WebGL 2](logs/explorer/validation/linked-final-0.json) and [CPU](logs/explorer/validation/linked-final-1.json). The final [WebGL 2](logs/explorer/validation/markers-final-webgl2.jsonl) and [CPU](logs/explorer/validation/markers-final-cpu.jsonl) probes repeated the point and marker checks with the candidate stylesheet. Physical touch devices and hardware GPU drivers remain untested.

### Continuous playback

One local playback test used real animation frames while expecting uninterrupted preview. [Measuring the gaps](logs/explorer/validation/real-play.txt) showed three intervals longer than the 150 ms idle threshold. Full detail and the associated reads can resume between those frames. Commit 93382fe84 brings over the lesson test's controlled frame schedule from bd0826ed3. Production code, assertions and timing thresholds stay unchanged. [All six focused tests](logs/explorer/validation/play-focused.txt) passed, including the 149 ms and 150 ms boundary.

### Retained head

[93382fe84](https://github.com/aacchhee/jsxgraph/tree/93382fe843fffeb2e0d86f2dc55c21daed961925) differs from 425ad1e89 only in the motion test. The [final GitHub run](https://github.com/aacchhee/jsxgraph/actions/runs/51584259912) passed reproducibility, lint, 375 unit tests and 314 browser tests, with zero skips. The [16 focused scene checks](logs/explorer/validation/scene-green.txt) also passed locally. Rebuilding from the retained branch produced the same five hashes as the clean checkout. The original Explorer, lesson and deployment branches are unchanged.

The [local Chromium rerun](logs/explorer/validation/browser.txt) on the same retained commit passed all 314 tests with zero failures, cancellations or skips.

### Interaction counts

Compare the demo bundle at 1f187ac6c and the retained branch at 93382fe84. [Both traces](logs/explorer/validation/interactions.jsonl) agree at all 12 steps on the camera, parameters, mesh index counts and the measured calls. Chromium used WebGL 2 with SwiftShader, one device pixel per CSS pixel and the same candidate stylesheet. At each 16 ms step of a controlled clock, move the pointer 12 px to the right over the Explorer starting at (40,45), or set the Explorer zoom to 1 + step/20, or let the wave preset play. Each case starts from a fresh page.

| Interaction on a 500 × 432 board | Board renderer updates | WebGL draw calls | Pixel reads during motion |
|---|---:|---:|---:|
| Rotate the Explorer | 12 | 24 | 0 |
| Change the zoom | 12 | 36 | 24 |
| Play the wave | 11 | 33 | 0 |

Run the [counter](logs/explorer/validation/interactions.cjs) with Playwright on `NODE_PATH` and pass the reference `distrib` directory followed by the built candidate checkout. It writes one JSON record per interaction and build.

A [second run](logs/explorer/validation/replay.jsonl) repeated all six active traces exactly. The only variation came after pointer release. The first run had two pixel reads for each build. The repeat had two for the reference and zero for the candidate, with the same final mesh and pose. Both builds can choose CPU depth when a WebGL fence is pending on release. The trace did not record the fence state. Exclude the release window from the active counts above.

Zoom took two full RGBA buffers per step for depth, object IDs and surface coordinates. That is 20,736,000 bytes over the 12 zoom steps. Check whether repeated zoom can defer these reads while keeping picking and occlusion correct. The experiment counts operations only.

The port subsequently incorporated snapshot 3 at 2423592a5. This comparison and the application tests above remain pinned to the retained branch, which uses the preceding port. Recheck browser compatibility, clipped picks and context loss when integrating those changes.
