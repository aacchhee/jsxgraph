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
   - Verified so far (GLRT-4, `test/browser/review2-gl.browser.js`): a second core loaded later no longer destroys existing GL layers, and later scene and explorer mounts use the namespace the bundle was installed into (`gl3d/namespace.js`), not `globalThis.JXG`.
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
    - The coalescing fix landed in the feature round: `.sx-map` p95 is 20–24 ms and `.sx-view` 18–21 ms under SwiftShader in `tests/linked.py`.
    - The budget is printed but not asserted (finding TEST-5 in Part D). Add an assertion with a CI-safe margin.
11. SurfaceScene drags in the gallery windows are slower than the explorer under SwiftShader: p95 is 26–38 ms for intersect, plot3d, planes, wave and vectors.
    - Profiles show the depth `readPixels` stall (4–6 ms per frame), native SVG work and curve occlusion classification.
    - Measure on real GPUs first (A6). There is no gate number for scene drags yet; define one.
12. Small visual issues left from the feature round:
    - In the W3 vectors window, the faded `a` label overlaps the faded ∇f arrow head in the default view.
    - Short hidden-line blips remain at fold silhouettes (the Lagrange saddle, and the plane-lesson hemisphere rim on phones), plus one hidden run at the Möbius twist mid-line. This is the C5 ambiguity at folds (see item 4).
    - Switching presets in `scene.html` logs `Board.removeObject: object ... not found in list`: a harmless double removal on destroy.
13. Touch gestures (review finding A11Y-11, medium, deliberately not fixed): on phones, `touch-action: none` on the 3D view and the map traps page scrolling and blocks pinch zoom.
    - JSXGraph core sets an inline `touch-action: none` on every board container, so CSS alone cannot fix it.
    - Needs a gesture design: for example `pan-y` with orbiting only after horizontal intent or with two fingers, plus zoom buttons or a pinch handler mapped to `setCamera({zoom})`.
14. Test and CI coverage:
    - The JSXGraph repository's own CI (`.github/workflows/tests.yaml`) does not run `extensions/surface` tests. The ctm-demo publish workflow now runs them (`build-jsx-3d.py --browser`).
    - The jsxgraph-quarto Node browser tests skip without Playwright.

## Part D. Open review findings (adversarial review, 2026-12-20)

An adversarial review of the whole extension, the Quarto integration and the jsx-3d site confirmed 90 findings: 1 high, 37 medium, 52 low.
Every high and medium finding is fixed except A11Y-11 (see C13). The fixes are in jsxgraph `d40010c` and the commit after it, and each has a regression test.
Fifteen low findings that affect security or robustness on the public site were also fixed: SEC-2 to SEC-6, SCENE-9, SCENE-10, SCENE-12, TEST-10, GLRT-4, GLRT-6, V3D-4, CRIT-7, SEC-3, A11Y-10 and CRIT-6.

The findings below are still open. Each was confirmed by an independent verifier with a reproduction.
Duplicates: V3D-8 was fixed together with A11Y-5; V3D-3 is the same issue as A11Y-6; SCENE-8 overlaps V3D-6.
During the audit (Part A), re-check each one, then fix it or close it with evidence. Add a test that fails without the fix.

- **A11Y-11** (medium): Phones: touch-action:none on both the 3D view and the map traps page scroll and blocks pinch-zoom, with no touch zoom alternative
  - Where: explorer.css:169-178 (.sx-view, .sx-map { touch-action: none })
  - Failure: index.html, lessons.html, optimize.html or question.html on a 360 px phone: a reader who tries to scroll past the explorer by swiping on the surface rotates it instead. Pinching to read the small tick labels does nothing.
  - Suggested fix: Use touch-action: pan-y (or pinch-zoom pan-y) on .sx-view and start orbiting only after a horizontal intent or a two-finger gesture. Alternatively add visible zoom +/− buttons and a pinch handler that maps to setCamera({zoom}). Keep touch-action:none only on the draggable P and handle.

- **A11Y-12** (low): Z-clip and opacity sliders expose meaningless raw values to assistive technology
  - Where: scene.js:617-647 (zclip input min 0 max 100; opacity input)
  - Failure: plot3d.html: a screen reader user focuses 'Clip above z' and hears '100' while the visible text says 'off'. Pressing ArrowLeft announces '99' with no z value.
  - Suggested fix: In show(), set input.setAttribute('aria-valuetext', v >= 100 ? tr('off') : 'z ≤ ' + fmt(...)). Do the same for opacity (for example a percentage).

