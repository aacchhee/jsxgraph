# 6. Advice

State: done

Session: s-232334-24594

Updated: 2026-12-24 17:37:06 UTC

Branch and revision: proto/advice 74e74a765

Next action: None. A1 passed. Automatic fills were excluded by the R2 failure.

## Gates

The [eleven-rule fixture](logs/advice/before.txt) first failed on the unchanged port because it had no suggestion function. The browser checks 33 combinations of rule and camera.

## Decisions

The renderer choice is advice only. Both ordinary fill variants failed the axis check, so automatic selection is excluded.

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
| [svg3](logs/advice/list/svg3.jsonl) | 61 | 59 | 2 | 236 | 2 × 128, 3 × 56, 4 × 32, 5 × 6, 10 × 14 | 0 |
| [canvas3](logs/advice/list/canvas3.jsonl) | 61 | 59 | 2 | 236 | 0 × 236 | 0 |
| [html2](logs/advice/list/html2.jsonl) | 184 | 0 | 32 | 0 | — | 0 |
| [svg2](logs/advice/list/svg2.jsonl) | 350 | 0 | 7 | 0 | — | 0 |
| [canvas2](logs/advice/list/canvas2.jsonl) | 350 | 0 | 8 | 0 | — | 0 |

## Advice branch checks

The core source is unchanged from 2423592a5. Both built core files match the port. The scene and renderer were rebuilt with the new function. Both style checks passed.

| Build | Karma | Node | Unit | Required browser |
|---|---:|---:|---:|---:|
| [advice](logs/advice-3-suite.txt) | [1017](logs/advice-3-karma.txt) | [5](logs/advice-3-node.txt) | [215](logs/advice-3-unit.txt) | [186](logs/advice-3-browser.txt) |

## Initial SVG survey

The 59 runnable scripts produced 236 answers across the four viewpoints. None of these suggested WebGL. The three scripts with at least 400 faces all reached rule 4 first. Two examples, src/options3d.js at 1346 and 1530, moved between rules 5 and 10 as the camera changed the number of translucent layers. Both suggestions were native. The 13 complete example pages produced 52 answers, all native. The original markup restored the controls required by trackball and intersection_sphere_sphere. No measured page changed.

## Installed API check

The [first full browser run](logs/advice/original-api.txt) passed 185 of 186 cases. The existing exact API key list omitted the newly added function. The follow-up at 74e74a765 adds the required name to both the exact key list and the callable list. All earlier assertions remain. The [former bundle](logs/advice/old-bundle-api.txt) fails the expanded assertion and the [new bundle](logs/advice/current-bundle-api.txt) passes.

## Pages without a view

The [184 other complete examples](logs/advice/list/html2.jsonl) had no 3D view to inspect. 152 created a board and 32 produced no board in the offline runner. 48 pages recorded an uncaught error, including missing external libraries. These rows have no suggestion. All thirteen pages containing a 3D view loaded and were measured.

## A1 at 74e74a765

A1 passed. All 524 calls on finished example views left the picture unchanged. These include 59 runnable scripts in each renderer at four views and 13 full pages at four views. All 411 scripts are listed twice and all 197 HTML files once. The exact setup failures agree with the first gate run for each mode. In 2D, 343 SVG and 342 canvas scripts ran without a 3D view.

Each of the 11 rule fixtures returned the expected answer at all three camera positions. The priority reversal failed, the original order passed and an extra visible element was detected. The [final browser suite](logs/advice-3-browser.txt) passed all 186 cases after the exact public API assertion was extended. The first failed run is retained. Neither ordinary fill design passed R2. No automatic selection was added.

The function is useful as a way to explain unsupported paint or a risky overlap in a finished view. On this small sample it never recommended WebGL outside the purpose-built fixtures. The observations do not justify automatic switching.
