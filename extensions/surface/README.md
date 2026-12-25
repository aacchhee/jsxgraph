# WebGL surfaces for View3D

Run `npm ci` and `make core gl3d` at the repository root. Serve that directory over HTTP
and open [the moving saddle](gl3d.html). The example combines a JSXGraph slider with a
surface and a polyline. Tab to the slider or point and use arrow keys to move it.
Drag the view or use Ctrl and the arrow keys to rotate it.

Load `distrib/jsxgraphcore.js` and then `distrib/jsxgraph-gl3d.js`. The optional script installs
`JXG.GL3D` into the current JSXGraph namespace. Existing SVG surface creators keep their
default behavior. This build uses an ordinary `glpicture3d` element with the
View3D camera and box proportions in this checkout.
Use `view.create('glsurface3d', [height, xRange, yRange])` for a graph. For a
vector function add `{parametric: true}`. Call `JXG.GL3D.occlude(point)` after
creating a native point, text, curve or line to show its hidden parts differently.
On an SVG board, default coordinate axes sit behind the WebGL surface. Rear walls and
grids move behind it when they are farther from the camera than the box centre. Lines and curves keep their SVG layers. Use `webglLayer` on the view to position its
canvas among other board elements.

If WebGL is unavailable the same construction uses an
SVG wireframe and CPU depth testing. See [elements and view methods](gl3d/README.md) for
the API, the limits of picking near folds, and context management.

## Surface Explorer and lessons

Run `make core surface` and serve the repository root over HTTP. Open
[Surface Explorer](index.html), [linked lessons](lessons.html),
[the scene gallery](scene.html) or [time plots](time.html).
The Explorer combines a graph with a map and a linked point. Rotate the graph
until the surface hides the point. Its marker becomes a ring and the vertical
drop disappears. Rotate back to restore both.

For an embedded Explorer, include `distrib/jsxgraph.css` and `explorer.css`, then
load `distrib/jsxgraphcore.js` and `distrib/jsxgraph-surface.js` from the same
build. The application already includes GL3D and the scene builder. The smaller
`jsxgraph-time.js` needs just the core for its two-dimensional lessons.
The separate `make scene` target still builds the standalone scene example.

| Bundle in `distrib/` | Entry points |
| --- | --- |
| `jsxgraph-surface.js` | `SurfaceExplorer`, `SurfaceScene`, `SurfaceShare`, `mountSurfaceLesson`, `SurfaceLessons`, `SurfaceMath`, `LinkedBoards` |
| `jsxgraph-time.js` | `mountTimeLesson`, `LinkedBoards` |
| `jsxgraph-gl3d.js` | `JXG.GL3D` |
| `jsxgraph-scene.js` | `JXG.SurfaceScene`, used with the separate GL3D bundle |

```js
const figure = SurfaceExplorer.mount('#figure', {
    expression: 'x^2+y^2',
    domain: [[-2, 2], [-2, 2]],
    point: [0, 1],
    controls: ['critical'],
    overlays: ['critical']
});
// When removing the host, call figure.destroy().
```

### Using the Explorer

Click the surface or drag on the map to choose a point. Drag the surface to turn
the view. On a touch screen, start horizontally to turn the view or move across
the map. Swipe vertically outside draggable controls to scroll the page. A
second finger can end the turn and let the browser handle a pinch. With the 3D
plot focused, use the arrow keys to rotate and `+` or `−` to zoom. Tab to the
direction handle and use the arrow keys to turn it. Enter in either coordinate
field applies both coordinates. The angle is in degrees counterclockwise from
positive x.

The arrow on the red section points along increasing signed distance and can
point downhill. Near a boundary the shaft can approach the point from negative
distance and the map handle can sit at the opposite end, labelled −u. Rotate
the view if the projected arrow becomes too short. Read the gradient components
and the unit direction from the numerical readout.

### Explorer options and handle

- `editable` allows formula changes and `movable` allows free point selection.
  Use `point: null` for an unanswered plot and `clear: true` for a Clear button.
  `domain` is an array of two finite, increasing ranges.
