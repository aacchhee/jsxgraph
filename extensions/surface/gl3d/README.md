# gl3d: a WebGL backend for JSXGraph View3D

Load the extension after JSXGraph core, or import `install` from `./index.js`
and call `install(JXG)` for an existing JSXGraph namespace. A second installation
on the same namespace reuses the registered elements and GL budget.

```html
<script src="jsxgraphcore.js"></script>
<script src="jsxgraph-gl3d.js"></script>
<script>
const board = JXG.JSXGraph.initBoard('box', {boundingbox: [-1, 1, 1, -1], axis: false});
const view = JXG.GL3D.createSurfaceView(board, {box3D: [[-3, 3], [-3, 3], [-1, 1]], boxAspect: [1, 1, 0.74]});
const s = view.create('glsurface3d', [(x, y) => Math.sin(x) * Math.cos(y), [-3, 3], [-3, 3]], {resolution: 96});
</script>
```

The camera is View3D's: `view.matrix3D` and `view.projectionType` are read on every draw, so the
trackball, central projection, `setView` and the sliders apply to the GL canvas unchanged. Points,
curves, text and axes stay ordinary SVG elements with View3D depth ordering.

`createSurfaceView` sorts each pair in `box3D` into ascending order. Use the native
`view3d` creator to keep a descending interval.

Set values before calling `board.update()`. By the time an `update` handler runs,
the renderer has drawn the frame. A change there appears on the next update.

## Elements

### glsurface3d

```js
view.create('glsurface3d', [F, [x0, x1], [y0, y1]], attrs)         // F(x, y) -> z
view.create('glsurface3d', [X, Y, Z, [u0, u1], [v0, v1]], attrs)   // functions of (u, v)
view.create('glsurface3d', [grid], attrs)                           // a pre-sampled grid that shares its triangles
```

`functiongraph3d` and `parametricsurface3d` also create this element when given `renderer: 'webgl'`.
The latter accepts `[(u, v) => [x, y, z], uRange, vRange]` both on creation and on `setData`.

Transformed copies of a WebGL surface are unsupported. Apply the transform inside
the parameter functions or use a native surface as the source.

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
| `fillOpacity` | `1` | transparency. Translucent surfaces are sorted and drawn in two cull passes |
| `zClip` | `false` | `false`, `'auto'` (mesh z range) or `[zlo, zhi]`. Both limits are inclusive at the mesh's Float32 precision in WebGL and on the CPU. |
| `wire` | `{visible: true, lines: 24, strength: 0.29}` | parameter-space grid in the shader (needs derivatives) |
| `lighting` | `true` | `0.80 + 0.26·abs(n·L)`, `L = normalize(-0.5, -0.32, 1)` in display space |
| `occluder` | `'auto'` | `true`, `false` or `'auto'` (`fillOpacity >= 0.75`). A non-occluder is not pickable |
| `polygonOffset` | `0` | Negative values pull the surface toward the viewer, e.g. `-1` for a tangent plane. Positive values push it back. |
| `wireframe` | `{strokeColor: '#5a7fa8', strokeWidth: 0.8, lines: 24}` | SVG hidden-line wireframe used in `cpu` mode |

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

Near silhouettes and folds, neighbouring pixels can belong to different sheets. A short span within
about two pick-buffer pixels of a grazing edge may switch between visible and hidden as the camera turns.
At `pickScale = 1` each buffer pixel spans one CSS pixel. At `pickScale = 0.25` it spans four.

### glmesh3d

```js
const vertices = [], faces = [];
for (const [points, polygons] of JXG.Parse3D.STL(bytes)) {
    const offset = vertices.length;
    for (const point of points) vertices.push(point);
    for (const face of polygons) faces.push(face.map(i => i + offset));
}
const model = view.create('glmesh3d', [vertices, faces], {
    fit: true, up: 'y', shading: 'smooth', angle: 35, edges: true
});
```

The loop combines every solid in one file. Each solid numbers its corners
from zero. Adding the offset keeps its faces attached to the right vertices.
Fitting once preserves the relative size and position of the parts. With
separate elements, use the same scale and shift for all of them and leave
`fit` off.

Supply the vertex and face arrays of a model. Use xyz rows and zero-based
index rows, or flat arrays of xyz and index triples. Typed arrays work in
either position. A dictionary of vertices takes face rows of keys. The
element samples functions and point references when created or given
`setData([vertices, faces])`. Change data through that method and replace
colour arrays as a whole. A rejected replacement leaves the current model
in place. Use `view.removeObject(model)` to remove it.

