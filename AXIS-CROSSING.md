# Does the axis repair also cover a crossing line?

**Push each useful checkpoint to GitHub immediately**, including reproductions, tests, partial fixes and results. Use the current review branch or a dedicated `proto/review-*` branch in `aacchhee/jsxgraph` for public prototype work. Keep private material in its private repository. Include the commit links in the handoff. Leave the reference builds intact and open no pull requests.

[Motion check](INTERACTION-REVIEW.md) covers the last change in height or opacity, including a resize.

A follow-up for the ongoing [opaque axis review](AXIS-REVIEW.md). Keep the two original builds, default walls, SVG axis, both cameras, all 60 samples and the 16-level limit. Return findings and a patch for review.

**Decide whether these cases share a cause, a repair, or only a symptom.** Try your current axis candidate on both before changing it. Keep the scope to opaque fills.

* **Axis.** The default x-axis is a `line3d`. It lies on the analytic graph `z = xy/4` where they overlap. Check the actual tessellation and the SVG ordering of faces 6 and 7. Distinguish geometric visibility from matching native face order.
* **Crossing.** A green segment rises through an opaque blue sheet at `z = 0`. The rear sample must be blue and the front sample green. The same page tests a `polyline3d` and an explicitly occluded core `line3d`. Test both.

## Repeat the comparison

Use the directories and environment from [the original setup](AXIS-REVIEW.md#reproduce). The [crossing page](https://github.com/aacchhee/jsxgraph/blob/0a70e22071af7d9633a047fd1b5edde3d9f8a043/test/future/surface.html) is identical across the four trial designs. Copy only that page into each disposable checkout. From the parent directory run the following.

```sh
git -C hooks fetch https://github.com/aacchhee/jsxgraph.git refs/heads/proto/future-hooks
for tree in native hooks
do
  mkdir -p "$tree/test/future"
  git -C hooks show 0a70e22071af7d9633a047fd1b5edde3d9f8a043:test/future/surface.html > "$tree/test/future/surface.html"
  flock -o /tmp/proto-browser-1.lock timeout -k 30 60m node status/logs/axis-crossing/check.mjs "$tree"
done
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [A](http://127.0.0.1:8000/hooks/test/future/surface.html?page=A) with an explicit GL surface and [B](http://127.0.0.1:8000/hooks/test/future/surface.html?page=B) with ordinary WebGL fills. Add `&explicit` for the core line. Repeat under `/native/`. See [the five sample positions](5-future.md#f1-preparation).

## Evidence to challenge

On both builds the [crossing probe](logs/future/line-diagnosis.txt) finds zero occluders for B. Setting the ordinary fill batches' `occluder` to `'auto'` and updating the board restores 218.292 hidden pixels and the correct colours. Removing the flag brings back the error.

The [axis probe](logs/axis-crossing/check.mjs) isolates the 20 graph samples from the original test. Both [native](logs/axis-crossing/native.jsonl) and [hooks](logs/axis-crossing/hooks.jsonl) give the same maximum channel errors.

| In-page diagnostic | Occluders | First camera | Second camera |
|---|---:|---:|---:|
| Original | 0 | 77 | 136 |
| Enable the flag | 1 | 77 | 136 |
| Also call `JXG.GL3D.occlude(xAxis, {hide: true})` | 1 | 77 | 136 |

Check that the line painter actually runs and samples valid depth before drawing a conclusion. The probe records registration and pixels. It cannot establish why the pixels stayed unchanged.

Return a short before/after table for the original test and both line APIs. Include one reversed camera, SVG export and a check that disabling WebGL restores the original SVG. If the two fixes are independent, keep them separable. Preserve the existing pass criteria and report any remaining failure.