- `overlays` selects what is visible initially. `controls` selects which layers
  readers can toggle. Both accept `x`, `y`, `plane`, `gradient` and `direction`,
  plus the analysis keys below. Use `controls: []` for fixed overlays.
  `angle` defaults to 45 degrees.
- `linked: 'profile'` puts the directional section on the right over the
  signed-distance interval `profileRange: [min, max]`. The default right-hand
  board is a contour map. See the `slope` and `saddle` presets in [presets.js](presets.js).
- `slider: {label, min, max, step, value, unit, angle}` supplies a lesson control.
  For example, `path: x => [x, 2 - x]` moves P along a path, `level: ({z}) => z`
  intersects the mesh at P's height, and `slider.angle: true` sets the section
  angle. The `road`, `slope` and `level` presets have complete examples.
- `examples` maps menu labels to formulas. Use `formulaLabel` for a fixed caption,
  as text or a function returning a fresh DOM node. Use `labels` to translate
  English UI strings, `locale`, `precision` and `units` for displayed values, and
  `describe({p, z, gradient, u, parameter, fmt})` for a lesson-specific readout.
- `camera: {azimuth, elevation, zoom, projection, trackball}` sets the initial
  camera. Projection can be `'parallel'` or `'central'`. The default Explorer
  resolution is 96 and the mesh supports up to 250 steps per axis. Read the
  camera with `figure.camera()` and update it with `figure.camera(next)`.

`figure.answer()` returns a fresh `{point: [x, y]}` or `{point: null}`. Use
`figure.restore({point: [x, y]})` to apply valid coordinates and `figure.clear()`
to clear the selection. Editing the fields starts a draft, and Enter or Set point
commits the pair. A new formula that is undefined at P clears the previous answer.
`figure.onChange(fn)` returns an unsubscribe function. A new mount replaces the
previous figure on the host. `figure.destroy()` releases its observers, listeners,
graphics and boards.

`figure.inspect()` exposes camera, overlay, point, picking and map information.
Use `figure.board3d`, `figure.view3d` and `figure.mapBoard` for the underlying
objects. Map movements are batched by animation frame and the release applies the
last position. Subscribe to `figure.onChange` for answer changes from a map drag.

### Critical points and constrained extrema

The `critical` overlay searches for points where the gradient is zero. It
classifies them by the second-derivative test and marks them in the map and on
the surface. The readout says so when there are more than 32 critical points or
when they are not isolated, for example along a line. These are numerical
estimates, and close or degenerate features can escape the search.

Set `constraint` to add a level curve `g(x, y) = c`. The `constraint`, `levelf`,
`gradients` and `extrema` controls show the constraint, the level curve of the
objective through P, the two gradients, and the constrained extrema. `cRange`
adds a slider. Snap is enabled for a constraint and can be turned off with
`constraint.snap: false`. The readout gives a multiplier when the constraint
derivative is usable.

```js
SurfaceExplorer.mount('#figure', {
    expression: 'xy',
    domain: [[-1.6, 1.6], [-1.6, 1.6]],
    point: [1, 0],
    constraint: {g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c'},
    controls: ['constraint', 'levelf', 'gradients', 'extrema'],
    overlays: ['constraint', 'levelf', 'gradients']
});
```

The search is scheduled after 150 ms of inactivity. Use `figure.inspect().analysis`
to see its results. [Lessons](lessons.html) includes both `critical` and `lagrange`.

## Expressions and parameters

The parser accepts numbers, declared variables and parameters, `pi`, `e`, `+`,
`-`, `*`, `/`, right-associative `^`, parentheses and implicit products such as
`7xy` or `2(x+y)`. Available functions include `sin`, `cos`, `tan`, `asin`, `acos`,
`atan`, `sinh`, `cosh`, `tanh`, `exp`, `sqrt`, `abs`, `log` and `ln`. Trigonometric
arguments are in radians. The Explorer uses `x` and `y`. A scene object supplies
the variables it needs, such as `u,v`, `t` or `r,theta`. Angular expressions accept
`theta` or `θ`, and spherical formulas also use `phi` or `φ`.

