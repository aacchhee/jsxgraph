# WebGL surfaces for View3D

Run `npm ci` and `make core gl3d` at the repository root. Serve that directory over HTTP
and open [the moving saddle](gl3d.html). The example combines a JSXGraph slider with a
surface and a polyline. Tab to the slider or point and use arrow keys to move it.
Drag the view or use Ctrl and the arrow keys to rotate it.

Load `distrib/jsxgraphcore.js` and then `distrib/jsxgraph-gl3d.js`. The optional script installs
`JXG.GL3D` into the current JSXGraph namespace. Existing SVG surface creators keep their
default behavior. Opt in with `renderer: 'webgl'` on a function graph or parametric surface.
On an SVG board, default coordinate axes sit behind the WebGL surface. Rear walls and
grids move behind it when they are farther from the camera than the box centre. Lines and curves keep their SVG layers. Use `webglLayer` on the view to position its
canvas among other board elements.

If WebGL is unavailable the same construction uses an
SVG wireframe and CPU depth testing. See [elements and view methods](gl3d/README.md) for
the API, the limits of picking near folds, and context management.

## Triangle meshes

Open the [STL viewer](stl.html) for a generated gear, a movable translucent
sheet and a line with hidden segments. The mesh hides the sheet and its
outline where they pass behind it. The sheet does not remove material.
Drag to rotate or focus the board with Tab and use Ctrl with the arrow keys.
Click to inspect a triangle. The viewer fits all solids in the file together.
The file input reads local data in the browser. The [mesh API](gl3d/README.md#glmesh3d)
covers placement, shading, edges, colours and picking.

The extension can display numeric models with the existing core. For binary
STL and full text validation, build the core with the reader from
`pr/stl-reader`. With a separate reader checkout, copy its built
`distrib/jsxgraphcore.js` into the extension checkout's `distrib` directory
after building both. The older text reader accepts a narrower syntax and
can be slow on large files.

## Tests

`npm run test` builds core and runs the normal Jasmine suite through Karma. The
extension specs import the source into a separate iframe to avoid changing other tests.
They also run when the browser lacks a WebGL context.

The additional job in [gl3d.yaml](../../.github/workflows/gl3d.yaml) compares two builds,
checks the module boundary and exercises the built script and source modules in Chromium.
To reproduce it locally with Node 24 after building, run the following from the repository root.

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
