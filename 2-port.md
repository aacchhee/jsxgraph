# 2. Port

State: claimed

Session: s-232344-30364

Updated: 2026-12-24 01:37:22 UTC

Branch and revision: proto/port at 7809e44e0

Next action: Isolate private dependencies in the port file and test source mutations. Initial examples match in all ten states.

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
