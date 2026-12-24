# WebGL and CPU pictures

Compared with proto/base-2 (99b0ef43c) at proto/pictures (d89152ecd). Each link opens a 500 × 500 image on white. The percentages below count errors above 16 in overlapping interiors. Base and head use the canvas. The CPU reference and centroid images each sample pixel centres. Edge statistics in the engine logs use a 4 × 4 reference. The opaque shape comparisons use the same grid on both sides.

## Chromium

[Full measurements](../chromium.txt)

| Case | Count | Before % | After % | Sorted triangles % | Reference | Changed bytes |
|---|---:|---:|---:|---:|---|---:|
| gl1 | 7756 | [50.0000](chromium-gl1-base.png) | [0.0000](chromium-gl1-head.png) | [0.0000](chromium-gl1-centroid.png) | [CPU](chromium-gl1-exact.png) | 18595 |
| glcircle3d | 19179 | [49.6585](chromium-glcircle3d-base.png) | [0.0000](chromium-glcircle3d-head.png) | [8.7804](chromium-glcircle3d-centroid.png) | [CPU](chromium-glcircle3d-exact.png) | 37143 |
| glcircle3d-opaque | 19179 | [0.0000](chromium-glcircle3d-opaque-base.png) | [0.0000](chromium-glcircle3d-opaque-head.png) | [0.0000](chromium-glcircle3d-opaque-centroid.png) | [CPU](chromium-glcircle3d-opaque-exact.png) | 0 |
| glplane3d | 32522 | [48.6501](chromium-glplane3d-base.png) | [0.0000](chromium-glplane3d-head.png) | [70.3247](chromium-glplane3d-centroid.png) | [CPU](chromium-glplane3d-exact.png) | 58460 |
| glplane3d-opaque | 32522 | [0.0000](chromium-glplane3d-opaque-base.png) | [0.0000](chromium-glplane3d-opaque-head.png) | [0.0000](chromium-glplane3d-opaque-centroid.png) | [CPU](chromium-glplane3d-opaque-exact.png) | 0 |
| glpolygon3d | 19730 | [67.0705](chromium-glpolygon3d-base.png) | [0.0000](chromium-glpolygon3d-head.png) | [17.8155](chromium-glpolygon3d-centroid.png) | [CPU](chromium-glpolygon3d-exact.png) | 50194 |
| glpolygon3d-opaque | 19730 | [0.0000](chromium-glpolygon3d-opaque-base.png) | [0.0000](chromium-glpolygon3d-opaque-head.png) | [0.0000](chromium-glpolygon3d-opaque-centroid.png) | [CPU](chromium-glpolygon3d-opaque-exact.png) | 0 |
| glsphere3d | 35506 | [58.4718](chromium-glsphere3d-base.png) | [0.0000](chromium-glsphere3d-head.png) | [0.0113](chromium-glsphere3d-centroid.png) | [CPU](chromium-glsphere3d-exact.png) | 72746 |
| glsphere3d-opaque | 35506 | [0.0000](chromium-glsphere3d-opaque-base.png) | [0.0000](chromium-glsphere3d-opaque-head.png) | [0.0000](chromium-glsphere3d-opaque-centroid.png) | [CPU](chromium-glsphere3d-opaque-exact.png) | 0 |
| lit-wire | 7756 | [0.0000](chromium-lit-wire-base.png) | [0.0000](chromium-lit-wire-head.png) | [0.0000](chromium-lit-wire-centroid.png) | [CPU](chromium-lit-wire-exact.png) | 0 |
| mixed | 7756 | [0.0000](chromium-mixed-base.png) | [0.0000](chromium-mixed-head.png) | [0.0000](chromium-mixed-centroid.png) | [CPU](chromium-mixed-exact.png) | 5744 |
| mixed-central | 8112 | [0.0000](chromium-mixed-central-base.png) | [0.0000](chromium-mixed-central-head.png) | [0.0000](chromium-mixed-central-centroid.png) | [CPU](chromium-mixed-central-exact.png) | 5351 |
| nodepth | 7756 | [50.0000](chromium-nodepth-base.png) | [50.0000](chromium-nodepth-head.png) | [0.0000](chromium-nodepth-centroid.png) | [CPU](chromium-nodepth-exact.png) | 0 |
| opaque | 7756 | [0.0000](chromium-opaque-base.png) | [0.0000](chromium-opaque-head.png) | [0.0000](chromium-opaque-centroid.png) | [CPU](chromium-opaque-exact.png) | 0 |
| planes | 7756 | [50.0000](chromium-planes-base.png) | [0.0000](chromium-planes-head.png) | [0.0000](chromium-planes-centroid.png) | [CPU](chromium-planes-exact.png) | 18595 |
| planes-central | 8112 | [62.0439](chromium-planes-central-base.png) | [0.0000](chromium-planes-central-head.png) | [0.0000](chromium-planes-central-centroid.png) | [CPU](chromium-planes-central-exact.png) | 21764 |
| ramp-wire | 20379 | [0.0000](chromium-ramp-wire-base.png) | [0.0000](chromium-ramp-wire-head.png) | [0.0000](chromium-ramp-wire-centroid.png) | [CPU](chromium-ramp-wire-exact.png) | 0 |
| sheet | 20379 | [49.1781](chromium-sheet-base.png) | [0.0000](chromium-sheet-head.png) | [0.0000](chromium-sheet-centroid.png) | [CPU](chromium-sheet-exact.png) | 39786 |
| sheet-central | 20124 | [39.4504](chromium-sheet-central-base.png) | [0.0000](chromium-sheet-central-head.png) | [0.0000](chromium-sheet-central-centroid.png) | [CPU](chromium-sheet-central-exact.png) | 32988 |
| slab | 20379 | [49.1781](chromium-slab-base.png) | [0.0000](chromium-slab-head.png) | [19.1226](chromium-slab-centroid.png) | [CPU](chromium-slab-exact.png) | 39770 |
| slab-central | 20124 | [39.4504](chromium-slab-central-base.png) | [0.0000](chromium-slab-central-head.png) | [18.7488](chromium-slab-central-centroid.png) | [CPU](chromium-slab-central-exact.png) | 32924 |
| stack | 40392 | [0.0000](chromium-stack-base.png) | [0.0000](chromium-stack-head.png) | [0.0000](chromium-stack-centroid.png) | [CPU](chromium-stack-exact.png) | 125365 |
| three | 18258 | [56.2274](chromium-three-base.png) | [0.0000](chromium-three-head.png) | [0.0000](chromium-three-centroid.png) | [CPU](chromium-three-exact.png) | 36804 |
| three-central | 18671 | [50.1848](chromium-three-central-base.png) | [0.0000](chromium-three-central-head.png) | [0.0000](chromium-three-central-centroid.png) | [CPU](chromium-three-central-exact.png) | 35451 |
| wave | 30880 | [49.2034](chromium-wave-base.png) | [0.0000](chromium-wave-head.png) | [0.0000](chromium-wave-centroid.png) | [CPU](chromium-wave-exact.png) | 51667 |
| wave-central | 29686 | [52.7083](chromium-wave-central-base.png) | [0.0000](chromium-wave-central-head.png) | [0.0000](chromium-wave-central-centroid.png) | [CPU](chromium-wave-central-exact.png) | 52420 |

