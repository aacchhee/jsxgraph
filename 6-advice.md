# 6. Advice

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 14:31:53 UTC

Branch and revision: proto/advice c329e2e13

Next action: Complete the script and page census at four viewpoints including the initial view. Run the full suites and report changes and all setup failures.

## Gates

The [eleven-rule fixture](logs/advice/before.txt) first failed on the unchanged port because it had no suggestion function. The browser checks 33 combinations of rule and camera.

## Decisions

The renderer choice is advice only. Both ordinary fill variants failed the axis check, so automatic selection is excluded.

## Failures

## What works and how to try it

## Third snapshot at 2423592a5

Both [browser regressions](logs/advice/negative.txt) failed on the merged port before the function existed. The second fixture distinguishes crossings from three translucent sheets and checks paint, projection, visibility and curves.

## First applicable rule and page controls

The public entry point landed at 5f480acf2, based on 2423592a5. In a page that loads the built core and GL3D, use `JXG.GL3D.suggestRenderer(view)` after updating the board. Pass `{ vectorOnly: true }` as an optional second argument. The call makes no switch. Rule 4 returns the literal choice “as written”. The view is sampled at 64 × 64 ray centres, using finished, visible faces and perspective-correct interpolation. The largest face share and 400-face threshold are estimates. A thin feature can pass between rays.

The [first run](logs/advice/first.txt) and [restored run](logs/advice/restored.txt) passed all 33 combinations of rule and camera, plus 15 checks for visibility, face paint and depth. The [deliberate priority reversal](logs/advice/swap.diff) between 5 and 8 made the crossing translucent sheets suggest WebGL. The [failed assertion](logs/advice/swapped.txt) reported 8 instead of 5. The [separate page change](logs/advice/probe.diff) was caught for the [initial view and all three cameras](logs/advice/list/broken.jsonl). The [restored page](logs/advice/list/trackball.jsonl) matched in all four positions.

To reproduce, build the port-derived advice branch and point `NODE_PATH` at the external Playwright installation. From the directory above the worktrees run

```sh
node advice/extensions/surface/test/gates/renderer-advice.cjs --base base-3 --head advice --gates gates
node advice/extensions/surface/test/gates/renderer-advice.cjs --base base-3 --head advice --gates gates --set scripts --renderer canvas
```

The comparison uses the package 1 clock, seed, camera steps and exact body text with canvas pixels. It blocks external network requests. The complete pages use their original markup and local resources. A null rule identifies a missing view. A setup error is recorded separately from a successful page without a view.

## Scene lists

The 3D sets include the initial view and each of three fixed cameras. The rule counts include all view instances, also on multi-view boards. Labels beginning with html refer to complete example pages. SVG and canvas use the extracted documentation and example scripts.

| Set | Listed | With views | Setup errors | Calls | Rule × count | Changed |
|---|---:|---:|---:|---:|---|---:|
| [html3](logs/advice/list/html3.jsonl) | 13 | 13 | 0 | 52 | 2 × 32, 3 × 20 | 0 |
