# 5. Future

State: done

Session: s-232334-24594

Updated: 2026-12-24 16:17:32 UTC

Branch and revision: proto/future-base f674ef167, proto/future-port 60a117561, proto/future-native fb66ca075, proto/future-hooks 5ad7d8f79

Next action: None. All 16 comparisons, six repairs, hashes and published heads were verified.

## F1 result

**Passed.** A helper who wrote none of the four designs ran all 16 trials in isolation, giving 40 paired page comparisons. The [verification log](logs/future/verification.txt) checks the common test files, individual commit parents, unchanged control bundles, published heads and clean worktrees. Each published head built, passed both lint checks and passed all 215 extension unit tests.

The new cone silently covered the wrong objects on A on every design. Three of five samples changed, with a maximum component difference of 192. B already drew the cone in the right order on native and hooks, but still showed the back of the line. Its eight pre-existing errors are separate from the six new silent errors.

The two other silent errors were lost exports on base after the promise change. The picture on screen was unchanged on both A and C. Renaming the depth matrix broke both pages on base with exceptions, including a console error on C. The port and both descendants handled that rename and the awaited promise without extension repairs. Deferred redraws left all measured pages unchanged after two frames. All six separate extension repairs restored their controls, including the original B fault where applicable.

The port protected GL3D from changes in the serializer and the private matrix field. These trials give no reason to prefer native or hooks over one another. They both reused the existing fill drawing code for the cone. Maintainers still need to decide which objects should share depth, whether ordinary fills should hide line segments, and how to support callers that expect a synchronous export.

To repeat one trial, use the common page commit in one checkout and the isolated trial revision in another. Run `npm ci` and `make core gl3d scene` in each. For instance, from a checkout of e08d0d7ce run `node test/future/run.cjs /path/to/a6139f0e9 . port 2` with Playwright on `NODE_PATH` under the shared browser lock. For a repair, use its revision as the second checkout. A failed exit for B also reports its known line error.

## F1 measurements

Each trial starts at the common page commit. The experiment branch collects those commits and any separate repairs by merging them. The controls and the four individual trial commits determine the measurements. Files and added/removed lines come from each commit alone. Source and tests are counted separately.

| Design | Input | Common pages | Published branch head | Control |
|---|---|---|---|---|
| base | 24792d42d | 4f946e24b | proto/future-base f674ef167 | [control](logs/future/base-control.txt) |
| port | 2423592a5 | a6139f0e9 | proto/future-port 60a117561 | [control](logs/future/port-control.txt) |
| native | 3e7aa6720 | 259523b88 | proto/future-native fb66ca075 | [control](logs/future/native-control.txt) |
| hooks | fd7df323e | 0a70e2207 | proto/future-hooks 5ad7d8f79 | [control](logs/future/hooks-control.txt) |