The mesh skips faces with fewer than three corners, including points and
edges from `toSTL()`. Face numbers and colours still refer to the original
rows. Adjacent coincident corners of a polygon
are joined before splitting, including a repeated closing corner. Simple planar polygons, including
concave ones, are split by ear clipping. Use triangles for large faces.
Holes in a polygon, self-intersections and individual
face attribute objects are unsupported. A missing, non-finite or
out-of-range coordinate or index is an error. Faces without area are
skipped for drawing. If any polygons are present, at least one triangle
must have area. Open shapes are allowed.
The mesh is clipped to the six box planes without adding caps.

| Attribute | Default | Meaning |
|---|---|---|
| `up` | `'z'` | Input axis pointing along world +z. Use `'y'` for (x, −z, y) or `'x'` for (y, z, x). |
| `fit` | `false` | Keep input units. When true, centre the rotated vertex bounds in the view box and use the largest uniform scale that fits. |
| `scale` | `1` | Nonzero uniform multiplier about the world origin, or about the centre of the view box when fitted. |
| `shift` | `[0,0,0]` | Translation in world units after rotation and scaling. |
| `fillColor` | `'#4385ad'` | One CSS colour for both sides. Alpha is ignored. |
| `fillColorArray` | `[]` | When nonempty, one CSS colour per input face, shared by all its triangles. Clear before changing the face count. |
| `fillOpacity` | `1` | Always opaque. A value below one warns once per element. |
| `lighting` | `true` | Two-sided lighting. Back faces are always drawn. |
| `shading` | `'flat'` | One normal per triangle. Use `'smooth'` to average normals across shared edges within the angle. |
| `angle` | `40` | Crease threshold in degrees from 0 to 180. Larger changes of direction remain sharp. |
| `edges` | `false` | Draw boundary edges and creases above the threshold. Width is one device pixel. |
| `strokeColor` | `'#183448'` | Edge colour and fallback box colour. |
| `visible` | `true` | A hidden mesh neither draws nor occludes. |

Placement precedes clipping. Use the resulting **world coordinates** for
other elements, including the plane and line in the [example](../stl.html).
The default placement is the identity. View aspect and camera projection
still apply. For large or small units use `fit: true`. The renderer stores
Float32 positions relative to the usual layer origin. Coordinates farther
than 10¹² box widths from the lower bound on any axis are rejected because
clipping can lose the location of the box at that scale. To absorb roundoff,
a placed coordinate within `1e-12 * max(axis width, abs(wall))` of a box
wall is set to that wall before clipping.

The result of `view.pick(event)` has `element`, `xyz` in world coordinates,
`triangle` (zero-based after splitting, before clipping), `face` (zero-based
input row), `screen`, `depth` and `uv: null`. Near an edge the selected
pixel or a neighbouring pixel may decide the triangle. Gliders are
unsupported. Set `occlusion` on lines, curves and points as for a surface.

Normals follow the local winding across shared indices. Use shared vertices
at seams. Edges with more than two incident triangles are paired in input
order. For edges and smooth shading, a triangle whose height is at most
`1e-5` times its longest side borrows the direction of a regular neighbour
across that side when available. This keeps a flat patch connected even
when one triangle has zero area. Crease lines use a small colour offset, so nearly coincident surfaces
can disagree with picks there. No clipping contours are drawn.

Camera changes reuse the buffers. On WebGL 1 without 32-bit indices the
renderer splits draws into batches of up to 65,535 corners. The mesh uses
GPU depth even in motion when available. Reading it back for occluded
marks can wait for rendering. Without usable readback, CPU depth work grows
with the number of triangles. PNG, SVG export and print use the same layer
as `glsurface3d`.

Without WebGL or during context loss, up to 300 visible triangles after
clipping use an ordinary SVG `polyhedron3d` with opaque face colours.
Creation is deferred until the current board update has finished. Native
face ordering applies. Each face gets flat, two-sided lighting unless
`lighting: false`. There are no crease lines. A small fallback model can
cover a line even where the line is in front. The view sorts native faces
only on layers 12 and 13. Moving them to a lower layer can expose rear faces.
Larger models show their clipped bounds and warn once. The outline neither hides
marks nor answers picks. Restoring the context draws the full mesh again.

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
Contour updates apply to existing curves and to curves created later when the level count grows.
Changing `levels` or `position` draws the new curves in the same update. If the board is suspended,
they appear when the caller resumes updates.

