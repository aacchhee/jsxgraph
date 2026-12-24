# Prototype results

| Gate | Result | Revision | Log |
|---|---|---|---|
| G1 | Passed | proto/gates 9a66022e7 | [Two runs per mode](1-gates.md#repeat-checks) |
| G2 | Passed | proto/gates dd6eca56e | [Four controls](logs/g2c/) |
| G3 | Passed | proto/gates dd6eca56e | [979 cases](logs/gates2-karma.txt) |
| R1, R4 shared record | Passed | proto/record f1c06c3de | [Four tables and sizes](3-record.md#second-snapshot) |
| R1 variants | Passed | proto/native 162fb3e51, proto/hooks 44492cc8d | [All four modes](3-record.md#updated-port) |
| R2 | Failed | proto/native 162fb3e51, proto/hooks 44492cc8d | [Axis above a filled tile](3-record.md#drawing-paths) |
| R4 variants | Passed | proto/native 162fb3e51, proto/hooks 44492cc8d | [Sizes](3-record.md#updated-port) |
| V1 | Passed | proto/pictures d89152ecd | [78 comparisons](logs/p4b/images/index.md) |
| V2 | Passed | proto/pictures d89152ecd | [Opaque and mixed surfaces, suites](4-pictures.md#second-snapshot) |
| V3 | Passed | proto/pictures d89152ecd | [Depth texture support](logs/p4b/support.txt) |

The [baseline](base.md) passed all four suites. Repeated comparisons matched 59 examples in 3D, 343 in 2D SVG and 342 in 2D canvas. Repeated canvas reads needed a consistent software rasterizer.

[Picture tests](4-pictures.md) found zero overlapping interior pixels beyond the threshold in the fixed scenes when depth peeling was available. Sorting triangles still missed 19.12% for the saddle with a one-cell sheet. Copying finished face colours matched within one channel unit across three browsers. Passing the same style options alone missed more than 97% of interior pixels.

The eight-pass cap is visible in the warning checks. A single sampled ray hit eleven layers near a tangent. Large buffers reduce the number of edge samples. Both limits need a maintainer decision.
