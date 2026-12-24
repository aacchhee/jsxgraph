# Profiling five board and lab workloads · 23 December 2026

## Three independent changes for JSXGraph

Each title opens a GitHub comparison with a suggested PR description. Each branch starts at [upstream main `ce2f3760`](https://github.com/jsxgraph/jsxgraph/commit/ce2f37607619f69f186db5556e2c8ecb021bd5fb). Karma counts are for the individual branches.

### [Skip redundant SVG opacity updates on shaded curves](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/svg-curve-opacity?expand=1&title=Skip%20redundant%20SVG%20opacity%20updates%20on%20shaded%20curves&body=Rotating%20a%20View3D%20often%20changes%20the%20color%20of%20every%20shaded%20face%20while%20opacity%20stays%20constant.%20Each%20curve%20still%20schedules%20an%20opacity%20timer%20and%20rewrites%20pointer-events.%0A%0ACheck%20the%20effective%20opacity%20on%20the%20live%20SVG%20node%20and%20keep%20pending%20writes%20on%20their%20target%20node%20so%20an%20earlier%20timer%20cannot%20invalidate%20the%20check.%20Reuse%20setAttributeIfChanged%20for%20pointer-events.%0A%0AWith%20default%20planes%20and%20100%20points%20this%20removed%20300%20timers%20and%20300%20pointer-events%20writes%20per%20turn.%20Median%20Chromium%20script%20time%20fell%20from%201.61%20to%201.16%20ms%20per%20update%20across%2024%20paired%20batches.%20The%20SVG%20and%20replayed%20pixels%20matched.%0A%0AAdded%20five%20Karma%20cases%20in%20test%2FtestSVGCurveFill.js.%20The%20redundant-write%20case%20failed%20on%20ce2f3760.%20All%20597%20tests%20passed%20in%20headless%20Chromium%20with%20npm%20run%20test.%20npm%20run%20eslint%20reported%20no%20errors%20and%20three%20existing%20whitespace%20warnings%20in%20src%2Frenderer%2Fsvg.js.)

A camera turn changes face colours but often leaves opacity untouched. For 300 shaded faces, the renderer requested 600 timers and 300 pointer-event writes on every turn. Only the 300 colour timers remain. The opacity check uses the target node, accounts for RGBA, and defers to outstanding writes when the current attribute could be stale.

[Diff](https://github.com/aacchhee/jsxgraph/commit/02567fc8b2b078978f803bbc0be25d68a7d79071) · [Five Karma cases](https://github.com/aacchhee/jsxgraph/blob/02567fc8b2b078978f803bbc0be25d68a7d79071/test/testSVGCurveFill.js) · One failed before the change. All 597 tests passed afterwards.

### [Evaluate a point’s shadow once per update](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/point-shadow-once?expand=1&title=Evaluate%20a%20point%E2%80%99s%20shadow%20once%20per%20update&body=With%20enhanced%20rendering%20enabled%2C%20updating%20a%20point%20calls%20setShadow%20inside%20_updateVisual%20and%20then%20calls%20it%20again%20directly.%20A%20function-valued%20shadow%20runs%20twice%2C%20even%20when%20the%20point%20is%20unchanged.%0A%0ASkip%20the%20shared%20shadow%20step%20for%20points%20and%20retain%20the%20direct%20call%20so%20draft%20and%20non-enhanced%20rendering%20continue%20to%20work.%20In%20a%20board%20with%20400%20moving%20points%20this%20cuts%20shadow%20checks%20from%20800%20to%20400%20per%20update.%20Final%20SVG%20and%20pixels%20matched.%20The%20wall-time%20change%20was%20within%20run-to-run%20variation.%0A%0AAdded%20two%20Karma%20cases%20in%20test%2FtestSVGShadow.js.%20The%20callback%20count%20failed%20on%20ce2f3760.%20All%20594%20tests%20passed%20in%20headless%20Chromium%20with%20npm%20run%20test.%20npm%20run%20eslint%20reported%20no%20errors%20and%20three%20existing%20whitespace%20warnings%20in%20src%2Frenderer%2Fsvg.js.)

The shared style update and the point renderer both evaluated the shadow. The point renderer still handles draft and non-enhanced modes. Custom callbacks run once per point update.

[Diff](https://github.com/aacchhee/jsxgraph/commit/71412b4ce7bdb9e395375bb7ab689516e07a9a12) · [Two added Karma cases](https://github.com/aacchhee/jsxgraph/blob/71412b4ce7bdb9e395375bb7ab689516e07a9a12/test/testSVGShadow.js) · One failed before the change. All 594 tests passed afterwards.

### [Create each axis line only once](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/axis-duplicate-line?expand=1&title=Create%20each%20axis%20line%20only%20once&body=An%20axis%20currently%20constructs%20its%20line%20twice.%20With%20axis%3A%20true%2C%20a%20board%20gets%20four%20lines%20instead%20of%20two.%20Removing%20a%20manually%20created%20axis%20leaves%20a%20line%20behind%2C%20and%20invalid%20parents%20report%20a%20line%20error.%0A%0ARemove%20the%20duplicate%20call%20introduced%20in%20c3815c3b.%20The%20existing%20try%2Fcatch%20constructs%20the%20line%20and%20reports%20axis%20errors.%0A%0AAll%20three%20new%20Karma%20cases%20in%20test%2FtestAxis.js%20failed%20on%20ce2f3760.%20With%20the%20fix%2C%20all%20595%20tests%20passed%20in%20headless%20Chromium%20with%20npm%20run%20test.%20npm%20run%20eslint%20reported%20no%20errors%20and%20three%20existing%20whitespace%20warnings%20in%20src%2Frenderer%2Fsvg.js.)

The first line creation in `c3815c3b` bypasses the axis error handler and the line created by the handler replaces the first reference. A default two-axis board contains two extra lines. Removing a single custom axis leaves one behind.

[Diff](https://github.com/aacchhee/jsxgraph/commit/233f5ee130d3bc1d9bc7f1bb8ba6e6f9240fe5c5) · [Three Karma cases](https://github.com/aacchhee/jsxgraph/blob/233f5ee130d3bc1d9bc7f1bb8ba6e6f9240fe5c5/test/testAxis.js) · All three failed before the change. All 595 tests passed afterwards.

## SVG measurements

The [board benchmark](bench/svg-board.mjs) uses a 640 × 520 SVG and forces layout after each board update. These comparisons used the unextended core in headless Chromium 154 on Linux. Timings are medians of alternating batches after warm-up. The browser’s `ScriptDuration` counter covers script execution including deferred callbacks. Synchronous update time ends before those callbacks run. These measurements do not predict frames per second on other hardware.

| Workload | Before | Candidate | Decision |
| --- | ---: | ---: | --- |
| Rotate default View3D planes and 100 points, script time per update | 1.61 ms | 1.16 ms | Include. Lower in 21 of 24 pairs. |
| Same orbit, synchronous update including layout | 38.14 ms | 31.58 ms | Lower in 14 of 24 pairs. Wall time was noisy. |
| Move 400 points, synchronous update including layout | 7.93 ms | 7.79 ms | Include for 800 → 400 shadow evaluations. Timing split 8 of 16. |
| Change all y values on 16 curves of 501 samples, main-thread CPU per update | 4.73 ms | 4.76 ms | Leave out the x-string cache. |

An initial 12-pair orbit run also favoured the opacity change in callback time, 1.59 → 1.01 ms. Synchronous time split 6 of 12. Disabling GPU rasterisation gave no consistent advantage. On changing curves, the cache reduced synchronous time in 10 of 16 pairs but took extra memory and stationary curves went from 1.58 to 1.75 ms. The trade-off remains unproven.

For the opacity change, all 11 comparisons matched in SVG, computed styles, second captures and independent SVG replay. Some first captures differed by 246 pixels at one intensity level on the orbit or nine pixels on the curves. Repeated captures of the **same build** reproduced both differences. Disabling GPU rasterisation also gave identical first captures. The shadow change produced identical SVG and pixels.

To repeat the board workloads, build each checkout with `make core` and supply the two local bundles to the benchmark. Use `orbit depth` for the opacity change and `moving points` for the shadow change. The benchmark reports synchronous time. For the separate callback measurement, bracket each batch and a 35 ms drain with Chromium DevTools `Performance.getMetrics` using thread ticks and divide the script-time delta by six updates.

The script prints its 12 pairs in measured order and how many of them the second build won. It measures neither script time nor thread CPU time, and the samples behind the table are not stored here. The script times and the counts out of 24 and 16 pairs above can therefore not be checked with it.

```sh
node extensions/surface/bench/svg-board.mjs /path/to/main/jsxgraphcore.js /path/to/branch/jsxgraphcore.js orbit depth
```

## Physics labs

The two lab changes live in [ctm-demo](https://github.com/aacchhee/ctm-demo/tree/feature/linked-surface/_jsx-3d/labs). Both measurements use the WebGL 2 path under ANGLE SwiftShader. The baseline was the [previous deployment](https://github.com/aacchhee/ctm-demo/commit/cf3c9b956002f372ac82b87f8a5d22660490ddd0). Lab comparisons held the core fixed.

* **[Waves](https://aacchhee.github.io/ctm-demo/jsx-3d/lab-waves.html)**. In 24 instrumented playback frames, one frame exceeded the depth timer and triggered two GPU reads costing 233 ms together. The lab now keeps preview depth across a delayed animation frame. Pause restores full depth once. The Railway and Valley tests check that a stationary surface regains full precision while the cart or bead continues moving.
* **[Pendulums](https://aacchhee.github.io/ctm-demo/jsx-3d/lab-pendulums.html)**. A flat time slice needs only a small mesh. The change from 24 to 2 subdivisions preserved the four-line grid, reduced height evaluations from 2,401 to 25 and reduced uploads from 19,412 to 228 bytes per time step. Across 100 isolated samples, median mesh generation fell from 0.203 to 0.006 ms. The chart and projected trails matched. The two meshes rasterised slightly differently, with a maximum channel difference of 8 out of 255 across three captures.

We alternated ten pairs of playback runs, each with four warm-up frames and 16 measured frames. We reversed the page creation order halfway through and reset the clock before each run. Median main-thread task CPU per frame, including warm-up, went from 12.75 to 12.27 ms for Pendulums (8 of 10 pairs lower) and 18.57 to 17.90 ms for Waves (6 of 10). Frame intervals split both ways. The median of the ten run medians went from 54.6 to 55.4 ms for Pendulums and from 73.8 to 72.8 ms for Waves. Earlier, longer playback runs also varied substantially with machine load. These runs support removing the redundant work but give no reliable overall frame-rate gain.

Two more experiments stayed out of the demo. A wave-field cache cost about 200 KB per model for an uncertain playback gain. Skipping 63,624 bytes of repeated uploads per frame by comparing mesh data retained another copy and increased the median of four script-time batches from 14.38 to 17.65 ms.