### occlusion attribute

On `point3d`, `curve3d`, `line3d`, `text3d` (and on `polyline3d`, `arrow3d`, `contour3d`):

```js
occlusion: true | {opacity: 0.38, width: 0.55, dash: 0, hide: false, hiddenFill: null, hiddenStroke: null,
                   hiddenStrokeWidth: null, on: null, uv: null, bias: 4 / 16777215, step: 1, refine: 2, tag: null}
```

Hidden parts fade (opacity 0.38, width ×0.55), or dash or disappear. A point hides with `hiddenFill: 'none'`
(hollow). Internal point labels display literal text even when occlusion is off. `JXG.GL3D.occlude(el, opts)` is the
explicit form. With occlusion enabled, `line3d`, `curve3d` and `polyline3d` expose
`el.occlusionStats = {visible, hidden, anyHidden}` after each update. The two lengths
are in pixels. For arrows read the shaft's statistics and for contours read each
component curve's statistics. Points and text expose the boolean `el.occluded`.
For the four native types the option is resolved at creation, including board
defaults. An explicit `occlusion: false` overrides a default.
For `line3d` and `curve3d`, each arrowhead follows the run containing its endpoint.
A later `setAttribute` keeps the occlusion styling: opacity, colour, width and visibility keys change the base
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
view.getDisplayScale()                      // [sx, sy, sz] from boxAspect
```

`view.pick` returns world parameters of the frontmost occluding surface. The buffer stores
perspective-correct parameters at pixel centres. A raw pick (`{refine: false}`) interpolates bilinearly
within a smooth patch and otherwise uses a nearby pixel, so grazing angles and seams can reduce its
accuracy. By default Newton steps refine the parameters against the projected surface, following
periodic and flipped seams. Refinement falls back to the buffer if the candidate is hidden, lies on
the part that `zClip` removed, or misses the pointer by more than 0.75 CSS px.

A glider created on `functiongraph3d` uses core's nearest-point projection with either
renderer. Graphs created directly with `glsurface3d` retain vertical projection.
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

`boxAspect: null | [ax, ay, az]` is a view3d attribute: the displayed extents relative to x. World coordinates
stay real. `JXG.GL3D.createSurfaceView(board, opts)` builds a view with the bounding box, `boxAspect`, camera and
navigation (`'own'` or `'view3d'`); `toViewAngles`/`fromViewAngles` convert between `{azimuth, elevation}` and
View3D's `{az, el}`. `JXG.GL3D.createBoxAxes(view, opts)` draws tick labels and names with function-valued text.
With `navigation: 'view3d'`, View3D handles pointer rotation and its native keyboard
shortcuts for azimuth and elevation (Ctrl+arrow keys by default). Override them through
`attributes.az.keyboard` and `attributes.el.keyboard`.
With `navigation: 'own'`, native rotation is off and the default view leaves PageUp and PageDown to the page.
Pass a non-empty `attributes.values` list to opt into the core preset shortcuts.
On the original 1.14.4 keyboard handler, enabling native axis keys also retains the native presets
unless you supply `attributes.values: []`.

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
Use a lower layer number to place an object behind the surface. Images are on layer 0 by default,
so a background image needs `webglLayer: 1`. The image still covers the rear planes of the view's own axes.
A CSS background of the board does not. The canvas passes
pointer events through to the board. CPU wireframes follow `webglLayer` unless the surface has an explicit `layer`.
On boards without SVG, `renderer: 'webgl'` falls back to the native surface
creator and emits one warning per board. Native surfaces lack `setData` and
`mesh`. They cannot serve as a parent of `contour3d` or be picked with `view.pick`.
Use an SVG board for those operations.

While a view displays a WebGL surface, the default coordinate axes paint behind
the canvas. A rear plane and its grid move behind the canvas when the camera
looks at the inside of that wall. Central projection uses the eye position,
and the order of each axis range determines the wall's inside. This also works at `webglLayer: 0`. Ordinary lines and curves
keep their SVG layers. Explicit layers on axes, planes, meshes and plane polyhedra
take precedence. For example, use `xPlaneRear: {polyhedron: {layer: 5}}` to set the
layer of a shaded wall's faces. Removing the last surface restores the native order.

WebKit composites a hardware-accelerated canvas over later SVG siblings. On that
engine, a second canvas in the same host displays a copy of the current frame.
WebGL still renders the geometry and supplies depth for picking. This copy costs
one 2D draw per rendered frame. Chromium and Firefox display the GL canvas directly.

Modes include `pending`, `webgl2`, `webgl1`, `cpu`, `lost`,
`released`. Board events `glmode`, `glcontextlost` and `glcontextrestored` are emitted via
`board.triggerEventHandlers`. A view requests a context within 200 CSS px of the viewport. By default,
`JXG.GL3D.GLBudget.max` allows six contexts per runtime. When full, the least recently visible offscreen
view gives up its context and displays a snapshot. If all contexts are in use near the viewport, additional
views use the SVG wireframe and CPU picking until a slot becomes available. A lost context keeps its slot
until restored or released. Offscreen views give up their contexts after `GLBudget.offscreenMs` (30 s).
An embedding page can divide its budget between windows by setting each runtime's `GLBudget.max` at
run time. Lowering it releases excess contexts synchronously. Zero selects CPU rendering for every view.

SVG export (`dumpToDataURI`), canvas export, screenshots and print keep the selected order.
The exporter temporarily replaces each canvas host with a fresh PNG in the same group.
Printing shows a snapshot while the live drawing is hidden. If the print layout changes the
board's dimensions, GL3D redraws the snapshot at the new size to keep it aligned with SVG.
Printing needs a context for every figure on the page at the same time. Figures beyond `GLBudget.max`
print as a wireframe, so raise it on a page with more than six figures that will be printed.
Browsers limit the number of contexts too, often to 16 and to fewer on some phones.
With `resistFingerprinting`, Firefox replaces the picture in exports and print with noise. The
figure on the screen, picking and hidden lines still work.
When embedding an exported
SVG in HTML, set `img.src`, await `img.decode()`, then append the image. WebKit can
otherwise omit nested PNGs until the next repaint. Standalone SVG files open directly.

`webgl1` uses `OES_standard_derivatives` when
available, and uploads indices
as `Uint16` whenever they fit (65536 vertices or fewer), a `Uint32Array` included; larger meshes need
`OES_element_index_uint`. A layer destroys itself when its board is freed (`JXG.JSXGraph.freeBoard` deletes
`board.renderer`); it does not consult `globalThis.JXG`, which a second `jsxgraphcore.js` loaded later replaces.
A lost context that is never restored is dropped once the view goes offscreen, and a fresh one is created when
it comes back. A restored WebGL 1 context asks for `OES_standard_derivatives` again. Without it, shading
uses per-vertex normals and omits the wire grid.

The depth range of the GL projection (`projection.depthRadius`) covers the box and the drawn data
(`layer.dataBounds()`, the union of the visible surfaces' finite vertices within their z clip) up to
`MAX_DEPTH_FACTOR` (16) box half-diagonals, so surface parts that stick out of the box are not cut by the near
or far plane.

Two resolution factors, both public properties of the layer:

| property | default | meaning |
|---|---|---|
| `pickScale` | `1` | buffer pixels per CSS pixel of the depth/uv pick buffer that `pick`, `isOccluded` and the hidden-line tests read. `0.5` makes each readback 4× cheaper; the depth tolerance adapts to the pixel spacing |
| `renderScale` | `1` | a factor in (0, 1] on the colour canvas' backing store, relative to on-screen CSS px × `min(2, devicePixelRatio)`. Fullscreen and CSS enlargement can increase the longest edge up to 4096 pixels. Values outside (0, 1] mean 1. A change takes effect at the next render; the canvas is upscaled by CSS. It does not touch the pick buffer, which `pickScale` controls |

In CPU mode, `renderScale` also scales the number of SVG wireframe lines. Returning it to 1
restores the configured line count on the next board update, even at the same camera position.

Call `layer.setMotion(true)` before navigation updates, then `layer.setMotion(false)` and update the
board on release. Ending motion restores both scales to their pre-motion values.
The preview uses half-size colour and a quarter-size CPU depth buffer at the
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
corners, even when one axis exceeds 32 steps.

During motion WebGL 2 retains fences for the last three colour draws. For a view without a visible free mesh, on release the layer checks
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
