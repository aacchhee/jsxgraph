# 3. Record

State: done

Session: s-232334-24594

Updated: 2026-12-24 21:26:08 UTC

Branch and revision: proto/record 111698e17, proto/native 3e7aa6720, proto/hooks fd7df323e

Next action: None. All comparisons completed. R2 failed the 16-level limit on two axis samples, leaving automatic selection excluded.

## Gates

### Shared record

R1 passed on the first base. [All four tables](logs/r1-rec/) match the corresponding base runs byte for byte, including the same setup failures and two matched errors in each 2D run. No changes limited to identifiers. Both 3D modes matched 59 of 59 runnable scenes. There were 626 SVG states and 508 canvas states. Both included 36 drags. In 2D the pictures and call order matched in all 343 SVG and 342 canvas examples.

[Build and style](logs/r3-clean-suite.txt) passed, as did [959 Karma](logs/r3/karma.txt), [5 core Node](logs/r3/node.txt), [212 extension unit](logs/r3/unit.txt) and [161 required browser tests](logs/r3/browser.txt), zero skips.

R4 for the record relative to the comparison tools changes 5 core files (+297/−213) and adds 199 lines in one core test file. [Diff counts and core bytes](logs/r3/record-size.json). The extension is unchanged.

The [ownership check](logs/r3/r3-owner-check.txt) ran alongside the existing geometry tests. Breaking stack sharing and freezing the colour range [failed both new cases](logs/r3/r3-map-bad.txt), then [all 12 focused cases passed](logs/r3/r3-map-ok.txt). Making the record ignore opacity, revisions and removal [broke the three corresponding examples](logs/r3/r3-rows-bad.txt). The [initial clean rerun](logs/r3/r3-rows-ok.txt) passed all five tests.

### Second snapshot

At `f1c06c3de` [R4](logs/r3/record2-size.json) gives the same file and line counts relative to the updated tools. R1 on the second snapshot passed [3D SVG](logs/r1-rec2/3svg.jsonl) and [3D canvas](logs/r1-rec2/3canvas.jsonl). Both matched all 59 runnable examples. The [build and core suites](logs/record2-suite.txt) passed. R1 passed in [all four modes](logs/r1-rec2/), with 343 SVG examples in 2D and 342 canvas examples in 2D. Both 2D runs preserved call order and the two previously observed errors. No identifiers changed. The same revision passed all [five Node tests](logs/r3/record2-node.txt), [215 unit tests](logs/r3/record2-unit.txt) and [178 browser tests](logs/r3/record2-browser.txt) with no skips.

[Native](logs/r1-native/3svg.jsonl) and [hooks](logs/r1-hooks/3svg.jsonl) matched all 626 SVG states with the same 36 drags and no changed identifiers. [Record on 2D SVG](logs/r1-rec2/2svg.jsonl) matched all 343 runnable examples and their call order.

### Drawing paths

The updated record [passed 985 cases](logs/r3/record2-karma.txt). At `2189fe5e1` the native renderer reads the record in two phases. Positions and depth are available before calculating shader ranges. The completed paint follows. The control supplies a different face to both renderers. [Both failed](logs/r3/native-original-render.txt) with the old paths. [All 37 focused checks passed](logs/r3/native-draw-test.txt) after connecting them. The alternative at `c05684562` keeps native drawing separate. Its dummy consumer [failed without one back wall](logs/r3/hooks-fault-wall.txt), then [passed all seven checks](logs/r3/hooks-wall-ok.txt).

R2 switching passed. [Before connecting the handoff](logs/r3/switch-before.txt) both tests failed. [Native](logs/r3/n-switch-test.txt) and [hooks](logs/r3/h-switch-test.txt) each retained keyboard focus, references, ids and events through ten acceptances and refusals. Both restored exactly the SVG text of the native control. The unsupported fill cases handed the view back with a single warning. Pixel checks are separate.

R4 passed. The common merge is now `073378507` with port `cca297204`. [Native](logs/r3/native-size.json) changes four files in src (+130/−27) and adds 183 lines in two core tests. [Hooks](logs/r3/hooks-size.json) changes three files in src (+106/−0) and adds 193 lines in two core tests. Each adds the same extension changes in four files (+106/−2) and a separate 121-line pixel test. [Native against the second snapshot](logs/r3/native-base-size.json) and [hooks against it](logs/r3/hooks-base-size.json) include the port and record.

