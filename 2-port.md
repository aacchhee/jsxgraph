# 2. Port

State: claimed

Session: s-232344-30364

Updated: 2026-12-24 01:55:15 UTC

Branch and revision: proto/port at f5a55968e

Next action: Finish the picture comparisons and mutation matrix. The line control failed on M05 and passed on the clean build.

## Gates

Baseline build, style, Karma (950), core Node (5) and extension unit tests (212) passed. All 161 browser tests passed with zero skips. The [baseline pixel comparison and negative control](logs/port-baseline.txt) passed.

The [base inventory](logs/port-inventory-base.json) found ten replacements at load and two more on use. Calling occlude explicitly also changed the projected point setter. The static inventory found 38 names in 12 files.

## Decisions

## Failures

## What works and how to try it

## Core checkpoint at a39dbb628

| Focus | Before | After |
|---|---|---|
| Camera and box | [5 failures](logs/port/camera-red.txt) | [5 passed](logs/port/camera-fit.txt) |
| Picture lifecycle | [9 failures](logs/port/picture-red.txt) | [14 passed including camera](logs/port/picture-first.txt) |
| Export | [4 failures](logs/port/export-red.txt) | [13 passed including lifecycle](logs/port/export-first.txt) |
| Glider protocol | [10 failures with wrong projections and messages](logs/port/glider-red.txt) | [10 passed](logs/port/glider-first.txt) |
| Surface compatibility | [2 failures](logs/port/surface-red.txt) | [2 passed](logs/port/surface-first.txt) |

The board sends the render signal just before its renderer loop. This also reaches views skipped by canvas depth sorting. Creation and SVG highlighting signal after writing the mark. The supported API is version 1. The extension sees view, board, reuse, creation or error as the reason for detachment. Canvas export omits mounted pictures. The disabled box aspect is false because setAttribute ignores null defaults. Applying a scale to the input before projection retained exact coordinates at the centre of a displaced box. The glider changes only document and test existing behaviour.

### P6 passed at f5a55968e

[Size relative to gates](logs/port/size.txt) across src and test is +1102 −41 in 16 files. Box and fit account for 148 changed lines, the glider contract for 65 and the picture hooks including tests and documentation for 930. Box and hooks total 1,078.

[Existing test changes](logs/port/changed-tests.md) cover the retired wrappers and explicit alternatives. No case was removed. The GL3D controls had [five failures](logs/port/gl-red.txt), then [two](logs/port/gl-first.txt), then [none](logs/port/gl-second.txt). One failure showed that the set of mounted pictures may grow during export. Capturing that new view before serialization kept it in the export. After the port cleanup [81 focused tests](logs/port/port-isolated.txt) passed. The additional rotating line test [failed alone on M05](logs/port/M05-target.txt) and [passed on the clean build](logs/port/link-good.txt).

### P2 passed at f5a55968e

The [live inventory](logs/port/replaced.json) found zero replacements on loading and zero on use, across 23 existing objects and the registries and prototypes. Explicit occlusion on a point guards only the projected child's setAttribute. The [static inventory](logs/port/metrics.json) sees 33 distinct names. GL3D has 28 in one file, gl3d/port.js. This includes the previous camera format for recorded fixtures. Live pictures get the depth row from the view. The camera and box hooks add 7,330 bytes together with the host and export changes to the built core.

SurfaceScene now opts in at scene-objects/frame.js 94–97 and scene-objects/point.js 73–84. In scene.js the input helpers are imported at 21–24 and used at 363, 376, 383, 627, 663, 712, 881 and 1247. Lines 1173–1174 use the public pixel snapshot. Its unit names also match the static scan. Private input access stays in navigation.js, including _change3DView at 38–52 and 125–142, isSuspendedUpdate at 134–137, and pointerUpHandler at 92 and 142. The scene no longer needs to replace the release handler.

The complete SVG 3D comparison matched 59 of 59 runnable examples at all 626 states. The two examples missing their inputs failed in the same way on both cores. Canvas and 2D comparisons are in progress.
