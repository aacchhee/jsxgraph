# Linked surfaces

The [SVG performance results and PR drafts](UPSTREAM-SVG-PERFORMANCE-2026-12-22.md)
cover nine core optimizations and two rendering fixes. The comparison includes
native View3D, 2D boards and playback in three physics labs.

The [nine core follow-ups](UPSTREAM-FOLLOWUPS-2026-12-22.md) include the 3D intersection
and dependency fixes, prefilled PR links and measurements on the demo.

Run `npm ci` and `make core surface` at the repository root. Serve that directory over HTTP
and open [the moving saddle](gl3d.html). The example combines a JSXGraph slider with a
surface and a polyline. Tab to the slider or point and use arrow keys to move it.
Drag the view or use Ctrl and the arrow keys to rotate it.

Load `distrib/jsxgraphcore.js` and then `distrib/jsxgraph-gl3d.js`. The optional script installs
`JXG.GL3D` into the current JSXGraph namespace. Existing SVG surface creators keep their
default behavior. Opt in with `renderer: 'webgl'` on a function graph or parametric surface.
On an SVG board, default coordinate axes sit behind the WebGL surface. Rear walls and
grids follow the camera, including the eye position in central projection. Lines and curves keep their SVG layers. Use `webglLayer` on the view to position its
canvas among other board elements.

If WebGL is unavailable the same construction uses an
SVG wireframe and CPU depth testing. See [elements and view methods](gl3d/README.md) for
the API, the limits of picking near folds, and context management.

The [upstream issue review](UPSTREAM-ISSUES-2026-12-21.md) covers all 62 open
reports at the time of the review. It includes the new PR drafts, test results
and remaining limitations.

See the [earlier 16 core comparisons](CORE-PRS.md) and the
[upstream branch and test index](BOUNDARY-AUDIT-2026-12-21.md) for the
standalone GL3D and scene candidates. The [follow-up audit](AUDIT-2026-12-21.md)
records the original failures and how to reproduce them. The
[verification after fixes](RECHECK-2026-12-21.md) lists the revised branches,
regression tests, performance measurements and remaining limits.

Build the browser runtime from this checkout with Node 24 and GNU Make.
The extension is ES modules under `extensions/surface/`, bundled by JSXGraph's own
webpack setup into three classic scripts.

```sh
npm ci
make core surface          # distrib/jsxgraphcore.js + the three bundles below
node --test 'extensions/surface/test/*.test.js'                       # unit tests (Node)
node --test --test-concurrency=1 'extensions/surface/test/browser/*.browser.js'   # browser tests (Playwright)
npx --no-install http-server -c-1 -p 4321
```

Quote the globs. `node --test extensions/surface/test/` (a directory) fails on Node 22.
Browser tests need Playwright (`JXG_TEST_PLAYWRIGHT` can point to it) and Chromium. Without
Playwright they skip. Set `JXG_REQUIRE_BROWSER=1` (the ctm-demo CI build does) to make a missing
Playwright fail instead, so the suite cannot pass with every test skipped.

| bundle | contents | globals |
|---|---|---|
| `distrib/jsxgraph-surface.js` | `gl3d/` + explorer + `SurfaceScene` + presets + `scenes.json` + sharing | `SurfaceExplorer`, `SurfaceScene`, `mountSurfaceLesson`, `SurfaceMath`, `LinkedBoards`, `SurfaceLessons`, `SurfaceShare` |
| `distrib/jsxgraph-time.js` | the 2D time lessons | `mountTimeLesson`, `LinkedBoards` |
| `distrib/jsxgraph-gl3d.js` | the upstream candidate only (`gl3d/`) | `JXG.GL3D` |

Two consecutive builds give identical bundles. The bundles are gitignored like
`jsxgraphcore.js`. `config/webpack.config.js` is not touched. The extension needs no change in `src/`,
but this branch carries some that upstream `ce2f37607` does not have: faster face colours, wireframes and
polyhedra (`src/3d`, `src/base/board.js`), cached attribute names (`src/base/element.js`), no duplicate
axis line (`src/base/line.js`), and fewer shadow, marker and opacity writes (`src/renderer`).

