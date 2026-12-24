# Prototype results

| Gate | Result | Revision | Log |
|---|---|---|---|
| G1 | Passed | proto/gates 08bc9bf44 | [Two runs in five modes](1-gates.md#third-g1-comparisons) |
| G2 | Passed | proto/gates 08bc9bf44 | [Six controls](1-gates.md#third-g2-at-08bc9bf44) |
| G3 | Passed | proto/gates 08bc9bf44 | [980 cases](logs/gates-3-karma.txt) |
| P1 | Passed | proto/port 2423592a5 | [8,439 states and 535 drags](2-port.md#third-p1-comparisons) |
| P2, P6 | Passed | proto/port 2423592a5 | [Inventory](logs/port-three/inventories.txt) and [size](logs/port-three/size.txt) |
| P3 | Passed | proto/port 2423592a5 | [17 changes](logs/port-three/faults/index.md) |
| P4 | Passed | proto/port 2423592a5 | [Lifetime and recovery](logs/port-three/lifecycle.txt) |
| P5 | Passed | proto/port 2423592a5 | [Suites](logs/port-three/suites.txt) and [ten frames](logs/port-three/actual-pixels.txt) |
| R1 shared record | Passed | proto/record 111698e17 | [Four modes](3-record.md#third-r1-and-r3-comparisons) |
| R1 variants | Passed | proto/native 3e7aa6720, proto/hooks fd7df323e | [Repeated checks](3-record.md#third-r1-and-r3-comparisons) |
| R2 | Failed | proto/native 3e7aa6720, proto/hooks fd7df323e | [58 of 60](3-record.md#third-r2-comparison) and [axis](AXIS-REVIEW.md) |
| R3 | Passed, hooks 10/10 and native 8/10 | proto/native 3e7aa6720, proto/hooks fd7df323e | [20 trials](3-record.md#third-r3-trials) |
| R4 all three | Passed | proto/record 111698e17, proto/native 3e7aa6720, proto/hooks fd7df323e | [Sizes](3-record.md#third-r4-at-111698e17-3e7aa6720-and-fd7df323e) |
| V1 | Passed | proto/pictures cd8216036 | [78 comparisons](logs/pictures-three/images/index.md) and [finished colours](logs/pictures-three/colors-head/index.md) |
| V2 | Passed | proto/pictures cd8216036 | [Opacity, overlaps, high density and suites](4-pictures.md#third-v2-and-suites-at-cd8216036) |
| V3 | Passed | proto/pictures cd8216036 | [Nine support cases](logs/pictures-three/support.txt) |
| F1 | Passed | proto/future-base f674ef167, proto/future-port 60a117561, proto/future-native fb66ca075, proto/future-hooks 5ad7d8f79 | [16 trials](5-future.md#f1-measurements) and [40 comparisons](logs/future/verification.txt) |
| A1 | Passed | proto/advice 74e74a765 | [524 calls and all 11 rules](6-advice.md#a1-at-74e74a765) |

## What changed

The counts show files and added/removed lines relative to base-3. [Methods](logs/port-three/inventories.txt) count changes at load, first use, explicit occlusion and on a separate scene board. The base repeats two replacements on that board. Names are private and other field matches, including unrelated receivers. The fault lists differ. Silent failures count newly wrong pages before repair.

| Branch | Core | Extension | Tests | Replaced | Names | Core bytes | Tests caught | Silent pages |
|---|---|---|---|---|---|---:|---|---:|
| base-3 24792d42d | 0 | 0 | 0 | 10/2/1/3 | 56/80 | 1,016,612 | Not run | 3 |
| port 2423592a5 | 10 +514/−20 | 19 +692/−874 | 20 +1668/−96 | 0/0/1/0 | 56/80 | 1,023,974 | 12/17 | 1 |
| native 3e7aa6720 | 13 +933/−252 | 20 +796/−874 | 24 +2171/−96 | 0/0/1/0 | 60/80 | 1,026,818 | 8/10 | 1 |
| hooks fd7df323e | 13 +917/−233 | 20 +796/−874 | 24 +2181/−96 | 0/0/1/0 | 60/80 | 1,026,723 | 10/10 | 1 |

## Decisions

The design estimates were too optimistic about adding a solid. The new cone hid the wrong objects on the explicit sheet in every design. Even with a face record, this page needed an extension change. Ordinary fills drew the cone correctly but left the rear line visible in all eight trials. Only the base lost two exported surfaces with asynchronous export. All six isolated repairs restored their controls.

The port added 7,362 bytes to core. Hooks and fitting stayed within the estimated ranges at 959 and 148 changed lines, including tests. The glider protocol added 65. The port removed twelve automatic replacements and a scene pointer override. Private dependencies remain. The [Surface Explorer candidate](explorer.md) keeps the port and restores the lessons. All 20 linked hosts worked in both rendering modes. The labs and comparison need [demo changes](explorer-release.md) before deployment.

Keep explicit surfaces and the SVG default. The hooks tests caught ignored opacity and a missing wall that native tests missed. Ignoring opacity changed every runnable 3D scene. A missing wall escaped the picture tests entirely. Both designs still fail on the visible axis. I would leave automatic selection out. No surveyed example triggered a WebGL recommendation.

The [base](base.md) passed all four suites. Each design matched 59 examples in 3D, 343 in 2D SVG and 342 in 2D canvas. [Published heads](logs/published3.txt).

[Picture tests](4-pictures.md) found zero overlapping interior pixels beyond the threshold in the fixed scenes when depth peeling was available. Sorting triangles still missed 19.12% for the saddle with a one-cell sheet. Copying finished face colours matched within one channel unit across three browsers. Passing the same style options alone missed more than 97% of interior pixels.

All 78 high-density comparisons passed. Eight translucent layers can miss deeper fragments. The full grid can require 160 MiB in textures plus 32 MiB for readback. Decide whether to offer [depth peeling](TRANSPARENCY-REVIEW.md) as an explicit option, which strokes share depth and what export must support on canvas and in workers.
