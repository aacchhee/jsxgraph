# Surface extension: roadmap and audit plan

This file is the work plan for the next development round. Read all of it before you start.

**Order of work**

1. Run **Part A (audit)** completely and fix or file what it finds.
2. Only after the audit passes, start **Part B (features)**, in the priority order given.
3. **Part C** lists the known issues that the audit must re-check.

The architecture is described in `README.md`, `gl3d/README.md` and `ctm-demo/_jsx-3d/maintainers.qmd`.

Repositories, used as sibling checkouts:

- `jsxgraph` (this fork). The plugin lives in `extensions/surface/`.
- `jsxgraph-quarto`. The Quarto extension, Lua filter, loader and `tests/linked.py` live here.
- `ctm-demo`. The public demo site is `_jsx-3d/`, built by `scripts/build-jsx-3d.py` and published by `.github/workflows/jsx-3d.yml` to https://aacchhee.github.io/ctm-demo/jsx-3d/.

Ground rules (unchanged from the implementation round):

- JSXGraph core (`src/`, `config/webpack.config.js`) stays byte-identical. Anything that belongs upstream is shipped from `extensions/surface/gl3d/` (the upstream candidate, `JXG.GL3D`).
- `gl3d/` never imports app modules (`math.js`, `state.js`, `presets.js`, `scenes.json`, …).
- Pure modules never touch `window`, `document`, `JXG` or WebGL, and are unit tested in Node.
- All user expressions go through the restricted parser in `math.js`. Never use `eval`, `Function` or JessieCode on user input.
- Every lesson string lives in `scenes.json`, with `en` and `nb`.

---

## Part A. Audit (run first, before any feature work)

Goal: an independent check that the round-two implementation is correct, robust, safe and documented truthfully. Treat every claim in the READMEs and `maintainers.qmd` as unverified until you reproduce it.

Write findings to `extensions/surface/AUDIT-<date>.md`. Each finding gets:
- a severity (blocker, major, minor, nit);
- the file and line;
- a reproduction (command or steps);
- the expected and actual result;
- a proposed fix.

Fix blockers and majors before Part B. Each fix gets a regression test in the same commit.

### A0. Environment

```sh
# Node 22+ (CI uses 24.19.0), GNU Make, Python 3.12, Quarto 1.8.27, Python Playwright, Chromium
cd jsxgraph && npm ci && make core && make surface
# Headless WebGL: launch Chromium with
#   --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
# Also run once on a machine with a real GPU (see A6).
```

### A1. Build integrity and provenance

1. Core is unchanged: `git diff --exit-code <base> -- src config/webpack.config.js`. Use the upstream merge base as `<base>`.
2. Builds are reproducible:
   - Run `make surface` twice; `sha256sum distrib/jsxgraph-{surface,time,gl3d}.js` must be identical.
   - Repeat in a clean clone with Node 24.19.0, because CI uses that.
3. Pins match:
   - `jsxgraph-quarto/surface-runtime.json` matches the built hashes.
   - `ctm-demo/_jsx-3d/pins.json` names commits that exist on GitHub.
   - `python3 scripts/build-jsx-3d.py` (strict, not `--local`) passes.
4. Licences:
   - Every new file is covered by the repository licence notes.
   - The built site's `licenses/` contains the LGPL/MIT notices.
   - No third-party code was pasted without attribution.

### A2. Test suites (all must pass; record timings)

```sh
cd jsxgraph
node --test 'extensions/surface/test/*.test.js'
node --test --test-concurrency=1 'extensions/surface/test/browser/*.browser.js'
npx eslint extensions/surface
cd ../jsxgraph-quarto
python3 scripts/sync-surface.py && python3 scripts/sync-surface.py --check
for f in surface horizontal clock inline scene3d; do quarto render $f.qmd; done   # plus any new scene pages
python3 tests/linked.py          # run it 5x; a known flake exists at assessment() (see C1)
node --test
cd ../ctm-demo && python3 scripts/build-jsx-3d.py --local
```

Then check the tests themselves:

