# 4. Pictures

State: done

Session: s-232334-24594

Updated: 2026-12-24 17:37:06 UTC

Branch and revision: proto/pictures cd8216036

Next action: None. V1, V2, V3 and all six follow-up checks passed on the third snapshot.

## Final gates at e98b4eb6e

- V1 passed. [78 cases and 312 images](logs/p4c/images/index.md) plus [36 colour comparisons and 108 images](logs/p4c/colors/index.md). The engine logs give overlapping interior, edge and whole interior measurements. Matching the finished SVG colours gave a maximum channel error of one. The earlier results below remain available.
- V2 passed. [Coverage and fallback](logs/p4c/support.txt), [126 overlap and support checks plus line, resource and colour tests](logs/p4c/checks.txt), [78 additional high-density comparisons](logs/p4c/high.txt) and [full suites](logs/p4c/tests.txt). All 21 opaque comparisons were byte-identical, mixed surface interiors met the two-unit bound and the nine-sheet stack triggered a warning. See [order and subsample counts](logs/p4c/order.txt).
- V3 passed. All three WebGL 2 engines and WebGL 1 on Chromium and Firefox peeled. WebKitGTK WebGL 1 and all three forced missing-extension cases matched the base exactly with one warning each.
- The Firefox screenshot launcher needed native element screenshots and [lossless transfer of repeated RGB values](logs/p4c/driver.txt). The WebKitGTK element screenshot included overflow, returning 552 pixels in width. The viewport screenshot was sampled at the [measured 500 × 500 board bounds](logs/p4c/colors-webkit.txt) without rescaling. The original test files and thresholds were unchanged.

## First gates

- V1 passed. [All 78 comparisons and pictures](logs/p4/images/index.md) and the detailed numbers for [Chromium](logs/p4/chromium.txt), [Firefox](logs/p4/firefox.txt) and [WebKitGTK](logs/p4/webkit.txt). Each engine ran 26 cases. Where depth textures were available the eight passes brought the share of wrong overlapping interior pixels to 0% for the fixed translucent scenes and all four new fills. Both measures of edge error stayed at or below the baseline. [Face colour comparisons and pictures](logs/p4/colors/index.md) cover 12 style and opacity pairs per engine.
- V2 passed. [Build, style and tests](logs/p4/tests.txt) passed, including all 214 unit tests and 163 browser tests in 23 files. Full [unit](logs/p4/unit.txt) and [browser](logs/p4/browser.txt) logs include every case. Seven opaque cases per engine had identical canvas bytes. In both projections the mixed planes changed by 0 inside. The [first 2×2 trial](logs/p4/first-edges.txt) explains the need for more edge samples.
- V3 passed. [The three context cases](logs/p4/support.txt) show peeling in WebGL 2 on all three engines and WebGL 1 on Chromium and Firefox. In WebKitGTK WebGL 1 and all three forced missing-extension cases, the old picture returned with 0 changed bytes and one warning per board across repeated draws.

## Second snapshot

V1 passed. [All 78 comparisons and pictures](logs/p4b/images/index.md) and the detailed numbers for [Chromium](logs/p4b/chromium.txt), [Firefox](logs/p4b/firefox.txt) and [WebKitGTK](logs/p4b/webkit.txt) cover 26 cases in each engine. With depth textures, eight passes brought the share of wrong overlapping interior pixels to 0% for the fixed translucent scenes and all four new fills. Both edge error measures stayed at or below the baseline. The [face colour comparisons](logs/p4b/colors/index.md) cover 12 style and opacity pairs per engine.

Six wave reference pictures changed between snapshots after the correction to triangle winding. In parallel projection on Chromium the fraction of wrong interior wave pixels changed from 50.57% to 49.20% before peeling. Peeling reduced it to zero on both snapshots.

V2 passed. The [build and both style checks](logs/p4b/tests.txt), all [217 extension unit tests](logs/p4b/unit.txt) and all [180 browser tests in 23 files](logs/p4b/browser.txt) passed. Seven opaque cases per engine had identical canvas bytes. In both projections the mixed planes changed by 0 inside. The original [2×2 trial](logs/p4/first-edges.txt) explains the need for more edge samples.