On pages that use decimal commas, the Explorer formula field accepts
`0,5x^2` and `sin(0,5)`. Plotting changes the decimal sign to a point in the
field, the interpreted formula and shared links. For `(1,2)` or `log(8,2)`
the Explorer asks for clarification. Use `1.2` for a decimal and the x and y
fields for a point. Each function takes one argument. English pages, lesson definitions and
links use decimal points.

Both the Explorer and a scene accept up to six `params`. Names are single letters
from `a`–`d`, `f`–`q`, `s` and `w`. Bounds can be constant expressions such as
`'4pi'`. `value` defaults to the minimum and `step` to one hundredth of the range.
Write `a*sin(x)` for a product, since `asin(x)` means arcsine.

```js
params: [{
    name: 'a', min: 0, max: 2, step: 0.05, value: 1, label: 'a',
    animate: {mode: 'bounce', period: 4, autoplay: false}
}]
```

`animate: true` uses a six-second bounce. The animation object accepts `bounce`,
`loop` or `once`, a period in seconds, and `autoplay`. Autoplay respects reduced
motion. The Play button remains available. Moving a parameter slider stops
playback. Dependent meshes can use a lower resolution during playback and return
to the selected resolution after pausing. Explorer playback uses at most 32
steps per axis.

`handle.params()` returns the parameter set, with `get`, `set`, `values`,
`setValues` and `subscribe`. Figures also offer `play()` and `pause()`. The Explorer
can discover undeclared letters with `autoParams: true` and supplies values in
`[0, 2]` starting at 1. It shows controls for the parameters its formula uses.

## Shareable links

The full surface bundle exposes `SurfaceShare.attach`. Give each figure its own
key. It updates the `#sx.<key>=<payload>` entry after a 400 ms delay using
`history.replaceState`. A pasted link in the same tab can select another gallery
preset or replace a custom scene. The hash retains headings and entries for
other figures. `button: true` adds a Copy link button.

```js
const share = SurfaceShare.attach(figure, {key: 'critical', button: true});
const url = share.link();
// When disposing the figure, also call share.detach().
```

An Explorer link records the point, camera, angle, layers, parameters, lesson
slider and edited formula where relevant. A scene link records camera, parameters,
gliders, visibility and controls. `{spec: true}` includes a custom scene's
declarative specification, as used by the editor in [scene.html](scene.html).

The payload is base64url JSON with a 4,000-character limit. The full hash has
an 8,000-character limit. The reader and writer also check nesting, key count
and string length. If a state exceeds a limit, clicking the button shows “Too
large to share” for a few seconds and copies nothing, `link()` returns an empty
string, and `error()` exposes the error. The
scene editor shows the message below the editor. Reducing the spec can restore
sharing. `onError(error)` lets an embedding page show its own message.

The figure checks decoded values against its own camera, parameters, object ids
and parser. `applyShareState(...).rejected` lists invalid fields. The gallery
validates a shared custom scene with the same compiler and cost limits as edited
input. Shared custom scenes use the page's UI text. `SurfaceShare.encode`,
`decode`, `read` and `write` also work without a mounted figure.

## Tests

`npm run test` builds core and runs the normal Jasmine suite through Karma. The
extension specs import the source into a separate iframe to avoid changing other tests.
They also run when the browser lacks a WebGL context.

The following checks exercise the module boundary, bundles and source in Chromium.
To reproduce it locally with Node 24 after building with `make core scene surface`, run the following from the repository root.

```sh
npx eslint extensions/surface
node --test 'extensions/surface/test/*.test.js'
pw=$(mktemp -d)
npm install --prefix "$pw" playwright@1.63.0
"$pw/node_modules/.bin/playwright" install chromium
NODE_PATH="$pw/node_modules" JXG_REQUIRE_BROWSER=1 node --test --test-concurrency=1 'extensions/surface/test/browser/*.browser.js'
```

The browser harness uses ANGLE with SwiftShader. It exercises WebGL 2, WebGL 1, disabled
WebGL, context loss and restoration, multiple views and the CPU fallback. Hardware drivers
and physical touch devices still need separate checks.

## Optional scene builder

