# JSXGraph upstream boundary review · 21 December 2026

The [core patch index](#core-patch-index) has 16 independent changes based on
[upstream main at 56dad6f8](https://github.com/jsxgraph/jsxgraph/commit/56dad6f892a8e22cbb22f71b03d8070df235be2a).
The comparison links open GitHub with the upstream base and fork branch selected.
The [PR drafts and results](CORE-PRS.md) include each branch’s native Karma
count. The two extension branches are separate proposals.

See the [verification after fixes](RECHECK-2026-12-21.md) for the current layer revisions,
test results and remaining limits. The original measurements and issue descriptions
below record what prompted the [follow-up audit](AUDIT-2026-12-21.md).

## Original candidates

| Review | Compare | Scope | How to run |
|---|---|---|---|
| 1 · [GL3D](https://github.com/aacchhee/jsxgraph/tree/offer/gl3d-view3d) | [Stock → cdd7e0cf](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...cdd7e0cfb6f701763c28ccd37e50708d672eedd0) | Optional View3D elements, frame rendering, CPU fallback, geometry, picking, SVG overlays, export and disposal. | `make core gl3d`, then serve the repository and open `extensions/surface/gl3d.html`. |
| 2 · [SurfaceScene](https://github.com/aacchhee/jsxgraph/tree/offer/surface-scene) | [GL3D → f55290e0](https://github.com/aacchhee/jsxgraph/compare/cdd7e0cfb6f701763c28ccd37e50708d672eedd0...f55290e018eb52090bee23f429ff3a431d849cf4) | Spec validation, object construction and dependencies, camera, controls, parameter changes and mount lifecycle. | `make core scene`, then open `extensions/surface/scene.html`. |
| Application | `claude/adoring-ptolemy-8ey2sh` | Explorer, map, optimization tools, lesson presets, links, time lessons and the three established bundles. Quarto, CTM and STACK remain downstream. | `make core surface` |

The second comparison uses the first candidate as its base. Until the maintainers have
a corresponding branch, use the comparison link for the incremental review. A second PR
against a main branch without GL3D would repeat the entire renderer diff. If the first
change is squashed, replay only the scene changes on the accepted commit.

Both candidates leave `src/`, `config/webpack.config.js`, `package.json` and the lockfile
unchanged. The development branch keeps the original core at its own base `c511f3fc`.
The candidates are based on the newer upstream core. No patch in the table below is
required to build either candidate. The stock trackball and pointer issues remain
observable at runtime.

### Verified dependencies

1. Load `jsxgraphcore.js`, then `jsxgraph-gl3d.js`. The latter installs `JXG.GL3D`.
   Existing SVG surface creators opt into the added renderer with `renderer: 'webgl'`.
   GL3D imports only modules under `gl3d/`. The lower example uses an ordinary slider
   with a `dataKey` callback and a solid or dashed line on a moving saddle.
2. The optional script `jsxgraph-scene.js` adds `JXG.SurfaceScene.mount`. It resolves
   mesh and contour functions on the installed GL3D object. Its only bundled files
   from `gl3d/` are `namespace.js` and `ticks.js`. The second build contains no
   renderer, explorer, gallery, sharing codec or CTM adapter.
3. The application retains its existing standalone `jsxgraph-surface.js` namespace and
   `jsxgraph-time.js`. Shared constants, translation and input helpers moved to
   `scene-shared.js` and `navigation.js`. Existing imports from `state.js` and
   `panel3d.js` still work. Intersection visibility uses a callback scoped to the
   current depth pass, with `view.isOccluded` for an older two-argument callback.
   No scene module imports the private `classify` function.

`test/bundles.test.js` in the candidates builds the webpack graphs and checks these
boundaries. The same GL3D bytes appeared in the standalone build, the scene build and
the development build. Both standalone configurations were also rebuilt with their
output redirected to fresh directories.

| Script | Bytes | SHA-256 |
|---|---:|---|
| `jsxgraph-gl3d.js` | 112,082 | `f6b74fb5b72001c96f4e9067fb058841ef75849dd7ac0f9cbb7f9ec73eb93abe` |
| `jsxgraph-scene.js` | 73,535 | `e82acaa36c6b00bf051432aea66124ae1da8563cceb5ac8ce55d351f48777be8` |
| `jsxgraph-surface.js` | 283,705 | `e73d91774fba7c778066fcd2aa26f2ac07b204c4c7990277fed22f7fc0aa88c6` |
| `jsxgraph-time.js` | 21,678 | `80955c020adc93eecb31910745aea80ba55b5660bcc081bde30a423a53aabc2f` |

## Initial findings and fixes

| Severity | Failure observed before the fix | Regression in the repository |
|---|---|---|
| Major | Installing the same module on a second JSXGraph copy gave new elements on the first board the second core's prototypes. All five element types failed the identity check. Registration now closes over a constructor local to each core. | `test/testGL3D.js` checks repeated installation and two namespaces in a separate iframe. |
| Major | A slider changed surface evaluation while mesh, contours, picking and occlusion still used the previous value. A line created before the surface could remain visible one update longer than a later line. | `gl-dynamic.browser.js` checks one key read per update, first-frame depth, early and late lines and independent views in WebGL and CPU modes. Authors declare the dependency with `dataKey: () => slider.Value()`, or use `setData` followed by a board update. |
| Major | Vector-valued parametric surfaces reused a stale evaluation at identical parameters. Replacing the vector callback could be interpreted as a scalar graph and leave zero triangles. | `gl-dynamic.browser.js` and the vector → components → vector Karma spec. |
| Minor | Two views shared a board renderer. Removing a layer could detach the other view from SVG export. | `gl-multiview.browser.js` checks both removal orders, embedded image contents and restoration of the original export hook. |
| Minor | Calling `destroy()` on a previously failed scene cleared a valid replacement. The first scene candidate also wrote to an unrelated `host.explorer` property. | `test/testSurfaceScene.js`, `scene-boundary.browser.js` and downstream `scene.browser.js` check replacement ownership and successful recovery. Cross-copy ownership is a separate issue in the follow-up audit. |
| Minor | The scene depended on explorer state, the entire 3D panel and a private renderer function. A third bound query argument initially broke older renderers. | The resolved webpack graph, `occlusion-motion.test.js` and `scene-objects.test.js` check the split and both callback signatures. |
| Minor | A setup checkbox announcement could be counted as drag output. A 530 ms pre-press delay captured the announcement at the initial point before pointerdown. | `review-g0-explorer.browser.js` waits for that separate announcement, then observes the whole drag including its 900 ms pause and the single release announcement. No performance budget changed. |
| Minor | Tests interpreted the path data of a hidden SVG curve as visible ink on the patched core. The stored path measured 19.73 px, with zero points and `display:none`. | Karma and Playwright assert current point count, painted visibility and restored ink. Twenty context loss and recovery cycles check the SVG and GPU transitions. |

These original versions used separate host ownership mechanisms. The reviewed versions
now share one host record across source modules and scripts. The application also keeps
its established host handle for integration with the explorer.

## Core patch index

The [individual test results](CORE-PRS.md) include suggested titles and
descriptions. For each PR, select **one** `fix/*` head and target
`jsxgraph/jsxgraph:main`. The `Plane3D`
change on `fix/view3d-walls` is an opt-in performance improvement.
Default wall shading stays enabled. The remaining 15 changes
fix incorrect behavior. None depends on either extension.

Each branch starts at `56dad6f8`. Each carries a native Jasmine
regression under `test/`, discovered by the existing Karma glob and `npm run test`.
The last column counts failing cases on stock out of the new cases on that
branch. Each count links to the complete change from upstream. All 120 pairs of
branch tips merged cleanly in Git's merge simulation at these revisions. The
integration branches are test combinations only.

| Severity | Fork branch | Fix and test file | Failed on stock |
|---|---|---|---:|
| Major | [fix/view3d-trackball](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-trackball?expand=1) · `1e7b6e1a` | Consume each move once and compose suspended turns in order. `test3DTrackball.js` | [5/5](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...1e7b6e1adf85f5e7d7a9a6eb5e160cf22134bfa6) |
| Major | [fix/view3d-pointer](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-pointer?expand=1) · `7a105341` | Respect disabled gestures and pointer ownership. Remove document listeners on cancellation and view removal. `test3DPointer.js` | [7/7](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...7a105341e786010ddcc22fbd0da2e7504dd0c1bc) |
| Major | [fix/view3d-attributes](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-attributes?expand=1) · `cce6e41d` | Apply 3D changes before the single 2D redraw. `test3DAttributes.js` | [3/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...cce6e41dec3e97b9ec84fd42e15e89c11ea691f3) |
| Major | [fix/curve-shrinking-data](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/curve-shrinking-data?expand=1) · `53a639c6` | Drop stale samples from bounds, smoothing and hit tests. Cover empty and regrown intersections, cubic bounds, glider tangents and normals. `testPlot.js` | [6/7](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...53a639c6d16236133b09cd34f2debbab67273a53) |
| Minor | [fix/view3d-keyboard](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-keyboard?expand=1) · `5f529e81` | Restore rotation shortcuts, support empty presets and leave editable controls and modified keys alone. `test3DKeyboard.js` | [6/6](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...5f529e81c5da88476d2b9d58119ea713fb5e8df1) |
| Minor | [fix/options3d-inherit](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/options3d-inherit?expand=1) · `913f1010` | Repair six visibility defaults and the inheritance links through ticks and labels. `test3DBox.js` | [2/2](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...913f1010d6df567a6b0edd98f15d81f9c132a929) |
| Minor | [fix/polyhedron3d-suspension](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/polyhedron3d-suspension?expand=1) · `c5280b80` | Respect outer board suspension, unwind a failed construction and remove diagnostic timers. `testPolyhedron3D.js` | [3/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...c5280b8098a86ca89a79fdc82c52ec7ea27c4c11) |
| Minor | [fix/canvas-point-drag](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/canvas-point-drag?expand=1) · `b941b2af` | Preserve update-handler drawings and translucent point opacity during Canvas dragging. `testEvent.js` | [2/2](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...b941b2afe25d504bb1f1151552dbeddbaf7247d0) |
| Minor | [fix/slider-teardown](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/slider-teardown?expand=1) · `b1a0cc3c` | Prevent duplicate removal of slider and slope-triangle parts in `freeBoard`. `testRemove.js` | [2/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...b1a0cc3c53eb0cc2f8120735acf8e48f6fed40c7) |
| Minor · opt-in | [fix/view3d-walls](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-walls?expand=1) · `449bb4bb` | Allow finite planes with no rendered mesh or faces. Default shading stays intact. `test3DPlaneRendering.js` | [1/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...449bb4bbe1c0eb6d7bdb9f5f20f98511f10e65ae) |
| Minor | [fix/view3d-axis-speed](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-axis-speed?expand=1) · `da0c72ba` | Apply elevation speed, range and board height independently during a combined drag. `test3DAxisSpeed.js` | [2/2](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...da0c72ba28be956bb6a73969773aeb8f19ca532e) |
| Minor | [fix/curve3d-endpoint](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/curve3d-endpoint?expand=1) · `482e4337` | Sample ascending ranges by index and include the exact endpoint. Cover singleton, constant, descending and nonfinite cases. `testCurve3D.js` | [2/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...482e43379b4361b3435b4dd30e570532719f3c6e) |
| Major | [fix/board-update-recovery](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/board-update-recovery?expand=1) · `b82e1808` | Restore update flags, redraw state, detached SVG and focus after an exception. `testBoard.js` | [3/3](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...b82e1808a9e4a7da1fab1be8bcbb8bd88d1f26bd) |
| Minor | [fix/event-handler-recovery](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/event-handler-recovery?expand=1) · `3f057bd5` | Clear the recursion guard if an event callback throws. `testEventRecovery.js` | [1/1](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...3f057bd5effb28945a9959382865fbd4c1da6eef) |
| Major | [fix/board-first-resize](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/board-first-resize?expand=1) · `8172bf0e` | Fit a first resize, preserve a pan on repeated measurements and handle missing unit defaults. `testBoardResize.js` | [4/8](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...8172bf0eaaef90a269579b35f1e53db1879fcf5d) |
| Major | [fix/board-home-viewport](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/board-home-viewport?expand=1) · `82815c3c` | Fit both axes on Home and preserve reversed axes and custom scales. `testBoardResize.js` | [3/5](https://github.com/aacchhee/jsxgraph/compare/56dad6f892a8e22cbb22f71b03d8070df235be2a...82815c3cb0d568d9100b1ec2409e3203175f9c29) |

### Original verification

The combined baseline comparison used the complete set of core tests from the
integration checkout, including the new tests on all 14 branches. The unmodified
core ran those tests from a separate fixture directory. Each branch had at least
one failing case before its fix. Of 50 new cases, 45 failed on stock and
five controls already passed. All 378 pre-existing tests passed on both.
An earlier negative test with an infinite step count could stall stock Chromium.
It now throws on the first unexpected call to the sampler, so the complete
baseline finishes. No core checkout was modified to obtain the baseline result.

| Revision and configuration | Native Karma | Node | Chromium with Playwright |
|---|---:|---:|---:|
| Stock `56dad6f8` with all new core regression specs | 383 passed, 45 failed | — | — |
| [All core fixes](https://github.com/aacchhee/jsxgraph/tree/integration/view3d-reviewed) · `9ad68dab` | 428 passed | — | — |
| [Stock plus GL3D](https://github.com/aacchhee/jsxgraph/actions/runs/50752191497) · `cdd7e0cf` | 391 passed | 95 passed | 55 passed |
| [Stock plus both layers](https://github.com/aacchhee/jsxgraph/actions/runs/50752190567) · `f55290e0` | 397 passed | 170 passed | 97 passed |
| [All patches plus both layers](https://github.com/aacchhee/jsxgraph/actions/runs/50753311965) · `4d4e7412` | 447 passed | 170 passed | 97 passed |
| Development core plus application | 380 passed | 288 passed | 182 passed |

The lower layer adds 13 native cases. The second adds six more. Both use the
normal `test/test*.js` discovery rule. The only Karma configuration additions
serve ES modules to isolated frames. The frames load the same `jsxgraphsrc.js`
as upstream. A separate workflow tests minified outputs and runs the CPU fallback,
WebGL 1, WebGL 2 and context recovery paths with Playwright present and mandatory.
The upstream ESLint command and extension lint passed. The branch comparisons
also passed `git diff --check`.

To repeat the source and application checks from the relevant checkout, install
the locked dependencies with `npm ci` and build the targets in the first table.
Set `NODE_PATH` to the directory containing Playwright if installed externally.

```sh
npm run test
npm run eslint
npx eslint extensions/surface
node --test 'extensions/surface/test/*.test.js'
JXG_REQUIRE_BROWSER=1 node --test --test-concurrency=1 'extensions/surface/test/browser/*.browser.js'
```

The application was built with `make surface` twice. Both candidate scripts were
also compared across two executions of `make scene` on the stacked branch. The
review used Linux, Node 24.19.0, Chromium 154 and ANGLE SwiftShader. The browser
helpers set `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
The native test frames also passed under software rendering. A physical GPU, a
real touch device and other browser engines remain separate coverage.

One repeat of the application suite under concurrent load reported two reads
during a trackball gesture. All 12 motion tests then passed in isolation.
Inserting a 190 ms gap in the original gesture reproduced the two reads after
the 150 ms idle refresh had ended preview. The test now advances the Playwright
clock by 16 ms per pointer move and checks a separate hold at 149 and 150 ms,
then moves again. It still requires zero reads during motion. Playback, the live
drag tests and the standalone timing benchmark retain their real clocks.

Another repeat observed the old URL fragment after a 300 ms test-runner sleep.
In `test/browser/share.browser.js` the two link tests now advance one animation
frame for `scene.js:874–883`, then check the original fragment one millisecond
before the configured debounce and the updated fragment at the deadline.
Both 20 ms and 50 ms cases passed, including reload and copy-link checks.
The change is confined to test scheduling.

## Deployment boundary

The [verified public demo](https://aacchhee.github.io/ctm-demo/jsx-3d/labs.html)
is revision [fe8a24b](https://github.com/aacchhee/ctm-demo/actions/runs/50749073120).
It pins the already tested fixed core build `96c3c3a5` and Quarto extension
`606556d7`. That integration includes trackball, 3D attribute and plane patches
from the earlier round. It does not contain the new candidate scripts or all
fourteen patches. The release run passed Quarto 1.8.27 linked tests, the lab
and STACK browser checks, publication and a byte comparison of live assets.
The audit leaves the deployment pins and Part B unchanged.
