# 2. Port

State: claimed

Session: s-232344-30364

Updated: 2026-12-24 01:29:44 UTC

Branch and revision: proto/port at 0ac7bce2d

Next action: Migrate the extension to the tested host API and add the glider protocol tests.

## Gates

Baseline build, style, Karma (950), core Node (5) and extension unit tests (212) passed. All 161 browser tests passed with zero skips. The [baseline pixel comparison and negative control](logs/port-baseline.txt) passed.

The [base inventory](logs/port-inventory-base.json) found ten replacements at load and two more on use. Calling occlude explicitly also changed the projected point setter. The static inventory found 38 names in 12 files.

## Decisions

## Failures

## What works and how to try it