V3 passed on `d89152ecd`. The [nine context checks](logs/p4b/support.txt) retained the original pixels where the depth extension was unavailable, with a single warning in each case. The [ordering check](logs/p4b/order.txt) reproduced the first results. Build, both style checks and 217 unit tests passed.

The [change inventory](logs/p4b/changes.txt) records the second snapshot sizes. The core stayed at 1,016,612 bytes. The extension grew from 132,604 to 142,358 bytes.

## Decisions

The work is confined to GL3D and tests. The build contains 1,017,588 bytes of core on both branches. The extension grew from 129,468 to 139,220 bytes. Seven extension files changed by +485/−10 lines and ten test files by +1,146/−0 lines. No additional core method was replaced.

Chromium 154 used SwiftShader. Since the Playwright engine archives were unavailable, Firefox ESR 153.5.1 and WebKitGTK 2.52.6 ran the same page scripts via WebDriver BiDi and WebKitWebDriver in Xvfb with software GL. The WebKit driver's element capture included overflow, so the face test cropped its viewport to the verified board rectangle. Depth comparisons use the raw WebGL buffer in the render task in every browser.

The CPU sorts hits from the actual mesh at each pixel centre. Interior counts require at least two hits with the same surface sequence throughout the surrounding 3×3 square. Covered centres that fail the neighbourhood check are compared with the mean of 16 exact samples. The logs report maximum channel error on white, its mean and the share above 16 inside or 48 at edges. The additional all-interior columns include single-surface pixels. The baseline uses the identical triangle grids for the four new types.

| Parallel case | Counted | Wrong before, Chromium | Centroid sort | Peeling |
|---|---:|---:|---:|---:|
| Crossing planes | 7,756 | 50.00% | 0% | 0% |
| Saddle and sheet | 20,379 | 49.18% | 0% | 0% |
| Saddle and one-cell sheet | 20,379 | 49.18% | 19.12% | 0% |
| Three planes | 18,258 | 56.23% | 0% | 0% |
| Folded wave | 30,880 | 50.57% | 0% | 0% |

The centroid column simulates a single sort of all triangles on the CPU. [Changing the azimuth](logs/p4/order.txt) moved 36,782 and then 36,814 of 36,864 triangles to different ranks. At the first camera, 18,882 consecutive pairs came from different surfaces. A separate ordering per surface cannot do that.

The colour test uses the baseline. Its default native wireframe has no faces, so we chose colorarray, colormap, angle shaders with light types 1, 2 and 3, and zindex. Using identical type, tiling, stepsU/V, colormap, polyhedron and shader settings on the WebGL alias gave differences above 16 for over 97% of the 57,516 interior pixels per case. Replicating each face's corners and its finished SVG fill after drawing gave zero pixels above 2, at opacity 1 and 0.8. The maximum was 1 in Chromium and 0 elsewhere.

## Failures

The 2×2 resolve took the central mixed scene from 0 to 59 edge pixels above 48 in Firefox and WebKitGTK. Four bilinear reads of a 4×4 sample grid brought that back to 0. Wire widths scale with the sample grid. The earlier prototype reduced the factor above 8,388,608 samples. The final build draws in bands and reduces the factor only at a side limit.

[Counting shared edges twice](logs/p4/broken-reference.txt), [forcing every face red and disabling the depth passes](logs/p4/broken-colours-peel.txt), [keeping a stale camera](logs/p4/broken-order.txt) and [changing the sphere mesh, freezing parents and using one pass](logs/p4/broken-shapes.txt) all failed checks. The restored code passed.

## What works and how to try it

After building both trees with `make core gl3d scene`, put Playwright on NODE_PATH and run these commands from the branch root. Use firefox or webkit for the other engines.

```sh
export BASE=/path/to/base/distrib ENGINE=chromium OUT=out
node extensions/surface/test/pictures/run.mjs
DIST=$BASE node extensions/surface/test/pictures/colors.mjs
node extensions/surface/test/pictures/order.mjs
```