## Firefox

[Full measurements](../firefox.txt)

| Case | Count | Before % | After % | Sorted triangles % | Reference | Changed bytes |
|---|---:|---:|---:|---:|---|---:|
| gl1 | 7756 | [50.0000](firefox-gl1-base.png) | [0.0000](firefox-gl1-head.png) | [0.0000](firefox-gl1-centroid.png) | [CPU](firefox-gl1-exact.png) | 18463 |
| glcircle3d | 19179 | [49.6585](firefox-glcircle3d-base.png) | [0.0000](firefox-glcircle3d-head.png) | [8.7804](firefox-glcircle3d-centroid.png) | [CPU](firefox-glcircle3d-exact.png) | 37064 |
| glcircle3d-opaque | 19179 | [0.0000](firefox-glcircle3d-opaque-base.png) | [0.0000](firefox-glcircle3d-opaque-head.png) | [0.0000](firefox-glcircle3d-opaque-centroid.png) | [CPU](firefox-glcircle3d-opaque-exact.png) | 0 |
| glplane3d | 32522 | [48.6501](firefox-glplane3d-base.png) | [0.0000](firefox-glplane3d-head.png) | [70.3247](firefox-glplane3d-centroid.png) | [CPU](firefox-glplane3d-exact.png) | 58355 |
| glplane3d-opaque | 32522 | [0.0000](firefox-glplane3d-opaque-base.png) | [0.0000](firefox-glplane3d-opaque-head.png) | [0.0000](firefox-glplane3d-opaque-centroid.png) | [CPU](firefox-glplane3d-opaque-exact.png) | 0 |
| glpolygon3d | 19730 | [67.0705](firefox-glpolygon3d-base.png) | [0.0000](firefox-glpolygon3d-head.png) | [17.8155](firefox-glpolygon3d-centroid.png) | [CPU](firefox-glpolygon3d-exact.png) | 50113 |
| glpolygon3d-opaque | 19730 | [0.0000](firefox-glpolygon3d-opaque-base.png) | [0.0000](firefox-glpolygon3d-opaque-head.png) | [0.0000](firefox-glpolygon3d-opaque-centroid.png) | [CPU](firefox-glpolygon3d-opaque-exact.png) | 0 |
| glsphere3d | 35506 | [58.4718](firefox-glsphere3d-base.png) | [0.0000](firefox-glsphere3d-head.png) | [0.0113](firefox-glsphere3d-centroid.png) | [CPU](firefox-glsphere3d-exact.png) | 72648 |
| glsphere3d-opaque | 35506 | [0.0000](firefox-glsphere3d-opaque-base.png) | [0.0000](firefox-glsphere3d-opaque-head.png) | [0.0000](firefox-glsphere3d-opaque-centroid.png) | [CPU](firefox-glsphere3d-opaque-exact.png) | 0 |
| lit-wire | 7756 | [0.0000](firefox-lit-wire-base.png) | [0.0000](firefox-lit-wire-head.png) | [0.0000](firefox-lit-wire-centroid.png) | [CPU](firefox-lit-wire-exact.png) | 0 |
| mixed | 7756 | [0.0000](firefox-mixed-base.png) | [0.0000](firefox-mixed-head.png) | [0.0000](firefox-mixed-centroid.png) | [CPU](firefox-mixed-exact.png) | 5611 |
| mixed-central | 8112 | [0.0000](firefox-mixed-central-base.png) | [0.0000](firefox-mixed-central-head.png) | [0.0000](firefox-mixed-central-centroid.png) | [CPU](firefox-mixed-central-exact.png) | 5239 |
| nodepth | 7756 | [50.0000](firefox-nodepth-base.png) | [50.0000](firefox-nodepth-head.png) | [0.0000](firefox-nodepth-centroid.png) | [CPU](firefox-nodepth-exact.png) | 0 |
| opaque | 7756 | [0.0000](firefox-opaque-base.png) | [0.0000](firefox-opaque-head.png) | [0.0000](firefox-opaque-centroid.png) | [CPU](firefox-opaque-exact.png) | 0 |
| planes | 7756 | [50.0000](firefox-planes-base.png) | [0.0000](firefox-planes-head.png) | [0.0000](firefox-planes-centroid.png) | [CPU](firefox-planes-exact.png) | 18463 |
| planes-central | 8112 | [62.0439](firefox-planes-central-base.png) | [0.0000](firefox-planes-central-head.png) | [0.0000](firefox-planes-central-centroid.png) | [CPU](firefox-planes-central-exact.png) | 21637 |
| ramp-wire | 20379 | [0.0000](firefox-ramp-wire-base.png) | [0.0000](firefox-ramp-wire-head.png) | [0.0000](firefox-ramp-wire-centroid.png) | [CPU](firefox-ramp-wire-exact.png) | 0 |
| sheet | 20379 | [49.1781](firefox-sheet-base.png) | [0.0000](firefox-sheet-head.png) | [0.0000](firefox-sheet-centroid.png) | [CPU](firefox-sheet-exact.png) | 39679 |
| sheet-central | 20124 | [39.4504](firefox-sheet-central-base.png) | [0.0000](firefox-sheet-central-head.png) | [0.0000](firefox-sheet-central-centroid.png) | [CPU](firefox-sheet-central-exact.png) | 32886 |
| slab | 20379 | [49.1781](firefox-slab-base.png) | [0.0000](firefox-slab-head.png) | [19.1226](firefox-slab-centroid.png) | [CPU](firefox-slab-exact.png) | 39682 |
| slab-central | 20124 | [39.4504](firefox-slab-central-base.png) | [0.0000](firefox-slab-central-head.png) | [18.7488](firefox-slab-central-centroid.png) | [CPU](firefox-slab-central-exact.png) | 32889 |
| stack | 40392 | [0.0000](firefox-stack-base.png) | [0.0000](firefox-stack-head.png) | [0.0000](firefox-stack-centroid.png) | [CPU](firefox-stack-exact.png) | 73760 |
| three | 18258 | [56.2274](firefox-three-base.png) | [0.0000](firefox-three-head.png) | [0.0000](firefox-three-centroid.png) | [CPU](firefox-three-exact.png) | 36676 |
| three-central | 18671 | [50.1848](firefox-three-central-base.png) | [0.0000](firefox-three-central-head.png) | [0.0000](firefox-three-central-centroid.png) | [CPU](firefox-three-central-exact.png) | 35309 |
| wave | 30880 | [49.2908](firefox-wave-base.png) | [0.0000](firefox-wave-head.png) | [0.0000](firefox-wave-centroid.png) | [CPU](firefox-wave-exact.png) | 51146 |
| wave-central | 29686 | [52.7892](firefox-wave-central-base.png) | [0.0000](firefox-wave-central-head.png) | [0.0000](firefox-wave-central-centroid.png) | [CPU](firefox-wave-central-exact.png) | 51883 |

