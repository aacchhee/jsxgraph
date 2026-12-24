# Prototype results

| Gate | Result | Revision | Log |
|---|---|---|---|
| G1 | First pass only | proto/gates 9a66022e7 | [Two runs per mode](1-gates.md#repeat-checks) |
| G2 | First pass only | proto/gates dd6eca56e | [Four controls](logs/g2c/) |
| G3 | Passed | proto/gates 1892e583f | [980 cases](logs/gates-final-karma.txt) |
| P1 | First pass only | proto/port 85c7856a6 | [5,708 states and 535 drags](2-port.md#p1-passed-at-85c7856a6) |
| P2, P6 | Passed | proto/port 85c7856a6 | [Expanded inventory](2-port.md#expanded-p2-passed-at-85c7856a6) and [size](2-port.md#port-at-85c7856a6) |
| P3 | Passed | proto/port 85c7856a6 | [17 changes](2-port.md#p3-passed-at-85c7856a6) |
| P4 | Passed | proto/port 85c7856a6 | [Lifetime and recovery](2-port.md#p4-passed-at-85c7856a6) |
| P5 | Passed | proto/port 85c7856a6 | [Suites and exact screenshots](2-port.md#p5-passed-at-85c7856a6) |
| R1, R4 shared record | First pass | proto/record f1c06c3de | [Four tables and sizes](3-record.md#second-snapshot) |
| R1 variants | First pass only | proto/native 162fb3e51, proto/hooks 44492cc8d | [All four modes](3-record.md#updated-port) |
| R2 | Failed | proto/native 162fb3e51, proto/hooks 44492cc8d | [Axis above a filled tile](3-record.md#drawing-paths) |
| R4 variants | Passed | proto/native 162fb3e51, proto/hooks 44492cc8d | [Sizes](3-record.md#updated-port) |
| V1 | Passed | proto/pictures d89152ecd | [78 comparisons](logs/p4b/images/index.md) |
| V2 | First pass only | proto/pictures d89152ecd | [Opaque and mixed surfaces, suites](4-pictures.md#second-snapshot) |
| V3 | Passed | proto/pictures d89152ecd | [Depth texture support](logs/p4b/support.txt) |

## What changed

Counts relative to base-2 show files, additions and removals. [Method checks](logs/port/expanded/) cover load, first use, explicit point occlusion and a separate scene board. The scene repeats two board replacements on base-2. Names count matches with private names and other instance fields. Some have unrelated receivers. The [first inventory](logs/port/counts/) used a fixed list. Fault sets differ by experiment.

| Branch | Core | Extension | Tests | Replaced | Names | Core bytes | Tests caught | Silent pictures in future trials |
|---|---|---|---|---|---:|---:|---|---|
| base-2 99b0ef43c | 0 | 0 | 0 | 10/2/1/3 | 56/80 | 1,016,612 | Not run | Pending |
| port 85c7856a6 | 10 +514/−20 | 19 +692/−874 | 19 +1663/−93 | 0/0/1/0 | 56/80 | 1,023,974 | 12/17 | Pending |
| native 162fb3e51 | 13 +933/−252 | 20 +796/−874 | 23 +2166/−93 | 0/0/1/0 | 60/80 | 1,026,818 | 8/10 | Pending |
| hooks 44492cc8d | 13 +917/−233 | 20 +796/−874 | 23 +2176/−93 | 0/0/1/0 | 60/80 | 1,026,723 | 10/10 | Pending |

## Decisions

The port adds 7,362 bytes of core and needs 1,107 changed lines for hooks and fit including tests. Moving the picture into the view removed twelve automatic replacements plus the scene’s change of pointer release handler. It did not eliminate private dependencies. Three camera renames broke browser checks while all thirty image pairs matched. A broken test can overstate the effect of a change on users.

Keep explicit surfaces and the SVG default for now. Decide whether to promise picture export on canvas and whether to support the projected point setter used by explicit occlusion. I would not make either fill path the default while the axis can disappear.

The [baseline](base.md) passed all four suites. Repeated comparisons matched 59 examples in 3D, 343 in 2D SVG and 342 in 2D canvas. Repeated canvas reads needed a consistent software rasterizer.

[Picture tests](4-pictures.md) found zero overlapping interior pixels beyond the threshold in the fixed scenes when depth peeling was available. Sorting triangles still missed 19.12% for the saddle with a one-cell sheet. Copying finished face colours matched within one channel unit across three browsers. Passing the same style options alone missed more than 97% of interior pixels.

The eight-pass cap is visible in the warning checks. A single sampled ray hit eleven layers near a tangent. Large buffers reduce the number of edge samples. Both limits need a maintainer decision.
