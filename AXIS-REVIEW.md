# Independent review of the axis and opaque faces

**Push each useful checkpoint to GitHub immediately**, including reproductions, tests, partial fixes and results. Use the current review branch or a dedicated `proto/review-*` branch in `aacchhee/jsxgraph` for public prototype work. Keep private material in its private repository. Include the commit links in the handoff. Leave the reference builds intact and open no pull requests.

[Follow-up for the current review](AXIS-CROSSING.md) compares the axis with a line that crosses an opaque sheet.

## Prompt for the reviewer

```text
Audit only the x-axis visibility failure in the opaque JSXGraph WebGL
comparison. Read AXIS-REVIEW.md on aacchhee/jsxgraph branch proto/status.
Reproduce both pinned builds in fresh local checkouts. Try to disprove
the proposed explanation. Measure both layer orders, including the
opposite placement that has only been predicted. Seek the smallest
correct fix and try to break it with another camera and crossing line.

Keep the original 60 samples, default walls, visible SVG axis, live
WebGL and per-channel limit of 16. If the constraints conflict, show
why and prototype the smallest relaxation separately. Return a minimal
patch, failing-before and passing-after test, screenshots, measurements
and remaining risks. Push useful checkpoints immediately to the review
branch on GitHub and include commit links. Keep the original builds intact.
```

## Question

**Try to falsify this claim.** In the current design, a single WebGL picture of the opaque fills and a separately drawn SVG x-axis cannot reproduce the native SVG at two adjacent face centres in the same frame. Is the conflict real? Is there a simpler fix than clipping marks or changing the renderer contract?

Please reproduce the failure independently before reading the explanation below. Use separate checkouts for the reference builds and the candidate. Return findings, a minimal reproducer and any candidate patch for review.

## Reproduce

Use `aacchhee/jsxgraph`. Keep this status checkout and the two builds separate. From a local clone with the prototype refs fetched, create the following sibling worktrees. Run the remaining commands from the directory that contains all three.

```sh
git worktree add --detach ../native 162fb3e51242875906fdd63171995e01d6af3215
git worktree add --detach ../hooks 44492cc8d0c1c829e998b1b43aa6454d7f0ce069
git worktree add --detach ../status origin/proto/status
cd ..
npm install --prefix pw playwright@1.63.0
export NODE_PATH="$PWD/pw/node_modules" JXG_REQUIRE_BROWSER=1
export CHROMIUM="$(command -v chromium)"
for tree in native hooks
do
  (cd "$tree" && npm ci && make core gl3d scene) || exit 1
  (cd "$tree" && flock -o /tmp/proto-browser-1.lock timeout -k 30 60m \
    node --test extensions/surface/test/gates/face-fills.mjs) >"$tree.log" 2>&1
  echo "$tree exit $?"
done
```

Use Node 22 or newer and record the actual browser, renderer and bundle hashes. The original runs used Chromium 154 and software WebGL 2. Confirm that the layer is live, every filled face and rear wall is handed off, both modes sample the same pixels, and the test actually ran. Keep the failed output. The diagnostic without axes should run separately within the same test file.

Retain the three scenes, three default back walls, two cameras and first ten face centres. Every RGB channel at every centre must agree to within 16 on a scale of 255. The no-axis diagnostic isolates a cause. It cannot satisfy this requirement. Compare the composed picture, including antialiasing. Also check whole screenshots for errors away from the samples.

## What to challenge

1. **Trace the discrepancy.** The two failures among 60 points are on the shaded graph `z = x*y/4`. Check the world and pixel coordinates, rounding, camera, opacity, DOM order, face colour and stroke coverage yourself. Confirm whether a pixel can contain an antialiased stroke even when hit testing at its integer corner misses the line. Try to find a different cause, such as a stale projection or uncovered tile.
2. **Test the claimed obstruction.** In one frame, do faces 6 and 7 need opposite orders relative to the same axis? Can a different existing layer, a change to the order of operations, or a correction to the handoff resolve both? Test the claim that moving the whole picture would simply transfer the error. The opposing placement below is a prediction. Measure it in an isolated control if possible.
3. **Separate two goals.** The graph and axis coincide along the sampled line. Native depth order uses representative depths. Explain whether matching that SVG order is the right product goal, and how a geometric visibility rule would differ. Add cases with the line strictly above, strictly below and crossing a face. Try a reverse camera, a near tie, pan, zoom and high pixel density. Keep the original cases unchanged.
4. **Seek the smallest valid repair.** The current contract uses one picture for a view, first in layer 12 or lower to protect marks. The painter draws all eligible fills, including walls. The axes, points, labels and other marks remain SVG. Keep active WebGL, SVG defaults and the existing interaction and export behaviour. Changing the graph, hiding the axes, drawing duplicate native faces, switching back to SVG during the comparison or moving sample points invalidates a pass.
5. **If a constraint must change, name it.** Compare at least two alternatives, including one that avoids general per-pixel visibility work. Consider SVG clipping from projected opaque geometry, splitting the picture at a mark, or declining the handoff in a clearly defined class of scenes. Explain which need a new contract, which affect picking, and which would change native pictures. Keep these trials separate from the original pass count.

## Reference measurements

| Camera | Face | Pixel | Measured difference with axis in front | Predicted difference with opaque fill in front |
|---|---:|---|---:|---:|
| 0.72, 0.83 | 6 | 223, 267 | 1 | 107 |
| 0.72, 0.83 | 7 | 169, 301 | 77 | 0 |
| 1.21, 0.67 | 6 | 237, 270 | 1 | 147 |
| 1.21, 0.67 | 7 | 212, 311 | 136 | 0 |

For the original box the x-axis midpoint is at x = 1 and the two tile centres at x = 0.375 and 1.125. Their y and z values are zero. The shared depth factor is cos(elevation) × sin(azimuth). Its sign reverses the order at the extra camera (5, 1). The extra cameras establish geometry only. The last column uses bare fill colours recorded in the diagnostic.

Run these independent checks with Node and Python with Pillow from the parent directory. The first reads the built cores and recorded RGB samples. The second reads the saved screenshots.

```sh
node status/logs/r3/axis/order.cjs native hooks
python3 -B status/logs/r3/axis/screens.py
```

Compare [depths and RGB](logs/r3/axis/order.txt), [pixels](logs/r3/axis/screens.txt), [DOM probe](logs/r3/r2-probe.txt), [native](logs/r3/native-final-pixels.txt) and [hooks](logs/r3/hooks-final-pixels.txt). The [drawing report](3-record.md#failures) links the four screenshots. Start the source review in `src/3d/view3d.js`, `src/3d/viewextension.js`, `src/3d/face3d.js`, `src/3d/linspace3d.js` and `extensions/surface/gl3d/{layer,fills,port}.js`.

## Return a decision

Give the strongest counterexample first. For each candidate report the changed files and lines, maximum error, failed samples, screenshots, warnings and failure modes. Distinguish measurements from predictions. Include one test that fails on the original and passes with the proposed repair. Try to defeat that test with a deliberately broken version. Check the exact SVG after ten handoffs, ids, references, event handlers, keyboard focus, picking and export. If no permitted fix survives, identify the smallest constraint to reconsider and give a reason to reject your own recommendation.