- **A11Y-13** (low): Play toggle double-encodes its state; 'Link copied' confirmation is not announced
  - Where: param-controls.js:80-116 (setPressed); share.js:233-241
  - Failure: frenet scene: press Play. The state is announced as 'Pause … pressed' and the description says 'Play the parameter animation'. Copy link: a screen reader user gets no confirmation.
  - Suggested fix: Either keep a fixed label 'Play' with aria-pressed, or drop aria-pressed and swap the label and title together. Announce 'Link copied' through a polite live region.

- **A11Y-6** (low): Keyboard elevation is clamped to [0.06, 1.56] in scenes, where pointer and trackball go below; ArrowDown from a low view jumps up
  - Where: panel3d.js:62-63 (EL_MIN/EL_MAX clamp in orbitKeys); scene.js setCamera clamps to ±π/2
  - Failure: Möbius scene (gallery task: 'follow the colours… front and back'): drag the view below (elevation −0.63, reachable with the pointer) and press ArrowDown once. The elevation jumps from −0.60 to 0.06. Thirty more ArrowDown presses stay at 0.06. A keyboard-only user cannot see the underside of the strip or of the 'coordinates' dish.
  - Suggested fix: Give orbitKeys an `elevationRange` option: [0.06, 1.56] for the explorer and [−π/2, π/2] for scenes. Clamp relative to the current value so that a key never moves the camera the wrong way.

- **A11Y-8** (low): Coordinate pairs are ambiguous with a decimal comma: '(0,5, 0,25)'
  - Where: state.js:98 `const pair = (v) => '(' + v.map((n) => fmt(n)).join(', ') + ')'`
  - Failure: nb explorer with P at (0.5, 0.25): the output's aria-label and the readout read 'P = (0,5, 0,25)  f(P) = −0,641'. A critical point at (1.5, −0.5) is listed as '(1,5, −0,5)', which a reader can take as three numbers.
  - Suggested fix: Choose the separator from the locale: if fmt(1.5) contains ',', join with '; ' (or ' ; '). Apply this in pair() and in scene readouts that print vectors, and add a unit test for the nb formatter.

- **A11Y-9** (low): Scene tick labels use 3 significant digits plus grouping: duplicate or wrong ticks, and a style that differs from the explorer
  - Where: scene.js:155-156 (number = Intl.NumberFormat(locale,{maximumSignificantDigits:3}); fmt passed to createBoxAxes)
  - Failure: A plot3d spec with box z [100, 101] (for example z = 100 + x*y/4) gets ticks 100, 100.25, 100.5, 100.75, 101, labelled '100', '100', '101', '101', '101'. The axis is mislabelled.
  - Suggested fix: Format ticks with the decimals the tick step needs (for example digits = max(0, −floor(log10(step)) + 1), useGrouping:false), or reuse state.formatter. Keep 3 significant digits only for readouts.