Browser support: the bundles are not transpiled. `jsxgraph-surface.js` needs ES2021 syntax, the ES2022
built-ins `Object.hasOwn` and `Array.prototype.at`, and `structuredClone`: Safari 15.4, Chrome or Edge 98,
Firefox 94 or newer. Below that every `jsxgraph-surface.js` entry point throws, and shows in its root,
"This browser is too old for this interactive figure. Please use Safari 15.4, Chrome 98, Edge 98 or
Firefox 94 or newer (missing: …)". See `gl3d/README.md`, Browser support.

Open `/extensions/surface/`. The static files also work with any ordinary web server.
See `index.html` for the CSS and classic script tags: `jsxgraphcore.js` first, then a bundle.
No framework, server-side math or installation on the student's device is required.

```js
const graph = SurfaceExplorer.mount('#figure', {
    expression: '7xy/e^(x^2+y^2)',
    domain: [[-2, 2], [-2, 2]],
    point: [0.5, 0.25],
    overlays: ['direction']
});
```

Click the surface or drag in the map. Drag the surface to orbit. On a touchscreen, start
horizontally to orbit or move across the map. Swipe vertically outside a draggable control to
scroll the page, or pinch to zoom the page. Tab to the direction handle to turn it with the
arrow keys. With the
surface focused, the arrow keys rotate and + and − zoom (PageUp and PageDown are
swallowed so that the page does not scroll). The camera is the JSXGraph View3D camera. The reset button only
changes the camera. Use Enter in either coordinate field to set both. Angle
is in degrees counterclockwise from the positive x axis. The arrow on the
solid red section follows increasing signed distance t.
It can point downhill. Near a boundary it can approach P from negative t, and
the map handle can be on the opposite end, labelled −u. If the projection is
too short for an arrow, rotate the view.
The unit vector is printed numerically. Curve tangents are dashed. The gradient
arrow shows orientation. Its display length leaves room for the direction
handle. Read the gradient components from the numerical readout.

The expression parser accepts numbers, x, y (and u, v, t, r, `theta`/θ, `phi`/φ or `rho`/ρ in a `SurfaceScene`),
declared parameters, pi, e, +, − (ASCII minus), *, /,
right-associative ^, parentheses, implicit products like 7xy or 2(x+y),
sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, sqrt, abs and natural
log or ln. Trig inputs in the expression are radians. It builds closures directly
from a restricted grammar. The formula preview spells out products.

## Author API

- `editable` and `movable` control the formula and free selection.
  Set `point: null` for an unanswered graph. Set `clear: true` for a clear button.
- `overlays` sets the initial display and `controls` the available checkboxes.
  Both accept arrays drawn from `x,y,plane,gradient,direction`. Empty controls
  keep the chosen overlays fixed. `angle` defaults to 45.
- `linked: 'profile'` with `overlays: ['direction']` uses a height profile in
  signed distance, with `profileRange: [min,max]`. Otherwise the right board
  is a contour map. Use a square domain for the illustrated camera proportions.
- `slider: {label,min,max,step,value,unit,angle}` supplies one control.
  For example `path: x => [x,2-x]` constrains P, `level: ({z}) => z` intersects
  the mesh at the current height, and `slider.angle: true` controls the section.
- `labels` maps English strings to translations. Use `locale`, `precision`,
  `units`, `formulaLabel`, and `describe({p,z,gradient,u,parameter,fmt})` for
  formatting and live descriptions. A fixed formula label can be plain text or
  a function returning a fresh DOM node, as in the MathML hemisphere.
  Use the examples in `presets.js` as a guide.
