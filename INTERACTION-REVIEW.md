# Does the line follow the surface on the first update?

**Push each useful checkpoint to GitHub immediately**, including reproductions, tests, partial fixes and results. Use the current review branch or a dedicated `proto/review-*` branch in `aacchhee/jsxgraph` for public prototype work. Keep private material in its private repository. Include the commit links in the handoff. Leave the reference builds intact and open no pull requests.

Follow-up to [the axis and crossing tests](AXIS-CROSSING.md). Try the current candidate before changing it. Use the same two pinned builds. Keep the original acceptance tests.

**A static repair can leave a moving line wrong until the next board update.** Page B draws ordinary WebGL fills. With the diagnostic `occluder: 'auto'` applied to each new fill batch, the static crossing works. Change height or opacity once, wait two animation frames and stop. The line can still show the previous state. An extra unchanged `board.update()` corrects it. This is a hazard of that proposed repair. It does not establish a regression in the deployed Explorer or a cause for the core resize and glider bugs.

## Repeat

Use the [build and fixture instructions](AXIS-CROSSING.md#repeat-the-comparison). From the parent directory, with Playwright on `NODE_PATH`, run

```sh
for tree in native hooks
do
  flock -o /tmp/proto-browser-1.lock timeout -k 30 60m node status/logs/axis-crossing/crossing.cjs "$tree"
done
```

The [probe](logs/axis-crossing/crossing.cjs) changes slider parameters directly. It compares A (explicit surface with a dynamic mesh key), B (original ordinary fills), and B-auto (diagnostic only). Compare the last two records for the explicit core line and the polyline. Each sample captures a real screen pixel **before** asking for depth or picking. The fixed pixel (160,506) is meaningful only at 600 × 600.

[Native](logs/axis-crossing/crossing-native.jsonl) and [hooks](logs/axis-crossing/crossing-hooks.jsonl) on Chromium with WebGL 2 gave these results for B-auto. Lengths are hidden CSS pixels.

| Change | After one update and two frames | After an unchanged update |
|---|---|---|
| Opacity 1 → 0.749 | 218.29, blue sheet | 0, green line |
| Opacity 0.749 → 0.75 | 0, green line | 218.29, blue sheet |
| Opaque height 0 → −0.45 | 218.29, blue sheet | 0, green line |
| Resize back to square while lowering the sheet | 218.29, blue sheet | 0, green line |

A was stable. B never hid the rear segment. Resize alone was stable. At 0.75 the documented automatic depth policy switches on. Test consistency within a given state, allowing for that deliberate boundary. B-auto also supplied depth without returning the sheet from `view.pick`. Check the intended picking contract separately.

## What to check

1. Trace when the SVG curves compute visible runs relative to replacement of the fill batches. Start in `src/base/board.js` (`_updateBoard`), `extensions/surface/gl3d/occlusion.js` (`attachRuns`) and `fills.js` (`draw`). Test your own solution without injecting the diagnostic flag.
2. Stop on the last slider change. Check the actual line, axis and exported image before any extra update. Repeat with a resize and reverse the motion. Verify pointer picking on an explicit surface behind the ordinary one.
3. Report a short first-update versus repeat table. For any failure, give the smallest failing test and a repair if practical. Avoid using a second full update to hide the discrepancy. Keep any independent upstream work separate.
