# Linked surfaces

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
Browser tests need Playwright (`JXG_TEST_PLAYWRIGHT` can point to it) and Chromium.

| bundle | contents | globals |
|---|---|---|
| `distrib/jsxgraph-surface.js` | `gl3d/` + explorer + `SurfaceScene` + presets + `scenes.json` | `SurfaceExplorer`, `SurfaceScene`, `mountSurfaceLesson`, `SurfaceMath`, `LinkedBoards`, `SurfaceLessons` |
| `distrib/jsxgraph-time.js` | the 2D time lessons | `mountTimeLesson`, `LinkedBoards` |
| `distrib/jsxgraph-gl3d.js` | the upstream candidate only (`gl3d/`) | `JXG.GL3D` |

Two consecutive builds give identical bundles. The bundles are gitignored like
`jsxgraphcore.js`. `src/` and `config/webpack.config.js` are not touched.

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

Click the surface or drag in the map. Drag the surface to orbit. With the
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

The expression parser accepts numbers, x, y (and u, v or t in a `SurfaceScene`), pi, e, +, − (ASCII minus), *, /,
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
  handles: `graph.board3d`, `graph.view3d`, `graph.mapBoard`.
- `lessons.html` runs the fixed examples (the six lesson scenes plus `plot3d` and `parametric`). `time.html` shows clock and circuit
  with only JSXGraph, the board helper and the time examples.

## SurfaceScene: several objects in one 3D view

```js
const scene = SurfaceScene.mount('#fig', {
    box: 'auto',                      // or [[x0,x1],[y0,y1],[z0,z1]]
    boxAspect: 'box',                 // 'box' = [1,1,0.74] | 'equal' | [ax,ay,az]
    camera: {azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true},
    resolution: 'auto',               // or n; per object override
    zClip: false,                     // false | 'auto' | [lo,hi]
    controls: ['resolution', 'zclip', 'opacity', 'projection'],   // any subset; [] = none
    locale: 'en', labels: {},
    objects: [
        {id: 'S', type: 'graph', z: 'sin(x)*cos(y)', x: [-3, 3], y: [-3, 3], opacity: 1, color: 'ramp'},
        {id: 'L', type: 'levels', of: 'S', levels: 9, on: 'both', color: '#14385c'},
        {id: 'T', type: 'parametric', x: '(2+cos(v))*cos(u)', y: '(2+cos(v))*sin(u)', z: 'sin(v)',
         u: [0, '2pi'], v: [0, '2pi'], opacity: 0.6, resolution: [96, 48]},
        {id: 'C', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't/4', t: [0, '4pi'], color: '#a10e48', width: 2.5},
        {id: 'n', type: 'vector', at: [1, 0, 0], v: [0, 0, 1.2], color: '#16304f'},
        {id: 'P', type: 'point', at: {on: 'S', uv: [0.5, 0.5]}, name: 'P'}
    ]
});
```

- Types: `graph`, `parametric`, `curve`, `vector`, `point` and `levels` (level curves of a
  graph, `on: 'surface' | 'floor' | 'both'`). Range ends may be numbers or constant
  expressions such as `'2pi'`.
- Expressions are strings run through the restricted parser, so a scene executes no author
  JavaScript. This is what makes the Quarto `spec` attribute safe. In JavaScript, functions are also accepted.
- A bad spec is reported in a `role=alert` element, each message with the path of the offending field.
- Handle: `view`, `board`, `object(id)`, `setResolution(n|'auto')`, `setZClip(false|[lo,hi])`,
  `setOpacity(id, a)`, `setVisible(id, bool)`, `setCamera({azimuth, elevation, projection, trackball})`,
  `answer()` (glider positions `{points:{id:[x,y,z]}}`), `restore(data)`, `onChange(fn)`, `inspect()`, `destroy()`.
- Presets: `mountSurfaceLesson(node, 'plot3d', {spec})` mounts a scene. `spec` is a JSON string of at most
  8 KB. Without it the default shows a graph with level curves on the surface and on the floor, a
  space curve, a vector and the resolution and z-clip controls. `'parametric'` is a translucent torus
  with a helix and vectors. Both are listed in `scenes.json`.

The explorer is not built on `SurfaceScene`. Both use the same element layer in `gl3d/`.

## Scene data: scenes.json and presets.js