- `graph.answer()` returns a fresh JSON-compatible object. `graph.restore({point:[x,y]})`
  validates coordinates. Editing coordinates clears the previous answer until
  Enter or Set point applies the pair. Changing to a function undefined at P
  also clears the answer. `graph.clear()` clears the answer. `graph.onChange(fn)`
  returns an unsubscribe function. `graph.destroy()` releases the observers,
  events, graphics resources and board. Mounting again on the same node replaces it.
  No grades or answer keys are part of this API.
- `camera: {azimuth, elevation, zoom, projection: 'parallel'|'central', trackball}` sets the
  initial view, `resolution` (default 96, at most 250) the mesh size. `graph.camera(next?)`
  reads or sets the camera. `graph.inspect()` returns the test hooks (camera, P, arrow,
  visible and hidden pixels per line, `isOccluded`, `pick`, `project`, and the map). Advanced
  handles: `graph.board3d`, `graph.view3d`, `graph.mapBoard`. The explorer handles map drags
  itself. It applies the latest pointer coordinates once per animation frame and flushes the final
  position on release. Subscribe with `graph.onChange` for answer changes. Native JSXGraph drag
  callbacks on map elements may no longer fire.
- `lessons.html` runs the fixed examples (the six lesson scenes, `critical`, `lagrange`, `plot3d` and `parametric`),
  each with a Copy link button. `scene.html` shows the 3D scene presets. `time.html` shows clock and circuit
  with only JSXGraph, the board helper and the time examples.
- `params`, `autoParams`, `examples` (name → formula), `constraint` and the analysis control keys are described
  below. Handles also have `params()`, `play()`, `pause()` and the share methods.

## Critical points and Lagrange multipliers (explorer analysis options)

Two more control keys analyse the formula numerically (`analysis.js`, pure and Node-tested):

- `critical`: the critical points of f in the domain (∇f = 0, Newton from a seed grid), classified by the
  second-derivative test D = f_xx f_yy − f_xy² as max (▲), min (▼), saddle (✕) or inconclusive (○, D ≈ 0). They
  are marked on the map and on the surface, and a readout lists them. When the search budget runs out the readout
  says "Not all critical points are shown."
- `constraint: {g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c', snap: true}` adds a constraint
  g(x, y) = c. P moves on it (snapped). Control keys: `constraint` (the curve on the map, lifted onto the
  surface), `levelf` (the level curve of f through P), `gradients` (∇f and ∇g at P, one common scale), `extrema`
  (the constrained extrema, from ∇f = λ∇g, g = c). The readout gives λ, or the least-squares λ when the gradients
  are not parallel. With `cRange` a slider moves c.

```js
SurfaceExplorer.mount('#fig', {
    expression: 'xy', domain: [[-1.6, 1.6], [-1.6, 1.6]], point: [1, 0],
    constraint: {g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c'},
    controls: ['constraint', 'levelf', 'gradients', 'extrema'], overlays: ['constraint', 'levelf', 'gradients']
});
```

The analysis is recomputed 150 ms after the last change (not per animation frame). `inspect().analysis` holds the
points. The presets `critical` and `lagrange` in `presets.js` are complete examples; `lessons.html` shows both.

## Parameters and animation (U1)

Scenes (top-level `params`) and the explorer (option `params`) take up to 6 parameters:

```js
params: [{name: 'a', min: 0, max: 2, value: 1, step: 0.05, label: 'a',
          animate: {mode: 'bounce' | 'loop' | 'once', period: 4, autoplay: false}}]
```

- Names are the letters a–d, f–q, s and w (`PARAM_NAMES`); x, y, z, u, v, t, r, e and the Greek variables stay
  free for variables and constants. `min`/`max` may be constant expressions (`'4pi'`). `value` defaults to `min`,
  `step` to (max − min)/100; `animate: true` means bounce over 6 s.
- Object expressions can use parameters, for example `z: 'a*sin(x)*cos(y)'`, `at: 's'`,
  `v: [0, 0, 'a']`. Write `a*sin(x)` or `a sin(x)`: `asin(x)` is the arcsine, and `pi` is always π.
