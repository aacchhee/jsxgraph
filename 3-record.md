# 3. Record

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 01:20:42 UTC

Branch and revision: proto/record at 10cef465d

Next action: Complete both picture comparisons and the full suites. Check later fixes before forking the two drawing experiments.

## Gates

### Shared record

R1 in progress. Core Node 5/5 and extension units 212/212 passed. Both style checks passed.

R4 for the record relative to the comparison tools changes 5 core files (+297/−213) and adds 199 lines in one core test file. [Diff counts and core bytes](logs/r3/record-size.json). The extension is unchanged.

The [ownership check](logs/r3/r3-owner-check.txt) ran alongside the existing geometry tests. Breaking stack sharing and freezing the colour range [failed both new cases](logs/r3/r3-map-bad.txt), then [all 12 focused cases passed](logs/r3/r3-map-ok.txt). Making the record ignore opacity, revisions and removal [broke the three corresponding examples](logs/r3/r3-rows-bad.txt). The [initial clean rerun](logs/r3/r3-rows-ok.txt) passed all five tests.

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

The first live face triggers the polyhedron's sampling before projection. A reference through face zero still reaches the same transform stack. The solid owns it and applies it even when that face has left the view. Shared tile logic uses the mean height of the transformed corners. The face record retains the exact resolved CSS colour and a separate opacity to preserve SVG spelling and shader precision. It stores corners per face in winding order, including the homogeneous coordinate. Read-only snapshots compare actual published values and remain usable after a later update. Points and segments do not make filled faces.

[Callback counts](logs/r3/record-calls.jsonl) from the [measurement script](logs/r3/calls.cjs) cover a two-by-two shaded graph and a two-face solid. Use `node calls.cjs base record` with built sibling checkouts. After creation each update, camera change and full update called height 9 times, vertex 1 time, colour 2 times and opacity 2 times on both renderers in both builds. Reading the record twice added no calls. During creation the shared mesh sampled height 27 times and vertex 3 times, down from 36 and 4. Colour and opacity each ran 4 times on SVG and twice on canvas in both builds.

## Failures

At `0ee0f1770` a [full run](logs/r3/r3-rows-karma.txt) passed 957 of 958 cases. A function may return false for a missing vertex. The record tried to copy that value as an array. I interrupted the two incomplete comparisons at 14 and 15 pairs to keep builds separate. The existing test and a new recovery test [both reproduced it](logs/r3/r3-gap-before.txt). The repair keeps the missing value for the projection's existing depth check and leaves out the invalid face. [Focused rerun](logs/r3/r3-gap-ok.txt). No original expectation changed.

## What works and how to try it

Build the three bundles. Run the following in a page loading the built core with a 500 × 500 div named `box`. Inspect the two revisions, the world coordinates and the back walls in the console.

```js
const b = JXG.JSXGraph.initBoard('box', {boundingbox: [-5, 5, 5, -5]});
const v = b.create('view3d', [[-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]]);
const p = v.create('polyhedron3d', [
    [[0, 0, 0], [1, 0, 0], [0, 1, 1]], [[0, 1, 2]]
]);
const before = p.faceSet();
p.faces[0].setAttribute({fillColor: '#0066aa'});
console.log(before, p.faceSet(), v.faceSets());
```
