# 4. Pictures

State: claimed

Session: s-232334-24594

Updated: 2026-12-23 23:53:35 UTC

Branch and revision: proto/pictures at daa53f96b

Next action: Finish all picture measurements and the complete extension suites.

## Gates

- V1 measurements in progress. [Chromium colours](logs/p4/colors-chromium.txt), [Firefox colours](logs/p4/colors-firefox.txt), [WebKitGTK colours](logs/p4/colors-webkit.txt) and [screenshots](logs/p4/colors/).
- V2 in progress. [First 2×2 trial](logs/p4/first-edges.txt).
- V3 passed on [all three engines](logs/p4/support.txt). Both WebGL versions peeled in Chromium and Firefox. WebKitGTK peeled in WebGL 2. Its WebGL 1 lacks depth textures. Every missing-extension case, including the simulated refusal in each browser, gave a byte-identical fallback and one warning after repeated rendering.

The face colour checks compared 57,516 interior pixels for each of 12 style and opacity combinations per engine. Passing the finished face colours reduced the largest difference to 1 in [Chromium](logs/p4/colors-chromium.txt) and 0 in [Firefox](logs/p4/colors-firefox.txt) and [WebKitGTK](logs/p4/colors-webkit.txt). Passing the same input attributes alone produced differences above 16 in over 97% of those pixels.

## Decisions

Tests use Chromium with SwiftShader and two Xvfb sessions with software GL. Firefox ESR used WebDriver BiDi and WebKitGTK used WebKitWebDriver. Their local drivers ran the same page scripts because Playwright's browsers could not be downloaded. The WebKit driver included overflow in element captures. We cropped the viewport at the verified board bounds for the SVG test. All depth measurements use raw WebGL reads.

## Failures

The initial 2×2 resolve made more mixed-plane edge pixels exceed 48 in Firefox and WebKitGTK. The central view went from 0 to 59. The 4×4 resolve brought this back to 0. [Reference and shared sides](logs/p4/broken-reference.txt) and [colour and peeling controls](logs/p4/broken-colours-peel.txt) illustrate deliberate failures.

## What works and how to try it

After both builds, run `BASE=/path/to/base/distrib ENGINE=chromium OUT=out node extensions/surface/test/pictures/run.mjs` with Playwright on NODE_PATH. Run `colors.mjs` in the same directory to compare the native surface, the renderer alias and the flat face grid. DIST selects a different build.
