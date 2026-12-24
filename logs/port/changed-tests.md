# GL3D test migration

Only pre-existing tests with edits are listed. All previous test cases remain in the suite.

## gl-dynamic.browser.js

- glsurface3d dataKey keeps the mesh, contours and picks in sync with a slider — Use glsurface3d directly instead of the removed renderer alias and opt into point occlusion explicitly.

## gl-layers.browser.js

- default View3D walls and axes paint behind WebGL while foreground lines stay above — Use glsurface3d directly instead of the removed renderer alias.

## regressions.browser.js

- a free point on a surface is shown and one 0.001 behind it is hidden and the attribute agrees with view.isOccluded — Call GL3D.occlude explicitly for native elements.
- a point that is moved while the camera rests changes its hidden state at once — Call GL3D.occlude explicitly for native elements.
- a hidden point stays faded while it is highlighted — Call GL3D.occlude explicitly for native elements.

## review-g0-view3d.browser.js

- V3D-5: setAttribute keeps the occlusion fade of points, the line3d runs and the arrow head — Call GL3D.occlude explicitly for native elements.

## surface.browser.js

- a transformed copy of a GL surface is rejected before registration — Use glsurface3d directly instead of the removed renderer alias.
- new graph gliders start at the same nearest point in both renderers — Check vertical placement on GL graphs and nearest-point placement on native graphs separately.
- occluded arrows have one head on the run containing the tip — Call GL3D.occlude explicitly for native elements.
- board occlusion defaults apply to all four native creators and allow opt-out — Check explicit opt-in and opt-out on all four native types.
- hidden-line work stops when no drawable can hide a curve — Call GL3D.occlude explicitly for native elements.
- an unrelated point leaves hidden-line work cached until the camera moves — Call GL3D.occlude explicitly for native elements.

## view3d.browser.js

- install: JXG.GL3D API; a second install changes nothing; the standalone bundle draws — Check that native methods and options remain unwrapped.
- creator wrappers: without `occlusion` (and without renderer:"webgl") the result equals the original creator — Compare registered creators against the named native factories.
- occlusion attribute: point3d and text3d fade after one frame; curve3d, polyline3d and line3d split into visible and hidden paths — Call GL3D.occlude explicitly for native elements.
- A 5 px drag stays on the back sheet with occlusion false — Pass false to GL3D.occlude on the native point.
- A 5 px drag stays on the back sheet with occlusion true — Pass true to GL3D.occlude on the native point.
- glsurface3d: renderer:"webgl" aliases, resolution (n, [nu,nv], cap, auto), fillOpacity/occluder, zClip, colorMap, style().wire — Use glsurface3d directly instead of the removed renderer alias.
- context loss → SVG hidden-line wireframe (mode lost), restore → GL; no WebGL → cpu wireframe, picks and occlusion still answer — Call GL3D.occlude explicitly for native elements.

## testGL3D.js

- checks both ranges before creating a surface and preserves live endpoints — Use glsurface3d directly instead of the removed renderer alias.
- keeps vector-valued parametric parents when replacing surface data — Use parametric: true for a single vector function.
- keeps point and text occlusion through visibility changes — Call GL3D.occlude explicitly for native elements.
- swaps solid and dashed halves of a line when viewed from below — Call GL3D.occlude explicitly for native elements.
- draws an SVG wireframe with no GL slots and frees the layer with its board — Use glsurface3d directly instead of the removed renderer alias.


## Additional surface.browser.js cases from the second snapshot

- SVG names for arrows, axes and points are literal text — Ask the native point for parse false. Arrow and axis expectations are unchanged.
- Changing arrow attributes keeps a single head on each end of an occluded curve — Call GL3D.occlude on the native curve.
- Point labels honour inherited internal text display — Opt into a literal native label with parse false and leave the inherited display in place.
- Occluded arrow shafts stop at the head while dashed tips reach their targets — Pass the dash pattern to GL3D.occlude on the native curve or line.
- An overlay-only drag keeps the full colour frame while previewing depth — Attach occlusion directly to the point.
- The bar of arrow type 3 ends at its target, and highlighting does not move a head — Attach occlusion directly to both native types.

The default native point parser still handles subscripts. The retired point factory used to force literal text for internal labels. Both migrated cases retain the exact literal output.