A small example for a page next to distrib follows. The point moves the centre of the sphere. The other fill names are glplane3d, glcircle3d and glpolygon3d. The plane intersects the view box, the circle has 96 triangles, and a simple polygon can have a concavity. The polygon creator refuses self-intersections. If a drag creates one, the fill disappears with a warning until the ring is simple again.

```html
<script src="distrib/jsxgraphcore.js"></script>
<script src="distrib/jsxgraph-gl3d.js"></script>
<div id="box" style="width:500px;height:500px"></div>
<script>
const board = JXG.JSXGraph.initBoard('box', { boundingbox: [-5, 5, 5, -5] });
const view = board.create('view3d', [[-4,-4], [8,8], [[-3,3],[-3,3],[-3,3]]], {
    xPlaneRear: {visible:false}, yPlaneRear: {visible:false}, zPlaneRear: {visible:false}
});
const p = view.create('point3d', [0,0,0]);
view.create('glsphere3d', [p,1.65], {fillColor:'#2050d0',fillOpacity:0.5});
view.create('glsurface3d', [(x,y)=>(x*x-y*y)/3,[-2,2],[-2,2]], {
    resolution:96, colorMap:'#d02020', fillOpacity:0.5, lighting:false, wire:{visible:false}
});
</script>
```

## What remains open

- Eight translucent layers plus an opaque backdrop are supported. A changing camera can reveal more layers without a new data check. The full sample grid can need 160 MiB of texture storage and a further 32 MiB for readback. Decide whether this quality should require explicit selection. Close depths and almost tangent rays need particular care.
- The new types supply fills. They do not reproduce native constructions such as analytic glider hosts. Matching gradients needs interpolated paint coordinates and stops. Matching strokes needs edge geometry, width and paint order. SVG seams come from separate antialiasing of neighbouring paths, which would require separate coverage per face. Highlighting needs a face hit and a refreshed colour. Camera-dependent shaders need fresh colours whenever the camera changes.

## 24 December follow-up

- V2 overlap extension passed on a0ad5ef81. [Original failure on 8d060e4e8](logs/p4c/before.txt), [first trials](logs/p4c/initial.txt) and [all three engines](logs/p4c/ties.txt). The first reference ordered a third hit on a folded sheet as though the three depths were equal. Corrected the reference to break only actual ties and repeated the negative control. Seven scenes, two poses and three modes per engine. With no depth texture the test checks the warning and fallback. Separate the opaque backdrop from the eight translucent layers. A small depth offset for ties can change the order of very close surfaces, especially without fragment depth writes.
- [Box line coverage](logs/p4c/lines.txt) passed on 645ae0c7f. Width now affects a rectangle in screen space. The first trial covered too little of the wall where the rectangle crossed it.
- [DPR 2 reproductions](logs/p4c/examples.txt) passed on 87aecd922, CSS widths 500 and 725. The mixed plane view at 725 had 1,024 edge samples over 48 on all three engines before the change and zero afterwards. The WebKit driver initially had its port in use. Retried after the other check and assigned separate ports.
- [Memory](logs/p4c/storage.txt) passed on 5024833f3. Triples are pass count, widest new texture and live texture count. All five textures freed on hide, opacity 1 and removal. Simulated limits checked both lower sampling factors and oversized canvases, with recovery.
- [Eight-layer warning](logs/p4c/overflow.txt) passed on 615883437. Pairs are cumulative reads and warnings. Of 250,000 samples, 1 and 25 gave no warning, 26 gave one. The test controls the read result. The stack comparison checks an actual nine-layer scene. Motion and unchanged data do not cause another read. A camera move alone can expose a new overlap without a warning.
- [Live fill colour](logs/p4c/recolor.txt) passed on e98b4eb6e. Previously the attribute changed while the pixels remained red on all four types. With the fix both the getter and centre pixel turn blue. See gl3d/README.md for examples and limits.

