# 1. Gates

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 00:30:27 UTC

Branch and revision: proto/gates at 9a66022e7

Next action: Finish all canvas runs and repeat the 2D SVG and 3D call checks.

## Gates

| Gate | State | Evidence |
|---|---|---|
| G1 | Running | [First SVG run](logs/g1a/3svg.jsonl) matched all 59 runnable 3D scenes, 626 states and 36 drags. Two examples need external controls. [Canvas](logs/g1a/3canvas.jsonl) also matched all 59 across 508 states and 36 drags. The [first 2D SVG run](logs/g1a/2svg.jsonl) matched all 343 runnable examples across 2,633 states. The [second 3D SVG run](logs/g1b/3svg.jsonl) matched the first. |
| G2 | Passed | [Colour](logs/g2/colour.jsonl), [call](logs/g2/call.jsonl), [lost node](logs/g2/node.jsonl), [renumbering](logs/g2/number.jsonl) |
| G3 | Passed | [953 Karma cases](logs/gates-karma.txt), [three planted failures](logs/g3-fault.txt), [clean rerun](logs/g3-fixed.txt) |

The colour edit changed the two sphere scenes and left both point controls alone. Extra redraw calls changed only the call records in all four scenes. Dropping a node changed the two point pictures and prevented both spheres from being created. Moving the initial object counter changed only identifiers in all four cases. The first three commands exited with code 1 and the counter control exited with 0. After pinning the 2D rasterizer the [four repeats](logs/g2b/) produced identical rows. A fifth control dropped the circle path from the canvas point renderer. The tool reported changes at [all five drawing steps](logs/g2b/drop-circle.jsonl).

The [inventory](logs/g1/identity.json) found 4 changed methods on the view prototype, 6 changed creators, then `board.updateRenderer` and `renderer.dumpToDataURI`. Three of the changed prototype methods were also visible on the existing view. These count once each. A separate explicit occlusion call guarded the projected point's attribute setter. The [source inventory](logs/g1/fields.json) identifies 38 implementation names, including the typed pixel fields and the depth row used when arranging back walls. This list is a static check of known dependencies. It can miss dynamic property names.

## Decisions

Each pair uses two fresh pages in the same browser. The base supplies the examples for both pages. The trace includes coordinate methods and canvas drawing methods. It records a running order hash and method counts for each state. Setup failures outside the example, including timeouts, fail the comparison even if both sides fail the same way.

The canvas point uses a flat fill so that its centre has a known colour. The SVG test checks the path data exactly against the live curve, including whitespace. It checks the initial command after trimming leading spaces.

## Failures

On 2D canvas, hiding elements in `src/base/board.js:7653` gave different pictures with the same calls. I stopped that pass after 15 complete pairs to isolate it. In [five repeated pairs](logs/noisy/normal.jsonl) 51,091 pixels differed every time. With accelerated 2D canvas disabled for both pages [five pairs matched exactly](logs/noisy/cpu.jsonl). See the [RGB counts](logs/noisy/measurements.txt) and [final regression check](logs/noisy/final.jsonl). The program now selects the software 2D rasterizer for all canvas comparisons. All states and exact image comparisons are retained. Both canvas dimensions are being rerun.

The first SVG pass recorded identical errors in `src/base/chart.js:1194` while reading visibility and `src/base/transformation.js:1329` during removal. Neither was dropped.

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