- A slider per parameter, and a Play button when one is animated. Autoplay respects
  `prefers-reduced-motion`; Play always works. Moving a slider stops the animation. While a parameter plays,
  surfaces that depend on it are sampled at most 32 × 32. Pausing restores the selected resolution.
- Parameter changes never call `onChange`: the answer is the points. A value that makes an object invalid
  (`sqrt(a-1)` in a constant at a = 0.5) keeps the previous object and shows the message in `.sx-error`.
- Explorer: `autoParams: true` turns undeclared letters of a typed formula into parameters ([0, 2], value 1).
  Sliders show only for parameters the current formula uses.
- Handles: `params()` (the ParamSet: `get`, `set`, `values`, `setValues`, `subscribe`), `play()`, `pause()`;
  `inspect().params`, `inspect().playing`.
- Quarto: a scene attribute named like a parameter sets its initial value (`scene="wave" a="1.5"`).

## Shareable links (U10)

`SurfaceShare.attach(handle, {key, button: true})` keeps the state of a mounted figure in the page URL hash as
`#sx.<key>=<payload>`, where the payload is base64url JSON: the camera, parameter values, glider positions,
hidden objects and control settings of a scene (`{v: 1, k: 'scene', cam, par, pts, vis, ctl}`; `cam` includes
the trackball's `bank`, and `ctl.resolution` appears only once the resolution was changed, so each surface keeps
its own), or the point, angle, overlays, parameters, camera, constraint level, the lesson slider (`s`) and an
edited formula of an explorer (`{v: 1, k: 'explorer', …}`). A heading jump keeps shared entries.
A new entry in the same tab updates the mounted figure. Other parts of the hash are kept. The URL is updated with `history.replaceState`
(never a new history entry), debounced by 400 ms. With `button: true` a Copy link button is added to the figure.
`{spec: true}` also stores the spec of a custom scene. A state that does not fit in 4000 payload characters
(with a spec, about 3 KB of JSON) or past the decoder's limits below is not shared: `encodeState` throws, the
button says "Too large to share" and copies nothing, `link()` returns `''`, and `onError(error)` (an option) is
told; `scene.html` shows it under the editor. So every link that is written can be restored.

A link is untrusted input. A payload longer than 4000 characters or a hash longer than 8000 is ignored, decoding
rejects anything but a small plain JSON object (nesting ≤ 6, ≤ 256 keys counting those of a spec, strings ≤ 512
characters outside a spec, no `__proto__`, `constructor` or `prototype` keys), and `applyShareState` validates
every field again on its own (camera ranges, parameter ranges, known ids, the explorer formula through the
restricted parser) and applies them in one board update. Bad fields are listed in `rejected` and skipped. A shared
spec mounts through `normalizeSpec`: it can contain only the declarative objects above, every formula goes through
the restricted parser, and the cost budget below bounds its work (a scene at the budget still takes a few seconds
to load in software WebGL). `scene.html` drops the `labels` of a spec from a link, since they could replace any
text of the page.

```js
const scene = SurfaceScene.mount('#fig', spec);
const share = SurfaceShare.attach(scene, {key: 'wave', button: true});
share.link();      // the current URL with this figure's entry
```

`SurfaceShare.encode/decode/read/write` are the pure helpers. `scene.html` and `lessons.html` share every
figure; the Quarto filter shares blocks with `share="true"` (see the jsxgraph-quarto docs).

## SurfaceScene: several objects in one 3D view

```js
const scene = SurfaceScene.mount('#fig', {
    box: 'auto',                      // or [[x0,x1],[y0,y1],[z0,z1]]; auto rounds to nice ranges
    boxAspect: 'box',                 // 'box' = the explorer's proportions | 'equal' | [ax,ay,az]
    camera: {azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true},
    resolution: 'auto',               // or n; per object override
    zClip: false,                     // false | 'auto' | [lo,hi]
    controls: ['resolution', 'zclip', 'opacity', 'projection'],   // any subset; [] = none
    params: [],                       // see Parameters
    locale: 'en', labels: {},
    objects: [
        {id: 'S', type: 'graph', z: 'sin(x)*cos(y)', x: [-3, 3], y: [-3, 3]},
        {id: 'L', type: 'levels', of: 'S', levels: 9, on: 'both'},
        {id: 'P', type: 'point', at: {on: 'S', uv: [0.5, 0.5]}, name: 'P'}
    ]
});
```