- **CRIT-5** (low): Shared state ignores hash navigation: a TOC/anchor click wipes every sx.* entry, and a shared link pasted into the same tab is neither applied nor kept
  - Where: share.js attachShare (reads the hash only at attach; no hashchange listener); linked-loader.js withShare/readEntry (read once per mount); Q gallery.qmd front matter toc: true + scene-share: true
  - Failure: Case 1: on the Q gallery, rotate mobius (hash = #sx.mobius=…), then click the TOC entry 'A parameter with Play'. The hash becomes #a-parameter-with-play and the mobius state is gone from the URL. Case 2: in scene.html, record link A, rotate to state B, then set location.hash to A (as when pasting A into the same tab). The figure stays at B (az −2.197 instead of −1.154), and the next small rotation overwrites A.
  - Suggested fix: In attachShare, listen for hashchange. If the figure's own entry changed, decode and apply it; if it was removed by an anchor jump, re-append the current payload while keeping the anchor part. For frames, have the loader forward the new entry to the frame. Drop toc: true from the shared Q gallery, or make anchors and share entries coexist.

- **EXPL-10** (low): Fix-f browser test claims 'a tap on the map never leaves pickScale 1', but every map pointerdown lowers it, and the test cannot see that
  - Where: explorer.browser.js 'fix f' test, last block; map.js capture pointerdown calls dragging?.(true) unconditionally
  - Failure: A tap on the map: the layer's pickScale goes 1 → 0.25 → 1, and the first 3D overlay update for the new P uses the coarse depth buffer. The test still passes.
  - Suggested fix: Call dragging(true) only once the pointer has actually moved (first pointermove past a few px or the first JSXGraph 'drag' event). Assert pickScale between mouse.down and mouse.up for a tap.

- **EXPL-7** (low): classify() has an absolute floor (1e-6), so the second-derivative test depends on the units of f
  - Where: analysis.js classify: `degenerate iff |D| ≤ 1e-6·(1 + s²)`
  - Failure: Explorer with domain [-100,100]² and f = (x^2+y^2)/5000 (heights 0…4): the readout is 'Critical points: inconclusive (0, 0).' instead of min. x*y/10000 on [-200,200]² is reported inconclusive instead of saddle. (x^2+y^2)/2000 on the default domain is inconclusive.
  - Suggested fix: Use a purely relative threshold, |D| ≤ 1e-6·s² (with s > 0), plus an absolute floor tied to the finite-difference noise (≈ eps·max|f|/h²) rather than the constant 1. Add scaled fixtures.

- **EXPL-8** (low): A curve of critical points fills the 32-point cap and isolated non-degenerate points are never reported
  - Where: analysis.js criticalPoints: degenerate dedup 1e-2·diag, `if (roots.length > MAX_POINTS) break outer`
  - Failure: Critical preset, f = (x^2+y^2-1)^2 (Mexican hat) or 100+(x^2+y^2)^2-2(x^2+y^2): the readout lists 32 'inconclusive' points on the unit circle. The local max at (0, 0) is never shown, on the map or in the readout.
  - Suggested fix: Once a degenerate root passes the continuum() test, collapse further roots on that curve (dedup by the continuum, or skip seeds that converge onto it), and keep scanning seeds for isolated points before applying the cap.

- **EXPL-9** (low): The 150 ms analysis budget is close to the desktop runtime; slower devices report incomplete results for the preset examples
  - Where: analysis.js criticalPoints budget = 150 (wall clock, checked between seeds)
  - Failure: Critical preset on a mid-range phone, Examples → Hills: the readout appends 'Not all critical points are shown.' On slower devices or under load, points from the upper seed rows can also be missing.
  - Suggested fix: Stop early when the remaining seeds lie in basins already explained (e.g. seed spacing larger than the dedup radius around converged roots), run the analysis in idle slices (requestIdleCallback) with a larger total budget, or use a step-count budget instead of wall-clock time.

- **GEO-4** (low): Level curves on periodic parametric surfaces get a false 'hidden' piece at every seam crossing (uv lerped across the seam)
  - Where: extensions/surface/gl3d/contour.js:127-166 (joinSeams: closes/merges chains whose ends coincide in xyz) + runs.js:9-14 (defaultLerp interpolates uv linearly) + occlusion.js:95-99
  - Failure: SurfaceScene {objects:[{id:'T',type:'parametric',x:'(2+0.7cos(v))*cos(u)',y:'(2+0.7cos(v))*sin(u)',z:'0.7sin(v)',u:[0,'2pi'],v:[0,'2pi']},{id:'L',type:'levels',of:'T',levels:[-0.5,-0.25,0.25,0.5]}]}. The level 0.25 curve has a hidden run [[375.3,245.7],[375,245.2]] right at the seam point (374.9, 245.2). view.isOccluded(T.F(u,v),{on:T,uv:[u,v]}) at that seam point is false for u = 0, 0.03 and 2π−0.03, and true only for the lerped u = π.
  - Suggested fix: When joinSeams closes or merges chains across a seam, keep the parameters continuous: give the joined point the u of the side it continues (u1 instead of u0, or 1 - v for a flip seam), since reduceUV handles u outside [u0, u1]. Alternatively make the occlusion lerp seam-aware by interpolating along the shortest wrapped difference using surface.uvWrap(). Add a contour3d-on-torus test that requires no hidden run at the seam on the front.

- **GEO-5** (low): splitRuns mixes screen arc length with 3D-linear interpolation: wrong run.start and dash phase jumps in central projection
  - Where: extensions/surface/gl3d/runs.js:58-65, 75-88, 105-113 (probe positions s = S[k] + t·L with lerp(…, t) in 3D; run.start = tr.s)
  - Failure: Explorer fixture, central projection: a 2-point segment across the box (323.8 px on screen), hidden where 3D t > 0.5. run2.start = 162.05 px but its first point lies at 215.83 px along the screen segment (error 53.8 px). With dash [6,4] the dash starts go 210, 215.8, 223.8, ... instead of 210, 220, 230. In parallel projection the error is 0.
  - Suggested fix: In central projection convert between screen fraction and 3D t. Either interpolate samples perspective-correctly (t3D = σ·w0 / (w1 − σ(w1 − w0)) from the clip w of the end points), or set run.start from the projected transition point's actual screen distance along the segment, S[k] + |proj − pts[k].scr|. Add a central-projection runs test.

- **GEO-6** (low): gl3d/README says niceTicks uses a 1, 2 or 5 step; the code also uses 2.5
  - Where: extensions/surface/gl3d/README.md:68-70 (Box axes and ticks); gl3d/contour.js:187-192 (niceStep m ∈ {1, 2, 2.5, 5, 10})
  - Failure: niceTicks([0, 10]) returns [0, 2.5, 5, 7.5, 10] and niceTicks([0, 1]) returns [0, 0.25, 0.5, 0.75, 1], contrary to the documented 1/2/5 steps.
  - Suggested fix: Document the step set as 1, 2, 2.5 or 5 × 10^k, or drop 2.5 from niceStep for ticks if 1/2/5 is the intent.

- **GLRT-3** (low): GLBudget (6 live contexts) is not enforced: it only evicts offscreen layers and is per window, so near-viewport scenes and Quarto frames exceed it without limit
  - Where: gl3d/layer.js:403-413 (_acquire victim search requires !layer._visible); layer.js:28-40 (module-level registry)
  - Failure: 12 small scenes on one page that are all in view or within 200 px of it give 12 live contexts, not 6. 18 or more such scenes reach Chrome's limit of 16, and the oldest are evicted for good (GLRT-1). A lesson page with many lazy frames scrolled through in under 30 s holds one context per frame.
  - Suggested fix: When no offscreen victim exists, release the least-recently-visible layer that is not on screen (strict IntersectionObserver, no margin), or keep the new layer pending or CPU with a snapshot. To coordinate frames, have linked-loader.js broker a page-wide budget over postMessage (the frames are opaque-origin), or shorten offscreenMs inside frames. Correct the README claim.

- **GLRT-7** (low): devicePixelRatio changes (browser zoom, moving to another monitor) leave the GL canvas at the old backing-store size until some later board update
  - Where: gl3d/layer.js:363-368 (_update runs only on board 'update'); _dpr 295-298
  - Failure: Scene rendered at DPR 1. Zoom or emulation changes DPR to 2: canvas.width stays 480 instead of 960 until board.update() is called.
  - Suggested fix: Listen to matchMedia(`(resolution: ${devicePixelRatio}dppx)`) change events (re-armed after each change), and call invalidate() plus render() when live. Remove the listener in destroy().

- **GLRT-8** (low): Export and print of a 'released' layer use the snapshot taken at release, even after the camera or data changed
  - Where: gl3d/layer.js:564-567 (_wrapExport uses layer.snapshotURL when released); 96-101 (_beforePrint)
  - Failure: A layer is released after GLBudget.offscreenMs, then view.setView(2.5, 0.2) and board.update(), then dumpToDataURI(). The embedded <image> is byte-identical to the snapshot from before the camera change.
  - Suggested fix: Record the key and size with snapshotURL. In the export wrapper and _beforePrint, call _acquire() for a 'released' layer (as for 'pending'), or when key() differs from the snapshot's key, and schedule its release afterwards.

- **GLRT-9** (low): gl3d/README describes drag scaling the explorer panel does not implement (no 150 ms idle restore; lowering only after a >TAP move, and never in trackball mode)
  - Where: gl3d/README.md:133-135; panel3d.js:492-515
  - Failure: In the explorer, press, rotate, then hold still for 1 s: renderScale stays 0.5 and pickScale 0.25, contrary to the documented 150 ms restore.
  - Suggested fix: Add the same IDLE timer to panel3d's drag gate, or correct the README to describe each component's behaviour.

- **SCENE-11** (low): A parameter error disappears when an unrelated parameter moves, although the object stays stale
  - Where: scene.js onParams lines 365-397
  - Failure: Params a ∈ [-1,1] and b ∈ [0,1], with S: graph x:['-a','a'] and V: vector v:[0,0,'b']. Setting a=-0.5 shows 'objects[0].x: Use a range [a, b] with a < b.' Setting b=0.9 then clears the message, while S's range is still [-0.5, 0.5] from a=0.5.
  - Suggested fix: Keep a per-object failure map: set it on failure, delete it on a successful recompile of that id, and show or clear .sx-error from the map's contents.

- **SCENE-13** (low): Frenet step h = 1e-3·max(1,|t|) scales with |t|, so κ/τ degrade with the parameter offset
  - Where: curves.js derivatives/frenetFrame default h (lines 212, 232); frame.js build current() line 184
  - Failure: For the helix (1.2cos t, 1.2sin t, 0.3t), the relative torsion error is 2.5e-3 at t=100, 0.17 at t=1000 and -1.63 (wrong sign) at t=1e4. A curve (cos 20t, sin 20t, 0) has κ off by 5% at t=50.
  - Suggested fix: In frame.js, pass h from the curve's range (for example 1e-4·(t1 − t0), with a floor of about 1e-6·max(1,|t|) for rounding), or use Richardson extrapolation.

- **SCENE-5** (low): Frenet frame: the absolute κ < 1e-9 'straight' threshold is below the finite-difference noise, so straight lines get random N/B and τ in the hundreds
  - Where: curves.js frenetFrame lines 232-245
  - Failure: Spec {objects:[{id:'L',type:'curve',x:'1+0.1t',y:'2-0.2t',z:'0.5t',t:[0,2]},{id:'F',type:'frame',of:'L',at:0.7}]}: inspect gives degenerate:false, kappa 1.15e-9, tau 309.3, N and B arrows visible, and the readout shows 'Curvature κ = 0.00000000115, torsion τ = 309, t = 0.7'. In a randomized test, 140 of 2000 random lines were classified as non-straight.
  - Suggested fix: Use a scale-aware test, for example treat the curve as straight when |d1×d2| <= C * |d1| * eps * max|r(t±kh)| / h^2 with C around 100, or when κ * L < 1e-7 for L the box or curve scale. Add straight-line tests with coefficients such as 0.1 and 0.2 at t = 0.7.

- **SCENE-7** (low): README states that functions are accepted and that every number may be an expression or parameter; both are false
  - Where: README.md lines 133, 191 and 216
  - Failure: An author passes z: (x, y) => x*y from JavaScript and gets 'objects[0].z: Use an expression in x and y.'. Writing opacity:'1/2' gives 'Use an opacity between 0 and 1.', width:'2a' gives 'Use a width between 0 and 20.', and levels:'4' gives 'Use a number of levels between 1 and 64 or a list of heights.'.
  - Suggested fix: Drop the functions sentence (or implement it explicitly, keeping the no-JS guarantee for Quarto and shared specs). Reword the number claims to list the keys that accept constant expressions and parameters (ranges, triples, uv, at, length, scale, size, levels lists), or route opacity, width and levels through v.constant.

- **SCENE-8** (low): 'auto' resolution depends on creation order, and play 'lowers' auto surfaces to 64 (raising coarse ones); after a pause surfaces render differently than before
  - Where: scene.js lowResolution lines 343-347; glsurface3d.js _steps lines 205-216
  - Failure: In a 640 px scene with four graphs depending on an animated a, S0 has 6561 vertices (80 steps) before play, 4225 (64) during play and 1681 (40) after pause. At mount, S0..S3 have 6561, 3364, 2209 and 1681 vertices.
  - Suggested fix: In lowResolution, resolve 'auto' to the element's current steps (expose _steps(), or read the mesh's nu/nv) before taking min(...,64). In glsurface3d, count surfaces lazily at render time, or invalidate _auto when a glsurface3d is added to or removed from the view.