- Read each test and confirm it asserts behaviour, not just "no exception".
- Find tests that can never fail: a skip guard that always skips, tolerances wider than the effect being measured, screenshots never compared.
- Mutation-check the riskiest modules and confirm a test fails for each mutation:
  - `gl3d/depth.js` (`occludedAt`, `onSurfaceAt`, `pickAt`);
  - `gl3d/runs.js` (`dashify`, run splitting);
  - `gl3d/contour.js` (chaining);
  - `math.js` (`parse`, `at`, `sample`, `section`);
  - `analysis.js` (critical points, Lagrange);
  - `share.js` (URL decode).

### A3. 3D correctness

1. **Alignment.** GL pixels and SVG overlays agree within 0.5 px for:
   - parallel and central projection;
   - `boxAspect` z-scales 0.02, 0.74 and 40;
   - dpr 1 and 2;
   - after `setView`, the trackball, bank, and resizes.
2. **Picking.**
   - `view.pick` returns the front-most surface on folds, with several surfaces, and on parametric seams (torus, Möbius band).
   - The uv error is ≤ 1e-3 on boards of 300–600 px.
   - A click that starts a drag never picks.
3. **Occlusion.** Hidden parts of curves, points, arrows, text and sections fade or dash consistently:
   - the dash phase stays continuous across hidden spans;
   - no flicker while rotating;
   - silhouettes and grazing angles behave (document the known ~2 px band, C4).
4. **GPU vs CPU depth.**
   - The readback agrees with the CPU rasteriser twin under the slope-aware bound.
   - The CPU fallback gives the same pick and occlusion answers on the standard scenes.
5. **Numerics.**
   - The gradient check rejects the cone tip and `|x|+|y|`.
   - Quantile clipping and the midpoint jump checks prevent bridges across `1/(x²+y²−1)` and `tan(x)`.
   - Critical-point classification handles degenerate Hessians, and Lagrange handles constraints with ∇g = 0.

### A4. WebGL robustness

1. **Context loss.**
   - `WEBGL_lose_context.loseContext()` gives a CPU wireframe and then restores.
   - There is no leak after 20 cycles: check `GLBudget.live`.
2. **Context budget and laziness.**
   - A page with 12 scenes never exceeds the budget of 6 live contexts.
   - Off-screen layers are released after 30 s and come back on scroll.
3. **Fallbacks.**
   - A forced WebGL 1 path: no float textures, `OES_standard_derivatives` on and off.
   - The no-WebGL path: the CPU wireframe, the map and inputs remain usable.
   - Both have correct texts in en and nb.
4. **Export and print.**
   - `board.renderer.dumpToDataURI` includes the GL surface.
   - Print preview shows the surface, not a blank canvas.
5. **Teardown.**
   - `destroy()` / `freeBoard` releases contexts, observers, listeners, rAF loops and play timers.
   - Mounting twice on the same node replaces the first instance cleanly.

### A5. Performance budgets (SwiftShader numbers are an upper bound)

| interaction | budget |
|---|---|
| `.sx-view` orbit drag | p95 ≤ 25 ms |
| `.sx-map` drag | p95 ≤ 25 ms |
| SurfaceScene trackball drag | p95 ≤ 25 ms |
| param-slider animation | p95 ≤ 25 ms |
| cold load of the explorer page | record bytes and ms; compare with `docs/surface.md` |
| `resolution: 250` mesh | build time < 100 ms |

### A6. Real hardware (cannot be done in CI; report what you ran)

- Chrome, Firefox and Safari on desktop.
- iOS Safari and Android Chrome on phones.
- On each, check:
  - MRT readback;
  - `highp` in fragment shaders;
  - line widths;
  - the context limit;
  - touch orbit vs page scroll;
  - pinch zoom.

### A7. Assessment and embedding

1. **CTM bridge.**
   - `JXG.QuartoAssessment.register` + postMessage: the parent validates frame, assessment id, protocol, version and request id.
   - A selection change invalidates pending checks.
   - Typing a coordinate clears the previous answer until Enter.
2. **Modes.** Each of these keeps the bridge contract:
   - eager iframes (explicit `assessment_id`/`iframe_id`);
   - lazy iframes (id-less);
   - inline light DOM (`frame="inline"` or front matter `scene-frame: inline`).