## WebKitGTK

[Full measurements](../webkit.txt)

| Case | Count | Before % | After % | Sorted triangles % | Reference | Changed bytes |
|---|---:|---:|---:|---:|---|---:|
| gl1 | 7756 | [50.0000](webkit-gl1-base.png) | [50.0000](webkit-gl1-head.png) | [0.0000](webkit-gl1-centroid.png) | [CPU](webkit-gl1-exact.png) | 0 |
| glcircle3d | 19179 | [49.6585](webkit-glcircle3d-base.png) | [0.0000](webkit-glcircle3d-head.png) | [8.7804](webkit-glcircle3d-centroid.png) | [CPU](webkit-glcircle3d-exact.png) | 37075 |
| glcircle3d-opaque | 19179 | [0.0000](webkit-glcircle3d-opaque-base.png) | [0.0000](webkit-glcircle3d-opaque-head.png) | [0.0000](webkit-glcircle3d-opaque-centroid.png) | [CPU](webkit-glcircle3d-opaque-exact.png) | 0 |
| glplane3d | 32522 | [48.6501](webkit-glplane3d-base.png) | [0.0000](webkit-glplane3d-head.png) | [70.3247](webkit-glplane3d-centroid.png) | [CPU](webkit-glplane3d-exact.png) | 58408 |
| glplane3d-opaque | 32522 | [0.0000](webkit-glplane3d-opaque-base.png) | [0.0000](webkit-glplane3d-opaque-head.png) | [0.0000](webkit-glplane3d-opaque-centroid.png) | [CPU](webkit-glplane3d-opaque-exact.png) | 0 |
| glpolygon3d | 19730 | [67.0705](webkit-glpolygon3d-base.png) | [0.0000](webkit-glpolygon3d-head.png) | [17.8155](webkit-glpolygon3d-centroid.png) | [CPU](webkit-glpolygon3d-exact.png) | 50118 |
| glpolygon3d-opaque | 19730 | [0.0000](webkit-glpolygon3d-opaque-base.png) | [0.0000](webkit-glpolygon3d-opaque-head.png) | [0.0000](webkit-glpolygon3d-opaque-centroid.png) | [CPU](webkit-glpolygon3d-opaque-exact.png) | 0 |
| glsphere3d | 35506 | [58.4718](webkit-glsphere3d-base.png) | [0.0000](webkit-glsphere3d-head.png) | [0.0113](webkit-glsphere3d-centroid.png) | [CPU](webkit-glsphere3d-exact.png) | 72640 |
| glsphere3d-opaque | 35506 | [0.0000](webkit-glsphere3d-opaque-base.png) | [0.0000](webkit-glsphere3d-opaque-head.png) | [0.0000](webkit-glsphere3d-opaque-centroid.png) | [CPU](webkit-glsphere3d-opaque-exact.png) | 0 |
| lit-wire | 7756 | [0.0000](webkit-lit-wire-base.png) | [0.0000](webkit-lit-wire-head.png) | [0.0000](webkit-lit-wire-centroid.png) | [CPU](webkit-lit-wire-exact.png) | 0 |
| mixed | 7756 | [0.0000](webkit-mixed-base.png) | [0.0000](webkit-mixed-head.png) | [0.0000](webkit-mixed-centroid.png) | [CPU](webkit-mixed-exact.png) | 5590 |
| mixed-central | 8112 | [0.0000](webkit-mixed-central-base.png) | [0.0000](webkit-mixed-central-head.png) | [0.0000](webkit-mixed-central-centroid.png) | [CPU](webkit-mixed-central-exact.png) | 5219 |
| nodepth | 7756 | [50.0000](webkit-nodepth-base.png) | [50.0000](webkit-nodepth-head.png) | [0.0000](webkit-nodepth-centroid.png) | [CPU](webkit-nodepth-exact.png) | 0 |
| opaque | 7756 | [0.0000](webkit-opaque-base.png) | [0.0000](webkit-opaque-head.png) | [0.0000](webkit-opaque-centroid.png) | [CPU](webkit-opaque-exact.png) | 0 |
| planes | 7756 | [50.0000](webkit-planes-base.png) | [0.0000](webkit-planes-head.png) | [0.0000](webkit-planes-centroid.png) | [CPU](webkit-planes-exact.png) | 18482 |
| planes-central | 8112 | [62.0439](webkit-planes-central-base.png) | [0.0000](webkit-planes-central-head.png) | [0.0000](webkit-planes-central-centroid.png) | [CPU](webkit-planes-central-exact.png) | 21663 |
| ramp-wire | 20379 | [0.0000](webkit-ramp-wire-base.png) | [0.0000](webkit-ramp-wire-head.png) | [0.0000](webkit-ramp-wire-centroid.png) | [CPU](webkit-ramp-wire-exact.png) | 0 |
| sheet | 20379 | [49.1781](webkit-sheet-base.png) | [0.0000](webkit-sheet-head.png) | [0.0000](webkit-sheet-centroid.png) | [CPU](webkit-sheet-exact.png) | 39692 |
| sheet-central | 20124 | [39.4504](webkit-sheet-central-base.png) | [0.0000](webkit-sheet-central-head.png) | [0.0000](webkit-sheet-central-centroid.png) | [CPU](webkit-sheet-central-exact.png) | 32923 |
| slab | 20379 | [49.1781](webkit-slab-base.png) | [0.0000](webkit-slab-head.png) | [19.1226](webkit-slab-centroid.png) | [CPU](webkit-slab-exact.png) | 39695 |
| slab-central | 20124 | [39.4504](webkit-slab-central-base.png) | [0.0000](webkit-slab-central-head.png) | [18.7488](webkit-slab-central-centroid.png) | [CPU](webkit-slab-central-exact.png) | 32926 |
| stack | 40392 | [0.0000](webkit-stack-base.png) | [0.0000](webkit-stack-head.png) | [0.0000](webkit-stack-centroid.png) | [CPU](webkit-stack-exact.png) | 73839 |
| three | 18258 | [56.2274](webkit-three-base.png) | [0.0000](webkit-three-head.png) | [0.0000](webkit-three-centroid.png) | [CPU](webkit-three-exact.png) | 36708 |
| three-central | 18671 | [50.1848](webkit-three-central-base.png) | [0.0000](webkit-three-central-head.png) | [0.0000](webkit-three-central-centroid.png) | [CPU](webkit-three-central-exact.png) | 35341 |
| wave | 30880 | [49.2908](webkit-wave-base.png) | [0.0000](webkit-wave-head.png) | [0.0000](webkit-wave-centroid.png) | [CPU](webkit-wave-exact.png) | 51282 |
| wave-central | 29686 | [52.7892](webkit-wave-central-base.png) | [0.0000](webkit-wave-central-head.png) | [0.0000](webkit-wave-central-centroid.png) | [CPU](webkit-wave-central-exact.png) | 51981 |
