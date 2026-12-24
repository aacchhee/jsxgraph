# Prototype results

| Gate | Result | Revision | Log |
|---|---|---|---|
| G1 | Passed | proto/gates 9a66022e7 | [Two runs per mode](1-gates.md#repeat-checks) |
| G2 | Passed | proto/gates 9a66022e7 | [Four controls and a missing point](logs/g2b/) |
| G3 | Passed | proto/gates 6831002a4 | [953 cases](logs/gates-karma.txt) |
| R1, R4 shared record | Passed | proto/record 10cef465d | [Four tables and sizes](3-record.md#shared-record) |
| V1 | Passed | proto/pictures 8d060e4e8 | [78 comparisons](logs/p4/images/index.md) |
| V2 | Passed | proto/pictures 8d060e4e8 | [Opaque and mixed surfaces, suites](4-pictures.md#gates) |
| V3 | Passed | proto/pictures daa53f96b | [Depth texture support](logs/p4/support.txt) |

The [baseline](base.md) passed all four suites. Repeated comparisons matched 59 examples in 3D, 343 in 2D SVG and 342 in 2D canvas. Repeated canvas reads needed a consistent software rasterizer.

[Picture tests](4-pictures.md) found zero overlapping interior pixels beyond the threshold in the fixed scenes when depth peeling was available. Sorting triangles still missed 19.12% for the saddle with a one-cell sheet. Copying finished face colours matched within one channel unit across three browsers. Passing the same style options alone missed more than 97% of interior pixels.

The eight-pass cap is visible in the warning checks. A single sampled ray hit eleven layers near a tangent. Large buffers reduce the number of edge samples. Both limits need a maintainer decision.
