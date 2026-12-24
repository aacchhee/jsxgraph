# WebGL surfaces for View3D

Run `npm ci` and `make core gl3d` at the repository root. Serve that directory over HTTP
and open [the moving saddle](gl3d.html). The example combines a JSXGraph slider with a
surface and a polyline. Tab to the slider or point and use arrow keys to move it.
Drag the view or use Ctrl and the arrow keys to rotate it.

Load `distrib/jsxgraphcore.js` and then `distrib/jsxgraph-gl3d.js`. The optional script installs
`JXG.GL3D` into the current JSXGraph namespace. Existing SVG surface creators keep their
default behavior. This build needs version 1 of the View3D picture API.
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

## Tests

`npm run test` builds core and runs the normal Jasmine suite through Karma. The
extension specs import the source into a separate iframe to avoid changing other tests.
They also run when the browser lacks a WebGL context.

The additional job in [gl3d.yaml](../../.github/workflows/gl3d.yaml) compares two builds,
checks the module boundary and exercises the built script and source modules in Chromium.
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

Use `handle.object('S')` to get the underlying View3D element, `handle.params().set('a', 0.5)`
to update a parameter and `handle.setCamera({projection: 'central'})` to change projection.
A point on a surface can be dragged or focused and moved with the arrow keys. The
`answer()` and `restore(state)` methods save and restore point positions. Call
`handle.destroy()` when removing the host. It releases the board, listeners and renderer.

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

`ticks.js` chooses ranges and tick values for the box of a scene. `niceRange([lo, hi])` widens a range to
round ends (symmetric when it nearly is), and `niceTicks([a, b])` uses a step of 1, 2, 2.5 or 5 times a
power of ten. It falls back to the endpoints when fewer than two ticks fit. For example, widen [−3, 4] to
[−4, 4] with ticks −4, −2, 0, 2, 4.

- `niceTicks([0, 10]) → [0, 2.5, 5, 7.5, 10]`
- `niceTicks([0, 1]) → [0, 0.25, 0.5, 0.75, 1]`
