# 1. Gates

State: done

Session: s-232334-24594

Updated: 2026-12-24 18:24:03 UTC

Branch and revision: proto/gates 08bc9bf44

Next action: None. Both runs matched in all five modes, all six controls passed and the core suite passed.

## Gates

| Gate | State | Evidence |
|---|---|---|
| G1 | Passed | [Two comparisons per mode](#repeat-checks). No changed pictures, identifiers or calls. |
| G2 | Passed | [Colour](logs/g2/colour.jsonl), [call](logs/g2/call.jsonl), [lost node](logs/g2/node.jsonl), [renumbering](logs/g2/number.jsonl) |
| G3 | Passed | [953 Karma cases](logs/gates-karma.txt), [three planted failures](logs/g3-fault.txt), [clean rerun](logs/g3-fixed.txt) |

The colour edit changed the two sphere scenes and left both point controls alone. Extra redraw calls changed only the call records in all four scenes. Dropping a node changed the two point pictures and prevented both spheres from being created. Moving the initial object counter changed only identifiers in all four cases. The first three commands exited with code 1 and the counter control exited with 0. After pinning the 2D rasterizer the [four repeats](logs/g2b/) produced identical rows. A fifth control dropped the circle path from the canvas point renderer. The tool reported changes at [all five drawing steps](logs/g2b/drop-circle.jsonl).

The [inventory](logs/g1/identity.json) found 4 changed methods on the view prototype, 6 changed creators, then `board.updateRenderer` and `renderer.dumpToDataURI`. Three of the changed prototype methods were also visible on the existing view. These count once each. A separate explicit occlusion call guarded the projected point's attribute setter. The [source inventory](logs/g1/fields.json) identifies 38 implementation names, including the typed pixel fields and the depth row used when arranging back walls. This list is a static check of known dependencies. It can miss dynamic property names.

## Repeat checks

Each row gives the counts for one run. The two result files were identical, including every error. All comparisons used the same Chromium 158 binary on both sides. The 3D picture comparisons ran without tracing. The extra SVG runs recorded method and drawing order. Both 2D modes included tracing.

| Mode | Ran | States | Drags | Matched errors | Tables |
|---|---:|---:|---:|---:|---|
| 3D SVG | 59/61 | 626 | 36 | 0 | [First](logs/g1a/3svg.jsonl) · [Second](logs/g1b/3svg.jsonl) |
| 3D canvas | 59/61 | 508 | 36 | 0 | [First](logs/stable-a/3canvas.jsonl) · [Second](logs/stable-b/3canvas.jsonl) |
| 2D SVG with calls | 343/350 | 2,633 | 232 | 2 | [First](logs/g1a/2svg.jsonl) · [Second](logs/g1b/2svg.jsonl) |
| 2D canvas with calls | 342/350 | 1,941 | 231 | 2 | [First](logs/g1a/2canvas.jsonl) · [Second](logs/g1b/2canvas.jsonl) |
| 3D SVG with calls | 59/61 | 626 | 36 | 0 | [First](logs/g1a/3calls.jsonl) · [Second](logs/g1b/3calls.jsonl) |

Two 3D scripts read a missing field in the intersection of two spheres and trackball pages. In 2D, composition created no board. Four examples from `jxg.js`, one SVG form example and the monochrome theme also failed at setup. The canvas renderer leaves the render node of `ForeignObject` null, so its example at line 417 also stopped at setup. See the [2D SVG details](logs/g1a/2svg-summary.txt) and [2D canvas details](logs/g1a/2canvas-summary.txt). No unstable example was removed.

## Second snapshot

At `dd6eca56e` G3 [passed 979 cases](logs/gates2-karma.txt) and the [build, styles and non-browser tests](logs/gates2-suite.txt) passed. G2 [passed all four controls](logs/g2c/). The colour edit affected the two sphere pictures only. A new call changed four traces without changing pictures. The missing node broke the two sphere setups and changed the point pictures. Shifting the initial counter affected identifiers alone in all four examples. G1 with the original comparison tool is incomplete. The [first 3D SVG comparison](logs/g1c/3svg.jsonl) and [first 3D canvas comparison](logs/g1c/3canvas.jsonl) each matched all 59 runnable scenes. The same two examples needed form inputs. The [2D SVG pass with tracing](logs/g1c/2svg.jsonl) matched 343 examples and 2,633 states. The same two steps recorded errors. The [2D canvas pass](logs/g1c/2canvas.jsonl) preserved the pictures and calls of 342 runnable examples across 1,941 states. The [extra trace](logs/g1c/3calls.jsonl) matched across 59 runnable scenes in 3D. The second [3D SVG](logs/g1d/3svg.jsonl) and [3D canvas](logs/g1d/3canvas.jsonl) passes matched the first tables byte for byte. The [second 2D SVG trace](logs/g1d/2svg.jsonl) also matched its first table byte for byte, including the seven setup failures and two errors during the run. The second 2D canvas run and 3D call trace have no complete tables. The expanded checks are still due.

## Decisions

Each pair uses two fresh pages in the same browser. The base supplies the examples for both pages. The trace includes coordinate methods and canvas drawing methods. It records a running order hash and method counts for each state. Setup failures outside the example, including timeouts, fail the comparison even if both sides fail the same way.

The canvas point uses a flat fill so that its centre has a known colour. The SVG test checks the path data exactly against the live curve, including whitespace. It checks the initial command after trimming leading spaces.

## Failures

On 2D canvas, hiding elements in `src/base/board.js:7653` gave different pictures with the same calls. I stopped that pass after 15 complete pairs to isolate it. In [five repeated pairs](logs/noisy/normal.jsonl) 51,091 pixels differed every time. With accelerated 2D canvas disabled for both pages [five pairs matched exactly](logs/noisy/cpu.jsonl). See the [RGB counts](logs/noisy/measurements.txt) and [final regression check](logs/noisy/final.jsonl). The program now selects the software 2D rasterizer for all canvas comparisons. All states and exact image comparisons are retained. The two new 3D runs in the table supersede the earlier [first](logs/g1a/3canvas.jsonl) and [second](logs/g1b/3canvas.jsonl) passes. The original passes also matched. Two jobs continued through a shell reconnection. Their final summaries and full row counts were verified directly.

Every 2D pass recorded identical errors in `src/base/chart.js:1194` while reading visibility and `src/base/transformation.js:1329` during removal. Neither was dropped.

The first draft assumed a solid default point and no whitespace before the first path command. The core uses a radial gradient on a 3D point and emits a space before the move command. The three final cases detected blackening all exported colours and suppressing circles in a temporary canvas renderer.

## What works and how to try it

Build both checkouts first. Set `NODE_PATH` to the directory containing Playwright. Set `CHROMIUM` to a local executable if needed. From the tools worktree run the following checks with the browser lock held. The paths assume sibling worktrees.

```sh
npm run gates -- --base ../base --head . --out ../out/compare
node test/gates/scenes.cjs --base ../base --head . --dim 3 --calls 1 --out ../out/trace.jsonl
node test/gates/plant.cjs ../base ../out/controls
for mode in colour call node number
do
    node test/gates/scenes.cjs --base ../out/controls/same --head ../out/controls/$mode --core jsxgraphsrc.js --calls 1 --only 3d/sphere3d.js,3d/point3d.js:523,src/base/point.js:342
done
```

The [command check](logs/g1/command.txt) used one point example in SVG and canvas before committing the runner. The full comparisons use the same scene program in separate jobs. Each row with different content gives the first difference. For 2D, a call change alone also fails. To list 3D call changes separately, use the second command.

Run `make core gl3d scene` and `npx karma start karma/karma.conf.js --single-run`. The three new cases exercise a circle exported with its attributes, a curve exported after rotation and a point that moves and hides on canvas.

## Expanded checks on the second base

The revised comparison at `e0d0cb477` is ready for the port and drawing branches. Run the tools from this revision with both paths pointing to fresh builds. The tool now exercises author objects late in creation order, pointer and keyboard turns, hover, colour through a parent, removal of elements and views, disposal of the board, console output and page errors. The hide step keeps the view on screen. Tracing includes event listeners. Both [entry points](logs/check2/stale.txt) [reject](logs/check2/stale-command.txt) a newer source file before opening the browser.

In three polyhedron examples each, the previous tool missed [failed recolouring](logs/check2/old-attrface.jsonl) and [nodes left in the page](logs/check2/old-facenode.jsonl). With the new tool the [colour step](logs/check2/wide-attrface.jsonl) and [removal steps](logs/check2/wide-facenode.jsonl) each expose all three faults even without consulting the calls. The [canvas test](logs/check2/karma-clean.txt) uses two opposite views of opaque red and blue faces. The old spot must become transparent over the white page. [Wrong order](logs/check2/karma-canvasorder.txt), [no faces](logs/check2/karma-canvasfaces.txt) and [no clearing](logs/check2/karma-noclear.txt) each fail.

The [table](logs/check2/command.txt) and [source locations](logs/check2/command/inventory.json) separate 56 matches for private names from 80 other instance fields. The names come from the core sources of the checkout under test. Matching names can include unrelated receivers, and values of dynamic keys are unknown. A [fixture](logs/check2/after-fields.txt) includes a tagged name, five underscored names and three unmarked camera fields. The [old list](logs/check2/before-fields.txt) found just the tagged one. The inventory includes `el._X` in occlusion. The [scene observation](logs/check2/identity.json) follows a new board from view creation to the end of mounting. The scene changes the pointer release handler. The board and renderer changes on this second board are repeats of the two already seen at first use.

G3 passed with [980 Karma tests](logs/wide-clean-karma.txt) in Chromium 154. Both style checks, the [build, 5 core Node and 215 extension unit tests](logs/wide-clean-suite.txt) passed. Under Chromium 158, the [renumbering control](logs/check2/wide-number.jsonl) classified three as identifiers only and reported a spurious picture difference in one sphere example after removal. Its gradient reference still includes the old object number. This is a comparison failure at `e0d0cb477`.

At `1892e583f`, a URL ending in `_gradient` follows the identifier of the surviving shape if the definition has disappeared. The [single-scene reproduction](logs/check2/gradient.jsonl) has a gradient URL on an ellipse with the same identifier stem. The new test [failed before](logs/check2/ids-before.txt) and [passes now](logs/check2/ids-after.txt). A colour edit, another target, a missing definition on only one side and unknown targets remain distinct. All [four numbering controls](logs/check2/checked-number.jsonl) now differ only in identifiers. No core changes. The [first expanded SVG pass](logs/wide-a/3svg.jsonl) reached the 300-second watchdog on both sides of the large triangulation. I extended the external watchdog to 1,200 seconds and restarted the whole mode. Simulated time, inputs and comparison criteria stay the same.

The earlier interactive controls also caught a changed [hover colour](logs/check2/wide-hover.jsonl), disabled [mouse](logs/check2/wide-rotate.jsonl) and [keyboard](logs/check2/wide-keys.jsonl) rotation, [warnings](logs/check2/wide-warn.jsonl) and [uncaught exceptions](logs/check2/wide-handler.jsonl). A [new listener](logs/check2/wide-listener.jsonl) appeared in the call trace only.

The final [build, two style checks, 5 Node and 215 unit tests](logs/gates-final-suite.txt) and [980 Karma cases](logs/gates-final-karma.txt) all passed at `1892e583f`.

The first complete [3D SVG comparison](logs/wide-a-fixed/3svg.jsonl) matched 1,075 states in all 59 runnable examples. The first [3D canvas comparison](logs/wide-b/3canvas.jsonl) matched 957. Both included 36 drags. The large triangulation matched all 19 states on SVG and 17 on canvas. The two missing inputs on the example pages remain. The [parent colour](logs/check2/checked-attrface.jsonl) and [node removal](logs/check2/checked-facenode.jsonl) controls each failed in the same three examples after the identifier correction.

Both 3D [SVG](logs/wide-b/3svg.jsonl) and [canvas](logs/wide-a/3canvas.jsonl) repeats match their respective first runs row for row. No changed identifiers and no errors in the states. The [sphere colour control](logs/check2/checked-colour.jsonl) still changes the two spheres only.

In 2D the first [SVG](logs/wide-a/2svg.jsonl) and [canvas](logs/wide-b/2canvas.jsonl) comparisons matched pictures and call order across 343 and 342 examples respectively. Both have five identical event or removal errors on the two sides. The chart examples at lines 1194 and 1549 try to read visibility. The transformation at 1329 reads a missing Y during removal. Both turtle examples at 90 and 966 read X on a null value. The latter three errors surfaced in the expanded tests. The [extra redraw](logs/check2/checked-call.jsonl) control changed only calls in all four examples.

### Six controls at 1892e583f

G2 passed. The [lost node](logs/check2/checked-node.jsonl) changed both points and prevented construction of both spheres. [Sphere colour](logs/check2/checked-colour.jsonl) changed only the two spheres. [Redraw](logs/check2/checked-call.jsonl) changed four call traces without changing any pictures. [Renumbering](logs/check2/checked-number.jsonl) produced four identifier differences only. [Parent colour](logs/check2/checked-attrface.jsonl) and [orphaned faces](logs/check2/checked-facenode.jsonl) each changed all three polyhedron examples. Every fault command exited with 1 except renumbering, which exited with 0.

The [second SVG](logs/wide-b/2svg.jsonl) and [second canvas](logs/wide-a/2canvas.jsonl) runs in 2D match the first runs row for row, including calls, the five error entries and the scripts that could not run.

### Expanded G1 at 1892e583f

All five pairs of tables match exactly in Chromium 158 on the second snapshot. In each pass the four picture modes covered 8,439 states and 535 drags. The additional traced run covered the same 1,075 3D SVG states. No identifiers, calls or pictures changed. The same input failures and five matching 2D errors are retained in both rounds.

| Mode | Ran | States | Drags | Matching error entries | Tables |
|---|---:|---:|---:|---:|---|
| 3D SVG | 59/61 | 1,075 | 36 | 0 | [First](logs/wide-a-fixed/3svg.jsonl) · [Second](logs/wide-b/3svg.jsonl) |
| 3D canvas | 59/61 | 957 | 36 | 0 | [First](logs/wide-a/3canvas.jsonl) · [Second](logs/wide-b/3canvas.jsonl) |
| 2D SVG, traced | 343/350 | 3,551 | 232 | 5 | [First](logs/wide-a/2svg.jsonl) · [Second](logs/wide-b/2svg.jsonl) |
| 2D canvas, traced | 342/350 | 2,856 | 231 | 5 | [First](logs/wide-a/2canvas.jsonl) · [Second](logs/wide-b/2canvas.jsonl) |
| 3D SVG, traced | 59/61 | 1,075 | 36 | 0 | [First](logs/wide-a/3calls.jsonl) · [Second](logs/wide-b/3calls.jsonl) |

## Third G3 at 08bc9bf44

G3 passed on the new base. [980 Karma cases](logs/gates-3-karma.txt), [5 Node tests](logs/gates-3-node.txt) and [215 extension unit tests](logs/gates-3-unit.txt) passed with no skips. Both [style checks and the build](logs/gates-3-suite.txt) passed. The third snapshot and the second have identical core bundles, CSS, source and examples. All five visual and call comparisons are repeated twice.

## Third G2 at 08bc9bf44

G2 passed. Results match the prior controls row for row. The [lost node](logs/check3/recheck-node.jsonl) changed both points and stopped both spheres from being created. [Sphere colour](logs/check3/recheck-colour.jsonl) only changed sphere scenes. The [extra call](logs/check3/recheck-call.jsonl) changed the four traces and left every picture alone. The [number shift](logs/check3/recheck-number.jsonl) changed only ids in four scenes. The [missed colour update](logs/check3/recheck-attrface.jsonl) and [orphaned faces](logs/check3/recheck-facenode.jsonl) each changed three polyhedron scenes. Each negative control returned 1. The number shift returned 0.

## Third G1 comparisons

Comparisons used the third base 24792d42d and tools 08bc9bf44 with Chromium 158. The two 2D modes include the order of calls. Errors count steps with the same error on both sides. Each table includes setup failures. The extra 3D run also compares the call order. The 3D scripts with missing inputs are intersection_sphere_sphere and trackball.

| Run | Mode | Ran | States | Drags | Changed | Only ids | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| First | [3svg](logs/third-self-a/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| First | [3canvas](logs/third-self-a/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| First | [2svg](logs/third-self-a/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| First | [2canvas](logs/third-self-a/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| First | [3calls](logs/third-self-a/3calls.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| Second | [3svg](logs/third-self-b/3svg.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |
| Second | [3canvas](logs/third-self-b/3canvas.jsonl) | 59/61 | 957 | 36 | 0 | 0 | 0 |
| Second | [2svg](logs/third-self-b/2svg.jsonl) | 343/350 | 3,551 | 232 | 0 | 0 | 5 |
| Second | [2canvas](logs/third-self-b/2canvas.jsonl) | 342/350 | 2,856 | 231 | 0 | 0 | 5 |
| Second | [3calls](logs/third-self-b/3calls.jsonl) | 59/61 | 1,075 | 36 | 0 | 0 | 0 |

## Final repeat on base-3

G1 passed. All five pairs of complete comparison logs agree row for row. Each pass produced 8,439 ordinary states and 535 drags. The extra call-order comparison covered another 1,075 3D states. No picture, call order or identifier changed. See the linked tables above for each setup failure and matched error. G2 and G3 also passed.