`scenes.json` holds the data of every Quarto scene: module (`surface` or `time`), `lang`, `attrs`
(the accepted Quarto attributes), the `description` fallback text (optionally a `descriptionTemplate`
with `{expression}`-style placeholders and their `defaults`), translations (`labels`, `locale`),
`prompt`, `titles` of the time plots and the per-language loader `messages`. The Quarto Lua filter,
the loader, `presets.js` and `time.js` all read this one file, so no scene name or lesson string
lives in the loader. `presets.js` keeps the behaviour (functions) and exports
`lessonOptions(name, attrs)` (pure), `mountSurfaceLesson(node, name, attrs)` and `sceneNames`.
Adding a scene means a `scenes.json` entry plus, for explorer lessons, an entry in `presets.js`.
`window.SurfaceLessons = {data, sceneNames, lessonOptions}` gives plain pages the same data.
`test/scenes.test.js` keeps both in step.

## Layout

| path | role |
|---|---|
| `gl3d/` | upstream candidate: WebGL layer, `glsurface3d`, occlusion, axes. Knows nothing about lessons. See `gl3d/README.md` |
| `math.js`, `state.js` | restricted parser, sampling, contours; the pure explorer state (Node-tested) |
| `explorer.js`, `panel3d.js` | explorer controller and the 3D panel |
| `map.js`, `map-geometry.js`, `heat.js`, `boards.js`, `time.js` | 2D boards, persistent JSXGraph elements, batched drags |
| `scene.js`, `scene-spec.js` | `SurfaceScene` and its pure spec validation |
| `presets.js`, `scenes.json` | lessons and their data |
| `index-*.js` | the only files that assign globals |
| `bench/native.py` | the native View3D SVG experiment (Python Playwright) |

## Fallbacks

The surface renderer picks the best mode at run time and reports it as `.sx-view[data-gl]`:
`webgl2`, `webgl1` (`OES_standard_derivatives`, `Uint16` indices, resolution at most 250), or `cpu`,
which draws an SVG hidden-line wireframe and shows a hint. The context is created lazily when the
figure first scrolls near the viewport. At most 6 contexts are live per window, and the
least recently visible offscreen figure is released, replaced by a snapshot image, and reacquired
on re-entry. Context loss shows the wireframe until the context is restored. SVG export and print
include the surface (the layer is rendered on demand and rasterised into the export). With WebGL
unavailable the map and inputs remain usable.

## Rendering and limits

Native JSXGraph supplies the 2D vector geometry and the 3D camera. The heat field is sampled once
and is a board `image`, so exports include it. `bench/native.py` reproduces the initial native View3D
experiment with Python Playwright and Chromium. In a headless run with release 1.14.4, an SVG 40×40
triangular colormap produced 3,949 SVG elements and about 110 ms per synchronous update. Native screen
projection from different seeds returned both the origin and approximately (1.343, 0.302, 0.426) at the
same screen position, so screen distance alone does not resolve visibility.

The surface is a WebGL layer behind the board's SVG. It reads View3D's matrices on every draw. The
z scale is a `boxAspect` view attribute and a uniform, not a constant in the shader. For each camera a
two-pass render writes depth and the surface parameters (u, v) to an offscreen buffer that is read
back once. Clicks, hidden-line tests and point visibility all read that buffer, so they agree with
what the GPU drew. A point on a surface is visible when its (u, v) occurs among the neighbouring
pixels (the uv identity test, no depth tolerance). A point in free space is hidden when it lies
behind the neighbouring depth (with a small bias). Curves and tangents are sampled at most one CSS
pixel apart. Occluded spans are thin and faded (or dashed), and an occluded P is hollow. The
translucent tangent plane is a teaching overlay and is not occlusion-tested. Without a GPU, a CPU
rasteriser fills the same buffer format.
A 96×96 mesh with midpoint checks and trimmed extremes limits bridges across singularities
(resolution up to 250, since 251² vertices fit `Uint16` indices). Fine features and poles can still
escape sampling. The finite difference convergence check rejects cusps such as the cone tip. It cannot
prove differentiability. The ≈ symbol marks estimates. The formulas are for exploration.

## Upstream proposals

The pieces that would belong in JSXGraph itself are in `gl3d/` and shipped from the extension.
`gl3d/README.md` lists each proposal, how it ships here and what moving it to core means.