3. **Mixed pages.** A page with inline scenes *and* ordinary `jsxgraph` code blocks: check that the fork's core and the released core do not clash (C6).
4. **Offline.** A page served from a local folder works without network.
   - No external URLs (the build already checks pages; re-check bundles).

### A8. Security

1. **Restricted parser.**
   - Fuzz `math.parse` with random and adversarial input: `constructor`, `__proto__`, very long input, deep nesting, unicode lookalikes, huge exponents.
   - It must reject or evaluate safely, with bounded time and memory.
2. **Scene specs.**
   - `normalizeSpec` rejects unknown keys, oversize specs and too many objects.
   - Specs from Quarto attributes and from shared URLs (`share.js`) are validated the same way.
   - A crafted URL hash cannot inject HTML. Check every place that writes to the DOM: `textContent` vs `innerHTML`, MathML labels.
3. **Frames.**
   - `srcdoc` frames stay `sandbox="allow-scripts"` (no `allow-same-origin`).
   - `cfg` is JSON-escaped (`<` as `\u003c`).
   - The parent accepts size and selection messages only from its own frames.
4. Lua: attribute values are escaped in emitted HTML.

### A9. Accessibility and i18n

- Keyboard-only use of every window:
  - orbit keys;
  - map point and handle;
  - sliders and play;
  - spec editor.
- Visible focus.
- `aria-label`s and live-region updates that are not too chatty during drags.
- Reduced-motion preference respected by play.
- Every visible string comes from `scenes.json`. Switch to `nb` and look for English leftovers.
- Colour contrast of hidden (faded) overlays against the surface ramp.

### A10. Documentation truthfulness

For each of the following, run every code example and command and compare every API name and default with the code:

- `extensions/surface/README.md`
- `gl3d/README.md`
- `jsxgraph-quarto/docs/surface.md` and `README.md`
- `ctm-demo/_jsx-3d/*.qmd`, in particular `maintainers.qmd`

Measured numbers must say where and how they were measured.

### A11. Live site

- After deployment, `jsx-3d.yml`'s verify job passes.
- Open every public page on desktop and phone and check:
  - every window renders;
  - no console errors;
  - `build.json` names the pinned commits.

---

## Part B. Features (start after the audit passes)

Priority tiers.

- **Tier 1** items make the port clearly better than CalcPlot3D for teaching and assessment. Do them first, in order.
- **Every feature** must ship with:
  - a scene preset in `scenes.json` (en and nb);
  - its own demo window on the public page;
  - a text fallback;
  - tests in the plugin (unit and browser), in `jsxgraph-quarto/tests/linked.py`, and in `build-jsx-3d.py`.
- **Where new code goes:**
  - object types in `scene-objects/`;
  - pure math in a pure module with Node tests;
  - explorer features through `state.js` (pure) plus `explorer.js`, `map.js` and `panel3d.js`.

### B0. Deferred CalcPlot3D parity items

1. **Implicit and level surfaces** F(x,y,z) = c.
   - Approach: marching tetrahedra on a grid of at most 64³ cells, producing a triangle mesh for `glsurface3d` (Grid form, or a new mesh form with shared vertices).
   - Use cases: quadric surfaces, level surfaces of f(x,y,z) with a slider for c, and the gradient as a normal.
   - Tests: watertightness on a sphere; normal orientation; the vertex limit is respected or the mesh is split (Uint16 under WebGL 1).
2. **3D vector fields and flow lines.**
   - Draw arrows with instancing (`ANGLE_instanced_arrays` / WebGL 2 instancing in `gl3d/renderer.js`), so 10³ arrows stay at 60 fps.
   - Flow lines use RK4 from seed points: draggable seeds, adaptive step, stop at the box or at singularities.
   - Optionally colour by |F|.
3. **Double-integral visualisation.**
   - Riemann boxes under z = f(x,y) over rectangles, type I/II regions and polar regions.
   - Midpoint, lower and upper sums with a live numeric value vs the adaptive-quadrature value.
   - Boxes are translucent, use one instanced mesh, and are occlusion-aware.

