# Linked surfaces

Build the browser runtime from this checkout with Node 24 and GNU Make.

```sh
npm ci
make core
node --test extensions/surface/math.test.cjs
npx --no-install http-server -c-1 -p 4321
```

Open `/extensions/surface/`. The static files also work with any ordinary web server.
See `index.html` for the CSS and classic script tags. No framework, server-side math,
module loader or installation on the student's device is required.

```js
const graph = SurfaceExplorer.mount('#figure', {
    expression: '7xy/e^(x^2+y^2)',
    domain: [[-2, 2], [-2, 2]],
    point: [0.5, 0.25],
    overlays: ['direction']
});
```

Click the surface or drag in the map. Drag the surface to orbit. With the
surface focused, the arrow keys rotate and + and − zoom. The reset button only
changes the camera. Use Enter in either coordinate field to set both. Angle
is in degrees counterclockwise from the positive x axis. The arrow on the
solid red section follows increasing signed distance t.
It can point downhill. Near a boundary it can approach P from negative t, and
the map handle can be on the opposite end, labelled −u. If the projection is
too short for an arrow, rotate the view.
The unit vector is printed numerically. Curve tangents are dashed. The gradient
arrow shows orientation. Its display length leaves room for the direction
handle. Read the gradient components from the numerical readout.

The expression parser accepts numbers, x, y, pi, e, +, − (ASCII minus), *, /,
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
- `lessons.html` runs the fixed examples. `time.html` shows clock and circuit
  with only JSXGraph, the board helper and the time examples.

## Rendering and limits

Native JSXGraph supplies the 2D vector geometry. The heat field is sampled once.
`native.py` reproduces the initial native View3D experiment with Python Playwright
and Chromium. In a headless run with release 1.14.4, an SVG 40×40 triangular
colormap produced 3,949 SVG elements and about 110 ms per synchronous update.
Starting the native screen projection at different seeds returned both the origin
and approximately (1.343, 0.302, 0.426) at the same screen position. Screen
distance alone does not resolve visibility.

The surface uses WebGL 2 depth testing. Clicks interpolate the frontmost triangle
in the same orthographic projection. The state then evaluates the exact function
at that point. Axes and annotation strokes use separate 2D layers. Curves and tangents
are sampled at most one CSS pixel apart and compared with the frontmost triangle.
Occluded spans are thin and faded, and an occluded P is hollow. A small depth
tolerance accommodates differences between the sampled mesh and analytic curves.
The translucent tangent plane is a teaching overlay. With WebGL 2 disabled the
map and inputs remain usable.
A 96×96 mesh with midpoint checks and trimmed extremes limits bridges across
singularities. Fine features and poles can still escape sampling. The finite
difference convergence check rejects cusps such as the cone tip. It cannot prove
differentiability. The ≈ symbol marks estimates. The formulas are for exploration.
