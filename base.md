# Frozen baseline

The snapshot is [f633cbd58](https://github.com/aacchhee/jsxgraph/commit/f633cbd58b2008cc616f2eb617b1810d3d2feea6). Its tree is `e1238f61d93129b0e1c4fc1fa12c10ebe4a85383`. All fourteen input commits are ancestors. The three bundles built before the first push. The remote head matched the local commit.

The Linux environment has Git 2.52.0, Node 24.19.0, npm 11.9.0 and 28 GiB of free space at setup. The source materials were accessible. The dry run advertised a new branch and created none. The push guard is active.

Playwright 1.63.0 installed. The browser download hosts returned HTTP 403. System Chromium 154.0.8037.57 provided WebGL 1 and 2 through SwiftShader. For the full scene comparisons, the same headless Chromium 158 binary ran both builds in a pair. The picture experiment used Chromium 154, Firefox ESR 153.5.1 and WebKitGTK 2.52.6. The last two ran with software graphics through their native browser drivers.

The core and extension lint checks were clean. All 950 Karma cases, 5 core Node tests and 212 extension unit tests passed. All 161 required browser tests across 22 files passed with zero skips.

[Build and check summary](logs/base-suite.txt) · [Build log](logs/base/build.txt) · [Core Node](logs/base/node.txt) · [Karma](logs/base/karma.txt) · [Units](logs/base/unit.txt) · [Required browser tests](logs/base/browser.txt)

Each worktree had its own installation from the lockfile. The commands below use the local browser executable and Playwright in a separate directory on the module search path.

```sh
npm ci
make core gl3d scene
make eslint
npx eslint extensions/surface --ignore-pattern '**/test/**'
node --test test/*.cjs
node --test 'extensions/surface/test/*.test.js'
flock -o /tmp/proto-karma.lock timeout -k 30 30m npx karma start karma/karma.conf.js --single-run --reporters dots --no-colors
JXG_REQUIRE_BROWSER=1 flock -o /tmp/proto-browser-1.lock timeout -k 30 60m node --test --test-concurrency=1 'extensions/surface/test/browser/*.browser.js'
```

## Port checkout

A second Linux checkout on a temporary volume with 6.7 GiB available used Node 24.19.0, npm 11.9.0 and Playwright 1.63.0. The push check and read access succeeded. System Chromium 154 provided software WebGL. Downloads of the packaged browsers returned HTTP 403, so Firefox and WebKit are blocked here.

[Independent checks and pixel controls](logs/port-baseline.txt) cover the initial view, three camera settings and a mouse drag for both examples. The ten pairs were identical. A deliberate opacity change after the drag affected 160,253 pixels on the saddle and 133,419 on the scene. Both were detected.

All 950 Karma, 5 core Node, 212 extension unit and 161 required Chromium tests passed here too, with zero skips. Both lint checks were clean.

## Second snapshot

Before comparing the two drawing designs, twelve [updated heads](logs/base-2/inputs.txt) qualified. All twelve merged in the original order without conflicts. The keyboard branch was unchanged. The scene branch contained a merge and was left out. The first published snapshot remains unchanged.

The new snapshot is [proto/base-2 at 99b0ef43c](https://github.com/aacchhee/jsxgraph/commit/99b0ef43c8f6b4516a45e15374504a81f351b431). Its tree is `58f7784d83cb3ea08cdb68f28f3739b67c4759a0`. The remote head matched. The [build](logs/base-2/build.txt) and [both style checks](logs/base-2-suite.txt) passed. All [976 Karma](logs/base-2/karma.txt), [5 core Node](logs/base-2/node.txt), [215 extension unit](logs/base-2/unit.txt) and [178 required browser tests](logs/base-2/browser.txt) passed.

## Third snapshot

At the final [input check](logs/base-3/inputs.txt) before the future experiments, only the renderer qualified for another merge. The scene branch contains a merge. The other twelve heads were already present. The six new renderer commits through `ef5994b81` changed the extension, bundle settings, documentation and tests. The core source, built core, stylesheet and example inputs stayed identical to base-2.

The new snapshot is [proto/base-3 at 24792d42d](https://github.com/aacchhee/jsxgraph/commit/24792d42db662a8be723eb1d433f1ed8a035ed2d), tree `fe1ee58f78891d1a23f8b82dfc4b92e351735606`. The build, both style checks, 976 Karma tests, 5 core Node tests, 215 extension unit tests and 183 browser tests passed, with zero skips. The remote head was verified after all checks.

[Summary](logs/base-3-suite.txt) · [Inputs and test output](logs/base-3/)
