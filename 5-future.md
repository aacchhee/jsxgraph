# 5. Future

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 13:24:43 UTC

Branch and revision: proto/future-* with samples fixed before introducing any core changes

Next action: Finish qualifying the third base and replay the fixed page controls on each measured branch. Keep the existing line error separate.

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