### B1. Tier 1: better than CalcPlot3D

1. **Exact derivatives by automatic differentiation.**
   - The parser already builds closures from an AST. Add forward-mode (dual / hyper-dual numbers) or symbolic differentiation on that AST.
   - Use it for exact ∇f and the Hessian, replacing finite differences in `at()`, critical points, Lagrange, tangent planes and the TNB frame. Keep the finite-difference consistency check only as a differentiability warning.
   - Show the partial-derivative formulas, symbolically simplified, in the readout.
   - This is the foundation for B1.2–B1.6.
2. **Limits and continuity explorer.**
   - Approach (a,b) along families of paths: lines y = mx, parabolas y = kx², and user paths drawn on the map.
   - Show the restricted profiles f(path(t)) side by side, and the limit value per path.
   - Classic cases: xy/(x²+y²), x²y/(x⁴+y²), and a removable singularity.
   - Assessment: "find two paths with different limits".
3. **Linear and quadratic approximation with error.**
   - Surfaces: the tangent plane L, the 2nd-order Taylor surface Q, and the error surface |f − L|.
   - Shade on the map where |f − L| < ε, with ε adjustable by a slider; this shows the definition of differentiability.
   - Compare with a non-differentiable f, where the ε-region does not shrink like a disc.
4. **Gradient flow, steepest ascent and descent paths.**
   - Draw curves orthogonal to level curves on the map and lifted onto the surface.
   - Gradient descent and Newton iterations from a draggable start, with step size and momentum sliders.
   - Show overshoot and zig-zag on an elongated bowl.
   - Link to the critical-point classifier (U4).
5. **Chain rule along a curve.**
   - A curve r(t) on the map, lifted onto the surface.
   - A linked profile of g(t) = f(r(t)), with g′(t) = ∇f·r′(t) shown as a dot product of two arrows at the moving point.
   - This generalises the directional-derivative lesson, where r is a line.
6. **Domain and range explorer.**
   - Shade the natural domain of f on the map: where the parser's evaluation is finite and real, e.g. √(1−x²−y²), ln(x−y), 1/(x−y).
   - Mark boundary curves, and say whether they are in the domain (open vs closed).
   - The range shows as an interval on the colour bar.
   - Usually the first multivariable topic; CalcPlot3D has no domain view.
7. **Assessment-native answer types for CTM**, each graded by a tolerance checker with partial-credit feedback, and each with STACK-style randomised parameters (seeded variants) defined in the scene spec:
   - pick a point (exists);
   - draw a vector (direction of steepest ascent);
   - place a tangent plane;
   - sketch a level curve, scored by Hausdorff distance;
   - mark and classify critical points;
   - choose a path with a different limit;
   - set integral bounds.

   These map onto the existing `answer()` / `restore()` / `onChange()` contract and the bridge protocol (extend the JSON schema, version bump).
8. **Parameter-domain view and change of variables.**
   - For parametric surfaces and maps (u,v) → (x,y): a linked uv-plane board, where dragging in uv moves the point on the surface.
   - The images of grid cells are coloured by |J|.
   - The polar, cylindrical and spherical volume elements are shown as small boxes.
   - The Jacobian determinant is read out at the point.
   - Supports teaching ∬ f dA = ∬ f |J| du dv.

### B2. Tier 2: vector calculus block

1. **Line integrals and work.**
   - A vector field on a curve, with the tangential component as colour along the curve.
   - The accumulated work W(t) as a linked graph.
   - Path independence: two paths between the same points; for a conservative field, show the potential's level curves and the equal values.
2. **Green's theorem.**
   - Circulation on the boundary vs ∬ curl.
   - Show microscopic circulation cells that cancel inside.
   - Include the flux form, with numeric agreement.
3. **Surface integrals and flux.**
   - An oriented parametric surface with normal arrows and F·n colouring.
   - Flux as a number with a convergence check.
4. **Stokes and divergence theorems**, with both sides computed live and the orientation conventions made explicit (a right-hand-rule glyph).
5. **Motion along a curve.**
   - Velocity and acceleration, with the decomposition a = a_T T + a_N N.
   - Arc length and the speed graph, plus reparametrisation by arc length.
   - Extends U6.

