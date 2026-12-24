# Can GL3D handle crossing surfaces more simply?

**Push each useful checkpoint to GitHub immediately**, including reproductions, tests, partial fixes and results. Use the current review branch or a dedicated `proto/review-*` branch in `aacchhee/jsxgraph` for public prototype work. Keep private material in its private repository. Include the commit links in the handoff. Leave the reference builds intact and open no pull requests.

[Motion check](INTERACTION-REVIEW.md) covers the last change in height or opacity, including a resize.

Review the existing prototype independently before proposing a change to the current GL3D extension. The deliverable is a short decision with reproducible evidence. Use separate checkouts for the reference builds and the candidate.

## Decision to make

When translucent surfaces cross, a single back-to-front order for whole surfaces gives the wrong colour on one side. Can a smaller change solve the cases that matter for interactive teaching plots? Test whether the extra memory and complexity of eight-pass depth peeling are necessary. Look for incorrect results even where the current tests pass.

| Role | Revision |
|---|---|
| Reference for measurements | [proto/base-2 at 99b0ef43c](https://github.com/aacchhee/jsxgraph/tree/99b0ef43c8f6b4516a45e15374504a81f351b431) |
| Implementation | [proto/pictures at e98b4eb6e](https://github.com/aacchhee/jsxgraph/tree/e98b4eb6e6249c054f31349dcbe93e08562b3912/extensions/surface/gl3d) |
| Target before the interface refactor | [offer/gl3d-view3d at 5ab121943](https://github.com/aacchhee/jsxgraph/tree/5ab12194304967c70e9edd84fd611832891b3ad0/extensions/surface/gl3d) |
| Test sources | [Pixel tests, scene builders and reference](https://github.com/aacchhee/jsxgraph/tree/e98b4eb6e6249c054f31349dcbe93e08562b3912/extensions/surface/test/pictures) |

Keep the public API, one JSXGraph board, SVG overlays, picking, export and existing opaque rendering intact. The four new shape types are separate experiments. A useful smaller fix can work on the existing surface type alone. The three production files for transparency change by 391 additions and 15 deletions relative to base-2. Their diff needs adaptation around line drawing on the target branch.

## First independent test

Take x and y from −2 to 2 and compare the planes z = 0.55x and z = −0.55x + 0.15y. Give both opacity 0.5, use red #d02020 and blue #2050d0 over white, turn lighting and wire lines off, and reverse the creation order. At several rays well inside the overlap, intersect the planes analytically and compute the expected colour by ordered alpha composition. Choose rays on both sides of the crossing. Use a non-white background too. Establish your own expected values before reading the earlier numbers.

## Review questions

1. Compare [base-2](https://github.com/aacchhee/jsxgraph/tree/99b0ef43c8f6b4516a45e15374504a81f351b431) with [the picture prototype](https://github.com/aacchhee/jsxgraph/tree/e98b4eb6e6249c054f31349dcbe93e08562b3912) in extensions/surface/gl3d. Inspect peel.js, programs.js and renderer.js. Exclude the four new element types from the implementation cost. Target offer/gl3d-view3d at 5ab121943. Its line drawing differs from the prototype base. Leave core and the application layers unchanged.
2. Construct an independent reference for a crossing of two planes. Check both cameras, swapped creation order, opposite winding, nearly coincident sheets, a fold within one mesh, an opaque backdrop behind eight layers, and a ninth translucent layer. Vary near and far depth, opacity, clipping, resize and device pixel ratio. Look for incorrect ordering due to tie offsets, sample seams between bands, missing strokes, and preview versus settled frames. Test with and without writable fragment depth and depth textures.
3. Try one simpler solution. For example, split triangles only at actual intersections or use two passes for a scene proven to have at most two layers. Check the saddle with a single coarse sheet before accepting triangle ordering. Weighted blends can be useful approximations. Measure their colour error against actual ordered composition. Count GPU bytes, allocations, render passes, readbacks and changed lines. Include combinations of two boards, hidden surfaces and context loss. State any cases the proposed method cannot recognise or handle.
4. Repeat the tests in extensions/surface/test/pictures with unchanged criteria. Check byte equality for opaque scenes, mixed interior error at most 2, both edge measures no worse than base at both densities, and at most 0.1% wrong interiors for the overlap cases. For the eighth-layer check, vary the camera without changing the data. Check the benefit and limits of the warning policy. Include a deliberately broken control. Verify that the CPU reference itself is sensitive to the defect.
5. Give the smallest reproducible counterexample for each finding, expected and observed values, severity, browser and WebGL mode. Recommend one of keeping current blending, offering an explicit quality option, or enabling a new implementation on supported views. State the minimum independent change and open questions. No changes to shared branches.

## Reproduction

Run from a fresh directory with Git, Node 22 or newer, npm, make and browser dependencies. The Chromium launcher already requests software ANGLE. Use the actual browser names and versions in the report. Keep outputs separate per variant. A browser that cannot run is an untested case.

```bash
set -eu
root="$PWD"
git clone --no-checkout https://github.com/aacchhee/jsxgraph.git source
git -C source worktree add --detach "$root/base" 99b0ef43c8f6b4516a45e15374504a81f351b431
git -C source worktree add --detach "$root/pictures" e98b4eb6e6249c054f31349dcbe93e08562b3912
git -C source worktree add --detach "$root/target" 5ab12194304967c70e9edd84fd611832891b3ad0
git -C source diff --stat 99b0ef43c e98b4eb6e -- extensions/surface/gl3d/peel.js extensions/surface/gl3d/programs.js extensions/surface/gl3d/renderer.js
for dir in base pictures; do
    (cd "$root/$dir" && npm ci && make core gl3d scene)
done
npm install --prefix "$root/pw" playwright@1.63.0
"$root/pw/node_modules/.bin/playwright" install chromium firefox webkit
export NODE_PATH="$root/pw/node_modules"
export BASE="$root/base/distrib" DIST="$root/pictures/distrib"
cd "$root/pictures/extensions/surface/test/pictures"
node order.mjs
for ENGINE in chromium firefox webkit; do
    export ENGINE OUT="$root/results/$ENGINE"
    mkdir -p "$OUT"
    for test in run hires overlap box-lines storage overflow; do
        node "$test.mjs" >"$OUT/$test.log" 2>&1 || echo "$ENGINE $test failed"
    done
done
```

Use a separate worktree for any simpler trial. Rebuild after every change. Compare the same scenes and thresholds, keep failures and distinguish missing optional types from failed transparency. The storage and warning tests inspect this implementation's resource policy. For a different technique, report the corresponding actual storage and failure conditions. Include one small example the proposed design handles badly.

## Earlier measurements to check last

- [Before the tie and opaque backdrop fixes](logs/p4c/before.txt) and [after](logs/p4c/ties.txt)
- [DPR 2 comparisons](logs/p4c/high.txt), [grid coverage](logs/p4c/lines.txt), [storage](logs/p4c/storage.txt) and [readbacks](logs/p4c/overflow.txt)
- [Original 500-pixel pictures](logs/p4b/images/index.md) from an earlier revision and [current package notes](4-pictures.md#24-december-follow-up)

Return a ranked list of findings, a comparison table, the simplest acceptable implementation and a recommendation for the existing GL3D branch. Identify evidence that would change the recommendation.