[Native](logs/native-v2-suite.txt) and [hooks](logs/hooks-v2-suite.txt) each passed build, both linters, all five Node tests and all 215 unit tests. After giving both boards the same explicit id, [native passed 1,026 Karma cases](logs/r3/native-id-karma.txt) and [hooks passed 1,025](logs/r3/hooks-id-karma.txt). [Native rebuild](logs/native-id-suite.txt) and [hooks rebuild](logs/hooks-id-suite.txt) each reproduced all three bundles byte for byte.

R2 failed on both. The unconnected build [failed both pixel tests](logs/r3/no-fill.txt). Chromium 154 with WebGL 2 produced identical samples on [native](logs/r3/n-gl-gate.txt) and [hooks](logs/r3/h-gl-gate.txt). The first ten centres of the front-facing tiles were fixed for both cameras, with default walls. The solid and plane matched exactly. On the graph 18 of 20 points were within 16, giving 58 of 60 overall. At camera (0.72, 0.83) the maximum difference was 77. At (1.21, 0.67) it was 136. The same graph tile at index 7 failed both times. Switching worked throughout the 10 cycles.

A separate diagnostic removing only the axes matched all 60 exactly. The axis intersects the sampled centres. Native depth order puts it below one tile, while the required layer places it above every tile in WebGL. Clipping or moving the line would change the specified placement of marks. This is a limitation of the design at this stage. It rules out automatic switching on both variants.

A [separate check of the axis order](logs/r3/axis/order.txt) found the x-axis between faces 6 and 7 at both cameras. The [saved pixels](logs/r3/axis/screens.txt) confirm the measured colours. With the line in front of both faces, face 7 misses by 77 and 136. If both opaque fills completely covered the line, the recorded fill colours predict errors of 107 and 147 on face 6. One global placement cannot reproduce both orders. A [review brief](AXIS-REVIEW.md) asks for an independent challenge and simpler alternatives. The two additional poses are checks of geometry only.

### Updated port

The two variants include the port through `85c7856a6` at the new common merge `50ecc3f37`. This adds cleanup on direct container removal and a core test for the surface warning. The warning already named all four operations here, so its extra description of the board renderer stayed. Neither branch changed core sources in this merge. The [native](logs/r3/native-same.txt) and [hooks](logs/r3/hooks-same.txt) R1 inputs matched complete fresh builds. Both [native canvas](logs/r1-native/3canvas.jsonl) and [hooks canvas](logs/r1-hooks/3canvas.jsonl) matched 508 states. [Repeated callback counts on record](logs/r3/record2-calls.jsonl) are unchanged.

R4 on [native](logs/r3/native-final-size.json) and [hooks](logs/r3/hooks-final-size.json) gives the same counts as before. Totals from the updated snapshot are separate for [native](logs/r3/native-final-base-size.json) and [hooks](logs/r3/hooks-final-base-size.json).

The [native build and tests](logs/native-final-suite.txt) passed all 1,027 Karma cases. The [hooks build and tests](logs/hooks-final-suite.txt) passed 1,026. Both passed lint, five Node tests and 215 extension unit tests. [Native](logs/r1-native/2svg.jsonl) and [hooks](logs/r1-hooks/2svg.jsonl) matched 2,633 SVG states and call order in 2D. R2 on [native](logs/r3/native-final-pixels.txt) and [hooks](logs/r3/hooks-final-pixels.txt) repeated every original channel value and both failures.

R1 passed in all four modes on [native](logs/r1-native/) and [hooks](logs/r1-hooks/). The four result tables were identical to their corresponding base runs, with no identifier or picture changes and no 2D call changes. [Native](logs/r3/native-final-browser.txt) and [hooks](logs/r3/hooks-final-browser.txt) passed all 179 required browser tests each without skips. Both point label assertions passed.

### Fault plan for R3

The trials use the same fixed pair of commits throughout, `2fde6a0e6` and `8753a2ff1`. The later warning test and extension cleanup are outside this comparison. These changes are fixed before inspecting the tests for this package. [Plant one at a time](logs/r3/plant.py) to the same producer in both variants and rebuild. Count a failure of the core suites separately from a change visible only to the scene comparisons.