Run `make core scene` to build both scripts and open [a moving intersection](intersection.html)
from the same local server. Include `scene.css` and load `jsxgraph-scene.js` after
`jsxgraph-gl3d.js`. The scene bundle reads the mesh resolution limit and seam detector
from `JXG.GL3D.mesh` and sets tick spacing with `JXG.GL3D.contour.niceStep`.
It creates level curves through View3D's `contour3d` element.
The renderer and its elements work independently of this script.

```js
const handle = JXG.SurfaceScene.mount(document.getElementById('scene'), {
    params: [{ name: 'a', min: 0, max: 2, step: 0.1, value: 1 }],
    objects: [
        { id: 'S', type: 'graph', z: 'a*sin(x)*cos(y)', x: [-3, 3], y: [-3, 3] },
        { id: 'P', type: 'point', at: { on: 'S', uv: [1, 0.5] }, name: 'P' },
        { id: 'L', type: 'levels', of: 'S', levels: 5, on: 'floor' }
    ]
});
```

The builder validates expressions, domains, object references and sampling limits
before allocating a board. On a bad specification it returns a handle with `view === null`
and displays the errors in the host. A new mount replaces the previous scene there.

### Scene specification

Use `box: 'auto'` for ranges estimated from the objects, or supply three
`[min, max]` ranges. `boxAspect` accepts `'box'`, `'equal'` or a positive triple
of proportions. `camera` sets azimuth, elevation, projection and trackball.
Set `resolution: 'auto'` or a step count, with per-object overrides where
supported. `zClip` accepts `false`, `'auto'` or a range. `controls` selects from
`resolution`, `zclip`, `opacity` and `projection`. Set `params`, `locale` and
`labels` for parameters and UI text.

Parameter expressions are allowed in the ranges of objects, coordinate triples,
UV coordinates, frame parameters, lengths, scales and explicit level heights.
`box` and `zClip` of the scene take constants such as `'2pi'`. Use numeric values
for opacity, width, a level count and explicit resolution steps. This graph uses
a parameter in its domain and a fixed opacity.

<!-- parameter-example -->
```json
{
    "params": [{"name": "a", "min": 1, "max": 3}],
    "objects": [{"type": "graph", "z": "x*y", "x": ["-a", "a"], "opacity": 0.75}]
}
```

| Type | Example and options |
| --- | --- |
| `graph` | `{type: 'graph', z: 'x^2-y^2', x: [-2, 2], y: [-2, 2]}`. Use `axis: 'x'` with an `x` formula over `y,z`, or `'y'` with a `y` formula over `x,z`. |
| `parametric` | `{type: 'parametric', x: 'cos(u)', y: 'sin(u)', z: 'v', u: [0, '2pi'], v: [0, 1]}`. `seam` can be `'auto'`, `'none'` or `{u, v}` describing periodic or flipped edges. |
| `cylindrical` | `{type: 'cylindrical', z: 'r^2/2', r: [0, 2], theta: [0, '2pi']}`. The range key is `theta`, and the formula accepts `theta` or `θ`. |
| `spherical` | `{type: 'spherical', rho: '1+0.1sin(3theta)', theta: [0, '2pi'], phi: [0, 'pi']}`. `phi` is measured from the positive z axis. |
| `plane` | `{type: 'plane', point: [0, 0, 1], normal: [1, 1, 2]}`. Use `size` for a square of that half-side or let the view box cut the plane. |
| `curve` | `{type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't/4', t: [0, '4pi']}`. A curve on a surface uses `on`, `u`, `v` and `t`. |
| `line` | `{type: 'line', point: [0, 0, 1], direction: [1, 1, 2]}`. Use `range: [t0, t1]` or let the box set the visible interval. |
| `vector` | `{type: 'vector', at: [0, 0, 0], v: [1, 0.5, 0], name: 'a'}`. |
| `point` | `{type: 'point', at: [1, 0, 0]}` or `{type: 'point', at: {on: 'S', uv: [0.5, 0.5]}}` for a glider. |
| `levels` | `{type: 'levels', of: 'S', levels: 9, on: 'both'}`. `on` accepts `'surface'`, `'floor'` or `'both'`. |
| `intersection` | `{type: 'intersection', of: ['A', 'B']}`. At least one surface must be a graph or plane. |
| `gradient` | `{type: 'gradient', of: 'S', at: 'P', position: 'floor', scale: 1}` for a graph over x and y. `position` can also be `'surface'`. |
| `normal` | `{type: 'normal', of: 'S', at: 'P', length: 1}` uses the surface normal at P. |
| `frame` | `{type: 'frame', of: 'C', at: 's', length: 0.7}` shows the Frenet frame, osculating circle and curvature and torsion readout. |