- **SITE-3** (low): build-jsx-3d.py loses the whole finished build on its final rename when /tmp is on a different filesystem
  - Where: build-jsx-3d.py __main__: `dest.rename(Path(tmp) / 'previous-build')`
  - Failure: On a machine with tmpfs /tmp:
1. Run `python3 scripts/build-jsx-3d.py --local` twice.
2. The second run spends several minutes building, then dies with `OSError: [Errno 18] Invalid cross-device link: '_jsx-3d/_site' -> '/tmp/surface-xxxx/previous-build'`.
3. The new site is discarded and the stale _site stays in place.
  - Suggested fix: Create the temp dir next to the destination (`tempfile.TemporaryDirectory(prefix='surface-', dir=pages)`, and gitignore it). Alternatively:
1. copytree the output to `pages/'_site.new'`.
2. `shutil.rmtree(dest)` if it exists.
3. `os.replace(new, dest)`.

This also keeps the old site until the new copy is complete.

- **SITE-4** (low): tests/linked.py drag-timing check cannot fail, but the docs list drag timings as tested
  - Where: tests/linked.py drag(); maintainers.qmd 'Tests' table (Quarto row: '... offline use after load, drag timings')
  - Failure: Make map drags 5x slower, e.g. remove the per-frame batching. `python3 tests/linked.py` still prints 'PASS linked browser, host, checker and offline tests', and the guide still tells maintainers that drag timings are tested.
  - Suggested fix: Assert a generous budget in drag(), e.g. p95 < 50 ms under SwiftShader, and return the values. Otherwise reword the maintainers.qmd test table to say the timings are reported, not checked.

