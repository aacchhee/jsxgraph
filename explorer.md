# Surface Explorer migration audit

State: claimed

Session: s-232344-30364

Updated: 2026-12-24 12:12:59 UTC

Branch and revision: proto/explorer at 425ad1e89

Next action: Verify the complete clean build in CI and the full local suites, including the host teardown and browser fixture corrections.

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
