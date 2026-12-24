# Physics lab marker comparison

This probe tests the nine generated CTM physics lab pages. It needs Python Playwright, Chromium, a rendered demo and the two compiled files from the renderer candidate. Set these environment variables before running it.

| Variable | Input |
| --- | --- |
| `CHROMIUM` | Chromium executable |
| `CTM_SITE` | Rendered `_jsx-3d/_site` from `ctm-demo` commit `866fc54ef7550d3896581b456b3d37cbbde5725b` with JSXGraph `1f187ac6ceee1ee15d54c056517ce27c8bccfef8` and Quarto extension `97c90db76762c39b8cfa09af4f60c6cfcde7c6ae` |
| `GL3D_DISTRIB` | The `distrib` directory after `make core gl3d` at JSXGraph commit `85c7856a618a14d16954c1eed7baa47ee5708bb3` |

Run in a writable copy of this directory. `probe.py` writes fresh `cases.jsonl` and `summary.json`, and `check.py` checks a complete run and emits `per-lab.csv`. To inspect saved results, run only the final two commands.

```sh
# To read the saved measurements, decompress the records and skip probe.py.
gunzip cases.jsonl.gz attempts/*.jsonl.gz
python3 probe.py
python3 check.py
python3 analyze.py
```

The probe serves a read-only copy of the generated output over loopback, checks all runtime, standalone and lab hashes against the site manifest and verifies both candidate script hashes. The only substitutions occur in HTTP responses.

| Variant | Core | Script served at the existing surface script URL | Point creation |
| --- | --- | --- | --- |
| `base` | Pinned | Pinned surface bundle | Original lab |
| `swap` | Candidate | Candidate standalone GL3D | Original lab |
| `fix` | Candidate | Candidate standalone GL3D | Wrap the native point in `GL3D.occlude(point, occlusion)` and omit the native `occlusion` option |

Each variant runs at 1280 by 900 CSS pixels, device pixel ratio 1, in Chromium with ANGLE SwiftShader and again with browser WebGL context creation disabled. The latter verifies CPU mode and checks that each SVG surface wireframe is active with a path. Each page uses its real startup code, controls, scene and companion plot. The test changes settings through the controls, uses a mouse click for the flood mark and sets the View3D camera directly. It checks 22 scene states at six azimuths `0.37 + kπ/3`, `k = 0,…,5`, at elevations `±0.24` radians. It waits for depth preview to end, yields for deferred SVG writes and completes CSS transitions before reading settled opacity.

A marker observation is one lab point at one camera pose in one scene state. Each observation compares `view.isOccluded(point, {bias: 0.001})` with the getter, projected fill and stroke attributes, and computed CSS. The expected opacity is 0.45 when hidden and 1 otherwise. Polyline statistics compare visible and hidden pixel lengths. Arrow checks cover tip visibility, head fill opacity and hidden shaft length. The tolerance for these numeric comparisons is 10⁻⁶.

The probe isolates the rendering path for the labs. A real page migration also needs to change the template script URL and the corresponding build checks. This test does not exercise a full site rebuild or publication, interactive camera gestures, hardware GPU drivers, mobile layouts, grading or printing.

## Attempt history

Chromium 154.0.8037.57 ran with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` for both modes.

1. The initial timing pilot collected seven page records and was stopped before continuing. The pilot read CSS immediately after `setView` in one synchronous turn. SVG opacity updates are deferred by a timer and CSS transitions also need time. These readings describe a previous frame, so they are excluded from the settled measurements. The pilot records are retained in `attempts/01-pilot.jsonl`.
2. The full pass waited for deferred attributes and completed transitions. It recorded all 54 page requests, with 53 successful launches. Chromium timed out waiting for the load event for the pinned CPU Scan page at the original eight-second limit. This produced no observations for that launch. See `attempts/02-first-pass.jsonl` and `attempts/02-first-summary.json`.
3. A single retry of that navigation under the same lock, browser settings and eight-second timeout succeeded. It recorded all 36 Scan marker samples, none hidden. See `attempts/03-navigation-retry.jsonl`. The top-level `cases.jsonl` and `summary.json` keep the 53 successful original launches plus this one retry. Both `check.py` and `analyze.py` were run against this complete set. To reproduce the targeted retry from the incomplete first pass, start in a fresh directory with `probe.py`, `retry.py` and a copy of `02-first-pass.jsonl` named `cases.jsonl`, then run `python3 retry.py` under the same conditions.

## Results

Both rendering modes gave the same counts. Of 528 point observations per variant and mode, the depth query classified 168 as hidden. The unmodified lab code with the candidate bundles left all 168 fully opaque. The shared helper restored the pinned behavior for every marker, including computed CSS fill and stroke. The point getter was absent in all 528 bare-swap samples. No completed run logged any browser warning, page error or console error.

| Lab | Hidden / sampled per variant and mode | Marker |
| --- | ---: | --- |
| Pendulums | 0 / 120 | Pivot, joints and tips. The slice is translucent. |
| Valley | 9 / 24 | Bead B |
| Bifurcation | 13 / 24 | Bead B |
| Springs | 4 / 12 | A on the response surface. The mechanical view has no point. |
| Flood | 18 / 36 | 12 basin-bottom and 6 marked P observations |
| Waves | 36 / 72 | A, B and P |
| Scan | 0 / 36 | Centre of the section |
| Knot | 16 / 24 | Thread guide |
| Railway | 72 / 180 | Wheel markers. The rail dot stayed visible in these views. |

All variants agreed on the point coordinates, labels and depth classification. Screen coordinates differed by less than 10⁻¹² CSS pixels. Per mode the three variants also agreed on the 972 sampled polylines and 72 sampled arrows at the stated tolerance. Hidden runs occurred in 476 polyline samples, and 8 arrow tips were hidden. All 348 sampled surfaces per variant had active SVG wireframes with paths in the CPU fallback.
