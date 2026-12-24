# JSXGraph 3D demo compatibility and release checklist

The [demo at `866fc54`](https://github.com/aacchhee/ctm-demo/blob/866fc54ef7550d3896581b456b3d37cbbde5725b/_jsx-3d/pins.json) pairs [Quarto extension `97c90db`](https://github.com/aacchhee/jsxgraph-quarto/blob/97c90db76762c39b8cfa09af4f60c6cfcde7c6ae/surface-runtime.json) with [JSXGraph `1f187ac`](https://github.com/aacchhee/jsxgraph/tree/1f187ac6ceee1ee15d54c056517ce27c8bccfef8). The target combines the [View3D port `85c7856a6`](https://github.com/aacchhee/jsxgraph/tree/85c7856a618a14d16954c1eed7baa47ee5708bb3) with the Explorer, time lessons and [lesson fixes through `ce174390b`](https://github.com/aacchhee/jsxgraph/tree/ce174390ba04e82945c9e68a76d9e401a56ea6cb). The checks below apply to the final combined revision.

## Compatibility matrix

| Consumer | Migration requirement | Release check |
| --- | --- | --- |
| Quarto linked figures | The port alone lacks the application bundles. Preserve `mountSurfaceLesson`, `mountTimeLesson`, `SurfaceShare`, `explorer.css` and `scenes.json`. | Exercise nine Explorers, nine scenes and two time plots across seven pages. Check answers in both eager frames, inline interactions, restored links, keyboard input and disposal. |
| Standalone pages | Keep the editor and existing share fragments at `extensions/surface/scene.html`. Serve the port example at `intersection.html` with core, GL3D, scene JS and `scene.css`. | Reopen a saved editor link and move the intersection plane. Check both pages with external requests blocked. |
| Nine physics labs | In `_jsx-3d/labs/view.js` pass native points to `JXG.GL3D.occlude(point, options)`. Keep `glsurface3d`, `polyline3d` and `arrow3d` handling. | Rotate points behind a surface and back. Check playback, reset, practice and SVG fallback. |
| Renderer comparison | In `_jsx-3d/labs/compare.js` create `glsurface3d` explicitly on the WebGL side. Keep native SVG types, parent arrays, resolution and dynamic `dataKey`. | Verify a populated GL mesh and the SVG drawing before timing. A canvas alone can be empty. |
| Cube | `_jsx-3d/labs/cube-view.js` already uses explicit grids and `setData`. | Check turns, undo, camera drag, the 54-square net and SVG fallback. |
| STACK and Moodle | In `scripts/labs/stack/board.js` call `JXG.GL3D.occlude(point, { ...occlusion, on })` for the wave buoy. Update the mock in `stack.test.mjs`. | Check both buoy visibility states and grading for all three questions. Preview Moodle exports under the destination site's script policy. |

## Release order

1. **Build JSXGraph** from a clean, immutable revision with Node 24.19.0. Run `npm ci` and `make core scene surface`. Rebuild and compare digests. Keep core and GL3D from the same revision. Load core first. The surface bundle includes GL3D. Time-only pages need just core and the time bundle.
2. **Pin Quarto** in `surface-runtime.json` with that commit and SHA-256 digests for `jsxgraphcore.js`, `jsxgraph.css`, `jsxgraph-surface.js` and `jsxgraph-time.js`. Run `python3 scripts/sync-surface.py` and repeat with `--check`. Leave the ordinary Quarto runtime unchanged.
3. **Update the demo** with both exact commits in `_jsx-3d/pins.json`. Add the scene build to `scripts/build-jsx-3d.py`. Stage and hash `jsxgraph-scene.js` alongside standalone `jsxgraph-gl3d.js`. Record both in `build.json`. Verify each linked runtime file matches its copy in `site_libs`.
4. **Regenerate STACK** with `python3 scripts/labs/questions.py` and repeat with `--check`. Include all six XML files. Pin the GL3D hash and the hash of `jsxgraph-3d.js`, formed from core bytes, `\n;\n` and GL3D bytes. Preserve compatibility at the unversioned URL used by earlier Moodle imports or serve the new bundle at a versioned URL.
5. **Test and publish** with Quarto 1.8.27. Run `python3 -I scripts/test-build-jsx-3d.py` and `python3 scripts/build-jsx-3d.py --browser` in the demo repository. Publish the tested artifact only. Extend `.github/workflows/jsx-3d.yml` to verify both standalone pages, their assets and the linked runtime against the deployed bytes. Retain the prior artifact and pins for rollback.
