# 1. Gates

State: claimed

Session: s-232334-24594

Updated: 2026-12-23 23:46:00 UTC

Branch and revision: proto/gates at e09a16b4f

Next action: Compare the entire 3D and 2D corpus twice and check the method inventory.

## Gates

| Gate | State | Evidence |
|---|---|---|
| G1 | Running | Two comparisons with the frozen base |
| G2 | Passed | [Colour](logs/g2/colour.jsonl), [call](logs/g2/call.jsonl), [lost node](logs/g2/node.jsonl), [renumbering](logs/g2/number.jsonl) |
| G3 | Passed | [953 Karma cases](logs/gates-karma.txt), [three planted failures](logs/g3-fault.txt), [clean rerun](logs/g3-fixed.txt) |

The colour edit changed the two sphere scenes and left both point controls alone. Extra redraw calls changed only the call records in all four scenes. Dropping a node changed the two point pictures and prevented both spheres from being created. Moving the initial object counter changed only identifiers in all four cases. The first three commands exited with code 1 and the counter control exited with 0.

## Decisions

The canvas point uses a flat fill so that its centre has a known colour. The SVG test checks the path data exactly against the live curve, including whitespace. It checks the initial command after trimming leading spaces.

## Failures

The first draft assumed a solid default point and no whitespace before the first path command. The core uses a radial gradient on a 3D point and emits a space before the move command. The three final cases detected blackening all exported colours and suppressing circles in a temporary canvas renderer.

## What works and how to try it

Run `make core gl3d scene` and `npx karma start karma/karma.conf.js --single-run`. The three new cases exercise a circle exported with its attributes, a curve exported after rotation and a point that moves and hides on canvas.