Accepted style fields depend on the object type. Common fields include `color`,
`opacity`, `width`, `dash` and `name`. A surface can use a fixed `colorRange`
while a parameter plays. For each type's keys, see [the object registry](scene-objects/index.js).
An explicit `id` starts with a letter and can contain letters, digits, underscores
and hyphens. If omitted, the compiler derives it from the type and position.

Errors in a specification name the corresponding field. Each scene allows up to
32 objects, one million mesh vertices and four million contoured cells. Surface
budgets allow for the resolution controls raising the sample count, and level
curves on both the surface and the floor count for each position. An automatic
box samples at the current parameter values and, with up to three parameters, at
their endpoints. With more parameters, give the box explicitly.
`inspect().ticks` exposes the tick choices.

### Scene handle

Use `handle.object('S')` to get the underlying View3D element, `handle.params().set('a', 0.5)`
to update a parameter and `handle.setCamera({projection: 'central'})` to change projection.
A point on a surface can be dragged or focused and moved with the arrow keys. The
`answer()` and `restore(state)` methods save and restore point positions. Call
`handle.destroy()` when removing the host. It releases the board, listeners and renderer.

Use `handle.view` and `handle.board` for the underlying JSXGraph objects.
`setResolution(n)` or `setResolution('auto')` changes sampling. `setZClip(false)`
clears clipping and `setZClip([lo, hi])` sets the visible heights. `setVisible(id, bool)`
controls one object. `camera()` reads the current camera and `setCamera(...)`
changes it. `onChange(fn)` subscribes to answer updates and returns an unsubscribe
function. `shareState`, `applyShareState` and `onShareChange` manage the shared state.

A glider's `at.uv` sets its initial surface parameters, even when expressed in terms of a
slider. Later slider edits keep the current glider parameters and clamp them to the new domain.
The saved `answer().points[id]` remains an XYZ triple. A glider on a parametric surface also
saves `answer().uv[id]` to identify its sheet. To restore older XYZ-only answers, the scene
searches for matching parameters on the current surface. It skips a glider if the recovered
point differs by more than 10⁻⁶ in any coordinate. At a self-intersection, XYZ alone cannot
distinguish coincident sheets. `restore` returns true if it restored at least one glider.

If a parameter edit makes a range or another object invalid, the controls and
`inspect().params` show the attempted values. The alert identifies the error.
The scene keeps the last valid geometry, point answers and shared values for that
edit until the affected objects pass validation together. A glider must have finite
coordinates at its clamped position on the proposed surface. A shared link can
change the surface and move the glider to a valid position in the same edit.

The opacity slider sets all surfaces together and saves that value in
`shareState().ctl.opacity`. A later `setOpacity(id, value)` changes just that object
for the current session. It leaves the slider and shared value unchanged. The next
slider change applies to all surfaces again.

Intersections are sampled. The solver refines crossings, checks the residual on
both surfaces and breaks paths at detected discontinuities. Features smaller than
a grid cell and tangencies between samples can escape detection. Increase the
intersection's own `resolution` when checking a fine feature. A cone apex or a
sharp ridge has no unique normal, so the normal arrow disappears there.

The [object registry](scene-objects/index.js) lists the available constructions.
The [browser examples](test/browser/scene-objects.browser.js) cover coordinate surfaces,
intersection curves, tangent vectors and moving frames. The optional builder uses no
preset gallery, application UI or assessment package.

### Extending the object registry

