# Nine JSXGraph core follow-ups · 22 December 2026

Each title opens a GitHub PR form with a suggested title, description, issue reference and test results. The commit link shows the tested diff. All nine branches start from [JSXGraph main at `41f0d900`](https://github.com/jsxgraph/jsxgraph/commit/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c). Each can be merged on its own. [Copyable descriptions](#copyable-pr-descriptions) follow the [performance results](#performance).

## PR drafts

| Issue | Open PR form | Tested diff | Failures on main / new specs | Branch Karma |
|---|---|---|---:|---:|
| [#839](https://github.com/jsxgraph/jsxgraph/issues/839) | [Release internal points when removing 3D lines and intersections](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-intersection-cleanup?expand=1&title=Release%20internal%20points%20when%20removing%203D%20lines%20and%20intersections&body=A%20removed%20intersection%20line%20kept%20four%20helper%20points%20alive%2C%20so%20subsequent%20board%20updates%20continued%20computing%20the%20intersection.%20Remove%20the%20internal%20points%2C%20their%20names%20and%20SVG%20gradients%20while%20preserving%20points%20supplied%20by%20the%20caller.%20Batch%20the%20removal%20into%20one%20regular%20update%20and%20respect%20an%20existing%20suspension.%0A%0AAfter%20creating%20and%20removing%2020%20intersection%20lines%20on%20the%20same%20two%20planes%2C%20the%20number%20of%20plane%20intersections%20evaluated%20per%20update%20stayed%20at%2012.%20It%20rose%20to%2052%20on%20unmodified%20main.%0A%0ARefs%20%23839.%0A%0AAdded%20coverage%20in%20%60test%2Ftest3DIntersectionRemoval.js%60.%205%20of%205%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20523%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`52bf5e007`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...52bf5e007945ae18637fb1209210781c2916b054) | 5 / 5 | 523 / 523 |
| [#839](https://github.com/jsxgraph/jsxgraph/issues/839) | [Choose the line or circle constructor for intersection3d](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:feat/intersection3d?expand=1&title=Choose%20the%20line%20or%20circle%20constructor%20for%20intersection3d&body=Add%20%60view.create%28'intersection3d'%2C%20%5Ba%2C%20b%5D%29%60%20for%20planes%20and%20spheres%20in%20one%20View3D.%20Two%20planes%20produce%20a%20line.%20Two%20spheres%20or%20a%20plane%20and%20a%20sphere%20in%20either%20order%20produce%20a%20circle.%20Delegate%20to%20the%20existing%20constructors%20so%20their%20attributes%20and%20updates%20still%20work.%20Reject%20unsupported%20inputs%20before%20allocating%20helpers.%0A%0AIncludes%20an%20example%20and%20TypeScript%20overloads.%20I%20also%20checked%20the%20declarations%20with%20strict%20TypeScript%20and%20the%20example%20with%20JSDoc.%0A%0ARefs%20%23839.%0A%0AAdded%20coverage%20in%20%60test%2Ftest3DIntersection.js%60.%205%20of%205%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20523%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`6b4c2b964`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...6b4c2b964841224c038ed546efedd32746a6deda) | 5 / 5 | 523 / 523 |
| [#206](https://github.com/jsxgraph/jsxgraph/issues/206) | [Avoid resetting unchanged tick label strings](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/unchanged-tick-labels?expand=1&title=Avoid%20resetting%20unchanged%20tick%20label%20strings&body=A%20tick%20label%20gets%20a%20full%20update%20when%20its%20coordinates%20change.%20Reuse%20the%20parsed%20text%20when%20the%20generated%20string%20and%20parsing%20mode%20stay%20the%20same.%20Continue%20evaluating%20label%20callbacks%2C%20moving%20the%20labels%20and%20refreshing%20their%20dimensions%20when%20fonts%20or%20styles%20change.%0A%0AIn%20a%20Chromium%20run%20with%20eight%20unchanged%20labels%20and%20150%20board%20updates%2C%20the%20number%20of%20redundant%20%60setText%60%20calls%20fell%20from%201%2C200%20to%20zero.%20All%20eight%20labels%20still%20refreshed%20when%20the%20text%20changed.%0A%0ARefs%20%23206.%0A%0AAdded%20coverage%20in%20%60test%2FtestTicks.js%60.%201%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`10b299849`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...10b299849d0f3485a3202155c4d05729a94c7b50) | 1 / 4 | 522 / 522 |
| [#19](https://github.com/jsxgraph/jsxgraph/issues/19) | [Remove obsolete slide parents when detaching a glider](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/glider-detach-parents?expand=1&title=Remove%20obsolete%20slide%20parents%20when%20detaching%20a%20glider&body=After%20%60popSlideObject%28%29%60%2C%20a%20free%20point%20could%20retain%20its%20old%20line%20ID%20as%20its%20only%20construction%20argument.%20The%20resulting%20JessieCode%20failed%20to%20reload.%20Track%20the%20links%20introduced%20by%20each%20slide%20and%20remove%20only%20those%20links%20when%20popping%20it.%20Cover%20repeated%20slides%2C%20existing%20dependencies%20and%20a%20change%20of%20polygon%20edge.%0A%0ARefs%20%2319.%0A%0AAdded%20coverage%20in%20%60test%2FtestDependencies.js%60.%204%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`606e666be`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...606e666be63d972b823d8fcd55f154bd1234ff95) | 4 / 4 | 522 / 522 |
| [#19](https://github.com/jsxgraph/jsxgraph/issues/19) | [Keep dependencies until the last path is removed](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dependency-path-removal?expand=1&title=Keep%20dependencies%20until%20the%20last%20path%20is%20removed&body=Removing%20one%20child%20link%20could%20drop%20shared%20descendants%20or%20leave%20stale%20ancestors%20further%20up%20a%20chain.%20Recheck%20the%20remaining%20child%20paths%20and%20propagate%20lost%20dependencies%20to%20direct%20parents.%20Cover%20a%20chain%2C%20two%20paths%20to%20a%20shared%20descendant%2C%20and%20a%20direct%20link%20with%20an%20alternative%20indirect%20path.%0A%0ARefs%20%2319.%0A%0AAdded%20coverage%20in%20%60test%2FtestDependencies.js%60.%203%20of%203%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20521%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`25e1adb6c`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...25e1adb6cf2996eb65b3584809dfb5317d3072fe) | 3 / 3 | 521 / 521 |
| [#358](https://github.com/jsxgraph/jsxgraph/issues/358) | [Respect ray and segment bounds in Point.isOn](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/point-ray-incidence?expand=1&title=Respect%20ray%20and%20segment%20bounds%20in%20Point.isOn&body=%60Point.isOn%28%29%60%20accepted%20points%20behind%20a%20ray%E2%80%99s%20starting%20point%20and%20beyond%20the%20ends%20of%20a%20bounded%20line.%20Check%20both%20endpoint%20flags%20and%20retain%20the%20%60alwaysIntersect%60%20override.%20Cover%20reversed%20rays%2C%20points%20at%20infinity%20used%20as%20directions%2C%20endpoints%20and%20dynamic%20attributes.%0A%0ARefs%20%23358.%0A%0AAdded%20coverage%20in%20%60test%2FtestGeometry.js%60.%204%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`475442a5a`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...475442a5abab19e875e66341b7ea01cc6af7df9e) | 4 / 4 | 522 / 522 |
| [#164](https://github.com/jsxgraph/jsxgraph/issues/164) | [Restore the foreignObject type when freeing a glider](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/foreignobject-glider?expand=1&title=Restore%20the%20foreignObject%20type%20when%20freeing%20a%20glider&body=Images%20and%20foreign%20objects%20share%20an%20element%20class.%20Freeing%20a%20foreign%20object%20from%20a%20slide%20incorrectly%20set%20its%20element%20type%20to%20%60image%60.%20Use%20its%20original%20type%20to%20distinguish%20them%20and%20verify%20both%20elements%20after%20a%20board%20update.%0A%0ARefs%20%23164.%0A%0AAdded%20coverage%20in%20%60test%2FtestGeometry.js%60.%20The%20new%20test%20failed%20on%20upstream%20%6041f0d900%60.%20All%20519%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`b29f8c8b2`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...b29f8c8b2ef0099fbad86a6fa62d2c7bb5411a32) | 1 / 1 | 519 / 519 |
| [#763](https://github.com/jsxgraph/jsxgraph/issues/763) | [Clear disabled and unset ARIA attributes in the SVG renderer](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/svg-aria-cleanup?expand=1&title=Clear%20disabled%20and%20unset%20ARIA%20attributes%20in%20the%20SVG%20renderer&body=Disabling%20ARIA%20could%20leave%20an%20element%20hidden%20from%20the%20accessibility%20tree.%20A%20callback%20returning%20null%20could%20leave%20the%20literal%20label%20%E2%80%9Cnull%E2%80%9D.%20Remove%20attributes%20set%20by%20JSXGraph%20when%20disabled%20or%20unset%2C%20preserve%20false%20and%20zero%2C%20and%20restore%20the%20values%20when%20re-enabled.%20Cover%20SVG%20shapes%20and%20HTML%20text.%0A%0AThis%20change%20leaves%20default%20labels%20and%20focus%20policy%20unchanged.%20The%20tests%20check%20DOM%20attributes.%0A%0ARefs%20%23763.%0A%0AAdded%20coverage%20in%20%60test%2FtestTabindex.js%60.%202%20of%202%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20520%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`277583ca5`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...277583ca55c39dd2e9fd048bbef6f7a725a09518) | 2 / 2 | 520 / 520 |
| [#140](https://github.com/jsxgraph/jsxgraph/issues/140) | [Preserve numeric point transformations in JessieCode and JavaScript exports](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-point-transforms?expand=1&title=Preserve%20numeric%20point%20transformations%20in%20JessieCode%20and%20JavaScript%20exports&body=A%20transformed%20point%20could%20export%20with%20only%20its%20base%20point%2C%20causing%20the%20exported%20construction%20to%20fail%20on%20reload.%20Write%20static%202D%20transforms%20inline%20in%20the%20original%20order.%20Verify%20translations%2C%20rotations%20about%20a%20coordinate%20pair%20and%20matrix%20chains%2C%20including%20movement%20of%20the%20base%20point%20after%20import.%0A%0AThe%20change%20is%20limited%20to%20script%20exports%20of%20numeric%20transforms.%20Callback-based%20transformations%20and%20JSON%20export%20remain%20outside%20its%20scope.%0A%0ARefs%20%23140.%0A%0AAdded%20coverage%20in%20%60test%2FtestDump.js%60.%202%20of%202%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20520%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) | [`54c813a73`](https://github.com/aacchhee/jsxgraph/compare/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c...54c813a73c363bcd204c844627013fdedc1699dd) | 2 / 2 | 520 / 520 |

The two #839 changes share the existing 3D constructors. The cleanup fixes repeated creation and removal. The new constructor chooses between a line and a circle. For #19, the glider change fixes the list of construction arguments. The other change keeps the ancestor and descendant maps consistent when a dependency has more than one path.

## Verification

- All nine branches passed `git diff --check`, `npm run eslint` and `npm run test` with Chromium 154. Each changed an upstream `test/test*.js` file or added one picked up by [Karma](https://github.com/jsxgraph/jsxgraph/blob/41f0d9001435dcb7e5c5d51db8ff417d8aa8c49c/karma/karma.conf.js).
- On unmodified main the combined tests produced 27 failures and 521 passes. The other three new cases protect tick parsing and dynamic font sizing. Independent review reproduced sizing regressions in intermediate versions of the optimization before those cases passed.
- All 36 branch pairs merged cleanly. All 548 Karma specs passed with the nine changes together. GitHub confirmed that every PR branch was up to date with the tested upstream base.
- In a separate local build with the [demo extensions](https://github.com/aacchhee/jsxgraph/tree/1bf29b66454119efefa952cc07e98f1262f76a0d/extensions/surface) all 626 Karma specs and 317 Node tests passed. Extension lint passed. Two `make surface` runs produced byte-identical WebGL, scene and time bundles. All 207 serial browser tests passed in Chromium with ANGLE and SwiftShader. On the moving saddle, 40 generic intersections followed the slider and were removed without growth in board objects, DOM nodes or GL drawables. A subsequent 20 × 10 px drag stayed on the surface with the camera fixed.

## Performance

### Repeated construction and label updates

Headless Chromium on Linux, minified core bundles, SVG boards. Each row compares upstream with just the indicated branch. The numbers are medians of ten alternating batches per build after two warm-ups. They describe these workloads and are sensitive to machine load.

| Workload | Upstream | Patched | Change |
|---|---:|---:|---:|
| 25 board updates after 20 intersection lines had been created and removed | 299.7 ms | 236.2 ms | 21% less time |
| 150 board updates with eight unchanged tick strings | 81.65 ms | 38.15 ms | 53% less time |

**3D cleanup.** Create two perpendicular wireframe planes in a 500 × 500 board. Repeatedly create `intersectionline3d` and remove it via `view.removeObject`. Count `view.intersectionPlanePlane` calls on the next update. The baseline was 12. After 20 cycles main made 52 calls and retained 80 extra view objects, 240 extra board objects and 400 extra DOM nodes. With the patch every count returned to baseline. The board total includes the view objects.

**Tick labels.** Create ticks at ±1, ±2, ±3 and ±4 with a string formatter on a horizontal line. On unchanged updates, calls to `label.setText` and `label.updateSize` each fell from 1,200 to zero. All eight labels still changed when the formatter returned new strings. The savings come from avoiding repeated text setup and measurement. The existing renderer already avoids repeated MathJax calls for identical HTML.

### Demo measurements

Using the same locally served [demo revision](https://github.com/aacchhee/ctm-demo/commit/b205979d4c6eb2004ecf31fe13ac6955404bd7e4), switch only the core bundle. Run upstream, combined, combined, upstream with fresh browser contexts at 1280 × 940 in Chromium with ANGLE and SwiftShader. Each version has 60 measured drag frames per panel and 120 playback frames. Values below are the median and p95 frame interval in milliseconds.

| Interaction | Upstream | All nine |
|---|---:|---:|
| Contour map drag | 17.30 / 31.3 | 17.85 / 32.4 |
| 3D explorer drag | 18.10 / 34.4 | 18.55 / 36.1 |
| Double pendulum playback | 75.55 / 111.2 | 73.85 / 100.3 |

The drag measurements passed the original 50 ms p95 budget. Neither a sustained drag speedup nor a hardware GPU prediction follows from this short software-rendered comparison. The lab reuses its surfaces and polylines. Instrumented drags and pendulum scrubs did not remove any 3D elements or evaluate plane intersections.

Separate instrumented runs over 40 animation ticks found 8.3 ms of median synchronous work on main and 8.2 ms with all nine branches. No tick label text was rewritten on either build. The Explorer also had no tick label writes. The timings include JavaScript and drawing commands but exclude asynchronous painting and display. These runs used software WebGL and cannot predict a hardware frame rate.

## Scope and review notes

After changing an external stylesheet, use `board.fullUpdate()` to refresh cached tick label sizes. The incidence patch addresses bounded lines and rays. A general intersection predicate would require a separate API. The ARIA tests inspect attributes. Actual speech with assistive technology still needs a device check. Script export covers numeric transforms on a base point. The handling of callback-driven transforms and JSON is unchanged.

Review also reproduced pre-existing issues outside the fixes. The 2D affine and 3D generic transform constructors read incorrect parameter counts, and 3D rotation can mutate a caller’s pivot array. A stacked glider can reuse the previous slide parameter after a pop, and a detached point’s symbolic polynomial function can still reference its former slide. These deserve separate reproductions and patches.

## Copyable PR descriptions

### Release internal points when removing 3D lines and intersections

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/view3d-intersection-cleanup?expand=1&title=Release%20internal%20points%20when%20removing%203D%20lines%20and%20intersections&body=A%20removed%20intersection%20line%20kept%20four%20helper%20points%20alive%2C%20so%20subsequent%20board%20updates%20continued%20computing%20the%20intersection.%20Remove%20the%20internal%20points%2C%20their%20names%20and%20SVG%20gradients%20while%20preserving%20points%20supplied%20by%20the%20caller.%20Batch%20the%20removal%20into%20one%20regular%20update%20and%20respect%20an%20existing%20suspension.%0A%0AAfter%20creating%20and%20removing%2020%20intersection%20lines%20on%20the%20same%20two%20planes%2C%20the%20number%20of%20plane%20intersections%20evaluated%20per%20update%20stayed%20at%2012.%20It%20rose%20to%2052%20on%20unmodified%20main.%0A%0ARefs%20%23839.%0A%0AAdded%20coverage%20in%20%60test%2Ftest3DIntersectionRemoval.js%60.%205%20of%205%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20523%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/view3d-intersection-cleanup`](https://github.com/aacchhee/jsxgraph/tree/fix/view3d-intersection-cleanup)

```markdown
A removed intersection line kept four helper points alive, so subsequent board updates continued computing the intersection. Remove the internal points, their names and SVG gradients while preserving points supplied by the caller. Batch the removal into one regular update and respect an existing suspension.

After creating and removing 20 intersection lines on the same two planes, the number of plane intersections evaluated per update stayed at 12. It rose to 52 on unmodified main.

Refs #839.

Added coverage in `test/test3DIntersectionRemoval.js`. 5 of 5 new tests failed on upstream `41f0d900`. All 523 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Choose the line or circle constructor for intersection3d

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:feat/intersection3d?expand=1&title=Choose%20the%20line%20or%20circle%20constructor%20for%20intersection3d&body=Add%20%60view.create%28'intersection3d'%2C%20%5Ba%2C%20b%5D%29%60%20for%20planes%20and%20spheres%20in%20one%20View3D.%20Two%20planes%20produce%20a%20line.%20Two%20spheres%20or%20a%20plane%20and%20a%20sphere%20in%20either%20order%20produce%20a%20circle.%20Delegate%20to%20the%20existing%20constructors%20so%20their%20attributes%20and%20updates%20still%20work.%20Reject%20unsupported%20inputs%20before%20allocating%20helpers.%0A%0AIncludes%20an%20example%20and%20TypeScript%20overloads.%20I%20also%20checked%20the%20declarations%20with%20strict%20TypeScript%20and%20the%20example%20with%20JSDoc.%0A%0ARefs%20%23839.%0A%0AAdded%20coverage%20in%20%60test%2Ftest3DIntersection.js%60.%205%20of%205%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20523%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`feat/intersection3d`](https://github.com/aacchhee/jsxgraph/tree/feat/intersection3d)

```markdown
Add `view.create('intersection3d', [a, b])` for planes and spheres in one View3D. Two planes produce a line. Two spheres or a plane and a sphere in either order produce a circle. Delegate to the existing constructors so their attributes and updates still work. Reject unsupported inputs before allocating helpers.

Includes an example and TypeScript overloads. I also checked the declarations with strict TypeScript and the example with JSDoc.

Refs #839.

Added coverage in `test/test3DIntersection.js`. 5 of 5 new tests failed on upstream `41f0d900`. All 523 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Avoid resetting unchanged tick label strings

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:perf/unchanged-tick-labels?expand=1&title=Avoid%20resetting%20unchanged%20tick%20label%20strings&body=A%20tick%20label%20gets%20a%20full%20update%20when%20its%20coordinates%20change.%20Reuse%20the%20parsed%20text%20when%20the%20generated%20string%20and%20parsing%20mode%20stay%20the%20same.%20Continue%20evaluating%20label%20callbacks%2C%20moving%20the%20labels%20and%20refreshing%20their%20dimensions%20when%20fonts%20or%20styles%20change.%0A%0AIn%20a%20Chromium%20run%20with%20eight%20unchanged%20labels%20and%20150%20board%20updates%2C%20the%20number%20of%20redundant%20%60setText%60%20calls%20fell%20from%201%2C200%20to%20zero.%20All%20eight%20labels%20still%20refreshed%20when%20the%20text%20changed.%0A%0ARefs%20%23206.%0A%0AAdded%20coverage%20in%20%60test%2FtestTicks.js%60.%201%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`perf/unchanged-tick-labels`](https://github.com/aacchhee/jsxgraph/tree/perf/unchanged-tick-labels)

```markdown
A tick label gets a full update when its coordinates change. Reuse the parsed text when the generated string and parsing mode stay the same. Continue evaluating label callbacks, moving the labels and refreshing their dimensions when fonts or styles change.

In a Chromium run with eight unchanged labels and 150 board updates, the number of redundant `setText` calls fell from 1,200 to zero. All eight labels still refreshed when the text changed.

Refs #206.

Added coverage in `test/testTicks.js`. 1 of 4 new tests failed on upstream `41f0d900`. All 522 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Remove obsolete slide parents when detaching a glider

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/glider-detach-parents?expand=1&title=Remove%20obsolete%20slide%20parents%20when%20detaching%20a%20glider&body=After%20%60popSlideObject%28%29%60%2C%20a%20free%20point%20could%20retain%20its%20old%20line%20ID%20as%20its%20only%20construction%20argument.%20The%20resulting%20JessieCode%20failed%20to%20reload.%20Track%20the%20links%20introduced%20by%20each%20slide%20and%20remove%20only%20those%20links%20when%20popping%20it.%20Cover%20repeated%20slides%2C%20existing%20dependencies%20and%20a%20change%20of%20polygon%20edge.%0A%0ARefs%20%2319.%0A%0AAdded%20coverage%20in%20%60test%2FtestDependencies.js%60.%204%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/glider-detach-parents`](https://github.com/aacchhee/jsxgraph/tree/fix/glider-detach-parents)

```markdown
After `popSlideObject()`, a free point could retain its old line ID as its only construction argument. The resulting JessieCode failed to reload. Track the links introduced by each slide and remove only those links when popping it. Cover repeated slides, existing dependencies and a change of polygon edge.

Refs #19.

Added coverage in `test/testDependencies.js`. 4 of 4 new tests failed on upstream `41f0d900`. All 522 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Keep dependencies until the last path is removed

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dependency-path-removal?expand=1&title=Keep%20dependencies%20until%20the%20last%20path%20is%20removed&body=Removing%20one%20child%20link%20could%20drop%20shared%20descendants%20or%20leave%20stale%20ancestors%20further%20up%20a%20chain.%20Recheck%20the%20remaining%20child%20paths%20and%20propagate%20lost%20dependencies%20to%20direct%20parents.%20Cover%20a%20chain%2C%20two%20paths%20to%20a%20shared%20descendant%2C%20and%20a%20direct%20link%20with%20an%20alternative%20indirect%20path.%0A%0ARefs%20%2319.%0A%0AAdded%20coverage%20in%20%60test%2FtestDependencies.js%60.%203%20of%203%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20521%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/dependency-path-removal`](https://github.com/aacchhee/jsxgraph/tree/fix/dependency-path-removal)

```markdown
Removing one child link could drop shared descendants or leave stale ancestors further up a chain. Recheck the remaining child paths and propagate lost dependencies to direct parents. Cover a chain, two paths to a shared descendant, and a direct link with an alternative indirect path.

Refs #19.

Added coverage in `test/testDependencies.js`. 3 of 3 new tests failed on upstream `41f0d900`. All 521 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Respect ray and segment bounds in Point.isOn

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/point-ray-incidence?expand=1&title=Respect%20ray%20and%20segment%20bounds%20in%20Point.isOn&body=%60Point.isOn%28%29%60%20accepted%20points%20behind%20a%20ray%E2%80%99s%20starting%20point%20and%20beyond%20the%20ends%20of%20a%20bounded%20line.%20Check%20both%20endpoint%20flags%20and%20retain%20the%20%60alwaysIntersect%60%20override.%20Cover%20reversed%20rays%2C%20points%20at%20infinity%20used%20as%20directions%2C%20endpoints%20and%20dynamic%20attributes.%0A%0ARefs%20%23358.%0A%0AAdded%20coverage%20in%20%60test%2FtestGeometry.js%60.%204%20of%204%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20522%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/point-ray-incidence`](https://github.com/aacchhee/jsxgraph/tree/fix/point-ray-incidence)

```markdown
`Point.isOn()` accepted points behind a ray’s starting point and beyond the ends of a bounded line. Check both endpoint flags and retain the `alwaysIntersect` override. Cover reversed rays, points at infinity used as directions, endpoints and dynamic attributes.

Refs #358.

Added coverage in `test/testGeometry.js`. 4 of 4 new tests failed on upstream `41f0d900`. All 522 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Restore the foreignObject type when freeing a glider

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/foreignobject-glider?expand=1&title=Restore%20the%20foreignObject%20type%20when%20freeing%20a%20glider&body=Images%20and%20foreign%20objects%20share%20an%20element%20class.%20Freeing%20a%20foreign%20object%20from%20a%20slide%20incorrectly%20set%20its%20element%20type%20to%20%60image%60.%20Use%20its%20original%20type%20to%20distinguish%20them%20and%20verify%20both%20elements%20after%20a%20board%20update.%0A%0ARefs%20%23164.%0A%0AAdded%20coverage%20in%20%60test%2FtestGeometry.js%60.%20The%20new%20test%20failed%20on%20upstream%20%6041f0d900%60.%20All%20519%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/foreignobject-glider`](https://github.com/aacchhee/jsxgraph/tree/fix/foreignobject-glider)

```markdown
Images and foreign objects share an element class. Freeing a foreign object from a slide incorrectly set its element type to `image`. Use its original type to distinguish them and verify both elements after a board update.

Refs #164.

Added coverage in `test/testGeometry.js`. The new test failed on upstream `41f0d900`. All 519 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Clear disabled and unset ARIA attributes in the SVG renderer

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/svg-aria-cleanup?expand=1&title=Clear%20disabled%20and%20unset%20ARIA%20attributes%20in%20the%20SVG%20renderer&body=Disabling%20ARIA%20could%20leave%20an%20element%20hidden%20from%20the%20accessibility%20tree.%20A%20callback%20returning%20null%20could%20leave%20the%20literal%20label%20%E2%80%9Cnull%E2%80%9D.%20Remove%20attributes%20set%20by%20JSXGraph%20when%20disabled%20or%20unset%2C%20preserve%20false%20and%20zero%2C%20and%20restore%20the%20values%20when%20re-enabled.%20Cover%20SVG%20shapes%20and%20HTML%20text.%0A%0AThis%20change%20leaves%20default%20labels%20and%20focus%20policy%20unchanged.%20The%20tests%20check%20DOM%20attributes.%0A%0ARefs%20%23763.%0A%0AAdded%20coverage%20in%20%60test%2FtestTabindex.js%60.%202%20of%202%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20520%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/svg-aria-cleanup`](https://github.com/aacchhee/jsxgraph/tree/fix/svg-aria-cleanup)

```markdown
Disabling ARIA could leave an element hidden from the accessibility tree. A callback returning null could leave the literal label “null”. Remove attributes set by JSXGraph when disabled or unset, preserve false and zero, and restore the values when re-enabled. Cover SVG shapes and HTML text.

This change leaves default labels and focus policy unchanged. The tests check DOM attributes.

Refs #763.

Added coverage in `test/testTabindex.js`. 2 of 2 new tests failed on upstream `41f0d900`. All 520 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```

### Preserve numeric point transformations in JessieCode and JavaScript exports

[Open PR form](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-point-transforms?expand=1&title=Preserve%20numeric%20point%20transformations%20in%20JessieCode%20and%20JavaScript%20exports&body=A%20transformed%20point%20could%20export%20with%20only%20its%20base%20point%2C%20causing%20the%20exported%20construction%20to%20fail%20on%20reload.%20Write%20static%202D%20transforms%20inline%20in%20the%20original%20order.%20Verify%20translations%2C%20rotations%20about%20a%20coordinate%20pair%20and%20matrix%20chains%2C%20including%20movement%20of%20the%20base%20point%20after%20import.%0A%0AThe%20change%20is%20limited%20to%20script%20exports%20of%20numeric%20transforms.%20Callback-based%20transformations%20and%20JSON%20export%20remain%20outside%20its%20scope.%0A%0ARefs%20%23140.%0A%0AAdded%20coverage%20in%20%60test%2FtestDump.js%60.%202%20of%202%20new%20tests%20failed%20on%20upstream%20%6041f0d900%60.%20All%20520%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium%20on%20this%20branch.%20%60npm%20run%20eslint%60%20also%20passed.) · [`fix/dump-point-transforms`](https://github.com/aacchhee/jsxgraph/tree/fix/dump-point-transforms)

```markdown
A transformed point could export with only its base point, causing the exported construction to fail on reload. Write static 2D transforms inline in the original order. Verify translations, rotations about a coordinate pair and matrix chains, including movement of the base point after import.

The change is limited to script exports of numeric transforms. Callback-based transformations and JSON export remain outside its scope.

Refs #140.

Added coverage in `test/testDump.js`. 2 of 2 new tests failed on upstream `41f0d900`. All 520 Karma tests passed with `npm run test` in headless Chromium on this branch. `npm run eslint` also passed.
```