| Design | Change | Trial | Core | Tests | A | B | C | Extension repair | After repair | Log |
|---|---|---|---|---|---|---|---|---|---|---|
| base | Cone | 11ec70941 | 1 +26/−0 | 0 | silent | — | OK | 2 +58/−0 at cc11361a3 | A OK, C OK | [log](logs/future/base-1.txt) |
| base | Promise | cf4dcdd96 | 2 +26/−11 | 0 | silent | — | silent | 1 +9/−7 at 804bddbc7 | A OK, C OK | [log](logs/future/base-2.txt) |
| base | Frame | 8777f6765 | 1 +18/−9 | 0 | OK | — | OK | 0 | — | [log](logs/future/base-3.txt) |
| base | Depth rename | 377bcdcec | 6 +14/−14 | 0 | test fails | — | warning + test fails | 2 +6/−5 at 9ef3f5649 | A OK, C OK | [log](logs/future/base-4.txt) |
| port | Cone | 60e43389d | 1 +26/−0 | 0 | silent | — | OK | 2 +58/−0 at 7fc707468 | A OK, C OK | [log](logs/future/port-1.txt) |
| port | Promise | e08d0d7ce | 3 +25/−12 | 0 | OK | — | OK | 0 | — | [log](logs/future/port-2.txt) |
| port | Frame | 94987a1be | 1 +18/−9 | 0 | OK | — | OK | 0 | — | [log](logs/future/port-3.txt) |
| port | Depth rename | b9a3b604e | 6 +16/−16 | 1 +2/−2 | OK | — | OK | 0 | — | [log](logs/future/port-4.txt) |
| native | Cone | d3766ca58 | 1 +26/−0 | 0 | silent | existing† | OK | 3 +40/−1 at a64ba8cfc | A OK, B existing†, C OK | [log](logs/future/native-1.txt) |
| native | Promise | 882755e5a | 3 +25/−12 | 0 | OK | existing† | OK | 0 | — | [log](logs/future/native-2.txt) |
| native | Frame | 73534ac6a | 1 +18/−9 | 0 | OK | existing† | OK | 0 | — | [log](logs/future/native-3.txt) |
| native | Depth rename | b9a12657c | 6 +15/−15 | 1 +2/−2 | OK | existing† | OK | 0 | — | [log](logs/future/native-4.txt) |
| hooks | Cone | 9b674f1dc | 1 +26/−0 | 0 | silent | existing† | OK | 3 +40/−1 at a3a0dcc21 | A OK, B existing†, C OK | [log](logs/future/hooks-1.txt) |
| hooks | Promise | 3218d6b60 | 3 +25/−12 | 0 | OK | existing† | OK | 0 | — | [log](logs/future/hooks-2.txt) |
| hooks | Frame | 66a3ea82d | 1 +18/−9 | 0 | OK | existing† | OK | 0 | — | [log](logs/future/hooks-3.txt) |
| hooks | Depth rename | 158b75a15 | 6 +16/−16 | 1 +2/−2 | OK | existing† | OK | 0 | — | [log](logs/future/hooks-4.txt) |

OK means the five foreground and colour checks passed, the export contained the surface and there was no warning. Silent means a new wrong picture or missing surface without a message. Existing† means B still has its pre-existing hidden-line error, which fails the page check even if the trial introduces no new error. A dash in B means this design has no ordinary fill painter.

| Design | Changes run | New silent page failures | Changes with a new silent failure |
|---|---|---|---|
| base | 4 | 3 | 2 |
| port | 4 | 1 | 1 |
| native | 4 | 1 | 1 |
| hooks | 4 | 1 | 1 |

## F1 preparation

The measurements use one test page with variants A and B, plus the original moving-intersection example as C. Each variant runs in a fresh document in one Chromium instance with software WebGL 2, device scale 1 and an 1100 × 1100 viewport. The runner reads the screen after two animation frames, then awaits the SVG export, decodes its embedded PNG and reads the same five board-relative positions. It logs console messages, page errors and whether a promise was returned. Each control and trial has its own built bundles. [Test hashes](logs/future/pages.sha256).

| Page | Five screen positions in CSS pixels | Reference RGB triples |
|---|---|---|
| A | (278,290), (430,340), (520,109), (160,506), (440,474) | 39/107/178, 39/107/178, 197/143/50, 39/107/178, 17/48/21 |
| B | Same as A | 39/107/178, 39/107/178, 197/143/50, **17/48/21**, 17/48/21 |
| C | (380,365), (472,345), (626,369), (677,308), (595,546) | 71/122/90, 182/219/227, 161/14/72, 211/214/109, 57/91/169 |

A and B use a flat blue sheet at z = 0, a glider and a green line through the sheet. For the cone trial the control adds the same cone as an explicit triangle mesh. At the first sample the red side, 209/48/53, is above the sheet. At the second the cone lies under the sheet. The other three samples are the glider, the line behind the sheet and the line in front. Both colours and draw order count. A component difference above 16, a change to a wrong foreground object or a lost surface in the export is recorded before any repairs.

### Pre-existing error in B