### B3. Tier 3: authoring, data and reach

1. **Trace sweeps for any surface.**
   - A plane x = k, y = k or z = k sweeps with play.
   - The trace curve appears in a linked 2D panel.
   - Quadric classification from the three trace families.
2. **Data-driven surfaces.**
   - Import a grid (CSV/DEM) or scattered data.
   - Fit a least-squares plane or quadratic.
   - Show the SSE(a,b) surface linked to the fitted line or plane: regression as minimisation, a common applied-calculus example.
3. **Comparison mode**: two scenes with a synchronised camera, e.g. f vs its Taylor polynomial, or before vs after a change of parameter.
4. **Worksheet export**: vector SVG/PDF of the full figure (raster surface plus vector overlays and labels), in a print-friendly high-contrast style.
5. **Accessibility beyond parity.**
   - Sonification of profiles and of the surface under the keyboard cursor (pitch for height, stereo pan for x).
   - Spoken readouts of the point, height and gradient.
   - A high-contrast palette and a patterns-instead-of-colour option.
6. **Scene authoring support.**
   - A JSON Schema for scene specs (autocomplete in editors).
   - A live preview page with the spec editor and the share link.
   - Versioned share URLs.
7. **Optional WebXR stereo view** for the GL layer (low priority).

---

## Part C. Known issues to re-check in the audit

These are carried over from the implementation round. Confirm, fix or close each one with evidence.

1. `tests/linked.py` `assessment()` has an intermittent timeout, about 1 in 18 runs.
   - It also occurs with the original plugin at jsxgraph-quarto `de8bbe6`, so it is a test-side race.
   - Make the wait deterministic.
2. Speed under SwiftShader:
   - the synchronous GPU depth readback is about 5–17 ms per camera change;
   - drags use reduced `pickScale` and `renderScale`, and full quality comes back on release.
   - Measure on real GPUs. Consider an asynchronous readback (WebGL 2 PBO plus fence) with a one-frame lag during drags.
3. The CPU (no-WebGL) mode takes about 92 ms per camera step: the CPU rasteriser plus the SVG hidden-line wireframe.
   - Options: a coarser wireframe during drags; rasterise the CPU twin at reduced resolution; cache per camera key.
4. `onSurfaceAt` misclassifies samples within about 2 px of silhouettes and folds (|cos| < 0.25).
   - This is inherent to the uv tolerance; tests skip the band.
   - Consider a 3-sample vote along the view ray.
5. In central projection, the pick interpolation is bilinear, not perspective-correct (error about f″/8 per pixel on grazing planes).
   - `view.pick({refine: true})` adds Newton steps when an analytic F exists; check the parametric case.
6. Inline scenes inject the fork's `jsxgraphcore.js`. On a page that also has ordinary `jsxgraph` code blocks (released core from the CDN or embedded), two cores may load.
   - Not verified. Decide on one core per page, or document the restriction.
7. GPU behaviour was verified only under SwiftShader:
   - MRT, WebGL 1 extensions, precision and line width on real drivers are unobserved (A6).
8. `GLLayer.renderScale` and `pickScale` are upstream-candidate API additions. Document them and propose them with `glsurface3d`, `view.pick` and `view.isOccluded` to the JSXGraph maintainers.
9. Upstream notes for JSXGraph core, observed but not changed here:
   - View3D keyboard rotation never fires, because the handlers need `board._change3DView`.
   - The pointerdown handler sets `_change3DView` even with navigation disabled and never clears it on pointercancel.
   - PageUp/PageDown cannot be disabled.
   - `GeometryElement3D.setAttribute` forwards every key to `element2D`.
   - `options3d.js` contains `visible: 'ìnherit'` (an accented ì).
   - `polyhedron3d.js` leaves `console.time('polyhedron')` calls in.
10. The explorer `.sx-map` drag p95 regressed when map drags began updating 3D overlays.
    - A fix by coalescing the 3D overlay update was planned for round two.
    - Verify that it landed, and keep the budget test (A5).