Object types each have a module in `scene-objects/`. Ranges, coordinate triples, UV coordinates,
frame parameters, lengths, scales, plane sizes and explicit lists of level heights accept constant
expressions and parameter names. Use numeric literals for opacity, width, a level count and explicit
resolution steps. For example, this spec uses a slider for the graph domain and a fixed opacity.

<!-- parameter-example -->
```json
{
    "params": [{"name": "a", "min": 1, "max": 3}],
    "objects": [{"type": "graph", "z": "x*y", "x": ["-a", "a"], "opacity": 0.75}]
}
```

| type | example | notes |
|---|---|---|
| `graph` | `{type: 'graph', z: 'x^2-y^2', x: [-2, 2], y: [-2, 2]}` | `axis: 'x'` (`x: 'f(y,z)'` over `y`, `z`) or `'y'` (`y: 'f(x,z)'`) for the other graphs |
| `parametric` | `{type: 'parametric', x: 'cos(u)', y: 'sin(u)', z: 'v', u: [0, '2pi'], v: [0, 1]}` | `seam: 'auto' \| 'none' \| {u, v}` (periodic or flipped edges), `backColor` |
| `cylindrical` | `{type: 'cylindrical', z: 'r^2/2', r: [0, 2], theta: [0, '2pi']}` | z = f(r, θ); the range is called `theta`, formulas accept `theta` or `θ` |
| `spherical` | `{type: 'spherical', rho: '1+0.1sin(3theta)', theta: [0, '2pi'], phi: [0, 'pi']}` | ρ = f(θ, φ), φ from +z |
| `plane` | `{type: 'plane', point: [0, 0, 1], normal: [1, 1, 2]}` | cut to the box; `size: s` for a square of half-side s |
| `curve` | `{type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't/4', t: [0, '4pi']}` | or on a surface: `{on: 'S', u: 't', v: '0.5', t: […]}` |
| `line` | `{type: 'line', point: [0, 0, 1], direction: [1, 1, 2]}` | cut to the box, or `range: [t0, t1]` |
| `vector` | `{type: 'vector', at: [0, 0, 0], v: [1, 0.5, 0], name: 'a'}` | the head fades when hidden |
| `point` | `{type: 'point', at: [1, 0, 0]}` or `{type: 'point', at: {on: 'S', uv: [0.5, 0.5]}}` | gliders are draggable and are the answer; Tab reaches them and the arrow keys move them in u and v |
| `levels` | `{type: 'levels', of: 'S', levels: 9, on: 'surface' \| 'floor' \| 'both'}` | level curves of a surface |
| `intersection` | `{type: 'intersection', of: ['A', 'B']}` | one side must be a graph or a plane |
| `gradient` | `{type: 'gradient', of: 'S', at: 'P', position: 'floor' \| 'surface', scale: 1}` | of a graph z = f(x, y), follows the point |
| `normal` | `{type: 'normal', of: 'S', at: 'P', length: 1}` | the unit normal of any surface |
| `frame` | `{type: 'frame', of: 'C', at: 's', length: 0.7}` | T, N, B, the osculating circle and a κ/τ readout |

Common keys: `id` (default type + position), `color` (`'ramp'` or a CSS colour; the k-th surface gets a
distinct default colour), `opacity`, `colorRange: [lo, hi]` (fixed colours while a parameter plays),
`resolution`, `width`, `dash`, `name`. Hidden parts of curves, vectors, points and level curves fade. Picking
returns the front-most surface.

- Expressions are strings run through the restricted parser (at most 256 characters each), so a scene executes no
  author JavaScript. A number in an expression field is its value (`z: 5e-7`). Scene specs reject JavaScript callbacks.
