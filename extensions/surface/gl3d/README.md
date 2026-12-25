# GL3D for JSXGraph View3D

GL3D is part of JSXGraph. You may use it under the
[GNU LGPL, version 3 or later](../../../LICENSE.LGPL), or the [MIT License](../../../LICENSE.MIT).
Include the applicable licence and copyright notices when distributing the code.

Use Node.js 20.19 or newer. From the root of the checkout, run `npm ci` and `make core gl3d`. Run
`npm run serve -- -a 127.0.0.1 -p 8123` and open
[the moving saddle](http://127.0.0.1:8123/extensions/surface/gl3d.html). Drag P, lift the
saddle with h and change its layer. The comparison uses your browser and
reports its rendering mode. Choose the 20 × 20 grid or the 64 × 64 grid used by
the saddle. Both scripts are local. The default build and `make release`
omit GL3D. Run `make gl3d` to build the extension separately.

## Add a surface

Use the matching core from this checkout. Load the extension after core, or import `install` from `./index.js`
and call `install(JXG)` for an existing JSXGraph namespace. A second installation
on the same namespace reuses the registered elements and GL budget.
Give the board a container with a nonzero size and include the core stylesheet.

```html
<link rel="stylesheet" href="jsxgraph.css">
<div id="box" class="jxgbox" style="width:400px;height:400px"></div>
<script src="jsxgraphcore.js"></script>
<script src="jsxgraph-gl3d.js"></script>
<script>
const board = JXG.JSXGraph.initBoard('box', {
    boundingbox: [-1.6, 1.6, 1.6, -1.6], axis: false, showNavigation: false
});
const view = JXG.GL3D.createSurfaceView(board, {
    box3D: [[-3, 3], [-3, 3], [-1, 1]], navigation: 'view3d'
});
const s = view.create('glsurface3d', [(x, y) => Math.sin(x) * Math.cos(y), [-3, 3], [-3, 3]], {resolution: 96});
</script>
```

Drag the background to turn the surface. The extra space around the view lets
the corners swing out as it turns. `createSurfaceView` centres the view on
the board origin. Its `size` is the **width in board units** (default 2).
Use `size: 1.5` for a smaller picture. The height follows the proportions
of the box in parallel projection and equals the width in central projection.

To place two views side by side, give the board a wide container and use
the native `view3d` creator. Its first two parents give the lower left corner
and the size of the view in board units. For example, in an 800 × 400 box
with the same scripts and stylesheet, replace the example script with this one.

```js
const board = JXG.JSXGraph.initBoard('box', {
    boundingbox: [-3.2, 1.6, 3.2, -1.6], showNavigation: false
});
const ranges = [[-1, 1], [-1, 1], [-1, 1]];
const plane = {visible: false, type: 'wireframe'};
for (const left of [-2.6, 0.6]) {
    const view = board.create('view3d', [[left, -1], [2, 2], ranges], {
        axesPosition: 'none', xPlaneRear: plane, yPlaneRear: plane, zPlaneRear: plane,
        az: {slider: {visible: false}}, el: {slider: {visible: false}}
    });
    const sign = left < 0 ? 1 : -1;
    view.create('glsurface3d', [(x, y) => sign * x * y, [-1, 1], [-1, 1]]);
}
```

Installation checks for `view.camera()`, `view.getDisplayScale()` and
`JXG.registerElement`. Each view with a GL layer has
one `glpicture3d` element. Its picture is omitted from construction dumps.
Installation reserves `glpicture3d`, `glsurface3d`, `glbox3d`, `polyline3d`,
`contour3d` and `arrow3d`. Check these names if you combine extensions.
The view methods `glLayer`, `pick`, `isOccluded` and `occlusionInfo` are
installed only when absent.
`picture.js` handles drawing and lifetime. `port.js` links projected children
and positions native decorations.

The camera returns the projection, matrix, box and pixel mapping, or null
before projection. Native View3D points, axes and gliders keep their world
coordinates. For parallel projection `createSurfaceView` fits the rectangle
to the x and y spans. Central projection starts with a square. Pass `boxAspect: [1, 1, 0.85]` to display the z side at 85% of the
other sides. The factory enables `fitIsotropic` so a projection change keeps
the box centred. Native points and WebGL use the same scale. In parallel projection the outline of a native
`sphere3d` stays circular even with unequal box proportions. The adapter in
`port.js` reads the completed camera, scale and glider projection methods.

`createSurfaceView` sorts each pair in `box3D` into ascending order. Use the native
`view3d` creator to keep a descending interval.

Set values before calling `board.update()`. The picture draws in the renderer pass,
before the board dispatches `update`. Defer additions or removals from renderer
callbacks with `queueMicrotask` because the board walks a live list of elements.
Use `view.removeObject(s)` for a surface and `board.removeObject(view)` for the view.

## Elements

### glsurface3d

```js
view.create('glsurface3d', [F, [x0, x1], [y0, y1]], attrs)         // F(x, y) -> z
view.create('glsurface3d', [X, Y, Z, [u0, u1], [v0, v1]], attrs)   // functions of (u, v)
view.create('glsurface3d', [grid], attrs)                           // a pre-sampled grid that shares its triangles
```

For one vector-valued function, use
`view.create('glsurface3d', [point, uRange, vRange], {parametric: true})`.
The same convention applies to `setData`. Without this flag a single function
must return a numeric height. An invalid result leaves a gap and triggers a warning.
Native `functiongraph3d` and `parametricsurface3d` ignore `renderer: 'webgl'`
without a warning. Use the explicit `glsurface3d` type for the extension.

The `glsurface3d` factory rejects transformed copies. Do not pass a WebGL
surface as the source of a native transformed surface either. The native
factory expects a different mesh and coordinate format. Apply the transform
inside the parameter functions or use a native surface as the source.

For a translucent closed surface, the sign of its enclosed volume determines
which faces to draw first, so reversing the winding preserves the blend.
Two passes and sorting by centre depth are approximate for a torus seen
from the side, nested balls and other surfaces with overlapping layers.

For boxes far from zero, mesh positions are relative to `mesh.origin`, the
box centre. The layer matrix includes this offset. Surface callbacks, contour
levels, bounds and picked points still use world coordinates.

The sampler bisects suspect edges to distinguish curvature from a persistent jump.
It checks both halves when the midpoint deviates from the endpoint average by at least
10% of a coordinate's range or a graph edge spans over 80% of the height range.
It cuts edges at non-finite samples and where the change fails to shrink after at most
16 subdivisions per path or 256 extra probes per edge. A discontinuity can escape detection
if the original midpoint and endpoints look smooth. Increase `resolution` to resolve fine detail.

Parameter ranges, `zClip` and `colorRange` accept either order. The mesh keeps
the supplied parameter order. The front colour stays on the side of F_u × F_v. Box aspect uses absolute spans.
Each range must supply two distinct finite numbers. For live ranges, use a function returning
a pair or functions for the endpoints. A pre-sampled square grid with `n` steps must have
`(n + 1)²` vertices, up to 65,536. A view accepts up to 254 drawables, counting both surfaces
and boxes. If `setData` throws, the previous surface and mesh remain available.
A height or coordinate function can return `NaN` to leave a hole. An exception
also leaves a hole and reports its message via `JXG.warn` once per surface.

Supply `domain` as the x and y ranges, `vertices` as rows of xyz triples (x varies
fastest), and `triangles` as triples of zero-based vertex indices. The step count
`n` applies to both axes. `lo` and `hi` give the height range for the colour ramp
and automatic clipping. If either limit is missing or nonfinite, the renderer
uses the finite heights of vertices referenced by the triangles. Without
a finite height they are `[0, 1]`. This grid describes one cell.

```js
const grid = {
    n: 1, domain: [[0, 1], [0, 1]], lo: 0, hi: 1,
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 1]],
    triangles: [[0, 1, 2], [1, 3, 2]]
};
view.create('glsurface3d', [grid]);
```

| attribute | default | meaning |
|---|---|---|
| `dataKey` | `null` | A callback returning a stable primitive, e.g. `() => slider.Value()`. A changed result resamples the surface on the next board update, including its contours, picking and depth. With no key, call `setData(parents)` and `board.update()` when a closed-over value changes. Camera moves reuse the mesh. |
| `resolution` | `96` | `n`, `[nu, nv]` or `'auto'` (from the container size and the number of surfaces). Capped at 250 |
| `colorMap` | `'ramp'` | `'ramp'`, a CSS colour, or `(x,y,z,u,v) => [r,g,b]` (0..255, per vertex) |
| `colorRange` | `'auto'` | `[lo, hi]`; auto is the mesh z range. A fixed range keeps the colours of a surface that changes (a parameter) |
| `backColor` | `null` | a CSS colour for the back faces (the side opposite `F_u × F_v`), flat-lit; null colours both sides alike. A one-sided surface (Möbius strip) shows both colours |
| `seam` | `'none'` | how the parameter edges are glued: `'none'`, `'auto'` (detected from the data, parametric surfaces only) or `{u, v}` with `'none' \| 'periodic' \| 'flip'`. Read through `el.uvWrap()`. With `none`, picking still detects coincident edges; `{u: 'none', v: 'none'}` switches that off too. Contours and hidden lines keep the open domain. |
| `fillOpacity` | `1` | transparency; for the painting order see [Translucent surfaces](#translucent-surfaces) |
| `zClip` | `false` | `false`, `'auto'` (mesh z range) or `[zlo, zhi]`. Both limits are inclusive at the mesh's Float32 precision in WebGL and on the CPU. |
| `wire` | `{visible: true, lines: 24, strength: 0.29}` | grid in the shader (needs derivatives). Use `false` or `{visible: false}` to hide it |
| `lighting` | `true` | `0.80 + 0.26·abs(n·L)`, `L = normalize(-0.5, -0.32, 1)` in display space |
| `occluder` | `'auto'` | `true`, `false` or `'auto'` (`fillOpacity >= 0.75`). A non-occluder is not pickable |
| `polygonOffset` | `0` | Negative values pull the surface toward the viewer, e.g. `-1` for a tangent plane. Positive values push it back. |
| `wireframe` | `{strokeColor: '#5a7fa8', strokeWidth: 0.8, lines: 24}` | fallback wireframe on SVG or canvas |

Methods: `F(u,v)`, `X/Y/Z(u,v)`, `range_u`, `range_v`, `setData(parents)`, `mesh()`, `uvWrap()`, `projectCoords`,
`projectScreenCoords` (a depth-buffer pick, falling back to the core minimiser), `remove()`. `setAttribute` sets the keys of
this table on the 3D element only and updates the board once; other keys (`visible`, `layer`, ...) also go to the
SVG hook curve as in core. glbox3d does the same for `walls`, `floor`, `grid`, `gridLines` and its colours.
For GL3D settings, `getAttribute('colorMap')` and `getAttributes().colormap` return the configured value,
including a callback if supplied. The latter method returns a copy with lower-case keys.

`uvWrap()` returns `{u, v}`, each `'none'`, `'periodic'` (the edge u = u0 is the edge u = u1, as on a torus) or
`'flip'` (glued with the other parameter reversed, as on a Möbius strip). The hidden-line tests compare
parameters on both sides of the seam. A contour crossing it keeps the two parameter values at the join,
so each segment interpolates on its own side. Graphs and grids are never wrapped. With `seam: 'auto'` the
wrap is detected once per mesh by comparing the opposite edges (`mesh.detectWrap`).
Contour tracing also matches coincident edges before comparing heights, so a level curve
lying along a parameter seam appears once even when the two sampled heights differ by roundoff.

#### Translucent surfaces

WebGL 2 paints translucent surfaces from far to near in each pixel, at rest and while the view is dragged:

- a function graph is painted cell by cell, a convex surface (ball, cylinder) in two halves, any other surface triangle by
  triangle in the order of their mean depth;
- a surface that lies beside another one is painted before or after all of it, and so is a graph above or below another one of
  which one sees one side only;
- a flat surface cuts the others at its plane, with up to 64 cuts in a frame. If more than eight of them lie in the box of a
  curved surface, or more than 16 that are parallel, the curved one divides them by its depth instead;
- curved graphs with the same domain and `resolution` are painted together: up to four that cross each other, or up to twelve
  that do not;
- what lies inside of a convex surface is painted between its two halves;
- of other curved surfaces without an order one divides the others by its depth, up to four in a frame.

The last rule is exact where a line of sight meets the dividing surface at most twice, or at most three times if the two do not
cross. So give graphs with many folds the same domain and `resolution`. Where two surfaces coincide, for example a surface and a
patch of it in another colour, the one with the lower `polygonOffset` is painted on top, or else the one that was created later.
Where two surfaces only touch, the one that is nowhere below the other one is the upper one. An approximation by a few large
triangles is painted where it is, above or below the surface.

WebGL 1 orders the triangles of each surface in the same way, but whole surfaces by their centre.

Near silhouettes and folds, neighbouring pixels can belong to different sheets. A short span within
about two pick-buffer pixels of a grazing edge may switch between visible and hidden as the camera turns.
At `pickScale = 1` each buffer pixel spans one CSS pixel. At `pickScale = 0.25` it spans four.

### glbox3d

`view.create('glbox3d', [], {walls: 'auto', floor: true, grid: 8, fillColor, fillOpacity, strokeColor})`
draws the floor and the two back walls (those whose outward normal points away from the camera)
depth-tested behind everything. It never occludes. On WebGL implementations with a line
width range of [1, 1], including Chromium and Firefox, the grid and outlines are
one device pixel wide. The `strokeWidth` option controls the SVG fallback, which is
drawn in `webglLayer` behind the wireframes unless the box has a `layer` of its own. On a board
without SVG the fallback follows the order of creation, so create the box before the surfaces. WebGL
clamps the requested width to the range supported by the browser and GPU.
On WebGL 1 without `OES_element_index_uint`, boxes larger than 65536 vertices
issue one warning and draw just the walls and edges. The floor is a back face too: z = z0 seen from above and
z = z1 (the ceiling) seen from below, so a camera below the box does not look through an opaque floor.
`createBoxAxes` puts the x and y labels on the edges of that face.
The box draws one wall per axis. In central projection with a small camera distance `r` both walls of an
axis can face the camera, and a strip of the box then stays open.

SVG names on box axes, arrows and internal point labels display literally,
including underscores, carets and angle brackets.

### Box axes and ticks

`JXG.GL3D.createBoxAxes(view, {ticks, fmt, fmtZ, …})` labels the box edges. `ticks: 4` (default) puts labels at
0, ½ and 1 of each live range. `ticks: [xs, ys, zs]` gives the label values per axis.
Labels go through `fmt`, so the locale decides the decimal separator.

### polyline3d

`view.create('polyline3d', [path], attrs)` accepts an array of `[x,y,z]`, `[x,y,z,t]`, or
`[x,y,z,u,v]` entries, or a function returning that array. A `null` entry or non-finite position
breaks the path. `el.setPath(path)` replaces the data.
On a surface with a periodic `seam`, let `u` and `v` run on across it, for example past 2π. A jump back to 0
is read as a segment around the whole surface and can be drawn as hidden. With `seam: 'none'` keep `u` and `v`
inside the parameter ranges: samples beyond them are drawn as hidden.

`zClip: [lo, hi]` clips each segment to the closed slab before projection. At each crossing
the renderer interpolates the position and the shared `t` or `u,v` parameters. Set `zClip` to
`false` to restore the full path. Other options include curve attributes, `occlusion`,
`dash: [on, off] | 0` (pixel pattern with a continuous phase), `halo`, and `tag`.

### arrow3d

`view.create('arrow3d', [from, to], {mode: 'points' | 'vector', headSize: 9, strokeColor, strokeWidth, occlusion, halo, tag})`.
`from` and `to` are `[x,y,z]`, functions, or `point3d`s. With occlusion enabled, the head and
optional label fade when the tip is hidden. Calling `setAttribute({occlusion, halo, tag})`
updates the shaft, head and label together.

### contour3d

`view.create('contour3d', [surface], {levels: 12, position: 'surface' | 'floor' | 'both', colorMap: 'ramp' | null, strokeColor, strokeWidth, occlusion})`.
Marching triangles on the surface mesh, chained into polylines. Levels are recomputed when the surface data changes.
A surface contour follows the surface's inclusive `zClip`. Explicit levels keep their array
indices when clipped, with an empty surface path. An explicit floor projection shows the
level on the underlying mesh even when the surface at that height has been cut away.
A level that only touches the surface along a grid line is not reliable: `z = x²` has no line at level 0,
and `z = -x²` has a double one. Use a level just inside the range.
Both `polyline3d` and `contour3d` accept `setAttribute({occlusion, halo, tag})` after creation.
Contour updates apply to existing curves and to curves created when the level count grows.
Changing `levels` or `position` draws the new curves in the same update. If the board is suspended,
they appear when the caller resumes updates.

### Occlusion

For a native point, text, curve or line, enable occlusion immediately after creation.

```js
const p = view.create('point3d', [0, 0, -0.5], {name: 'P'});
JXG.GL3D.occlude(p, {opacity: 0.35});
```

GL3D's own `polyline3d`, `arrow3d` and `contour3d` accept the same settings
through their `occlusion` attribute.

```js
occlusion: true | {opacity: 0.38, width: 0.55, dash: 0, hide: false, hiddenFill: null, hiddenStroke: null,
                   hiddenStrokeWidth: null, on: null, uv: null, bias: 4 / 16777215, step: 1, refine: 2, tag: null}
```

Hidden parts fade (opacity 0.38, width ×0.55), or dash or disappear. A point hides with `hiddenFill: 'none'`
(hollow). For literal text in an internal point label, pass `label: {parse: false}` to the native point. With occlusion enabled, `line3d`, `curve3d` and `polyline3d` expose
`el.occlusionStats = {visible, hidden, anyHidden}` after each update. The two lengths
are in pixels. For arrows read the shaft's statistics and for contours read each
component curve's statistics. Points and text expose the boolean `el.occluded`.
The explicit call guards changes to the chosen element's projected attributes.
It leaves the native factories alone.
For `line3d` and `curve3d`, each arrowhead follows the run containing its endpoint.
Calling `setAttribute` keeps the occlusion styling: opacity, colour, width and visibility keys change the base
the fade starts from (points, texts, the arrow head), and on a `line3d` they go to the run curves while the
segment, which is kept for hit tests, stays at stroke opacity 0 (`guardAttributes` in `occlusion.js`).

For custom curve visibility, `occlusion.test(context, sample, isOccluded)` returns true for a
hidden sample. Call `isOccluded(sample.p, { on: surface, uv: sample.uv })` inside the callback
to query the current depth pass. For an intersection, return true only when both surfaces hide
the point. The query is local to the pass, so do not cache it across updates.

A curve along the open edge of a surface, such as the upper rim of a cylinder, can show short gaps where
the far side of the same surface lies behind it. Hide a sample of such a curve only if both tests agree:

```js
view.create('polyline3d', [rim], {   // [x, y, z, u, v] samples
    occlusion: {test: (context, s, hidden) => hidden(s.p) && hidden(s.p, {on: surface, uv: s.uv})}
});
```

## View methods

```js
view.glLayer(create = true)                 // the GLLayer of this view
view.pick([sx, sy] | PointerEvent, opts)    // {element, uv, xyz, screen, depth} | null   (the frontmost surface)
view.isOccluded(p, {on, uv, bias})          // p: [x,y,z] | [1,x,y,z] | point3d
view.occlusionInfo(p, opts)                 // {occluded, outside, by, depth, test: 'uv' | 'depth'}
view.getDisplayScale()                      // last completed x, y and z scales
```

`view.pick` returns world parameters of the frontmost occluding surface. The buffer stores
perspective-correct parameters at pixel centres. A raw pick (`{refine: false}`) interpolates bilinearly
within a smooth patch and otherwise uses a nearby pixel, so grazing angles and seams can reduce its
accuracy. By default Newton steps refine the parameters against the projected surface, following
periodic and flipped seams. Refinement falls back to the buffer if the candidate is hidden, lies on
the part that `zClip` removed, or misses the pointer by more than 0.75 CSS px.

A glider created on `functiongraph3d` uses core's nearest-point projection. Graphs created directly with `glsurface3d` retain vertical projection.
Dragging a visible glider uses the frontmost pick. For a glider on a hidden sheet,
`projectScreenCoords` starts the core screen-distance search at the glider's current
parameters. Small drags then follow that sheet whether or not `occlusion` is enabled.

When two opaque occluders have the same depth after applying `polygonOffset`, the first one
drawn wins the colour and pick tests, including during motion. The GPU pick pass uses the
canvas depth precision where available. Both renderers scale the offset by the maximum
depth slope per CSS pixel plus one depth unit. The CPU uses a 24-bit unit and WebGL uses
the driver's unit, so surfaces separated by about one depth step may still differ across devices.

When the colour and pick buffers differ in size, rounding vertices to the raster grid
can reverse the order of closely spaced sloping triangles. WebGL 2 uses the local depth
slope to compensate for that rounding in both passes. WebGL 1 does the same with high
precision fragment shaders, `OES_standard_derivatives` and `EXT_frag_depth`. Without
these capabilities very close surfaces can still disagree across resolutions.

`JXG.GL3D.createSurfaceView(board, opts)` builds a view with the bounding box, camera and
navigation (`'own'` or `'view3d'`); `toViewAngles`/`fromViewAngles` convert between `{azimuth, elevation}` and
View3D's `{az, el}`. `JXG.GL3D.createBoxAxes(view, opts)` draws tick labels and names with function-valued text.
With `navigation: 'view3d'`, View3D handles pointer rotation and its native keyboard
shortcuts for azimuth and elevation (Ctrl+arrow keys by default). Override them through
`attributes.az.keyboard` and `attributes.el.keyboard`.
With `navigation: 'own'`, native rotation is off and the default view leaves PageUp and PageDown to the page.
Pass a non-empty `attributes.values` list to opt into the core preset shortcuts.

## GLLayer

On an SVG board, each WebGL view uses one `<foreignObject>` containing its canvas.
Set `webglLayer` on `board.create('view3d', parents, attributes)` or on
`JXG.GL3D.createSurfaceView`. The [moving saddle](../gl3d.html) puts a disk on layer 0,
the surface on layer 1 and a draggable point above it, all on the same board.

```js
const view = JXG.GL3D.createSurfaceView(board, {webglLayer: 1});
// Move this view's entire GL drawing without rebuilding its surfaces.
view.setAttribute({webglLayer: 4});
```

The default is 0. A number or function returning a number selects the group on each
board update. The layer number rounds down and stays within the available SVG groups.
Views paint in the order they entered a group, followed by the group's SVG elements.
Use a lower layer number to place an object behind the surface. Give text
`display: 'internal'` to put it on an SVG layer. HTML labels sit above the board. Images are on layer 0 by default,
so a background image needs `webglLayer: 1`. The image still covers the rear planes of the view's own axes.
A CSS background of the board does not. The canvas passes
pointer events through to the board. CPU wireframes follow `webglLayer` unless the surface has an explicit `layer`.
On canvas boards the picture copies its current frame into the board at
the selected layer. Within a layer ordinary creation order applies. This
requires one 2D image copy on each canvas repaint, even on a cache hit.

While a view displays a WebGL surface, the default coordinate axes paint behind
the canvas. A rear plane and its grid move behind the canvas when the camera
looks at the inside of that wall. Central projection uses the eye position,
and the order of each axis range determines the wall's inside. This also works at `webglLayer: 0`. Ordinary lines and curves
keep their SVG layers. Explicit layers on axes, planes, meshes and plane polyhedra
take precedence. For example, use `xPlaneRear: {polyhedron: {layer: 5}}` to set the
layer of a shaded wall's faces. Removing the last surface restores the native order.

The optional view setting `webglLines: true` clips native layer 12
segments and centre axes against a single opaque `glsurface3d` on the default
layer of an SVG board. It also works in `createSurfaceView`. It leaves the
stroke, arrows, animation, focus and JSXGraph's geometric picking on the
original elements. A segment on a plane stays visible. At a fold a nearer
part of the mesh can hide it.

Use only for ordinary strokes and markers extending at most 32 CSS pixels
from the segment. This option costs a mesh sweep per line. On a curved
surface the depth of the stroke away from its centre is approximate.
Clipped parts do not receive native DOM pointer events, even though
JSXGraph still picks them. Raising a segment with `toTopOfLayer()` or
`dragToTopOfLayer` works as on an ordinary segment. If depth ordering is
enabled, the next board update can put it back in depth order.
Use the export method below. The option
is off by default. A second drawable, transparent surface, depth offset,
z clipping, non-occluder, shifted mesh or vertices outside the depth range
select the existing layer order. Other marks, including curves, keep their
existing behaviour.

For interactive
motion use `layer.setMotion(true)` before the first change, then
`layer.setMotion(false)` and `board.update()` on release or cancellation.

WebKit can composite an accelerated canvas over foreground SVG elements. On that
engine, a second canvas in the same host displays a copy of the current frame.
WebGL still renders the geometry and supplies depth for picking. This copy costs
one 2D draw per rendered frame. Chromium and Firefox display the GL canvas directly.

Modes include `pending`, `webgl2`, `webgl1`, `cpu`, `lost`,
`released`. Board events `glmode`, `glcontextlost` and `glcontextrestored` are emitted via
`board.triggerEventHandlers`.

By default, `JXG.GL3D.GLBudget.max` allows six contexts per runtime.
Boards on screen have first choice, then boards within 200 CSS pixels
of the viewport. Within each group, boards get contexts in document order.
Views on one board use registration order. If more than six views are
visible, the others use wireframes and CPU picking until a slot is free.
A view beyond the margin gives up its context after `GLBudget.offscreenMs`
(30 seconds) or sooner if needed. It can display a snapshot in the meantime.
Printing and a pending context restoration can delay reassignment.

An embedding page can divide its budget between windows by setting each runtime's `GLBudget.max` at
run time. Lowering it releases excess contexts synchronously. Zero selects CPU rendering for every view.

With the matching core build, SVG export, export to canvas and the screenshot button
ask each visible picture for its current frame, including views outside the viewport.
GL3D replaces the canvas with a PNG in the exported copy. Views without a usable
context contribute their wireframe. The last picture unregisters the board’s exporter on removal.

```js
const uri = board.renderer.dumpToDataURI();
```

For a custom capture, use `JXG.GL3D.GLLayer.withExportFrames(board, capture)`.
Start the capture synchronously. Decoding the image can be asynchronous.

Printing shows a snapshot while the live drawing is hidden. If the print layout changes the
board's dimensions, GL3D redraws the snapshot at the new size to keep it aligned with SVG.
Printing needs a context for every figure on the page at the same time. Figures beyond `GLBudget.max`
print as a wireframe, so raise it on a page with more than six figures that will be printed.
The browser can impose a smaller limit, especially on phones.
With `resistFingerprinting`, Firefox replaces the picture in exports and print with noise. The
figure on the screen, picking and hidden lines still work.
When embedding an exported
SVG in HTML, set `img.src`, await `img.decode()`, then append the image. WebKit can
otherwise omit nested PNGs until the next repaint. Standalone SVG files open directly.

`webgl1` uses `OES_standard_derivatives` when
available, and uploads indices
as `Uint16` whenever they fit (65536 vertices or fewer), a `Uint32Array` included; larger meshes need
`OES_element_index_uint`. The picture releases the layer on view removal, board disposal,
container reuse or failed creation.
A failed render also releases its context
and returns the surface to its wireframe.
If a context stays lost for one second on screen, GL3D tries a fresh context
once. If the browser takes that one too, the wireframe stays until the browser
restores the context or the view releases it. Leaving the screen cancels the
retry timer. Restoration and release reset the retry limit. A restored WebGL 1
context asks for `OES_standard_derivatives` again. Without it, shading
uses per-vertex normals and omits the wire grid.

The depth range of the GL projection (`projection.depthRadius`) covers the box and the drawn data
(`layer.dataBounds()`, the union of the visible surfaces' finite vertices within their z clip) up to
`MAX_DEPTH_FACTOR` (16) box half-diagonals, so surface parts that stick out of the box are not cut by the near
or far plane.

Two resolution factors, both public properties of the layer:

| property | default | meaning |
|---|---|---|
| `pickScale` | `1` | buffer pixels per CSS pixel of the depth/uv pick buffer that `pick`, `isOccluded` and the hidden-line tests read. `0.5` quarters the pixel count; the depth tolerance adapts to the pixel spacing |
| `renderScale` | `1` | a factor in (0, 1] on the colour canvas' backing store, relative to on-screen CSS px × `min(2, devicePixelRatio)`. Fullscreen and CSS enlargement can increase the longest edge up to 4096 pixels. Values outside (0, 1] mean 1. A change takes effect at the next render; the canvas is upscaled by CSS. It does not touch the pick buffer, which `pickScale` controls |

In CPU mode, `renderScale` also scales the number of wireframe lines. Returning it to 1
restores the configured line count on the next board update, even at the same camera position.

Call `layer.setMotion(true)` before navigation updates, then `layer.setMotion(false)` and update the
board on release. Ending motion restores both scales to their pre-motion values.
The preview uses half-size colour and a quarter-scale CPU depth buffer at the
current pose. Both passes use the same `motionMesh` preview, normally sampled at up to 32 steps
per axis. Each reduced vertex has its original index in `sourceIndices`, so a custom `colorMap`
reuses the corresponding colours without calling the function again. The full mesh and colours
remain available through `mesh()` and `style()`.

For a drag that only moves SVG overlays, call `layer.setMotion(true, { overlayOnly: true })`.
This previews depth at quarter resolution while keeping the full colour frame.
Call `layer.setMotion(false)` and update the board when the drag ends.

For sampled graphs with up to 16 missing triangles, the preview keeps additional samples along
hole boundaries. Graphs with more missing triangles and parametric meshes with any missing
triangles keep the full mesh. Narrow parametric meshes of at most 32² cells also keep all their
corners, even when one axis exceeds 32 steps. Translucent graphs with the same domain and
`resolution` keep the full mesh if one of them has missing triangles, so that they have the same grid lines.

During motion WebGL 2 retains fences for the last three colour draws. On release the layer checks
the oldest of those three once with a zero timeout. If it is still pending, the CPU rasterises the
full mesh at full pick resolution for this pose. Subsequent camera or geometry changes can use GPU
readback again. WebGL 1 uses the ordinary full-resolution readback on release.

## Files

`projection.js` (camera matrices), `depth.js` (depth/uv buffer, picking, occlusion tests, seam-aware uv test),
`mesh.js` (sampling, seam detection), `contour.js`, `runs.js` (visible/hidden runs, dashes, arrow heads),
`colors.js` are pure and tested in Node.
`programs.js`, `renderer.js`, `layer.js` are the WebGL runtime. `index.js` installs the elements and binds the
namespace it was given (`namespace.js`): code that runs after load reads `JXG` from there, not from `globalThis.JXG`.

Use a browser with ES2021 support. WebGL is optional.

## Checks

From the project root, with both builds available, run the numerical tests with
`node --test extensions/surface/test/*.test.js`. With the local server above running,
open [the integration suite](http://127.0.0.1:8123/extensions/surface/test/integration.html)
in the browser of your choice. The tests install GL3D in a separate frame and
leave the main window on plain core. Run `make test` for the core suite.

`make test-gl3d` builds both scripts, runs the numerical tests and checks the extension in Chromium.
For automated pointer, pixel, fallback and export tests, use a disposable checkout.
The optional runner installs locally without changing the project manifest or lockfile.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
make test-gl3d
```

To use an installed Chromium, set `CHROMIUM` to its executable path and skip the
browser download. The pixel comparison of printed output uses `pdftoppm` when available.
