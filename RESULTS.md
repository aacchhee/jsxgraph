# Prototype results

| Gate | Result | Revision | Log |
|---|---|---|---|
| G1 | Passed | proto/gates 1892e583f | [Two runs in all five modes](1-gates.md#expanded-g1-at-1892e583f) |
| G2 | Passed | proto/gates 08bc9bf44 | [Six controls](1-gates.md#third-g2-at-08bc9bf44) |
| G3 | Passed | proto/gates 08bc9bf44 | [980 cases](logs/gates-3-karma.txt) |
| P1 | Passed | proto/port 85c7856a6 | [8,439 states and 535 drags](logs/port/expanded/modes.txt) |
| P2, P6 | Passed | proto/port 2423592a5 | [Inventory](logs/port-three/inventories.txt) and [size](logs/port-three/size.txt) |
| P3 | Passed | proto/port 85c7856a6 | [17 changes](2-port.md#p3-passed-at-85c7856a6) |
| P4 | Passed | proto/port 2423592a5 | [Lifetime and recovery](logs/port-three/lifecycle.txt) |
| P5 | Passed | proto/port 2423592a5 | [Suites](logs/port-three/suites.txt) and [ten frames](logs/port-three/actual-pixels.txt) |
| R1 shared record | Passed | proto/record f1c06c3de | [Four repeats](3-record.md#expanded-r1-and-r3-comparisons) and [sizes](3-record.md#second-snapshot) |
| R1 variants | Passed | proto/native 162fb3e51, proto/hooks 44492cc8d | [Repeated checks](3-record.md#expanded-r1-and-r3-comparisons) |
| R2 | Failed | proto/native 3e7aa6720, proto/hooks fd7df323e | [58 of 60](3-record.md#third-r2-comparison) and [axis](AXIS-REVIEW.md) |
| R3 | Passed, hooks 10/10 and native 8/10 | proto/native 162fb3e51, proto/hooks 44492cc8d | [20 repeated trials](3-record.md#expanded-r3-counts) |
| R4 all three | Passed | proto/record 111698e17, proto/native 3e7aa6720, proto/hooks fd7df323e | [Sizes](3-record.md#third-r4-at-111698e17-3e7aa6720-and-fd7df323e) |
| V1 | Passed | proto/pictures cd8216036 | [78 comparisons](logs/pictures-three/images/index.md) and [finished colours](logs/pictures-three/colors-head/index.md) |
| V2 | Passed | proto/pictures cd8216036 | [Opacity, overlaps, high density and suites](4-pictures.md#third-v2-and-suites-at-cd8216036) |
| V3 | Passed | proto/pictures cd8216036 | [Nine support cases](logs/pictures-three/support.txt) |
| F1 | Passed | proto/future-base f674ef167, port 60a117561, native fb66ca075, hooks 5ad7d8f79 | [16 trials](5-future.md#f1-measurements) and [40 comparisons](logs/future/verification.txt) |
| A1 | Passed | proto/advice 74e74a765 | [524 calls and all 11 rules](6-advice.md#a1-at-74e74a765) |

## What changed

The counts show files and added/removed lines relative to base-3. [Methods](logs/port-three/inventories.txt) count changes at load, first use, explicit occlusion and on a separate scene board. The base repeats two replacements on that board. Names are private and other field matches, including unrelated receivers. The fault lists differ. Silent failures count newly wrong pages before repair.

| Branch | Core | Extension | Tests | Replaced | Names | Core bytes | Tests caught | Silent pages |
|---|---|---|---|---|---|---:|---|---:|
| base-3 24792d42d | 0 | 0 | 0 | 10/2/1/3 | 56/80 | 1,016,612 | Not run | 3 |
| port 2423592a5 | 10 +514/−20 | 19 +692/−874 | 20 +1668/−96 | 0/0/1/0 | 56/80 | 1,023,974 | 12/17 prior | 1 |
| native 3e7aa6720 | 13 +933/−252 | 20 +796/−874 | 24 +2171/−96 | 0/0/1/0 | 60/80 | 1,026,818 | 8/10 | 1 |
| hooks fd7df323e | 13 +917/−233 | 20 +796/−874 | 24 +2181/−96 | 0/0/1/0 | 60/80 | 1,026,723 | 10/10 | 1 |

## Decisions

The new cone crossed the explicit sheet incorrectly on all four designs. Only the base also lost two exported surfaces with asynchronous export. All six isolated repairs restored their controls. An ordinary WebGL fill still left the rear line visible on both designs in all eight B trials. Existing synchronous callers and workers need separate care.

The port adds 7,362 bytes of core and needs 1,107 changed lines for hooks and fit including tests. Moving the picture into the view removed twelve automatic replacements plus the scene’s change of pointer release handler. It did not eliminate private dependencies. Three camera renames broke browser checks while all thirty image pairs matched. A broken test can overstate the effect of a change on users. The [Surface Explorer candidate](explorer.md) keeps the port and restores the lessons. All 20 linked hosts worked in both rendering modes. The labs and comparison need [demo changes](explorer-release.md) before deployment.

Keep explicit surfaces and the SVG default for now. Decide whether to promise picture export on canvas and whether to support the projected point setter used by explicit occlusion. The axis failure rules out automatic selection. No surveyed example triggered a WebGL recommendation.

The [baseline](base.md) passed all four suites. Repeated comparisons matched 59 examples in 3D, 343 in 2D SVG and 342 in 2D canvas. Repeated canvas reads needed a consistent software rasterizer.

[Picture tests](4-pictures.md) found zero overlapping interior pixels beyond the threshold in the fixed scenes when depth peeling was available. Sorting triangles still missed 19.12% for the saddle with a one-cell sheet. Copying finished face colours matched within one channel unit across three browsers. Passing the same style options alone missed more than 97% of interior pixels.

All 78 high-density comparisons passed. Eight translucent layers can miss deeper fragments. The full grid can require 160 MiB in textures plus 32 MiB for readback. Decide whether to make this an explicit quality option after [independent review](TRANSPARENCY-REVIEW.md).
