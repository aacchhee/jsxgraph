# 5. Future

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 13:48:36 UTC

Branch and revision: proto/future-base 66df39427, proto/future-port 60e43389d, proto/future-native d3766ca58, proto/future-hooks 0a70e2207

Next action: Run the remaining independent changes against each design and save each repair and trial separately.

## Gates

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

## Decisions

## Failures

## What works and how to try it

A [separate diagnostic](logs/future/line-diagnosis.txt) on the two original drawing branches changed only the current page's ordinary fill batches. After setting each batch's `occluder` field to `'auto'` and updating the board, the hidden length rose from zero to 218.292 pixels. Sample 4 changed from green to blue. Removing the field brought the wrong pixel back. This held for both line APIs. The measured trials leave that pre-existing behavior unchanged.

## F1 measurements

Each trial starts at the common page commit. The experiment branch collects those commits and any separate repairs by merging them. The controls and the four individual trial commits determine the measurements. Files and added/removed lines come from each commit alone. Source and tests are counted separately.

| Design | Input | Common pages | Published branch head | Control |
|---|---|---|---|---|
| base | 24792d42d | 4f946e24b | proto/future-base 66df39427 | [control](logs/future/base-control.txt) |
| port | 2423592a5 | a6139f0e9 | proto/future-port 60e43389d | [control](logs/future/port-control.txt) |
| native | 3e7aa6720 | 259523b88 | proto/future-native d3766ca58 | [control](logs/future/native-control.txt) |
| hooks | fd7df323e | 0a70e2207 | proto/future-hooks 0a70e2207 | [control](logs/future/hooks-control.txt) |

| Design | Change | Trial | Core | Tests | A | B | C | Extension repair | After repair | Log |
|---|---|---|---|---|---|---|---|---|---|---|
| base | Cone | 11ec70941 | 1 +26/−0 | 0 | silent | — | OK | 2 +58/−0 at cc11361a3 | A OK, C OK | [log](logs/future/base-1.txt) |
| base | Promise | cf4dcdd96 | 2 +26/−11 | 0 | silent | — | silent | 1 +9/−7 at 804bddbc7 | A OK, C OK | [log](logs/future/base-2.txt) |
| base | Frame | 8777f6765 | 1 +18/−9 | 0 | OK | — | OK | 0 | — | [log](logs/future/base-3.txt) |
| base | Depth rename | Not run | | | | | | | | |
| port | Cone | 60e43389d | 1 +26/−0 | 0 | silent | — | OK | pending | — | [log](logs/future/port-1.txt) |
| port | Promise | Not run | | | | | | | | |
| port | Frame | Not run | | | | | | | | |
| port | Depth rename | Not run | | | | | | | | |
| native | Cone | Not run | | | | | | | | |
| native | Promise | Not run | | | | | | | | |
| native | Frame | Not run | | | | | | | | |
| native | Depth rename | Not run | | | | | | | | |
| hooks | Cone | Not run | | | | | | | | |
| hooks | Promise | Not run | | | | | | | | |
| hooks | Frame | Not run | | | | | | | | |
| hooks | Depth rename | Not run | | | | | | | | |

OK means the five foreground and colour checks passed, the export contained the surface and there was no warning. Silent means a new wrong picture or missing surface without a message. Existing† means B still has its pre-existing hidden-line error, which fails the page check even if the trial introduces no new error. A dash in B means this design has no ordinary fill painter.

| Design | Changes run | New silent page failures | Changes with a new silent failure |
|---|---|---|---|
| base | 3 | 3 | 2 |
| port | 1 | 1 | 1 |