On both [native](logs/future/native-ordinary.txt) at 162fb3e51 and [hooks](logs/future/hooks-ordinary.txt) at 44492cc8d, B already puts the green line in front at sample 4. The maximum difference from the required blue is 157. There is no warning. With a polyline on layer 12, A has one occluder and 218.292 hidden pixels. B has zero of each. The ordinary fill batches have no occluder flag. A core line with explicit occlusion gives the same results on [native](logs/future/native-explicit.txt) and [hooks](logs/future/hooks-explicit.txt). All five pixel values, frame mode, line lengths and the decoded export checks are in these logs. The runner exits unsuccessfully for this existing error too. It is counted separately from new errors.

The [first control](logs/future/base-2-ordinary.txt) at 99b0ef43c passed on A and C. A [deliberate colour and export break](logs/future/native-planted.txt) on native changed all fifteen samples and removed all three embedded surfaces. The runner flagged each page.

Open the built checkout's `test/future/surface.html?page=B` to repeat this example. Add `&explicit` to use `JXG.GL3D.occlude` on a core line. Replace B with A for the explicit surface. Add `&mesh` for the crossing control or `&cone` on a checkout with the new solid.

A [separate diagnostic](logs/future/line-diagnosis.txt) on the two original drawing branches changed only the current page's ordinary fill batches. After setting each batch's `occluder` field to `'auto'` and updating the board, the hidden length rose from zero to 218.292 pixels. Sample 4 changed from green to blue. Removing the field brought the wrong pixel back. This held for both line APIs. The measured trials leave that pre-existing behavior unchanged.

## Decisions

### How the changes were measured

Each of the four core commits has the shared tests as its parent on that design. Each repair has just its own core change as its parent. The branch heads include merges used to retain all of those revisions. The measurement logs identify the individual commits and the hashes of all three bundles, the example and the common page files. The controls use the same browser as their paired trials.

1. The new solid uses the existing polyhedron constructor, with 24 side triangles and one base. The sheet and the cone must share depth to show the crossing correctly. On A, the repair paints opaque cone triangles with the sheet and keeps the original SVG nodes available for fallback. It is an experiment for the solid and flat colours shown here. It does not implement general hidden marks, translucent solids, border or shader parity. B already offers ordinary polyhedra to the fill painter.
2. The promise deliberately defers serialization to the next microtask. The declaration and examples follow it. On the port and its descendants the picture collector calls the synchronous serializer while its temporary image is present. On base, GL3D's wrapper had already restored the canvas when the serializer ran. Wrapping the new private serializer instead restores the PNG but ties GL3D to another internal method. The fixed pages await either type of result. Previous assertions expecting a string immediately were kept unchanged.
3. The frame change uses the requested mutation with a bound function for the surrounding ES5 source and trailing whitespace removed. The fixed pages wait for two animation frames before comparing.
4. The rename uses the given mutation on core and test JavaScript. The separate inventory of old private names in the gate tool is unchanged. On base the screen code and box adjustment must read the new name. The internal plain-data snapshot can retain its own field name. A threw during projection. C logged an exception, left no board and failed the page test.

The [one-time timing check](logs/future/frame-tests.txt) at 8777f6765 recorded 107 failures out of 976 Karma cases. We grouped 105 under “test reads too early” and kept the two worker exceptions separate. Workers have no `window`. For the same reason two of five Node tests failed. A real scheduler would need an alternative outside a window. These are core scheduling effects. They are excluded from the per-design picture counts.

The [existing multiview browser test](logs/future/async-existing-test.txt) failed on the isolated port promise change at e08d0d7ce. Its capture code calls `.split()` immediately on the result. Existing callers that expect a string will need to await the result. The requested pages already do that, so this compatibility break is listed separately. It occurs even though the awaited exports of A and C contain the surface.

## Isolated inputs

All [sixteen trial parents](logs/future/initial-ancestry.txt) contain the identical test tree 1758056777c246e9083b7785b0a81a58b11f1973. The separate core timing check uses the base only.