Run these checks from extensions/surface/test/pictures with BASE pointing to the built base distrib directory and ENGINE set to chromium, firefox or webkit. Run node followed by overlap.mjs, box-lines.mjs, hires.mjs, storage.mjs, overflow.mjs or recolor.mjs. The ordinary suite uses run.mjs, colors.mjs and order.mjs. The Debian runs used Chromium 154 with software ANGLE, Firefox ESR 153.5.1 through BiDi and WebKitGTK 2.52.6 through WebDriver. The latter two used local launcher adapters and software rendering. These are browser checks, with no hardware measurements.
- [Full suites on e98b4eb6e](logs/p4c/tests.txt) passed. Core Node [5](logs/p4c/coreunit.txt), extension unit [217](logs/p4c/unit.txt), Karma 976 and [180 browser cases](logs/p4c/browser.txt). The expanded results are above.
- [High-density edges](logs/p4c/high.txt) passed at e98b4eb6e on all three engines. Each ran 26 pairs at DPR 2, with 500 and 725 CSS pixels. The sum over comparisons was 808,971 covered edge pixels. Of those, 24,437 had channel error above 48 on base-2 and none did after the change. The mean error stayed below base-2 in each comparison. The largest of the new means was 0.81685. The measured bundle matched the full build byte for byte.

## Independent review before integration

[Review scope, reproduction commands and alternatives to test](TRANSPARENCY-REVIEW.md)

## Third snapshot at cd8216036

The [third merge](logs/pictures-three/changes.txt) retains both parents and uses the same core and scene bundles as 24792d42d. The GL3D bundle grew from 133,068 to 145,807 bytes. The [build and style checks](logs/pictures-three/tests.txt), [5 core Node tests](logs/pictures-three/coreunit.txt), [217 extension unit tests](logs/pictures-three/unit.txt) and [ordering checks](logs/pictures-three/order.txt) passed. The [environment record](logs/pictures-three/runtime.txt) explains the restricted first invocation.

## Third core checks

All [976 core cases](logs/pictures-three/karma.txt) passed in headless Chromium on cd8216036.

## Third V3 at cd8216036

V3 passed [all nine support cases](logs/pictures-three/support.txt). In WebGL 2 on all three engines and WebGL 1 on Chromium and Firefox, eight passes left zero of 7,756 interior overlap pixels beyond the 16-unit threshold. WebKitGTK in WebGL 1 and the three tests without depth texture support retained the original bytes and warned once each.

## Third colour and overlap checks

The [126 overlap cases](logs/pictures-three/checks.txt) include 98 drawing cases and 28 warnings with fallback. The drawing cases gave zero errors above 16 across 830,844 interior samples. The maximum was 6.099. All 36 [colour measurements on base](logs/pictures-three/colors/index.md) and all 36 [on this branch](logs/pictures-three/colors-head/index.md) agreed to one channel unit or better. Both sets of 108 screenshots reproduced their earlier decoded pixels. The [comparison](logs/pictures-three/colour-comparison.txt) isolates the edge differences between bundles to the 0.8-opacity grids.

## Third V1 at cd8216036

V1 passed. All [78 comparisons](logs/pictures-three/images/index.md) and [312 PNGs](logs/pictures-three/comparison.txt) reproduce the previous measurements on the same engines. The 53 cases using depth peeling covered 1,088,210 overlapping interior pixels. None differed from the reference by more than 16 in a channel. The opaque buffers and mixed interiors remained unchanged.

## Third high-density repeat

All [78 cases at device scale 2](logs/pictures-three/high.txt) passed at the two CSS sizes of 500 and 725. Across 808,971 edge samples, 24,437 exceeded the 48-unit threshold on the base. None did on the pictures branch. The highest new scene mean was 0.81685.

## Third V2 and suites at cd8216036

V2 passed. All 21 opaque buffers matched byte for byte and all six mixed interiors were unchanged. All six follow-up checks passed, including the [overlap and resource cases](logs/pictures-three/checks.txt) and [high-density edges](logs/pictures-three/high.txt). The [suite summary](logs/pictures-three/tests.txt) records 976 Karma, 5 Node, 217 extension unit and [185 required Chromium cases in 23 files](logs/pictures-three/browser.txt). Both style checks passed.

The 528 images in this run include 312 scene frames and two sets of 108 colour comparisons. The [runtime notes](logs/pictures-three/runtime.txt) document the launcher differences, initial socket restriction and one Firefox retry before a driver was ready. The page tests were unchanged.
