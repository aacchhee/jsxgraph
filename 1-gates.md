# 1. Gates

State: claimed

Session: s-232334-24594

Updated: 2026-12-23 23:44:03 UTC

Branch and revision: proto/gates at 6831002a4

Next action: Finish both complete comparisons and verify the four fault controls.

## Gates

| Gate | State | Evidence |
|---|---|---|
| G1 | Running | Two comparisons with the frozen base |
| G2 | Running | Four controlled changes to an unminified copy |
| G3 | Passed | [953 Karma cases](logs/gates-karma.txt), [three planted failures](logs/g3-fault.txt), [clean rerun](logs/g3-fixed.txt) |

## Decisions

The canvas point uses a flat fill so that its centre has a known colour. The SVG test checks the path data exactly against the live curve, including whitespace. It checks the initial command after trimming leading spaces.

## Failures

The first draft assumed a solid default point and no whitespace before the first path command. The core uses a radial gradient on a 3D point and emits a space before the move command. The three final cases detected blackening all exported colours and suppressing circles in a temporary canvas renderer.

## What works and how to try it

Run `make core gl3d scene` and `npx karma start karma/karma.conf.js --single-run`. The three new cases exercise a circle exported with its attributes, a curve exported after rotation and a point that moves and hides on canvas.