- A bad spec is reported in a `role=alert` element, each message with the path of the offending field.
- Ids start with a letter (letters, digits, `_` and `-`, at most 64) and are not `constructor` or `prototype`.
  `locale` is a language tag that `Intl` accepts (`en`, `nb`, `de-CH`).
- Cost budget (`BUDGET` of `scene-spec.js`; each object's own limits do not bound the sum): at most 32 objects;
  at most 1 000 000 mesh vertices, where every surface counts at full resolution (251 × 251, since the resolution
  control and shared links can raise it) and a plane at its own; at most 4 000 000 contoured grid cells, where a
  level curve counts 250² per position (`on: 'both'` twice) and an intersection 8 × its resolution². So a scene
  has up to 15 curved surfaces and 64 level curves, or 8 intersections at resolution 250 (19 at the default 160).
  Curves have a fixed 361 samples. The shipped scenes use about a quarter of the vertex budget at most and under a third of the
  contour budget. A spec over budget is an error at the path `objects`.
- The auto box samples every object (at the ends and the value of each parameter) and widens each axis to a nice
  range; the axes are labelled with round ticks (`inspect().ticks`).
- Handle: `view`, `board`, `object(id)`, `setResolution(n|'auto')`, `setZClip(false|[lo,hi])`,
  `setOpacity(id, a)`, `setVisible(id, bool)`, `setCamera({azimuth, elevation, zoom, projection, trackball})`,
  `camera()`, `params()`, `play()`, `pause()`, `answer()` (glider positions `{points:{id:[x,y,z]}}`),
  `restore(data)`, `onChange(fn)`, the share methods `shareState`, `applyShareState`, `onShareChange`,
  `shareSlot`, `inspect()`, `destroy()`.
- Presets (`presets.js`, listed in `scenes.json`): `plot3d` (with an optional `spec` attribute of at most 8 KB),
  `parametric`, `mobius`, `intersect`, `vectors`, `wave`, `coordinates`, `planes`, `frenet`.
  `mountSurfaceLesson(node, name, attrs)` mounts one. `scene.html` shows each of them in one window with a
  Custom spec editor and a Copy link button.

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

The explorer is not built on `SurfaceScene`. Both use the same element layer in `gl3d/`.

### The object registry and how to add a type

`scene-objects/index.js` registers the types; its header is the normative contract. A type is a plain object:

```js
export default {
    type: 'torusknot',            // the spec's `type`
    provides: ['curve'],          // reference kinds: surface, field, curve, point, plane
    phase: 1,                     // build order: 0 surfaces, 1 curves/points/vectors, 2 derived objects
    keys: ['p', 'q', 't', 'color'],
    normalize(o, v, ctx) {        // pure, never throws: v.fail(path, message) and return the compiled fields
        return { p: v.constant(o.p ?? 2, ctx.path + '.p'), q: v.constant(o.q ?? 3, ctx.path + '.q'),
                 t: v.range(o.t ?? [0, '2pi'], ctx.path + '.t'), color: v.color(o.color, ctx.path + '.color', '#a10e48') };
    },
    bounds(o, add, { N }) { /* add([x, y, z]) samples for the auto box */ },
    build(o, ctx) { /* create View3D elements with ctx.view; return the main one */ },
    update(el, o, ctx, prev) { /* a parameter changed: update el in place */ return el; },
    path(o) { /* (t) => [x, y, z], so that `frame` can use it */ },
    range(o) { return o.t; }
};
```

A type whose per-frame CPU work grows with its own resolution can add `lower(el, o, n | null, ctx)`: while a
parameter it depends on plays, the scene calls it with the play resolution (64), and with `null` once the
values rest (intersections do this).

A type whose work grows with its fields declares it with the pure `cost(o) → {vertices?, contour?}` hook (the most
mesh vertices and contoured grid cells it can cause), which `normalizeSpec` sums against the spec budget:
surfaces, planes, levels and intersections have one.

Then add one line to `definitions` in `scene-objects/index.js`. `scene-spec.js` validates through
`normalize` (unknown keys and references are checked for you, error messages list the types), `scene.js` builds,
updates, inspects and disposes through the hooks, and the share state, controls and auto box work unchanged. Add
the normalize cases to `test/scene-objects.test.js` and a browser check to `test/browser/objects.browser.js`.

`ticks.js` chooses ranges and tick values for the box of a scene. `niceRange([lo, hi])` widens a range to
round ends (symmetric when it nearly is), and `niceTicks([a, b])` uses a step of 1, 2, 2.5 or 5 times a
power of ten. It falls back to the endpoints when fewer than two ticks fit. For example, widen [−3, 4] to
[−4, 4] with ticks −4, −2, 0, 2, 4.

- `niceTicks([0, 10]) → [0, 2.5, 5, 7.5, 10]`
- `niceTicks([0, 1]) → [0, 0.25, 0.5, 0.75, 1]`

## Scene data: scenes.json and presets.js

`scenes.json` holds the data of every Quarto scene: module (`surface` or `time`), `lang`, `attrs`
(the accepted Quarto attributes), the `description` fallback text (optionally a `descriptionTemplate`
with `{expression}`-style placeholders and their `defaults`), translated descriptions
(`i18n: {nb: {description}}`), translations (`labels`, `locale`), `prompt`, `titles` of the time plots
and the per-language loader `messages`. The top-level `labels.nb` translates the UI strings of scenes,
sliders, share buttons and the explorer analysis: `lessonOptions(name, {lang: 'nb'})` sets `locale: 'nb'`
and merges these labels under the preset's own. They also translate the time lessons' plot titles and
readout: `mountTimeLesson(node, name, {lang: 'nb'})` reads `attrs.lang` (`labels.nb` and a decimal comma;
other languages read English). `test/scenes.test.js` fails when a `tr(…)` string of the
scene sources has no nb entry. The Quarto Lua filter,
the loader, `presets.js` and `time.js` all read this one file, so no scene name or lesson string
lives in the loader. `presets.js` keeps the behaviour (functions) and exports
`lessonOptions(name, attrs)` (pure), `mountSurfaceLesson(node, name, attrs)` and `sceneNames`.
Adding a scene means a `scenes.json` entry (with `i18n.nb.description` for a new scene) plus an entry in
`presets.js`: `scenes` for explorer lessons, `sceneSpecs` for 3D scene specs.
`window.SurfaceLessons = {data, sceneNames, lessonOptions}` gives plain pages the same data.
`test/scenes.test.js` keeps both in step.

## Layout

| path | role |
|---|---|
| `gl3d/` | upstream candidate: WebGL layer, `glsurface3d`, occlusion, axes. Knows nothing about lessons. See `gl3d/README.md` |
| `math.js`, `state.js` | restricted parser, sampling, contours; the pure explorer state (Node-tested) |
| `explorer.js`, `panel3d.js` | explorer controller and the 3D panel |
| `map.js`, `map-geometry.js`, `heat.js`, `boards.js`, `time.js` | 2D boards, persistent JSXGraph elements, batched drags |
| `scene.js`, `scene-spec.js`, `scene-objects/` | `SurfaceScene`, its pure spec validation and the object types |
| `params.js`, `param-controls.js`, `share.js` | parameters and Play, the slider DOM, shareable links |
| `analysis.js`, `curves.js`, `geom3d.js` | critical points and Lagrange multipliers, Frenet frames, plane and line geometry (pure) |
| `presets.js`, `scenes.json` | lessons and their data |
| `index.html`, `lessons.html`, `scene.html`, `time.html` | the plain pages |
| `index-*.js` | the only files that assign globals |
| `bench/native.py` | the native View3D SVG experiment (Python Playwright) |

## Fallbacks

The surface renderer picks the best mode at run time and reports it as `.sx-view[data-gl]`:
`webgl2`, `webgl1` (`OES_standard_derivatives`, `Uint16` indices, resolution at most 250), or `cpu`,
which draws an SVG hidden-line wireframe and shows a hint. The context is created lazily when the
figure first scrolls near the viewport. The default budget is six contexts per runtime. The
least recently visible offscreen figure is released, replaced by a snapshot image, and reacquired
on re-entry. If every slot is in use near the viewport, additional views display a CPU
wireframe until a slot opens. Context loss shows the wireframe until the context is restored. SVG export and print
include the surface (the layer is rendered on demand and rasterised into the export). With WebGL
unavailable the map and inputs remain usable.

## Rendering and limits

After building, run `node extensions/surface/bench/interaction.mjs --check` on an idle machine.
The benchmark checks camera movement and parameter changes, discards five warm-up frames,
then reports the median and nearest-rank p95 of 30 intervals in milliseconds. The WebGL target
is 25 ms. It also times ten 250-step mesh builds after warm-up against 100 ms and reports
the CPU fallback separately. Omit `--check` to record timings without enforcing the targets.

To investigate a slow run, use these commands separately from the timing check. Each accepts a
second checkout's root directory as an optional argument. Build the browser bundles there first.

- `node extensions/surface/bench/profile.mjs` measures startup, motion and restoration. Times include
  nested calls, so adding them double counts work. Compare the number of readbacks during motion first.
- `node extensions/surface/bench/numerics.mjs` measures sampling, map contours and the analysis tools.
  Functions passed to the samplers should return the same value for repeated arguments. The samplers
  and derivative calculations may reuse values, so callers should avoid relying on invocation counts.
- `node extensions/surface/bench/core.mjs` counts updates on boards running only JSXGraph core.
  Append `--none` after a checkout path only if that core supports planes with `type: 'none'`.

The ordinary `npm test` Karma run includes the Jasmine checks in `test/testGL3D.js`. They import
the standalone GL3D modules into their own iframe. Keep running the Node and Playwright suites for
scene, explorer, lesson and browser integration coverage.

Native JSXGraph supplies the 2D vector geometry and the 3D camera. The heat field is sampled once
and is a board `image`, so exports include it. `bench/native.py` reproduces the initial native View3D
experiment with Python Playwright and Chromium. In a headless run with release 1.14.4, an SVG 40×40
triangular colormap produced 3,949 SVG elements and about 110 ms per synchronous update. Native screen
projection from different seeds returned both the origin and approximately (1.343, 0.302, 0.426) at the
same screen position, so screen distance alone does not resolve visibility.

The WebGL canvas lives in a `foreignObject` inside the board’s SVG. Its View3D attribute
`webglLayer` selects the SVG layer and defaults to 0. It reads View3D's matrices on every draw. The
z scale is a `boxAspect` view attribute and a uniform. At rest, two passes normally write depth and
the surface parameters (u, v) to an offscreen buffer. During motion a CPU rasteriser uses the current
display mesh to avoid waiting for GPU readback. Clicks, hidden-line tests and point visibility share
the resulting buffer. A point on a surface is visible when its (u, v) occurs among the neighbouring
pixels (the uv identity test, no depth tolerance). A point in free space is hidden when it lies
behind the neighbouring depth (with a small bias). Motion previews space visibility probes farther
apart and simplify the resulting SVG paths. Occluded spans are thin and faded (or dashed), and an occluded P is hollow. The
translucent tangent plane is a teaching overlay and is not occlusion-tested. Without a GPU, a CPU
rasteriser fills the same buffer format.
A 96×96 mesh with midpoint checks and trimmed extremes limits bridges across singularities
(resolution up to 250, since 251² vertices fit `Uint16` indices). Fine features and poles can still
escape sampling. The finite difference convergence check rejects cusps such as the cone tip. It cannot
prove differentiability. The ≈ symbol marks estimates. The formulas are for exploration.

## Upstream proposals

The pieces that would belong in JSXGraph itself are in `gl3d/` and shipped from the extension.
`gl3d/README.md` lists each proposal, how it ships here and what moving it to core means.
