# JSXGraph Share performance review · 22 December 2026

[Try both renderers](https://aacchhee.github.io/ctm-demo/jsx-3d/compare.html) or [solve the cube](https://aacchhee.github.io/ctm-demo/jsx-3d/cube.html). The pages use one View3D per board. The comparison draws each example twice so you can inspect both results and time the renderers separately.

## Independent changes for upstream

Each title opens a prefilled comparison against [JSXGraph main at `41f0d900`](https://github.com/jsxgraph/jsxgraph/commit/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c). The test counts refer to each individual branch.

### [Project each Surface3D wireframe vertex once](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/surface3d-wireframe-projection?expand=1&title=Project%20each%20Surface3D%20wireframe%20vertex%20once&body=A%20wireframe%20draws%20the%20same%20vertices%20in%20two%20directions.%20Reuse%20the%20coordinates%20from%20the%20projected%20rows%20when%20building%20the%20columns%2C%20including%20the%20row%20separators.%20Keep%20the%20existing%20path%20when%20only%20one%20family%20of%20lines%20is%20requested.%0A%0AA%2070%20%C3%97%2070%20grid%20needed%205%2C041%20projections%20instead%20of%2010%2C082.%20Its%20Float64%20path%20bytes%20matched%20in%20parallel%20and%20perspective%20views.%0A%0AAdded%20Karma%20coverage%20in%20%60test%2Ftest3DSurfaceProjection.js%60.%202%20of%203%20new%20cases%20failed%20on%20upstream%20%6041f0d900%60.%20All%20521%20tests%20passed%20on%20this%20branch%20in%20headless%20Chromium%20with%20%60npm%20run%20test%60.%20%60npm%20run%20eslint%60%20passed.)

A wireframe draws the same vertices in two directions. Reuse the coordinates from the projected rows when building the columns, including the row separators. Keep the existing path when only one family of lines is requested.

A 70 × 70 grid needed 5,041 projections instead of 10,082. Its Float64 path bytes matched in parallel and perspective views.

[Diff](https://github.com/aacchhee/jsxgraph/commit/7fc2b854e32c19f3f5c15c3ad5f7bf6f332897c5) · [Karma tests](https://github.com/aacchhee/jsxgraph/blob/7fc2b854e32c19f3f5c15c3ad5f7bf6f332897c5/test/test3DSurfaceProjection.js) · 521 passed.

### [Sample Polyhedron3D vertices once per board update](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/polyhedron3d-update?expand=1&title=Sample%20Polyhedron3D%20vertices%20once%20per%20board%20update&body=Board%20updates%20already%20visit%20the%20faces%20before%20their%20parent.%20Calling%20the%20built-in%20forwarding%20method%20again%20resampled%20their%20vertices%20after%20projection.%20With%20a%20changing%20height%20callback%20this%20could%20leave%20the%20face%20normal%20and%20its%20projection%20using%20different%20coordinates.%20Preserve%20visibility%20updates%2C%20direct%20polyhedron%20calls%20and%20custom%20update%20handlers.%0A%0AThe%20two-cell%20regression%20needs%20six%20height%20evaluations%20instead%20of%20twelve.%0A%0AAdded%20Karma%20coverage%20in%20%60test%2Ftest3DPolyhedronUpdate.js%60.%203%20of%204%20new%20cases%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20tests%20passed%20on%20this%20branch%20in%20headless%20Chromium%20with%20%60npm%20run%20test%60.%20%60npm%20run%20eslint%60%20passed.)

Board updates already visit the faces before their parent. Calling the built-in forwarding method again resampled their vertices after projection. With a changing height callback this could leave the face normal and its projection using different coordinates. Preserve visibility updates, direct polyhedron calls and custom update handlers.

The two-cell regression needs six height evaluations instead of twelve.

[Diff](https://github.com/aacchhee/jsxgraph/commit/179bde6d681105b0727256f8592edccda6f87108) · [Karma tests](https://github.com/aacchhee/jsxgraph/blob/179bde6d681105b0727256f8592edccda6f87108/test/test3DPolyhedronUpdate.js) · 522 passed.

### [Reuse fixed colour map conversions on tiled 3D surfaces and planes](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/surface3d-colormap?expand=1&title=Reuse%20fixed%20colour%20map%20conversions%20on%20tiled%203D%20surfaces%20and%20planes&body=For%20a%20fixed%20HSV%20palette%20only%20hue%20depends%20on%20height.%20Convert%20saturation%20and%20lightness%20once%20and%20reuse%20the%20last%20fill%20per%20face%20when%20its%20hue%20is%20unchanged.%20Recompute%20the%20centroid%20from%20live%20vertices%20and%20keep%20dynamic%20palette%20callbacks%20live.%0A%0AThe%20original%2040%20%C3%97%2040%20Share%20plot%20converted%201%2C600%20colours%20on%20a%20camera%20turn.%20The%20new%20tests%20check%20zero%20repeat%20conversions%20for%20a%20static%20palette%20and%20verify%20the%20actual%20SVG%20fills.%0A%0AAdded%20Karma%20coverage%20in%20%60test%2Ftest3DColorMap.js%60.%202%20of%203%20new%20cases%20failed%20on%20upstream%20%6041f0d900%60.%20All%20521%20tests%20passed%20on%20this%20branch%20in%20headless%20Chromium%20with%20%60npm%20run%20test%60.%20%60npm%20run%20eslint%60%20passed.)

For a fixed HSV palette only hue depends on height. Convert saturation and lightness once and reuse the last fill per face when its hue is unchanged. Recompute the centroid from live vertices and keep dynamic palette callbacks live.

The original 40 × 40 Share plot converted 1,600 colours on a camera turn. The new tests check zero repeat conversions for a static palette and verify the actual SVG fills.

[Diff](https://github.com/aacchhee/jsxgraph/commit/91c4bad46686817ef513daf46781b2bfd8a82b41) · [Karma tests](https://github.com/aacchhee/jsxgraph/blob/91c4bad46686817ef513daf46781b2bfd8a82b41/test/test3DColorMap.js) · 521 passed.

### [Skip removal of absent SVG arrow markers](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/svg-marker-removal?expand=1&title=Skip%20removal%20of%20absent%20SVG%20arrow%20markers&body=Paths%20without%20arrows%20repeatedly%20requested%20removal%20of%20both%20marker%20attributes.%20Check%20the%20live%20SVG%20node%20first%2C%20so%20switching%20off%20arrows%20or%20removing%20externally%20applied%20markers%20still%20works.%20The%20original%20colour%20map%20example%20attempted%203%2C803%20removals%20of%20missing%20attributes%20per%20board%20pass.%20This%20is%20a%20small%20SVG%20hot-path%20change.%0A%0AAdded%20Karma%20coverage%20in%20%60test%2FtestSVGMarkers.js%60.%202%20of%203%20new%20cases%20failed%20on%20upstream%20%6041f0d900%60.%20All%20521%20tests%20passed%20on%20this%20branch%20in%20headless%20Chromium%20with%20%60npm%20run%20test%60.%20%60npm%20run%20eslint%60%20passed.)

Paths without arrows repeatedly requested removal of both marker attributes. Check the live SVG node first, so switching off arrows or removing externally applied markers still works. The original colour map example attempted 3,803 removals of missing attributes per board pass. This is a small SVG hot-path change.

[Diff](https://github.com/aacchhee/jsxgraph/commit/0e9b0642f4665e1866c8ba9acf5892d27cd64852) · [Karma tests](https://github.com/aacchhee/jsxgraph/blob/0e9b0642f4665e1866c8ba9acf5892d27cd64852/test/testSVGMarkers.js) · 521 passed.

### [Reuse normalized visual property paths across elements](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/lazy-visprop-inheritance?expand=1&title=Reuse%20normalized%20visual%20property%20paths%20across%20elements&body=Cache%20normalized%20property%20names%20and%20dotted%20paths%2C%20limited%20to%20256%20short%20keys.%20Every%20lookup%20still%20reads%20the%20current%20object%20and%20evaluates%20dynamic%20properties.%20Defer%20the%20hierarchy%20lookup%20until%20a%20property%20actually%20requests%20inheritance.%20No%20element%20or%20property%20value%20is%20retained.%0A%0AIn%20a%20repeated%20mixed-key%20benchmark%20with%20the%20minified%20Chromium%20build%2C%20median%20time%20fell%20from%2026.9%20to%2018.65%20ms.%20The%20tests%20cover%20normalization%2C%20changing%20values%20across%20elements%2C%20callbacks%20and%20inheritance.%0A%0AAdded%20Karma%20coverage%20in%20%60test%2FtestVisPropInheritance.js%60.%202%20of%204%20new%20cases%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20tests%20passed%20on%20this%20branch%20in%20headless%20Chromium%20with%20%60npm%20run%20test%60.%20%60npm%20run%20eslint%60%20passed.)

Cache normalized property names and dotted paths, limited to 256 short keys. Every lookup still reads the current object and evaluates dynamic properties. Defer the hierarchy lookup until a property actually requests inheritance. No element or property value is retained.

In a repeated mixed-key benchmark with the minified Chromium build, median time fell from 26.9 to 18.65 ms. The tests cover normalization, changing values across elements, callbacks and inheritance.

[Diff](https://github.com/aacchhee/jsxgraph/commit/8ecaa3feb97b1fbf8fe32aa4ca24984ae7aaa836) · [Karma tests](https://github.com/aacchhee/jsxgraph/blob/8ecaa3feb97b1fbf8fe32aa4ca24984ae7aaa836/test/testVisPropInheritance.js) · 522 passed.

## Existing PR 953

[View3D depth ordering](https://github.com/jsxgraph/jsxgraph/pull/953) already skips a sorted tail. The follow-ups skip empty layers and walk the SVG nodes backwards to insert only those out of order. Custom two-argument layer handlers retain the original append order. In 24 camera positions the resulting DOM order matched a full reorder at every pose. Repeating a pose moved no nodes. All 525 Karma tests passed on [the updated branch](https://github.com/aacchhee/jsxgraph/commit/c09c258db6518bfbc2afb3713ffbecda73f17a1d).

| Share scene | Median moves before → after | Median ordering time before → after |
|---|---:|---:|
| Colour map | 1,909 → 1,314 | 8.50 → 7.25 ms |
| Shader | 709 → 363 | 3.00 → 2.20 ms |
| Cube | 162 → 15.5 | 0.80 → 0.45 ms |
| Gradient plane | 144 → 2 | 0.80 → 0.45 ms |

These measurements compare the partial reorder against the prior version of the PR. Timing used two 24-pose runs in reversed order. The whole-frame gains varied with rasterization and scheduling.

## Twelve upstream examples

These measurements used the original JavaScript from [JSXGraph Share](https://jsxgraph.uni-bayreuth.de/share/) with the unmodified upstream core and no GL3D. Examples are credited to The Center of Mobile Learning with Digital Technology and their respective authors, including Thomas Miller for the cube. The timings below are in milliseconds. Each page used a fresh Chromium 154 context, a 600 × 600 board at device scale 1 and software rendering through ANGLE and SwiftShader. We ran eight warm-ups followed by 24 steps twice, reversing the order of examples on the second pass. Camera turns changed azimuth by 0.012 radians per step at elevation 0.46. The 2D runs moved a control point or slider.

Sync is elapsed time inside one update. CPU is the renderer thread's task duration per step. Frame is time until the next animation callback, including scheduling. The 50th percentile is the median. None of these measures GPU time directly.

| Share example | Sync p50 | Sync p95 | CPU mean | Frame p50 | Frame p95 |
|---|---:|---:|---:|---:|---:|
| [Gradient plane](https://jsxgraph.uni-bayreuth.de/share/example/3d-function-graph-with-gradient-plane) | 23.8 | 47.6 | 30.8 | 33.8 | 82.9 |
| [Tangent plane II](https://jsxgraph.uni-bayreuth.de/share/example/3d-function-graph-with-tangent-plane-ii) | 15.2 | 25.4 | 19.0 | 21.7 | 37.5 |
| [Klein bottle](https://jsxgraph.uni-bayreuth.de/share/example/3d-parametric-surface-klein-bottle) | 22.2 | 33.2 | 28.6 | 34.7 | 49.0 |
| [Colormap](https://jsxgraph.uni-bayreuth.de/share/example/3d-parametric-surface-with-type-colormap) | 91.2 | 123.2 | 125.0 | 127.2 | 157.5 |
| [Shader](https://jsxgraph.uni-bayreuth.de/share/example/3d-parametric-surface-with-type-shader) | 35.5 | 55.1 | 51.1 | 50.4 | 80.5 |
| [Rubik’s cube](https://jsxgraph.uni-bayreuth.de/share/example/3d-rubiks-cube) | 10.3 | 18.4 | 14.3 | 95.3 | 124.6 |
| [Ruled hyperboloid](https://jsxgraph.uni-bayreuth.de/share/example/3d-ruled-surface-hyperboloid) | 15.6 | 27.2 | 20.4 | 24.8 | 36.8 |
| [Vector field](https://jsxgraph.uni-bayreuth.de/share/example/3d-vector-field) | 15.6 | 18.9 | 20.9 | 23.1 | 34.5 |
| [Bézier curves](https://jsxgraph.uni-bayreuth.de/share/example/bezier-curves) | 4.1 | 9.9 | 5.4 | 16.6 | 21.4 |
| [Circumcircles](https://jsxgraph.uni-bayreuth.de/share/example/circumcircles-of-subtriangles) | 5.2 | 13.0 | 6.5 | 16.6 | 21.0 |
| [Lissajous curves](https://jsxgraph.uni-bayreuth.de/share/example/lissajous-curves) | 5.3 | 8.4 | 6.9 | 59.8 | 88.0 |
| [Riemann sum III](https://jsxgraph.uni-bayreuth.de/share/example/riemann-sum-iii) | 4.2 | 7.4 | 5.1 | 17.8 | 31.8 |

The cube and the Lissajous example illustrate an important limitation of the virtual GPU. With Chromium GPU rasterization disabled their median intervals fell to 17.0 and 16.6 ms respectively. Synchronous updates stayed the same or became slower. These measurements describe this runner. Try **Run all scenes** to collect hardware results for the paired examples.

## Demo interaction checks

An earlier single run suggested a 17% rotation regression after PRs 936–955. A sweep of all 21 cumulative cores and repeated controls, including byte-identical cores, did not reproduce a stable boundary. The final comparison used eight balanced runs with 33 camera updates per gesture and 30 measured frame intervals. The published build took 249 ms of median browser thread time per turn. With the empty-layer, formatter and camera-label fixes this fell to 228 ms. Frame medians moved from 21.5 to 20.2 ms and p95 from 37.5 to 39.2 ms. This supports a reduction in CPU work. It does not establish a reduction in tail latency.

The explorer and scene now apply a zoom, projection and angle change in one board update and one depth read. The previous path took four updates and three reads. A pending orbit release draws the final pose once. A changed map release updates both boards once at full precision. The regression checks count board updates and inspect the resulting camera, glider and render scale.
