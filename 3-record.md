# 3. Record

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 01:08:35 UTC

Branch and revision: Starting from proto/gates at 9a66022e7

Next action: Build the shared record and compare it to the frozen pictures.

## Gates

R1–R4 pending.

### Fault plan for R3

These changes are fixed before inspecting the tests for this package. Apply one at a time to the same producer in both variants and rebuild. Count a failure of the core suites separately from a change visible only to the scene comparisons.

| Case | Single fault |
|---|---|
| 1 | Offset one x value of the first face in the record. |
| 2 | Keep an earlier fill colour after an attribute edit. |
| 3 | Treat every face as fully opaque. |
| 4 | Use original vertex positions instead of the transformed positions. |
| 5 | Interchange two depth values in the face depth calculation in `face3d.js`. |
| 6 | Keep the first camera after rotating the view. |
| 7 | Drop one back wall from the record. |
| 8 | Retain an entry when a face is removed. |
| 9 | Write NaN in one recorded corner. |
| 10 | Keep the revision number fixed after changes. |

## Decisions

## Failures

## What works and how to try it
