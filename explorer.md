# Surface Explorer migration audit

State: claimed

Session: s-232344-30364

Updated: 2026-12-24 11:48:20 UTC

Branch and revision: proto/explorer at ddf0ca5c2

Next action: Check the updated lessons, direct and shared camera changes, browser compatibility and site integration.

## Scope

Audit compatibility using local builds. The production reference is 1f187ac6c. Keep the current public API and preserve the separate scene, WebGL and lesson bundles. No deployment.

## Decisions

Keep [the application branch](https://github.com/aacchhee/jsxgraph/tree/proto/explorer) available as a possible successor to the deployed Explorer. It is separate from the renderer experiments. Its starting point is `proto/port` at 85c7856a6. The core, SVG default and renderer sources are unchanged from that revision.

* e073398d9 restores the app, time lessons, editor, share API and tests from the deployment at 1f187ac6c. The standalone builder still uses only its own entry and modules. The application keeps its formula display, automatic parameter controls, sampling and board helpers.
* 9eec6c776 restores the editor's original `scene.html` path including existing share fragments. The standalone example now lives at `intersection.html`. The workflow builds all four extension bundles and repeats the build to check the hashes.
* 1e6ff9ece and ddf0ca5c2 bring forward numerical, interaction and content changes from the separate lesson history through ce174390b. One consequence for old formulas is that `2e-3` is scientific notation. Use `2*e-3` for twice Euler's number minus three.

## Checks

### Depth cues

The application uses native JSXGraph points. Attach `JXG.GL3D.occlude` once to the selected point when its surface exists, then once to each analysis marker on allocation. Preserve the UV function so a marker on a fold is compared with its own patch. Keep the outline plain. The drop, the hollow ring and the hidden-point hint all read the selected point's hidden flag. Surface lines and arrows already own their depth options.

The [selected point](logs/explorer/a9-red.txt) and [critical marker](logs/explorer/mark-red.txt) both failed before the registration change. [Both passed](logs/explorer/green.txt) afterwards. The raw build was a local trial using the deployed application on the port before registration. The fixed build here is e073398d9. Each row was repeated in Chromium using SwiftShader WebGL 2 and forced CPU fallback.

| Observation per backend | Deployed | Raw | Fixed |
| --- | ---: | ---: | ---: |
| Correctly reported hidden selected points | 3/3 | 0/3 | 3/3 |
| Correctly faded hidden analysis markers | 8/8 | 0/8 | 8/8 |
| Correct selected point style and drop | 10/10 | 7/10 | 10/10 |
| Selected point and marker positions aligned | 35/35 | 35/35 | 35/35 |
| Picks, labels, sections, directional arrow and plane | 10/10 | 10/10 | 10/10 |

[Probe and observations](logs/explorer/markers/) use five views of a bowl and a cubic. Four parallel bowl rays have an independent analytic depth check. Other comparisons use depth against DOM and SVG state. Each run includes two taps, two SVG exports and final cleanup. Run `node probe.cjs /path/to/distrib` and repeat with `--cpu` using Playwright and Chromium. The trial used the deployed styles.

### Lesson history

The first port of the deployed app [could leave three boards and two views on one host](logs/explorer/remount-red.txt). A stale destroy could erase the replacement. Explorer, Scene and time lessons now use the same host ownership symbol. The same first run caught the gallery path collision.

The newer lesson tests found [19 failures in 144 unit cases](logs/explorer/lessons-unit-red.txt) including false extrema, wrong point restoration after rounding and incorrect geometry at small or translated scales. [All 375 extension unit tests passed](logs/explorer/lessons-unit-all.txt) after carrying the changes over. [Two of the 35 scene Karma cases failed on the earlier build](logs/explorer/lessons-karma-red.txt), including a continued orbit after the second finger landed. The remount case also timed out in that run.

## How to try it

Run `npm ci` and `make core scene surface`, then serve the repository over HTTP. Open `extensions/surface/index.html` for the Explorer, `lessons.html` for linked plots, `scene.html` for the gallery, `time.html` for 2D lessons and `intersection.html` for the standalone scene. The core and scripts must come from one build.