- **SITE-5** (low): docs/surface.md performance figures are stale: plugin size understated about 4x
  - Where: docs/surface.md, 'Checks' section: perf table and 'The plain plugin adds 59,829 raw JS/CSS bytes ... (jsxgraph-surface.js and explorer.css)'
  - Failure: An integrator sizing CTM pages from the doc expects about 60 KB of plugin JavaScript per page, but the page ships about 260 KB, about 4.4 times as much. The cold-load table is about 200 KB too low.
  - Suggested fix: Re-measure with tests/linked.py's measure() at the pinned build and update the table and the byte sentence, or drop the absolute numbers.

- **SITE-6** (low): Q gallery.qmd says the text under each heading is the fallback, but the fallback is the scenes.json description
  - Where: gallery.qmd intro paragraph: 'The text under each heading is also the fallback when the figure cannot run.'
  - Failure: With JavaScript off, or in docx output, a reader sees two texts for each window: the heading paragraph and a different description. An author who edits the heading paragraph expecting the fallback to change sees no change.
  - Suggested fix: Reword: 'If a figure cannot run, the scene's own description is shown in its place.'

- **TEST-11** (low): Explorer tap test 'P is drawn at the tap' checks only the x coordinate
  - Where: test/browser/explorer.browser.js:209
  - Failure: A regression that draws the 3D point marker at the right x but the wrong y (for example a y-flip or a missing box offset in panel3d's screen mapping) passes this test, because the xyz checks use pick() and not the drawn position.
  - Suggested fix: Compare both coordinates: `Math.hypot(i.point.screen[0] - (x - box.x), i.point.screen[1] - (y - box.y)) < 3`.

- **TEST-2** (low): Drag-scale test in scene.browser.js depends on reading inspect() within the 150 ms IDLE timer; flaky under load
  - Where: test/browser/scene.browser.js:375-407 (`during` at :379/:383, `seen` loop at :399-407); scene.js:34 `const IDLE = 150`, :445 `dragTimer = setTimeout(fullGL, IDLE)`
  - Failure: I ran scene.browser.js + explorer.browser.js + params.browser.js as 4 concurrent copies on a 4-core host. 1 of 4 failed: `not ok 28 - drags lower the GL render and pick scales ...` with actual {renderScale: 1, pickScale: 1} and expected {0.5, 0.25} at scene.browser.js:383.
  - Suggested fix: Read the scales inside the page in the same task as the move: dispatch the pointer events from page.evaluate and read inspect() synchronously. Alternatively make IDLE configurable (spec or test hook) and set it large in this test, and test the idle restore separately with an explicit wait.

- **TEST-4** (low): Teardown and release tests assert only bookkeeping: a real WebGL context leak and leaked window listeners/observers go undetected
  - Where: gl3d/layer.js:490-503 (_dropContext: `if (ext) ext.loseContext();`), :260-283 (destroy: removeEventListener beforeprint, _observer.disconnect)
  - Failure: Mutations, each run in a copied root against fallbacks.browser.js + gl.browser.js: (1) delete `if (ext) ext.loseContext();` in _dropContext: 18/18 pass, although every release or destroy now leaves a live GPU context until GC. With 8+ figures and the 30 s offscreen release this can reach Chrome's ~16-context limit, and the browser then force-loses on-screen contexts. (2) delete the `beforeprint` removeEventListener in destroy: 18/18 pass, and each destroyed layer stays reachable from window. (3) delete `this._observer.disconnect()`: 18/18 pass. (A control mutation, budget `>=` to `>`, is caught.)
  - Suggested fix: In an init script, wrap WEBGL_lose_context.loseContext, window.add/removeEventListener and IntersectionObserver/MutationObserver.disconnect with counters. Assert that each release, destroy or freeBoard balances them, and that the old `gl.isContextLost()` is true after release. Add the 20-cycle loseContext/restoreContext loop from A4.1, asserting listener and handler counts stay constant.

- **TEST-5** (low): The drag p95 ≤ 25 ms performance gate (FEATURES §6.5, SPEC perf gate, ROADMAP C10 'keep the budget test') is printed but never asserted
  - Where: tests/linked.py:149-167 (drag(): `print(selector,'median, p95 ms',...)`)
  - Failure: A change that makes each map pointermove cost 15 ms more (for example un-coalescing the 3D overlay update again) raises the printed `.sx-map` p95 above 25 ms, and linked.py still prints 'PASS linked browser, host, checker and offline tests'.
  - Suggested fix: Have drag() return the values and assert `p95 <= 25` (perhaps behind an env flag for slow hosts, with a retry of the measurement rather than of the test). Alternatively add a J browser test that drags `.sx-map`/`.sx-view` and asserts the p95 of per-frame handler time, which does not depend on vsync.

- **TEST-7** (low): Frame-mode share URL message validation (source and http(s) URL checks) has no test in J or Q
  - Where: share.js:199-205 (onMessage: `event.source !== win.parent`, `!/^https?:\/\//.test(d.url)`, detach's removeEventListener)
  - Failure: Each of three mutations survives share.test.js: removing the `event.source !== win.parent` check, removing the http(s) URL check, and not removing the message listener on detach. With the first two gone, any window that can postMessage to the frame (a sibling frame or an opener) can make the frame's Copy link copy a `javascript:` or phishing URL.
  - Suggested fix: Make the window injectable in attachShare (like location/history). Add a unit test that posts messages from a non-parent source, with a wrong key, with a `javascript:` URL and after detach, and asserts that link() stays ''. Then post a valid parent message and assert link() returns it.

- **TEST-8** (low): share.test.js 'bad UTF-8' case is rejected by JSON.parse, not by the fatal UTF-8 decoder; the spec string exemption depth is untested
  - Where: test/share.test.js:57 ('bad UTF-8': bytes ff fe 7b); share.js:72 `new TextDecoder('utf-8', { fatal: true })`, share.js:61 `(depth === 1 && k === 'spec')`
  - Failure: Mutation `fatal: true` → default (non-fatal) decoder: share.test.js still passes, and payloads with invalid UTF-8 inside JSON strings are then accepted with U+FFFD. Mutation `(depth === 1 && k === 'spec')` → `(k === 'spec')`: still passes, and `{v:1, par:{spec:'x'.repeat(5000)}}` bypasses the string-length limit.
  - Suggested fix: Use a payload with invalid UTF-8 inside a string value, e.g. Buffer.concat([Buffer.from('{"v":1,"k":"'), Buffer.from([0xff]), Buffer.from('"}')]). Add a nested `spec` key with a 513-character string and expect null.

- **TEST-9** (low): contour joinSeams: the two reversal merge branches are never exercised
  - Where: gl3d/contour.js:155-158 (`same(aEnd, bEnd)` and `same(a.points[0], b.points[0])` branches); test/contour.test.js:159-201
  - Failure: Mutations that drop the `.reverse()` in either branch (which would produce a polyline that jumps back across the whole curve) pass the full contour suite, and also pass a probe on Möbius and cylinder meshes in both triangle orders. A regression there would show as zig-zag level or intersection curves on parametric surfaces.
  - Suggested fix: Add unit tests that call contourLines on a mesh where the seam halves meet end-to-end and start-to-start (for example reverse the triangle order of one half or the parameter direction), and assert the maximum step between consecutive points is about one grid cell.

- **V3D-3** (low): orbitKeys clamps elevation to [0.06, 1.56], so in SurfaceScene ArrowDown from a below-horizon view jumps upward
  - Where: panel3d.js orbitKeys lines 63-65 (EL_MIN 0.06 / EL_MAX 1.56); used by scene.js:433
  - Failure: In a scene (trackball on), drag below the horizon (elevation -0.5) or call setCamera({elevation:-0.5}), then press ArrowDown. The camera jumps to elevation +0.06 (above the floor) instead of going to -0.6. At elevation π/2, ArrowUp lowers the view to 1.56.
  - Suggested fix: Give orbitKeys an elevation range option (explorer [0.06, 1.56]; scene [-π/2, π/2], or the el slider bounds when the trackball is on). Clamp only in the direction of motion, e.g. ArrowDown: Math.max(min, Math.min(el, el - 0.1)), so a key never moves the camera against its direction.

- **V3D-6** (low): resolution:'auto' depends on creation order: the first surface gets about 1.7× the steps of the third
  - Where: glsurface3d.js _steps() lines 198-215 (`_auto` cached on W,H only)
  - Failure: On a 500×500 board, create three glsurface3d with resolution 'auto': the mesh nu values are 83, 59 and 48 instead of 48 for each. After a resize they all become 48.
  - Suggested fix: Include the live glsurface3d count in the _auto key: count the drawables of kind 'surface' in the layer, which excludes stale view.objects entries. Then a new surface invalidates the others: bump the meshes of all 'auto' surfaces when one is added or removed.

- **V3D-7** (low): polyline3d/contour3d: setAttribute({occlusion | halo | tag}) is stored but silently has no effect
  - Where: polyline3d.js setAttribute 124-146 (OWN_SET keeps occlusion/halo/tag on the 3D element) vs create() 160-181 (the painter is built once from the creation-time `occl`, `halo` and `tag`); contour3d.js _make 164 (occlusion read from _raw at pool growth)
  - Failure: view.create('polyline3d', [path]) crossing behind a plane, then pl.setAttribute({occlusion:true}); board.update(): hiddenCurve stays null, occlusionStats.hidden stays 0, and the hidden part is drawn as visible.
  - Suggested fix: Either rebuild the painter (create or remove the hidden and halo curves) when these keys change, or read occlusion through el.visProp in computeRuns. Otherwise reject the keys with a clear warning, and document in gl3d/README.md that occlusion, halo and tag can only be set at creation.

- **V3D-8** (low): orbitKeys ignores modifier keys: Ctrl+'-'/Ctrl+'=' (browser zoom) and Alt+Arrow (history navigation) are taken over
  - Where: panel3d.js orbitKeys keydown 55-77
  - Failure: Focus the scene view and press Ctrl+'-' to zoom the page out: the scene zooms out by 1/1.1 instead and the page zoom does not change. Press Alt+ArrowLeft to go back: the camera rotates and the browser does not navigate.
  - Suggested fix: Return early when e.ctrlKey, e.metaKey or e.altKey is set (Shift may still be allowed for '+'), before preventDefault.

- **V3D-9** (low): gl3d/README describes the explorer's drag gating incorrectly
  - Where: gl3d/README.md line 134 vs panel3d.js pointermove/end 490-520
  - Failure: In the explorer, press and hold without moving more than 5 px: the scales stay at 1. Move more than 5 px and then hold still for 1 s: they stay at 0.5/0.25 until pointerup, contrary to the README. In explorer trackball mode they never drop.
  - Suggested fix: Either correct the README sentence for the explorer, or align panel3d with scene.js: add the IDLE timer and lower the scales in trackball mode as well.