| Case | Single fault |
|---|---|
| 1 | Offset one x value of the first face in the record. |
| 2 | Keep an earlier fill colour after an attribute edit. |
| 3 | Treat every face as fully opaque. |
| 4 | Use original vertex positions instead of the transformed positions. |
| 5 | Interchange two depth values in the face depth calculation in `face3d.js`. |
| 6 | Keep the first camera after rotating the view. |
| 7 | Drop one back wall from the record. |
| 8 | Retain an entry when a face is removed. |
| 9 | Write NaN in one recorded corner. |
| 10 | Keep the revision number fixed after changes. |

### Results for R3

These results use the original comparison tool. The [second trial](#second-fault-trial) includes the extended comparisons. The 2D controls for opacity ([SVG](logs/r3-native-fault-3/2svg.jsonl), [canvas](logs/r3-native-fault-3/2canvas.jsonl)) and the missing wall ([SVG](logs/r3-native-fault-7/2svg.jsonl), [canvas](logs/r3-native-fault-7/2canvas.jsonl)) matched their respective baseline tables byte for byte. Each table has 350 rows, including 343 runnable SVG or 342 runnable canvas examples. The missing-wall runs retained complete tables and summaries, but their process exit codes were lost on disconnection.

Each link contains the edit, build summary, Node and Karma output for one clean checkout with one error. The numbers in parentheses count failing core tests. A dash means that core tests already caught the error.

| Fault | Native core | Only pictures | Hooks core | Only pictures |
|---|---|---|---|---|
| 1. Corner | [Yes (2)](logs/r3/faults/native-fault-1/) | — | [Yes (3)](logs/r3/faults/hooks-fault-1/) | — |
| 2. Colour | [Yes (2)](logs/r3/faults/native-fault-2/) | — | [Yes (3)](logs/r3/faults/hooks-fault-2/) | — |
| 3. Opacity | [No](logs/r3/faults/native-fault-3/) | [Yes](logs/r3-native-fault-3/) | [Yes (2)](logs/r3/faults/hooks-fault-3/) | — |
| 4. Transform | [Yes (2)](logs/r3/faults/native-fault-4/) | — | [Yes (3)](logs/r3/faults/hooks-fault-4/) | — |
| 5. Depth | [Yes (2)](logs/r3/faults/native-fault-5/) | — | [Yes (2)](logs/r3/faults/hooks-fault-5/) | — |
| 6. Camera | [Yes (7)](logs/r3/faults/native-fault-6/) | — | [Yes (7)](logs/r3/faults/hooks-fault-6/) | — |
| 7. Wall | [No](logs/r3/faults/native-fault-7/) | [No](logs/r3-native-fault-7/) | [Yes (1)](logs/r3/faults/hooks-fault-7/) | — |
| 8. Removal | [Yes (1)](logs/r3/faults/native-fault-8/) | — | [Yes (1)](logs/r3/faults/hooks-fault-8/) | — |
| 9. NaN | [Yes (3)](logs/r3/faults/native-fault-9/) | — | [Yes (4)](logs/r3/faults/hooks-fault-9/) | — |
| 10. Revision | [Yes (1)](logs/r3/faults/native-fault-10/) | — | [Yes (1)](logs/r3/faults/hooks-fault-10/) | — |

### Second fault trial

Each trial uses a separate detached checkout of the current branch with the expanded canvas test copied into the test directory. The ten edits remain the same. A clean control compares built core bytes to the original branch. The [native control](logs/native-repeat-clean-karma.txt) passed [1,028 Karma and 5 Node tests](logs/native-repeat-clean-suite.txt). The [hooks control](logs/hooks-repeat-clean-karma.txt) passed [1,027 Karma and 5 Node tests](logs/hooks-repeat-clean-suite.txt). Both built core files matched the originals byte for byte.

The [updated inventory](logs/r3/expanded/) finds 58 private names in record and 60 on each drawing branch. Only the explicit projected point guard replaces a method on the two drawing branches, even after mounting the scene. Of the four extra name matches compared with port, `_paint`, `_depth` and `items` are names used by the extension on its own objects. The fourth is an actual call to `view._setExternalFills(false)` during release.

The finite-depth diagnostic now fails on both branches. The new [native canvas check](logs/r3/expanded/native-repeat-finite-karma.txt) identifies the reversed colour at both cameras after [exchanging two finite depths](logs/r3/expanded/native-repeat-finite-diff.txt). It is the only failure among 1,028 tests. On hooks the [same edit](logs/r3/expanded/hooks-repeat-finite-diff.txt) still [fails two record checks](logs/r3/expanded/hooks-repeat-finite-karma.txt). Both Node suites passed. After restoring the edits each build matched its original core byte for byte. The ten selected changes below remain unchanged.

All 20 repeated core trials finished. The ten faults were detected in 8 of 10 cases on native and 10 of 10 on hooks. The 5 Node cases always passed. The extra canvas test now catches the depth error on native even when all coordinates remain finite. After restoring both checkouts [all six rebuilt bundles](logs/r3/expanded/restored.txt) matched the original builds. The two missed faults on native went on to picture comparisons.

Expanded R1 passed on record, native and hooks. All twelve tables are byte-for-byte identical to their baseline tables, including all setup failures and matching error entries. Each branch covered 8,439 states and 535 drags. On native, ignoring opacity changed every runnable 3D example in both modes and left both sets of 2D calls and pictures intact.

### Expanded R1 and R3 comparisons

Each table comes from the same comparison tool at `1892e583f` in Chromium 158 against base-2. Only the two fault copies introduce deliberate changes. Both 2D modes include the order of calls. The error column counts individual entries that agree on both sides. Each link includes every example, including setup failures.

| Branch or fault | Mode | Ran | States | Changed | Only ids | Errors |
|---|---|---:|---:|---:|---:|---:|
| record | [3svg](logs/wide-record/3svg.jsonl) | 59 | 1,075 | 0 | 0 | 0 |
| native | [3svg](logs/wide-native/3svg.jsonl) | 59 | 1,075 | 0 | 0 | 0 |
| hooks | [3svg](logs/wide-hooks/3svg.jsonl) | 59 | 1,075 | 0 | 0 | 0 |
| Native, opacity ignored | [3svg](logs/r3-native-repeat-3/3svg.jsonl) | 59 | 1,075 | 59 | 0 | 0 |
| Native, missing wall | [3svg](logs/r3-native-repeat-7/3svg.jsonl) | 59 | 1,075 | 0 | 0 | 0 |
| record | [3canvas](logs/wide-record/3canvas.jsonl) | 59 | 957 | 0 | 0 | 0 |
| native | [3canvas](logs/wide-native/3canvas.jsonl) | 59 | 957 | 0 | 0 | 0 |
| hooks | [3canvas](logs/wide-hooks/3canvas.jsonl) | 59 | 957 | 0 | 0 | 0 |
| Native, opacity ignored | [3canvas](logs/r3-native-repeat-3/3canvas.jsonl) | 59 | 957 | 59 | 0 | 0 |
| Native, missing wall | [3canvas](logs/r3-native-repeat-7/3canvas.jsonl) | 59 | 957 | 0 | 0 | 0 |
| record | [2svg](logs/wide-record/2svg.jsonl) | 343 | 3,551 | 0 | 0 | 5 |
| native | [2svg](logs/wide-native/2svg.jsonl) | 343 | 3,551 | 0 | 0 | 5 |
| hooks | [2svg](logs/wide-hooks/2svg.jsonl) | 343 | 3,551 | 0 | 0 | 5 |
| Native, opacity ignored | [2svg](logs/r3-native-repeat-3/2svg.jsonl) | 343 | 3,551 | 0 | 0 | 5 |
| Native, missing wall | [2svg](logs/r3-native-repeat-7/2svg.jsonl) | 343 | 3,551 | 0 | 0 | 5 |
| record | [2canvas](logs/wide-record/2canvas.jsonl) | 342 | 2,856 | 0 | 0 | 5 |
| native | [2canvas](logs/wide-native/2canvas.jsonl) | 342 | 2,856 | 0 | 0 | 5 |
| hooks | [2canvas](logs/wide-hooks/2canvas.jsonl) | 342 | 2,856 | 0 | 0 | 5 |
| Native, opacity ignored | [2canvas](logs/r3-native-repeat-3/2canvas.jsonl) | 342 | 2,856 | 0 | 0 | 5 |
| Native, missing wall | [2canvas](logs/r3-native-repeat-7/2canvas.jsonl) | 342 | 2,856 | 0 | 0 | 5 |

The missing-wall fault left all four comparison tables byte-for-byte unchanged. The omission affects the wall list for an external painter, while these examples use the default renderer. Hooks caught this with a dummy painter. Native missed it in both columns. The recommendation still favours hooks on test coverage. Neither variant qualifies for automatic selection because the R2 axis check failed.

### Expanded R3 counts

The number in parentheses counts failing core tests. Picture comparisons cover the errors the core tests missed. A dash means the core tests already caught the error.

| Fault | Native core | Only pictures | Hooks core | Only pictures |
|---|---|---|---|---|
| 1. Corner | [Yes (2)](logs/r3/repeat/native-repeat-1/) | — | [Yes (3)](logs/r3/repeat/hooks-repeat-1/) | — |
| 2. Colour | [Yes (2)](logs/r3/repeat/native-repeat-2/) | — | [Yes (3)](logs/r3/repeat/hooks-repeat-2/) | — |
| 3. Opacity | [No](logs/r3/repeat/native-repeat-3/) | [Yes](logs/r3-native-repeat-3/) | [Yes (2)](logs/r3/repeat/hooks-repeat-3/) | — |
| 4. Transform | [Yes (2)](logs/r3/repeat/native-repeat-4/) | — | [Yes (3)](logs/r3/repeat/hooks-repeat-4/) | — |
| 5. Depth | [Yes (3)](logs/r3/repeat/native-repeat-5/) | — | [Yes (2)](logs/r3/repeat/hooks-repeat-5/) | — |
| 6. Camera | [Yes (7)](logs/r3/repeat/native-repeat-6/) | — | [Yes (7)](logs/r3/repeat/hooks-repeat-6/) | — |
| 7. Wall | [No](logs/r3/repeat/native-repeat-7/) | [No](logs/r3-native-repeat-7/) | [Yes (1)](logs/r3/repeat/hooks-repeat-7/) | — |
| 8. Removal | [Yes (1)](logs/r3/repeat/native-repeat-8/) | — | [Yes (1)](logs/r3/repeat/hooks-repeat-8/) | — |
| 9. NaN | [Yes (4)](logs/r3/repeat/native-repeat-9/) | — | [Yes (4)](logs/r3/repeat/hooks-repeat-9/) | — |
| 10. Revision | [Yes (1)](logs/r3/repeat/native-repeat-10/) | — | [Yes (1)](logs/r3/repeat/hooks-repeat-10/) | — |

## Decisions

The second snapshot was published before work on the two painters. The port was still claimed by its own session at this checkpoint. Its active branch was left untouched.

The first live face triggers the polyhedron's sampling before projection. A reference through face zero still reaches the same transform stack. The solid owns it and applies it even when that face has left the view. Shared tile logic uses the mean height of the transformed corners. The face record retains the exact resolved CSS colour and a separate opacity to preserve SVG spelling and shader precision. It stores corners per face in winding order, including the homogeneous coordinate. Read-only snapshots compare actual published values and remain usable after a later update. Points and segments do not make filled faces.

[Callback counts](logs/r3/record-calls.jsonl) from the [measurement script](logs/r3/calls.cjs) cover a two-by-two shaded graph and a two-face solid. Use `node calls.cjs base record` with built sibling checkouts. After creation each update, camera change and full update called height 9 times, vertex 1 time, colour 2 times and opacity 2 times on both renderers in both builds. Reading the record twice added no calls. During creation the shared mesh sampled height 27 times and vertex 3 times, down from 36 and 4. Colour and opacity each ran 4 times on SVG and twice on canvas in both builds.

On the second snapshot I repeated the callback measurement [immediately](logs/r3/painter-calls.jsonl) and [with a live context](logs/r3/active-calls.jsonl). The [live script](logs/r3/active-calls.cjs) requires a layer and submitted batches. The unconnected build [failed this control](logs/r3/no-active.txt). On SVG and canvas, the counts with WebGL 2 and five submitted groups matched those of the record alone at every stage. Neither painter made extra calls in this example.

I used the published port `f5a55968e`, whose picture API was already present. Both experiments include the same record and port merge `8eadfa5f2` for size comparisons. Six files conflicted. The resolution uses the public camera for the later renderer's size cache and wall calculations, keeps explicit occlusion and retains the later arrow corrections. Four newer tests for native curves, lines or points now call the explicit occlusion API. They still check head routing, dashes, overlay-only motion and highlighting with their original assertions. The warning for a native surface mentions the unavailable operations.

The [updated common build](logs/joint2-suite.txt) passed both style checks, Node and unit tests. Four overlapping renderer edits in the second merge use the port version throughout. The two painter branches combine its arrow placement with their own handoff in the layer imports. The WebGL canvas starts before native faces in layer 12, moving down for lower visible point or text layers. Convex faces use a triangle fan. Equal opacity within one set shares a draw batch. Refusal removes the batches. No step to clip marks is included.

The core suites found **8 of 10** errors on native and **10 of 10** on hooks. The decision favours hooks by the first column. The missing wall and ignored opacity both escaped native. All 20 runs passed the Node suite. Each failing case was detected by Karma. Both worktrees were restored and their rebuilt core files matched the current branches byte for byte.

The opacity fault passed all core tests on native, yet changed [every runnable 3D SVG example](logs/r3-native-fault-3/3svg.jsonl). The same error changed all 59 [3D canvas pictures](logs/r3-native-fault-3/3canvas.jsonl) too. Both the independent painter and the SVG reconstruction caught it on hooks.

The original depth fault exchanged the first two depths even when one was invalid. Native caught that through missing-data tests for NaN and Infinity. As a separate diagnostic I [restricted the exchange](logs/r3/finite/native-diff.txt) to two finite depths. [Native](logs/r3/finite/native-karma.txt) missed it. [Hooks](logs/r3/finite/hooks-karma.txt) still caught it twice. The table preserves the original trial. The diagnostic changed all 59 [SVG](logs/r3-native-finite-depth/3svg.jsonl) and [canvas](logs/r3-native-finite-depth/3canvas.jsonl) pictures. The dummy painter also caught a missing tiled wall, which passed the native tests and matched all 59 [SVG](logs/r3-native-fault-7/3svg.jsonl) and [canvas](logs/r3-native-fault-7/3canvas.jsonl) pictures. The wall list is handed to the external painter. The native renderer reads its face records directly.

## Failures

The first full run on each painter failed only in the new SVG equivalence test. When an earlier test left the first board id in use, the two runs received [different random identifiers on native](logs/r3/native-v2-karma.txt) and [on hooks](logs/r3/hooks-v2-karma.txt). The isolated checks had both received the first free id. Commits `2fde6a0e6` and `8753a2ff1` give the two runs the same input id. The assertion still compares the entire SVG as text, without replacing any identifiers.

In the [first integration](logs/r3/joint-surface.txt) two of 36 checks failed because removing the point creator wrapper restored the core subscript parser. The updated port requests literal labels explicitly in both cases with `parse: false`. Both expected strings are unchanged. The default parsing behaviour has changed for a page that depended on this wrapper.

[Without a painter](logs/r3/h-gl-before.txt) the centre test failed on activation. With it, [the first comparison](logs/r3/n-gl-pixels.txt) exceeded the 16-unit limit at two of 60 samples. In the [paint order trace](logs/r3/r2-probe.txt) the x-axis occurred before face 7 of the graph. Its stroke stays above the whole WebGL layer. Screenshots at the first camera show [SVG](logs/r3/trace-native-0.72.png) and [WebGL](logs/r3/trace-webgl-0.72.png). The second shows [SVG](logs/r3/trace-native-1.21.png) and [WebGL](logs/r3/trace-webgl-1.21.png).

At `0ee0f1770` a [full run](logs/r3/r3-rows-karma.txt) passed 957 of 958 cases. A function may return false for a missing vertex. The record tried to copy that value as an array. I interrupted the two incomplete comparisons at 14 and 15 pairs to keep builds separate. The existing test and a new recovery test [both reproduced it](logs/r3/r3-gap-before.txt). The repair keeps the missing value for the projection's existing depth check and leaves out the invalid face. [Focused rerun](logs/r3/r3-gap-ok.txt). No original expectation changed.

## What works and how to try it

For the handoff, build core, GL3D and scene, then run `node --test extensions/surface/test/gates/face-fills.mjs` in the browser test environment. It checks the composed picture and separately prints the diagnostic. To try the WebGL path, load both core and GL3D and pass `{fills: "webgl"}` as the last argument of `b.create("view3d", parents, options)`. Change the face colour in the example. Add an opaque sphere to see the native paths return and remove it to hand the view back again.

Build the three bundles. Run the following in a page loading the built core with a 500 × 500 div named `box`. Inspect the two revisions, the world coordinates and the back walls in the console.

```js
const b = JXG.JSXGraph.initBoard('box', {boundingbox: [-5, 5, 5, -5]});
const v = b.create('view3d', [[-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]]);
const p = v.create('polyhedron3d', [
    [[0, 0, 0], [1, 0, 0], [0, 1, 1]], [[0, 1, 2]]
]);
const before = p.faceSet();
p.faces[0].setAttribute({fillColor: '#0066aa'});
console.log(before, p.faceSet(), v.faceSets());
```

## Third R4 at 111698e17, 3e7aa6720 and fd7df323e

R4 passed. The merge keeps the migrated arrow assertions and all renderer changes except the former board wrapper. Ordinary fills still differ from the port in four extension files (+106/−2) in each variant.

| Design | Reference | Core files | Added | Removed | Core bytes | From base-3 |
|---|---|---:|---:|---:|---:|---|
| [Record](logs/r4/record-third.json) | gates 08bc9bf44 | 5 | 297 | 213 | 1,017,911 | [total](logs/r4/record-third-base.json) |
| [Native](logs/r4/native-third.json) | combined control | 4 | 130 | 27 | 1,026,818 | [total](logs/r4/native-third-base.json) |
| [Hooks](logs/r4/hooks-third.json) | combined control | 3 | 106 | 0 | 1,026,723 | [total](logs/r4/hooks-third-base.json) |

The local control f9ecaba5e merges the previous joint tree 50ecc3f37 with 24792d42d, using the updated port versions of layer.js and bundles.browser.js. Its source and tests are unchanged from the previous control. Its extension matches the new port. The [control build, both style checks, 5 Node and 215 unit tests](logs/joint3-suite.txt) passed. The record diff against the current tools also contains the changes in seven test and tool files absent from downstream revisions. Those files do not affect the core counts.

## Third method checks

The [record](logs/r4/record-methods.json) matches the base with 10 changes at load, 2 at first use, 1 on explicit point occlusion and 3 on the scene board. [Native](logs/r4/native-methods.json) and [hooks](logs/r4/hooks-methods.json) match the port with 0/0/1/0. The projected point setter changes only after the explicit request.

## Third branch checks

All completed builds and both style checks passed. Each row uses the tests in that branch. Separate isolated trials add the later canvas regression from the tools branch.

| Build | Karma | Node | Unit | Required browser |
|---|---:|---:|---:|---:|
| [record](logs/record-3-suite.txt) | [985](logs/record-3-karma.txt) | [5](logs/record-3-node.txt) | [215](logs/record-3-unit.txt) | [183](logs/record-3-browser.txt) |
| [native](logs/native-3-suite.txt) | [1027](logs/native-3-karma.txt) | [5](logs/native-3-node.txt) | [215](logs/native-3-unit.txt) | [184](logs/native-3-browser.txt) |
| [hooks](logs/hooks-3-suite.txt) | [1026](logs/hooks-3-karma.txt) | [5](logs/hooks-3-node.txt) | [215](logs/hooks-3-unit.txt) | [184](logs/hooks-3-browser.txt) |

## Third fault controls

A fresh build matched the tested core bundle before planting any fault. Both variants use the same expanded canvas test in this comparison.

| Design | Karma | Node | Build summary |
|---|---:|---:|---|
| native | [1028](logs/native-third-clean-karma.txt) | [5](logs/native-third-clean-node.txt) | [Build](logs/native-third-clean-suite.txt) |
| hooks | [1027](logs/hooks-third-clean-karma.txt) | [5](logs/hooks-third-clean-node.txt) | [Build](logs/hooks-third-clean-suite.txt) |

## Third R3 trials

Each row compares an isolated change at the same location on both designs. Counts in parentheses give failed tests. Tests include the expanded canvas case from 08bc9bf44 on both branches. New picture comparisons are needed only when no core test detects a fault. The number of Node cases is five for every trial.

| Fault | Native core | Only pictures | Hooks core | Only pictures |
|---|---|---|---|---|
| 1. Corner | [Yes (2)](logs/r3/third/native-third-1/) | — | [Yes (3)](logs/r3/third/hooks-third-1/) | — |
| 2. Colour | [Yes (2)](logs/r3/third/native-third-2/) | — | [Yes (3)](logs/r3/third/hooks-third-2/) | — |
| 3. Opacity | [No](logs/r3/third/native-third-3/) | [Yes](logs/third-native-third-3/) | [Yes (2)](logs/r3/third/hooks-third-3/) | — |
| 4. Transform | [Yes (2)](logs/r3/third/native-third-4/) | — | [Yes (3)](logs/r3/third/hooks-third-4/) | — |
| 5. Depth | [Yes (3)](logs/r3/third/native-third-5/) | — | [Yes (2)](logs/r3/third/hooks-third-5/) | — |
| 6. Camera | [Yes (7)](logs/r3/third/native-third-6/) | — | [Yes (7)](logs/r3/third/hooks-third-6/) | — |
| 7. Wall | [No](logs/r3/third/native-third-7/) | [No](logs/third-native-third-7/) | [Yes (1)](logs/r3/third/hooks-third-7/) | — |
| 8. Removal | [Yes (1)](logs/r3/third/native-third-8/) | — | [Yes (1)](logs/r3/third/hooks-third-8/) | — |
| 9. NaN | [Yes (4)](logs/r3/third/native-third-9/) | — | [Yes (4)](logs/r3/third/hooks-third-9/) | — |
| 10. Revision | [Yes (1)](logs/r3/third/native-third-10/) | — | [Yes (1)](logs/r3/third/hooks-third-10/) | — |

## Third R3 core result

All 20 deliberate changes built. Core caught eight of ten on native and ten on hooks. Each ran 5 Node tests and either 1,028 or 1,027 Karma cases. Native missed ignored opacity and a lost wall. The picture runs use untouched copies of those two failing implementations. All three bundles matched after restoring and rebuilding [native](logs/r3/third/restored-third-native.sha) and [hooks](logs/r3/third/restored-third-hooks.sha).

## Third R2 comparison

R2 failed. The ten refusal and recovery cycles passed as part of the branch Karma tests. Chromium 154 with WebGL 2 still gave two graph samples above the 16-level limit. Only the diagnostic removes the axes. The regular test retains the default walls and axes.

| Design | Within 16 | Camera one maximum | Camera two maximum | Exact without axes |
|---|---:|---:|---:|---:|
| [native 3e7aa6720](logs/native-3-r2.txt) | 58/60 | 77 | 136 | 60/60 |
| [hooks fd7df323e](logs/hooks-3-r2.txt) | 58/60 | 77 | 136 | 60/60 |

The [axis review](AXIS-REVIEW.md) separates these results from the [crossing line](AXIS-CROSSING.md). Automatic fill selection is excluded.

## Third R1 and R3 comparisons

Comparisons used the third base 24792d42d and tools 08bc9bf44 with Chromium 158. The two 2D modes include the order of calls. Errors count steps with the same error on both sides. Each table includes setup failures. Only the two fault copies contain deliberate changes.

| Run | Mode | Ran | States | Drags | Changed | Only ids | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| record | [3svg](logs/third-record/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| record | [3canvas](logs/third-record/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| record | [2svg](logs/third-record/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| record | [2canvas](logs/third-record/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| native | [3svg](logs/third-native/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| native | [3canvas](logs/third-native/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| native | [2svg](logs/third-native/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| native | [2canvas](logs/third-native/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| hooks | [3svg](logs/third-hooks/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| hooks | [3canvas](logs/third-hooks/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| hooks | [2svg](logs/third-hooks/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| hooks | [2canvas](logs/third-hooks/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| Native opacity fault | [3svg](logs/third-native-third-3/3svg.jsonl) | 59/61 | 1,075 | 36 | 59 | 0 | 0 |
| Native opacity fault | [3canvas](logs/third-native-third-3/3canvas.jsonl) | 59/61 | 957 | 36 | 59 | 0 | 0 |
| Native opacity fault | [2svg](logs/third-native-third-3/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| Native opacity fault | [2canvas](logs/third-native-third-3/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| Native wall fault | [3svg](logs/third-native-third-7/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| Native wall fault | [3canvas](logs/third-native-third-7/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| Native wall fault | [2svg](logs/third-native-third-7/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| Native wall fault | [2canvas](logs/third-native-third-7/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |

## Missing wall in the third comparison

The missing-wall change passed all core checks on native and produced no picture or 2D call differences across 8,439 states. The external painter receives an incomplete list, while the gate examples use native drawing. The dummy painter in the hooks design caught it in a core test.

## Third R3 picture result

Ignoring opacity changed all 59 runnable 3D examples in SVG and canvas, although none of the native core tests failed. Neither 2D comparison changed. Omitting an external wall escaped both native core tests and the full picture comparison. Hooks caught both changes. Core detection favours hooks by two of ten. R3 passed as a measurement on both designs.

## Final verdict

The record and both drawing branches passed R1. Each reproduced the 8,439 states and 535 drags from the base. R2 failed the visible-axis comparison for both designs, with the same colours in both branches. R3 and R4 favour hooks in this experiment. Its core tests detected two additional faults and its core changes relative to the joint control were smaller. It still needs a solution for front and rear strokes before ordinary fills can be recommended.