Each type defines its accepted `keys`, the reference kinds it `provides`, and
its build `phase`. Phase 0 constructs surfaces, phase 1 constructs curves,
points and vectors, and phase 2 constructs objects that depend on other objects.
`normalize(o, v, ctx)` validates the fields and returns the compiled object.
Use `v.fail(path, message)` to identify an invalid field. `bounds(o, add, ctx)`
contributes samples to the automatic box, `build(o, ctx)` creates the View3D
element, and `update(el, o, ctx, prev)` reapplies changed parameters. A curve
can expose `path(o)` and `range(o)` for frames.

A type with resolution-dependent work can implement `lower(el, o, n, ctx)`.
The scene asks for a preview resolution during playback and passes `null` once
the values settle. The optional `cost(o)` returns `{vertices, contour}` for
the parts of the scene budget the object uses. Register types in the
`definitions` list in [scene-objects/index.js](scene-objects/index.js) and
cover validation and construction in the corresponding Node and browser tests.

`ticks.js` chooses ranges and tick values for the box of a scene. `niceRange([lo, hi])` widens a range to
round ends (symmetric when it nearly is), and `niceTicks([a, b])` uses a step of 1, 2, 2.5 or 5 times a
power of ten. It falls back to the endpoints when fewer than two ticks fit. For example, widen [−3, 4] to
[−4, 4] with ticks −4, −2, 0, 2, 4.

- `niceTicks([0, 10]) → [0, 2.5, 5, 7.5, 10]`
- `niceTicks([0, 1]) → [0, 0.25, 0.5, 0.75, 1]`

## Presets and lesson data

The gallery offers `plot3d`, `parametric`, `mobius`, `intersect`, `vectors`,
`wave`, `coordinates`, `planes` and `frenet`. It mounts one preset at a time
and provides a Custom spec editor. `mountSurfaceLesson(node, name, attrs)`
mounts a named lesson from the full bundle. Use `SurfaceLessons.sceneNames`
for the registered names and `SurfaceLessons.lessonOptions(name, attrs)`
to build the options without mounting a figure.

[scenes.json](scenes.json) holds the accepted lesson attributes, descriptions,
translation data and time-plot titles. [presets.js](presets.js) holds the
Explorer configurations and declarative scene specs. Add a lesson description
and its translations in the data file and add the configuration to the matching
registry in `presets.js`. The `scenes.test.js` suite checks the data and
configuration together. Set `lang: 'nb'` for the Norwegian lesson text and
number formatting. The time bundle exposes `mountTimeLesson(node, name, attrs)`
for the lessons described in [time.html](time.html).

## Fallbacks and rendering limits

The renderer tries WebGL 2 and then WebGL 1. A CPU fallback draws the wireframe
and uses depth testing for hidden lines. With the fallback the map, controls
and animation remain available. In the built-in applications, inspect
`.sx-view[data-gl]` or use `handle.inspect().mode` to see the current mode.

The context is allocated when the figure is near the viewport. The default
budget is six live contexts per runtime. Offscreen figures can release their
contexts and display snapshots. They reacquire when visible and a context is
available. With all slots in use by nearby figures, new figures can start with
a wireframe. Context loss also shows a wireframe while the layer recovers.
The [GL3D documentation](gl3d/README.md) describes export and print behavior,
browser requirements, and how to adjust the context budget.

Surface points and gliders use sampled geometry. Fine features can fall between
samples, and unresolved seams or discontinuities can change the result of a
hidden-line or intersection calculation. Increase the resolution to inspect a
small feature and check the formula's domain near poles. The Explorer's numerical
derivative check can suppress undefined tangents and normals. It estimates
slopes and curvature from samples.

| Source | Role |
| --- | --- |
| `gl3d/` | View3D elements, rendering, occlusion and context lifecycle |
| `explorer.js`, `explorer-math.js`, `state.js`, `panel3d.js`, `map.js` | Explorer controls, parser, linked view and map |
| `scene.js`, `scene-spec.js`, `scene-objects/` | Declarative scenes, validation and object construction |
| `params.js`, `param-controls.js`, `share.js` | Parameter state, playback and shareable links |
| `presets.js`, `scenes.json`, `time.js` | Preset figures, lesson descriptions and time lessons |
