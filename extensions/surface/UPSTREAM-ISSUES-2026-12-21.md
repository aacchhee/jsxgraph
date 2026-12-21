# JSXGraph issue review · 21 December 2026

Reviewed all **62 open issues** against [upstream main at `62cb8935`](https://github.com/jsxgraph/jsxgraph/tree/62cb8935bf2f0edc4f839fa1669e9de1a434800b). The tables cover **30 issues with proposed changes** and [the other 32 reports](#reports-without-a-patch). The Quarto extension had no open issues at the time of review.

**Start with the five 3D changes** if the priority is View3D. Each title opens GitHub’s PR form with the title, description, issue reference and test results filled in. The branch link opens the full diff against the tested base. [Copyable descriptions](#copyable-pr-descriptions) are available below. All 37 branches are independent and live on [the fork](https://github.com/aacchhee/jsxgraph/branches). These include 34 focused corrections, an optional slider API addition and two documentation updates. The [earlier 16 branches](CORE-PRS.md) are listed separately. No PR was submitted or issue closed during this pass.

## Verification

| Build | Chromium Karma |
|---|---:|
| Upstream main | 412 / 412 |
| All 37 proposed branches | 487 / 487 |
| Same branches with the nine pending PRs | 518 / 518 |

Each branch passed `npm run eslint`, `git diff --check` and `npm run test`. Both integration builds passed the same checks. All 666 pairs of new branches merged cleanly. A further 333 pairwise checks against the pending PRs found no conflicts. GitHub confirmed that all 37 branches were one or two commits ahead and zero behind the tested base. The nine pending PRs were [#882](https://github.com/jsxgraph/jsxgraph/pull/882), [#883](https://github.com/jsxgraph/jsxgraph/pull/883), [#885](https://github.com/jsxgraph/jsxgraph/pull/885), [#887](https://github.com/jsxgraph/jsxgraph/pull/887), [#888](https://github.com/jsxgraph/jsxgraph/pull/888), [#890](https://github.com/jsxgraph/jsxgraph/pull/890), [#891](https://github.com/jsxgraph/jsxgraph/pull/891), [#894](https://github.com/jsxgraph/jsxgraph/pull/894), [#897](https://github.com/jsxgraph/jsxgraph/pull/897).

Every code change has a regression that failed against stock. Across the 75 new Jasmine specs, **65 failed on unmodified main** and 10 exercised behavior that already worked. The individual runs and the combined stock run reproduced the same failures. The [upstream PR workflow](https://github.com/jsxgraph/jsxgraph/blob/62cb8935bf2f0edc4f839fa1669e9de1a434800b/.github/workflows/tests.yaml) runs `npm run test`. [Karma](https://github.com/jsxgraph/jsxgraph/blob/62cb8935bf2f0edc4f839fa1669e9de1a434800b/karma/karma.conf.js#L24) loads these specs through `test/test*.js`. Both documentation branches include working Karma examples. The older recipes failed separately. The numeric parent in #768 gave spacing 1 instead of 100. The array override in #278 never fired. Both JSDoc builds passed. These figures come from local Linux runs with Node 24 and headless Chromium 154. The pre-existing webpack size warnings remained.

Strict TypeScript 5.9.3 compilation confirmed the four declarations in #736 on stock. The chart examples for #876 and #217 produced two errors on stock and compiled cleanly with both patches.

To reproduce on an individual branch, install dependencies with `npm ci`, provide a headless Chromium executable via `CHROME_BIN`, then run `npm run eslint` and `npm run test`. To see the original failure, apply just that branch’s test diff to `62cb8935` before running the suite.

## 3D geometry

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#747](https://github.com/jsxgraph/jsxgraph/issues/747) | [Preserve direction arrays returned by Plane3D callbacks](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/plane3d-directions?expand=1&title=Preserve%20direction%20arrays%20returned%20by%20Plane3D%20callbacks&body=Plane3D%20changed%20the%20caller%27s%20array%20while%20converting%20a%20direction%20to%20homogeneous%20coordinates.%20Copy%20each%20callback%20result%20first%20so%20shared%20three-%20and%20four-component%20directions%20survive%20repeated%20updates.%0A%0ARefs%20%23747.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2Ftest3DPlaneDirections.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/plane3d-directions`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...aa6092b43d9288eaccd6282408237dd29eb3ee90) | 1 | 413 |
| [#747](https://github.com/jsxgraph/jsxgraph/issues/747) | [Use spatial components when evaluating Plane3D.F](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/plane3d-parameters?expand=1&title=Use%20spatial%20components%20when%20evaluating%20Plane3D.F&body=Plane3D.F%20read%20the%20homogeneous%20component%20as%20x%20and%20dropped%20z.%20Use%20the%20three%20spatial%20entries%20for%20both%20directions%20so%20evaluating%20the%20plane%20at%20its%20bounds%20agrees%20with%20the%20rendered%20corners.%0A%0ARefs%20%23747.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2Ftest3DPlaneParameters.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/plane3d-parameters`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...87c04106392d38cde8258d244680ea6c5116c6dc) | 2 | 414 |
| [#839](https://github.com/jsxgraph/jsxgraph/issues/839) | [Reject incompatible 3D intersections before creating helpers](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/intersection3d-parents?expand=1&title=Reject%20incompatible%203D%20intersections%20before%20creating%20helpers&body=A%20plane%20and%20a%20sphere%20passed%20to%20intersectionline3d%20could%20leave%20a%20broken%20construction%20on%20the%20board%20after%20the%20expected%20error.%20Check%20parents%20before%20allocating%20helpers.%20Cover%20the%20corresponding%20invalid%20circle%20case%20as%20well%20as%20a%20subsequent%20board%20update.%0A%0ARefs%20%23839.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2Ftest3DIntersectionParents.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/intersection3d-parents`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...6545a97bf369ae17e752c50a38e52d6dfd1585cc) | 2 | 414 |
| [#839](https://github.com/jsxgraph/jsxgraph/issues/839) | [Keep sphere intersections in the plane as it rotates](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/intersectioncircle3d-normal?expand=1&title=Keep%20sphere%20intersections%20in%20the%20plane%20as%20it%20rotates&body=The%20circle%20could%20retain%20its%20original%20normal%20when%20its%20defining%20plane%20turned.%20Recompute%20the%20orientation%20in%20either%20parent%20order%20and%20check%20the%20resulting%20points%20against%20both%20surfaces.%0A%0ARefs%20%23839.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2Ftest3DIntersectionCircle.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/intersectioncircle3d-normal`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...d3d0b563df858ebd6abdfce983b8aba3c68e56f6) | 2 | 414 |
| [#839](https://github.com/jsxgraph/jsxgraph/issues/839) | [Keep Sphere3D.projectionType in sync with the view](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/sphere3d-projection?expand=1&title=Keep%20Sphere3D.projectionType%20in%20sync%20with%20the%20view&body=Switching%20the%20view%20between%20parallel%20and%20central%20projections%20left%20Sphere3D%20reporting%20the%20old%20mode.%20Refresh%20the%20reported%20mode%20while%20retaining%20the%20same%20projected%20element.%0A%0ARefs%20%23839.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestSphere3D.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/sphere3d-projection`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...236ed3417e9a31483c94b46a24c0fb488e11bcd7) | 1 | 413 |

## Axes, labels and interaction

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#323](https://github.com/jsxgraph/jsxgraph/issues/323) | [Keep axes and ticks visible at high zoom](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/axis-high-zoom?expand=1&title=Keep%20axes%20and%20ticks%20visible%20at%20high%20zoom&body=A%20fixed%20tolerance%20in%20user%20coordinates%20could%20suppress%20ticks%20even%20when%20they%20were%20many%20pixels%20apart.%20Scale%20the%20tolerance%2C%20keep%20the%20loop%20progress%20guard%20and%20check%20that%20axes%2C%20ticks%20and%20nonzero%20labels%20survive%20large%20zoom%20factors.%0A%0ARefs%20%23323.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestTicks.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/axis-high-zoom`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...a90c942859dcf46849aee1e2ade69db82e29eed7) | 1 | 413 |
| [#168](https://github.com/jsxgraph/jsxgraph/issues/168) | [Respect axis margins when clipping lines and ticks](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/diagonal-axis-margin?expand=1&title=Respect%20axis%20margins%20when%20clipping%20lines%20and%20ticks&body=Intersect%20a%20diagonal%20axis%20with%20the%20inset%20board%20bounds%2C%20including%20the%20top%20and%20bottom%20edges.%20The%20Canvas%20renderer%20now%20respects%20the%20configured%20margin%20on%20arrowed%20lines.%20The%20original%20horizontal%20SVG%20case%20already%20works.%0A%0ARefs%20%23168.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestTicks.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/diagonal-axis-margin`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...a962ce4977c7aecc9171851df5b9cb7ca8f332a5) | 2 | 414 |
| [#342](https://github.com/jsxgraph/jsxgraph/issues/342) | [Hide Canvas arrowheads on segments too short to fit them](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/canvas-short-arrows?expand=1&title=Hide%20Canvas%20arrowheads%20on%20segments%20too%20short%20to%20fit%20them&body=The%20shared%20arrow%20layout%20already%20suppresses%20heads%20that%20do%20not%20fit.%20Honor%20both%20visibility%20flags%20in%20Canvas%20and%20check%20that%20both%20heads%20return%20when%20the%20segment%20grows.%0A%0ARefs%20%23342.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestBoard.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/canvas-short-arrows`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...47b6d2a0d31a000b802652894832f4c5772119c7) | 1 | 413 |
| [#240](https://github.com/jsxgraph/jsxgraph/issues/240) | [Anchor angle, arc and sector labels relative to their vertices](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/angle-label-anchor?expand=1&title=Anchor%20angle%2C%20arc%20and%20sector%20labels%20relative%20to%20their%20vertices&body=The%20label%20direction%20was%20measured%20from%20the%20board%20origin%20even%20when%20the%20vertex%20was%20elsewhere.%20Use%20the%20spatial%20displacement%20from%20the%20vertex%20so%20labels%20point%20outward%20for%20translated%20constructions%20too.%0A%0ARefs%20%23240.%0A%0A3%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestAngle.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/angle-label-anchor`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...cbf0f4b306bf64b8a1bf8060d47bf01fbe9c1a25) | 3 | 415 |
| [#575](https://github.com/jsxgraph/jsxgraph/issues/575) | [Prefer fully visible positions for automatic labels](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/label-auto-position?expand=1&title=Prefer%20fully%20visible%20positions%20for%20automatic%20labels&body=A%20long%20line%20label%20could%20be%20clipped%20even%20when%20a%20visible%20position%20was%20available.%20Score%20candidates%20using%20the%20label%20bounds%20and%20prefer%20positions%20that%20keep%20the%20whole%20label%20on%20the%20board.%0A%0ARefs%20%23575.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestText.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/label-auto-position`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...f96ba4b225d61cf71da5b257d91ad1c30e7d59f5) | 1 | 413 |
| [#159](https://github.com/jsxgraph/jsxgraph/issues/159) | [Honor the default board boundary during touch drags](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/board-move-target?expand=1&title=Honor%20the%20default%20board%20boundary%20during%20touch%20drags&body=Look%20up%20the%20normalized%20moveTarget%20default%20and%20release%20implicit%20pointer%20capture%20when%20the%20board%20owns%20the%20drag.%20An%20explicit%20document%20move%20target%20still%20allows%20movement%20outside%20the%20board.%0A%0ARefs%20%23159.%0A%0A1%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestEvent.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/board-move-target`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...f79bcc595ad9a0b4e9a3af110160a025abd2b1fb) | 1 | 414 |
| [#206](https://github.com/jsxgraph/jsxgraph/issues/206) | [Avoid redundant Canvas redraws when dragging slider handles](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/canvas-slider-drag?expand=1&title=Avoid%20redundant%20Canvas%20redraws%20when%20dragging%20slider%20handles&body=A%20drag%20that%20snapped%20back%20to%20the%20same%20tick%20still%20cleared%20the%20Canvas.%20Limit%20the%20optimization%20to%20actual%20point%20gliders%20and%20reuse%20the%20board%20redraw%20on%20real%20moves.%20A%20text%20glider%20still%20refreshes%20when%20its%20position%20stays%20fixed.%0A%0ARefs%20%23206.%0A%0A2%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestEvent.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/canvas-slider-drag`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...b3f02178a71374482f9338837e9a2346b7695e37) | 2 | 415 |
| [#258](https://github.com/jsxgraph/jsxgraph/issues/258) | [Show final coordinates after a drag handler moves a point](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/infobox-drag?expand=1&title=Show%20final%20coordinates%20after%20a%20drag%20handler%20moves%20a%20point&body=A%20drag%20listener%20that%20calls%20moveTo%20could%20leave%20the%20infobox%20one%20position%20behind.%20Read%20the%20coordinates%20after%20the%20listeners%20run%20for%20both%20pointer%20and%20keyboard%20moves.%0A%0ARefs%20%23258.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestEvent.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/infobox-drag`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...002745fa2aa0acbd6ab88cedc49ebdd1a56fad10) | 2 | 414 |
| [#511](https://github.com/jsxgraph/jsxgraph/issues/511) | [Suppress subpixel round-off in automatic infobox coordinates](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/infobox-roundoff?expand=1&title=Suppress%20subpixel%20round-off%20in%20automatic%20infobox%20coordinates&body=Returning%20to%20an%20axis%20can%20leave%20a%20tiny%20floating-point%20residue.%20Display%20zero%20only%20in%20automatic%20formatting%20when%20the%20residue%20is%20also%20below%20half%20a%20screen%20pixel.%20Keep%20genuine%20small%20values%20visible%20at%20high%20zoom.%0A%0ARefs%20%23511.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestEvent.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/infobox-roundoff`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...9fe288394533a5094d7cf2fdec22bdcc62b56f9c) | 2 | 414 |
| [#521](https://github.com/jsxgraph/jsxgraph/issues/521) | [Apply input cssStyle to the field and keep the label separate](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/input-field-style?expand=1&title=Apply%20input%20cssStyle%20to%20the%20field%20and%20keep%20the%20label%20separate&body=A%20custom%20field%20width%20or%20border%20was%20also%20applied%20to%20the%20wrapper%20and%20prompt.%20Resolve%20inherited%20styles%20and%20apply%20field%20styles%20to%20the%20input%20alone.%20The%20wrapper%20remains%20addressable%20with%20cssClass.%0A%0ARefs%20%23521.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestText.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/input-field-style`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...749229344181df0620ed0d5371a91810a6b92e61) | 2 | 414 |
| [#708](https://github.com/jsxgraph/jsxgraph/issues/708) | [Keep a dragged endpoint on target for two linked fixed angles](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/linked-angle-drag?expand=1&title=Keep%20a%20dragged%20endpoint%20on%20target%20for%20two%20linked%20fixed%20angles&body=Inverting%20just%20the%20last%20rotation%20used%20a%20stale%20center%20and%20could%20send%20the%20points%20off%20the%20board.%20Invert%20the%20linked%20rotations%20together%20when%20the%20chain%20matches%2C%20guard%20a%20singular%20pair%20and%20preserve%20the%20existing%20path%20for%20extra%20transformations.%0A%0ARefs%20%23708.%0A%0A2%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestAngle.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/linked-angle-drag`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...b4c8e76c1acacf2bb0e5406f0518cb05a08afc49) | 2 | 415 |
| [#763](https://github.com/jsxgraph/jsxgraph/issues/763) | [Remove the SVG tabindex attribute when focus is disabled](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/svg-null-tabindex?expand=1&title=Remove%20the%20SVG%20tabindex%20attribute%20when%20focus%20is%20disabled&body=A%20null%20tabindex%20became%20the%20literal%20string%20%E2%80%9Cnull%E2%80%9D%20and%20an%20existing%20numeric%20tabindex%20could%20survive%20a%20change%20to%20null.%20Remove%20the%20attribute%2C%20use%20the%20renderer%20for%20dynamic%20values%20and%20document%20how%20to%20mark%20decorative%20lines%20and%20label%20interactive%20points.%20Default%20accessibility%20policy%20stays%20unchanged.%0A%0ARefs%20%23763.%0A%0A3%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestTabindex.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/svg-null-tabindex`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...b2a1a0614e3759246243cfd7d16433e2f29a65ba) | 3 | 415 |

## Charts, curves and numerical methods

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#876](https://github.com/jsxgraph/jsxgraph/issues/876) | [Accept colorArray as a chart palette alias](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/chart-color-array?expand=1&title=Accept%20colorArray%20as%20a%20chart%20palette%20alias&body=Use%20a%20single%20palette%20for%20bar%2C%20pie%2C%20radar%20and%20table-backed%20charts.%20Accept%20colorArray%20as%20an%20alias%2C%20with%20explicitly%20supplied%20colors%20taking%20precedence.%20Include%20the%20public%20type%20declaration.%0A%0ARefs%20%23876.%0A%0A5%20of%209%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestChart.js%60.%20All%20421%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/chart-color-array`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...7fd3189f26382134ffa274e926515e253b7d9598) | 5 | 421 |
| [#217](https://github.com/jsxgraph/jsxgraph/issues/217) | [Prefer explicit labels on bar charts](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/chart-bar-labels?expand=1&title=Prefer%20explicit%20labels%20on%20bar%20charts&body=An%20explicit%20bar%20label%20could%20appear%20alongside%20the%20polygon%27s%20automatic%20label.%20Suppress%20that%20second%20label%20only%20for%20bars%20with%20an%20explicit%20label.%20Keep%20inherited%20defaults%20on%20the%20other%20bars%20and%20cover%20border%20styling.%0A%0ARefs%20%23217.%0A%0A2%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestChartBar.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/chart-bar-labels`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...bbd650f9d2a513e7ae3096e3e9c5707c769f4e49) | 2 | 415 |
| [#734](https://github.com/jsxgraph/jsxgraph/issues/734) | [Retry implicit curve steps that leave the function domain](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/implicit-domain?expand=1&title=Retry%20implicit%20curve%20steps%20that%20leave%20the%20function%20domain&body=Near%20a%20square-root%20boundary%20the%20implicit%20plotter%20could%20stop%20short%20or%20accept%20a%20finite%20point%20with%20an%20invalid%20residual.%20Retry%20with%20a%20smaller%20step%20and%20verify%20both%20the%20semicircle%20and%20the%20corrected-step%20case.%0A%0ARefs%20%23734.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestPlot.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/implicit-domain`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...0ddb9688e8dde676468a20431361e06c26ee3793) | 2 | 414 |
| [#522](https://github.com/jsxgraph/jsxgraph/issues/522) | [Omit shared edges when subtracting a contained path](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/curve-union-difference?expand=1&title=Omit%20shared%20edges%20when%20subtracting%20a%20contained%20path&body=Subtracting%20one%20of%20two%20overlapping%20circles%20from%20their%20union%20could%20stroke%20the%20shared%20boundary%20twice.%20Trace%20the%20shared%20chains%20for%20a%20contained%20single-component%20path.%20Check%20a%20transformed%20notch%20and%20a%20neighboring%20polygon%20that%20shares%20an%20exterior%20edge.%0A%0ARefs%20%23522.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestClip.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/curve-union-difference`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...1ed2bb61d2b7601e56cce54540698b0cdbbf68d9) | 2 | 414 |
| [#522](https://github.com/jsxgraph/jsxgraph/issues/522) | [Keep the other components when subtracting a disjoint disk](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/clip-disjoint-difference?expand=1&title=Keep%20the%20other%20components%20when%20subtracting%20a%20disjoint%20disk&body=Subtracting%20one%20disk%20from%20a%20disconnected%20union%20could%20erase%20both%20disks%20or%20leave%20an%20extra%20outline.%20Remove%20an%20entire%20matching%20closed%20component%20in%20either%20winding%20order%2C%20excluding%20nested%20boundaries%20and%20partial%20matches.%0A%0ARefs%20%23522.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestClip.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/clip-disjoint-difference`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...3ea71610affab7ec4c237267e75c4beba60abdc7) | 2 | 414 |
| [#92](https://github.com/jsxgraph/jsxgraph/issues/92) | [Fill both branches of a complete hyperbola](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/hyperbola-fill?expand=1&title=Fill%20both%20branches%20of%20a%20complete%20hyperbola&body=A%20full%20turn%20split%20one%20branch%20across%20the%20start%20and%20end%20of%20the%20sampled%20path.%20Join%20its%20parts%20for%20drawing%20and%20interior%20hit%20testing%20while%20keeping%20the%20original%20parameter%20order%20for%20gliders.%20Cover%20SVG%20fill%2C%20highlighting%2C%20rotations%20and%20explicit%20full%20intervals.%0A%0ARefs%20%2392.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestPlot.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/hyperbola-fill`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...17a302f9526a02303fef53bfc741b94ad34cdcd2) | 2 | 414 |
| [#339](https://github.com/jsxgraph/jsxgraph/issues/339) | [Use the curve parameter for nonidentity JessieCode x terms](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/jessiecode-parametric-curves?expand=1&title=Use%20the%20curve%20parameter%20for%20nonidentity%20JessieCode%20x%20terms&body=The%20x%20expression%20already%20compiled%2C%20but%20classifying%20every%20string%20x%20term%20as%20a%20function%20graph%20made%20gliders%20use%20the%20wrong%20parameter.%20Keep%20the%20graph%20shortcut%20for%20the%20identity%20term.%0A%0ARefs%20%23339.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestJessieCode.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/jessiecode-parametric-curves`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...e84e8dd897d22077e5e2c4c24c4e7cf239c6daed) | 1 | 413 |
| [#590](https://github.com/jsxgraph/jsxgraph/issues/590) | [Support erf, erfc and inverse erf in interval expressions](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/interval-erfi?expand=1&title=Support%20erf%2C%20erfc%20and%20inverse%20erf%20in%20interval%20expressions&body=Evaluate%20monotone%20endpoint%20bounds%2C%20reverse%20them%20for%20erfc%20and%20intersect%20the%20inverse%20function%27s%20input%20with%20its%20domain.%20Use%20the%20smaller%20normal%20tail%20so%20the%20last%20representable%20argument%20below%201%20has%20a%20finite%20inverse.%0A%0ARefs%20%23590.%0A%0A3%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestMath.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/interval-erfi`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...02ff0858b49fb9f0368fce35b2f3bca24ae2d03d) | 3 | 415 |
| [#590](https://github.com/jsxgraph/jsxgraph/issues/590) | [Restore math libraries and rounding after interval evaluation](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/plot-interval-state?expand=1&title=Restore%20math%20libraries%20and%20rounding%20after%20interval%20evaluation&body=An%20interval%20sample%20could%20leave%20shared%20rounding%20disabled%20or%20leave%20a%20board%20using%20interval%20math%20after%20an%20exception.%20Restore%20the%20caller%27s%20math%20libraries%20and%20rounding%20functions%20on%20both%20return%20and%20throw.%0A%0ARefs%20%23590.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestPlot.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/plot-interval-state`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...c1c78970297856788fa5ec67b2cf75ca4cdfda1f) | 2 | 414 |

## Geometry and JessieCode export

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#172](https://github.com/jsxgraph/jsxgraph/issues/172) | [Respect line and ray extents at polygon intersections](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/polygon-line-intersections?expand=1&title=Respect%20line%20and%20ray%20extents%20at%20polygon%20intersections&body=Apply%20finite%20extent%20checks%20when%20alwaysIntersect%20is%20false%2C%20including%20endpoints.%20Test%20intersections%20in%20either%20parent%20order%2C%20with%20open%20chains%20and%20polygons%20without%20visible%20border%20elements.%0A%0ARefs%20%23172.%0A%0A3%20of%203%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestIntersection.js%60.%20All%20415%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/polygon-line-intersections`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...47b74db8e75246190cd978362b0e47207cca6bad) | 3 | 415 |
| [#358](https://github.com/jsxgraph/jsxgraph/issues/358) | [Handle turtle strokes and empty polygons in Point.isOn](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/point-incidence?expand=1&title=Handle%20turtle%20strokes%20and%20empty%20polygons%20in%20Point.isOn&body=Use%20the%20projected%20coordinates%20returned%20by%20the%20turtle%20projection%20and%20handle%20a%20polygon%20with%20no%20projectable%20edges.%20Both%20cases%20could%20previously%20throw.%0A%0ARefs%20%23358.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestGeometry.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/point-incidence`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...33b99f8838a91453714e25f6c2082fda424b7d54) | 2 | 414 |
| [#164](https://github.com/jsxgraph/jsxgraph/issues/164) | [Allow text and image gliders to project onto circles](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/circle-coords-gliders?expand=1&title=Allow%20text%20and%20image%20gliders%20to%20project%20onto%20circles&body=Circle%20projection%20assumed%20a%20Point%20distance%20method%20that%20other%20coordinate%20elements%20lack.%20Project%20using%20the%20shared%20coordinates%20so%20text%20and%20images%20can%20glide%20on%20a%20circle.%0A%0ARefs%20%23164.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestGeometry.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/circle-coords-gliders`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...8ef8906e89899d13d66d265baba7de4794153f00) | 1 | 413 |
| [#19](https://github.com/jsxgraph/jsxgraph/issues/19) | [Resolve named parents to board element IDs](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/named-parents?expand=1&title=Resolve%20named%20parents%20to%20board%20element%20IDs&body=addParents%20and%20setParents%20silently%20ignored%20valid%20element%20names.%20Resolve%20names%20through%20the%20board%2C%20preserve%20ID%20precedence%20and%20share%20the%20handling%20of%20arrays%20and%20argument%20lists%20with%20groups.%0A%0ARefs%20%2319.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestDependencies.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/named-parents`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...50294541a011aae704a452b22f60523b8b0a7b88) | 1 | 413 |
| [#71](https://github.com/jsxgraph/jsxgraph/issues/71) | [Export data curves created from coordinate pairs](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-coordinate-pairs?expand=1&title=Export%20data%20curves%20created%20from%20coordinate%20pairs&body=When%20a%20curve%20is%20constructed%20from%20coordinate%20pairs%2C%20export%20the%20two%20data%20arrays%20produced%20by%20the%20curve.%20Verify%20that%20the%20JessieCode%20output%20can%20be%20loaded%20again.%0A%0ARefs%20%2371.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestDump.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/dump-coordinate-pairs`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...4f17e740941755df86ef0033165967d06751b7fc) | 1 | 413 |
| [#140](https://github.com/jsxgraph/jsxgraph/issues/140) | [Keep dynamic text content and coordinates in JessieCode dumps](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-text-dependencies?expand=1&title=Keep%20dynamic%20text%20content%20and%20coordinates%20in%20JessieCode%20dumps&body=Register%20JessieCode%20dependencies%20through%20the%20existing%20helper%20so%20a%20dynamic%20label%20retains%20its%20construction%20arguments%20in%20a%20dump.%20Exercise%20the%20exported%20text%20after%20its%20parent%20moves.%0A%0ARefs%20%23140.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestDump.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/dump-text-dependencies`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...970842c6c04cd8d0cb3b0879dcb866ba04955707) | 1 | 413 |
| [#140](https://github.com/jsxgraph/jsxgraph/issues/140) | [Escape quotes and backslashes in exported text literals](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-quoted-text?expand=1&title=Escape%20quotes%20and%20backslashes%20in%20exported%20text%20literals&body=Text%20containing%20quotes%20could%20produce%20a%20script%20that%20failed%20to%20parse.%20Preserve%20embedded%20and%20leading%20quotes%20and%20literal%20backslashes%20in%20ordinary%20text%20when%20exporting%20and%20reloading%20with%20JessieCode%20or%20JavaScript.%0A%0ARefs%20%23140.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestDump.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/dump-quoted-text`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...5c4b5756678304ac59b17f6dd571d614d66f17b5) | 2 | 414 |
| [#140](https://github.com/jsxgraph/jsxgraph/issues/140) | [Export the current bounds of an integral](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/dump-integral-interval?expand=1&title=Export%20the%20current%20bounds%20of%20an%20integral&body=Save%20the%20numeric%20interval%20represented%20by%20the%20current%20gliders.%20Reloading%20the%20integral%20of%20x%C2%B2%20over%20%5B1%2C%202%5D%20reproduces%20the%20area%207%2F3.%20Arbitrary%20JavaScript%20closures%20remain%20outside%20this%20change.%0A%0ARefs%20%23140.%0A%0AThe%20new%20regression%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestComposition.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/dump-integral-interval`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...a1ffa082e5e53cc37451a064c7913fba035da3ba) | 1 | 413 |

## Optional API addition

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#471](https://github.com/jsxgraph/jsxgraph/issues/471) | [Allow functions for slider range endpoints](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/slider-dynamic-bounds?expand=1&title=Allow%20functions%20for%20slider%20range%20endpoints&body=Evaluate%20function-valued%20bounds%20at%20creation%20and%20on%20updates.%20Preserve%20the%20handle%27s%20relative%20position%2C%20keep%20a%20collapsed%20range%20finite%20and%20let%20setMin%20or%20setMax%20replace%20the%20corresponding%20callback.%20Ordinary%20numeric%20sliders%20retain%20their%20existing%20update%20path.%0A%0ARefs%20%23471.%0A%0A2%20of%202%20new%20tests%20failed%20on%20upstream%20%6062cb8935%60.%20Added%20coverage%20in%20%60test%2FtestSlider.js%60.%20All%20414%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/slider-dynamic-bounds`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...4509d5b8ad0fa3e9daa00d60a7163dd9301e6298) | 2 | 414 |

## Documentation

| Issue | Open a prefilled PR | Branch and diff | Stock failures | Patched passes |
|---|---|---|---:|---:|
| [#768](https://github.com/jsxgraph/jsxgraph/issues/768) | [Clarify fixed and automatic major tick spacing](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/ticks-distance-docs?expand=1&title=Clarify%20fixed%20and%20automatic%20major%20tick%20spacing&body=Document%20ticksDistance%20with%20insertTicks%20disabled%20for%20fixed%20spacing.%20A%20numeric%20second%20parent%20does%20not%20set%20the%20spacing.%20Verify%20the%20rendered%20documentation%20and%20a%20live%20example%20with%20100-unit%20ticks.%0A%0ARefs%20%23768.%0A%0AGenerated%20JSDoc%20and%20checked%20the%20example%20in%20Chromium.%20The%20old%20numeric-parent%20example%20gave%20a%20step%20of%201%20where%20the%20author%20expected%20100.%20The%20working%20example%20is%20covered%20by%20%60test%2FtestTicks.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/ticks-distance-docs`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...9850307b03e322d0df42f590ec7fa0ce34a74e15) | — | 413 |
| [#278](https://github.com/jsxgraph/jsxgraph/issues/278) | [Document updating a bar chart from an external event](https://github.com/jsxgraph/jsxgraph/compare/main...aacchhee:fix/chart-update-docs?expand=1&title=Document%20updating%20a%20bar%20chart%20from%20an%20external%20event&body=Chart%20creation%20returns%20rendered%20elements.%20Mark%20the%20internal%20updateDataArray%20placeholder%20as%20private%20and%20show%20how%20a%20button%20can%20change%20function-valued%20bar%20heights%20through%20board.update%28%29.%20Include%20a%20Karma%20example%20for%20that%20existing%20pattern.%0A%0ARefs%20%23278.%0A%0AGenerated%20JSDoc%20and%20checked%20the%20example%20in%20Chromium.%20Assigning%20updateDataArray%20to%20the%20returned%20array%20did%20not%20trigger%20updates.%20The%20working%20example%20is%20covered%20by%20%60test%2FtestChartUpdate.js%60.%20All%20413%20Karma%20tests%20passed%20with%20%60npm%20run%20test%60%20in%20headless%20Chromium.%20%60npm%20run%20eslint%60%20also%20passed.) | [`fix/chart-update-docs`](https://github.com/aacchhee/jsxgraph/compare/62cb8935bf2f0edc4f839fa1669e9de1a434800b...cb4a9271569e98058e98ccbadaa57fce78b73b30) | — | 413 |

## Scope and review notes

- **3D** — The fresh-array example in #747 already works. The remaining failures involve reused arrays and explicit plane evaluation. For #839, main already fills spheres on Canvas and retains the projected ellipse. The proposals fix stale state and invalid-parent cleanup. A generic `intersection3d` constructor remains a separate design question. Five upstream examples and 49 orientations on each of SVG and Canvas were checked, including 784 circle samples per renderer.
- **Graphics** — The horizontal SVG example in #168 already works. The failures involve diagonal bounds and Canvas margins. For #342, the short-segment regression was specific to Canvas. For #92, a second regression covers narrow hyperbolas whose closing chord could cross the visible board. The #734 endpoint gap fell from 0.195 to below 0.002 user units across five view sizes.
- **Clipping** — #522’s posted code creates a union followed by subtraction. The first patch handles coincident edges of overlapping components. The second handles removing an entire disconnected component with matching sampled vertices. Differently sampled rings and general nested clipping are outside these changes.
- **Interaction** — #708 covers two linked fixed-angle rotations. It preserves the previous behavior for endpoints with additional transforms. For #521, field styles target the input. Use the wrapper’s CSS class when styling the whole control. For #763, an author can explicitly hide decoration or supply an accessible name. No default descriptions are generated.
- **Compatibility** — #471 adds optional slider bound callbacks. The handle keeps its relative position when a bound changes. #590 follows JSXGraph’s existing use of `erfi` for the inverse error function. #278 documents the existing array return and callback pattern. It leaves the internal hook private.
- **Export and dependencies** — #19 covers named parents. #140 restores specific JessieCode round trips. Transformation graphs and arbitrary JavaScript closures remain unsupported by these patches. A trailing backslash can still confuse the [external JessieCode lexer](https://github.com/jsxgraph/jessiecode) when another string follows. For example, the two assignments in `a = "\\"; b = "two";` parse incorrectly together. #358 covers two concrete incidence failures. A general intersection predicate is still a design request.
- **Limits** — The old #92 forum page and #522 screenshots returned HTTP 403. Local geometry checks and the posted #522 code supplied the reproductions. SVG and Canvas were exercised in Chromium. VML, physical mobile hardware and screen-reader speech were unavailable. Browser accessibility-tree checks cannot establish what NVDA, JAWS or VoiceOver will announce.

## Reports without a patch

| Issue | Topic | Assessment | Evidence or remaining decision |
|---|---|---|---|
| [#829](https://github.com/jsxgraph/jsxgraph/issues/829) | Concurrent group transforms | Design | Changing multiple handles together selects translation in `Group._update_find_drag_type`. The reporter supplied a coordinated animation. Combining scale, rotation and translation in one update needs an explicit group API. |
| [#765](https://github.com/jsxgraph/jsxgraph/issues/765) | Switch a live grid theme | Design | Changing theme 1 to 3 changed the number while minor elements remained points. A new theme 3 grid uses lines. Themes are applied at creation. The API needs rules for restoring overrides made after creation. |
| [#736](https://github.com/jsxgraph/jsxgraph/issues/736) | Missing 3D declarations | Already present | All four requested declarations are in `src/index.d.ts` on main. See [#833](https://github.com/jsxgraph/jsxgraph/pull/833). |
| [#720](https://github.com/jsxgraph/jsxgraph/issues/720) | Save board as image | Existing API | Setting `showScreenshot: true` produced the navigation screenshot button. A browser context menu is a separate request. |
| [#682](https://github.com/jsxgraph/jsxgraph/issues/682) | Reset viewport | By design | After changing [−5, 5] to [−1, 1], `zoom100()` restored [−5, 5] as documented. Use `setBoundingBox` to choose new bounds. [#896](https://github.com/jsxgraph/jsxgraph/pull/896) already covers the home viewport. |
| [#648](https://github.com/jsxgraph/jsxgraph/issues/648) | JupyterLite | Integration | A new notebook kernel or extension needs a separate integration project. |
| [#633](https://github.com/jsxgraph/jsxgraph/issues/633) | Alternative 3D architecture | Design | A renderer and face model proposal. The optional WebGL renderer is tracked separately. These core patches have no WebGL dependency. |
| [#617](https://github.com/jsxgraph/jsxgraph/issues/617) | TypeScript wrapper | Integration | The discussion concerns keeping a third-party wrapper in sync with JSXGraph. |
| [#566](https://github.com/jsxgraph/jsxgraph/issues/566) | Remaining touch stops after a release | Policy | Reproduced cancellation. The maintainer identifies a palm rejection safeguard for [#374](https://github.com/jsxgraph/jsxgraph/issues/374). Related work is open in [#816](https://github.com/jsxgraph/jsxgraph/pull/816) and [#817](https://github.com/jsxgraph/jsxgraph/pull/817). Needs device testing. |
| [#556](https://github.com/jsxgraph/jsxgraph/issues/556) | Double inequality | Design | New region element. The maintainer explicitly postponed it. |
| [#518](https://github.com/jsxgraph/jsxgraph/issues/518) | Hatches on arcs and curves | Existing API | Creating a hatch with `[shape, 3]` generated three marks and a nonempty SVG path for both an arc and a parametric curve. |
| [#514](https://github.com/jsxgraph/jsxgraph/issues/514) | Board drag signal | Design | One simulated drag fired one element drag event and zero board drag events. The reporter used the board move event for click detection. A new signal would need consistent mouse, touch and keyboard semantics. |
| [#493](https://github.com/jsxgraph/jsxgraph/issues/493) | Checkbox state on release | By design | Desktop and emulated mobile Chromium report the old value on release. Listen for the native `change` event on `rendNodeCheckbox` for the new value. |
| [#472](https://github.com/jsxgraph/jsxgraph/issues/472) | Data change notification | Design | The maintainer left curve changes and polygon child propagation open. A consistent cross-element event needs those semantics first. |
| [#455](https://github.com/jsxgraph/jsxgraph/issues/455) | Contour plots | Design | Three existing implicit curves reproduced level sets of radii 1, 2 and 3. A single contour plot element remains a feature proposal. |
| [#401](https://github.com/jsxgraph/jsxgraph/issues/401) | Arc line caps | Existing API | Top-level `lineCap: 'butt'` and `'square'` set the SVG cap. The example nested it under `curve`. Clearing the endpoint marker would require additional arc behavior. |
| [#398](https://github.com/jsxgraph/jsxgraph/issues/398) | Integral drag | Could not reproduce | Tracked 100 positions along x⁵(x−2). The moving edge stayed within half a screen pixel of the pointer and the fill followed it. |
| [#395](https://github.com/jsxgraph/jsxgraph/issues/395) | Fixed-width buttons | Existing API | A button with `cssStyle: 'width:135px'` measured 135 px. The inner button has inline width 100%, so a width rule on the inner selector alone had no effect. |
| [#381](https://github.com/jsxgraph/jsxgraph/issues/381) | Keyboard auto-pan | Design | Another contributor proposed `followElement` and `followMargin`. Keyboard behavior for objects without coordinates remains open. |
| [#372](https://github.com/jsxgraph/jsxgraph/issues/372) | Bitmap fill | Design | A pattern or image fill for circles and polygons needs a renderer option and shared semantics. |
| [#367](https://github.com/jsxgraph/jsxgraph/issues/367) | Fractional ruler | Existing API | With `insertTicks: false`, `ticksDistance: 0.5`, `minorTicks: 3` and `label: {toFraction: true}`, the first labels were 1/2, 1 and 1 1/2, with eighth subdivisions. |
| [#319](https://github.com/jsxgraph/jsxgraph/issues/319) | Accessible default palette | Already present | The active palette is `JXG.paletteWong`. This verifies the palette choice only. Contrast still depends on the individual styles and background. |
| [#318](https://github.com/jsxgraph/jsxgraph/issues/318) | Tangent at a curve join | Could not reproduce | The compound example returned the expected symmetric slope −1. A corner without a unique derivative needs a convention. The discussion also provides an external-point construction. |
| [#291](https://github.com/jsxgraph/jsxgraph/issues/291) | Integral glider parents | Already works | Both gliders returned the function graph ID as their parent. |
| [#275](https://github.com/jsxgraph/jsxgraph/issues/275) | Disappearing sine wave | Could not reproduce | The second wave retained its bounds and one SVG path over 15 updates during a pointer drag. The original GIF lacks the complete construction. |
| [#228](https://github.com/jsxgraph/jsxgraph/issues/228) | Offscreen integral bound | Could not reproduce | The example clamped the left bound to −1.82 and kept 5 on the right. The area was about 0.499675 for the finite graph domain. Improper integration is separate. |
| [#200](https://github.com/jsxgraph/jsxgraph/issues/200) | Last label position | Existing API | Mutating `visProp` directly left the final label stale. Both `label.setAttribute(...)` and an explicit board update put it in the expected position. |
| [#192](https://github.com/jsxgraph/jsxgraph/issues/192) | React SVG renderer | Integration | New renderer proposal without a core failure case. |
| [#115](https://github.com/jsxgraph/jsxgraph/issues/115) | Mark sampled data | Existing API | Verified `chartStyle: 'line,point'` and callback-driven markers reading a curve's sample coordinates. |
| [#100](https://github.com/jsxgraph/jsxgraph/issues/100) | Point update events | Existing API | A move produced one callback on `point.coords.on('update', fn)` and none on the point itself, as the maintainer describes. |
| [#90](https://github.com/jsxgraph/jsxgraph/issues/90) | Turtle arcs | Design | Neither `arcTo` nor `ellipsearcTo` is implemented for turtles. These would add new commands. |
| [#89](https://github.com/jsxgraph/jsxgraph/issues/89) | Method casing | Compatibility | The maintainer explains the existing naming convention and offers aliases. Renaming public methods would break callers. |

## Copyable PR descriptions

Expand a title to copy its Markdown if GitHub leaves the PR form blank.

<details>
<summary>Preserve direction arrays returned by Plane3D callbacks</summary>

Head branch `fix/plane3d-directions` targets `jsxgraph/jsxgraph:main`.

```markdown
Plane3D changed the caller's array while converting a direction to homogeneous coordinates. Copy each callback result first so shared three- and four-component directions survive repeated updates.

Refs #747.

The new regression failed on upstream `62cb8935`. Added coverage in `test/test3DPlaneDirections.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Use spatial components when evaluating Plane3D.F</summary>

Head branch `fix/plane3d-parameters` targets `jsxgraph/jsxgraph:main`.

```markdown
Plane3D.F read the homogeneous component as x and dropped z. Use the three spatial entries for both directions so evaluating the plane at its bounds agrees with the rendered corners.

Refs #747.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/test3DPlaneParameters.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Reject incompatible 3D intersections before creating helpers</summary>

Head branch `fix/intersection3d-parents` targets `jsxgraph/jsxgraph:main`.

```markdown
A plane and a sphere passed to intersectionline3d could leave a broken construction on the board after the expected error. Check parents before allocating helpers. Cover the corresponding invalid circle case as well as a subsequent board update.

Refs #839.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/test3DIntersectionParents.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep sphere intersections in the plane as it rotates</summary>

Head branch `fix/intersectioncircle3d-normal` targets `jsxgraph/jsxgraph:main`.

```markdown
The circle could retain its original normal when its defining plane turned. Recompute the orientation in either parent order and check the resulting points against both surfaces.

Refs #839.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/test3DIntersectionCircle.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep Sphere3D.projectionType in sync with the view</summary>

Head branch `fix/sphere3d-projection` targets `jsxgraph/jsxgraph:main`.

```markdown
Switching the view between parallel and central projections left Sphere3D reporting the old mode. Refresh the reported mode while retaining the same projected element.

Refs #839.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testSphere3D.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep axes and ticks visible at high zoom</summary>

Head branch `fix/axis-high-zoom` targets `jsxgraph/jsxgraph:main`.

```markdown
A fixed tolerance in user coordinates could suppress ticks even when they were many pixels apart. Scale the tolerance, keep the loop progress guard and check that axes, ticks and nonzero labels survive large zoom factors.

Refs #323.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testTicks.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Respect axis margins when clipping lines and ticks</summary>

Head branch `fix/diagonal-axis-margin` targets `jsxgraph/jsxgraph:main`.

```markdown
Intersect a diagonal axis with the inset board bounds, including the top and bottom edges. The Canvas renderer now respects the configured margin on arrowed lines. The original horizontal SVG case already works.

Refs #168.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testTicks.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Hide Canvas arrowheads on segments too short to fit them</summary>

Head branch `fix/canvas-short-arrows` targets `jsxgraph/jsxgraph:main`.

```markdown
The shared arrow layout already suppresses heads that do not fit. Honor both visibility flags in Canvas and check that both heads return when the segment grows.

Refs #342.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testBoard.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Anchor angle, arc and sector labels relative to their vertices</summary>

Head branch `fix/angle-label-anchor` targets `jsxgraph/jsxgraph:main`.

```markdown
The label direction was measured from the board origin even when the vertex was elsewhere. Use the spatial displacement from the vertex so labels point outward for translated constructions too.

Refs #240.

3 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testAngle.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Prefer fully visible positions for automatic labels</summary>

Head branch `fix/label-auto-position` targets `jsxgraph/jsxgraph:main`.

```markdown
A long line label could be clipped even when a visible position was available. Score candidates using the label bounds and prefer positions that keep the whole label on the board.

Refs #575.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testText.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Honor the default board boundary during touch drags</summary>

Head branch `fix/board-move-target` targets `jsxgraph/jsxgraph:main`.

```markdown
Look up the normalized moveTarget default and release implicit pointer capture when the board owns the drag. An explicit document move target still allows movement outside the board.

Refs #159.

1 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testEvent.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Avoid redundant Canvas redraws when dragging slider handles</summary>

Head branch `fix/canvas-slider-drag` targets `jsxgraph/jsxgraph:main`.

```markdown
A drag that snapped back to the same tick still cleared the Canvas. Limit the optimization to actual point gliders and reuse the board redraw on real moves. A text glider still refreshes when its position stays fixed.

Refs #206.

2 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testEvent.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Show final coordinates after a drag handler moves a point</summary>

Head branch `fix/infobox-drag` targets `jsxgraph/jsxgraph:main`.

```markdown
A drag listener that calls moveTo could leave the infobox one position behind. Read the coordinates after the listeners run for both pointer and keyboard moves.

Refs #258.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testEvent.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Suppress subpixel round-off in automatic infobox coordinates</summary>

Head branch `fix/infobox-roundoff` targets `jsxgraph/jsxgraph:main`.

```markdown
Returning to an axis can leave a tiny floating-point residue. Display zero only in automatic formatting when the residue is also below half a screen pixel. Keep genuine small values visible at high zoom.

Refs #511.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testEvent.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Apply input cssStyle to the field and keep the label separate</summary>

Head branch `fix/input-field-style` targets `jsxgraph/jsxgraph:main`.

```markdown
A custom field width or border was also applied to the wrapper and prompt. Resolve inherited styles and apply field styles to the input alone. The wrapper remains addressable with cssClass.

Refs #521.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testText.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep a dragged endpoint on target for two linked fixed angles</summary>

Head branch `fix/linked-angle-drag` targets `jsxgraph/jsxgraph:main`.

```markdown
Inverting just the last rotation used a stale center and could send the points off the board. Invert the linked rotations together when the chain matches, guard a singular pair and preserve the existing path for extra transformations.

Refs #708.

2 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testAngle.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Remove the SVG tabindex attribute when focus is disabled</summary>

Head branch `fix/svg-null-tabindex` targets `jsxgraph/jsxgraph:main`.

```markdown
A null tabindex became the literal string “null” and an existing numeric tabindex could survive a change to null. Remove the attribute, use the renderer for dynamic values and document how to mark decorative lines and label interactive points. Default accessibility policy stays unchanged.

Refs #763.

3 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testTabindex.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Accept colorArray as a chart palette alias</summary>

Head branch `fix/chart-color-array` targets `jsxgraph/jsxgraph:main`.

```markdown
Use a single palette for bar, pie, radar and table-backed charts. Accept colorArray as an alias, with explicitly supplied colors taking precedence. Include the public type declaration.

Refs #876.

5 of 9 new tests failed on upstream `62cb8935`. Added coverage in `test/testChart.js`. All 421 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Prefer explicit labels on bar charts</summary>

Head branch `fix/chart-bar-labels` targets `jsxgraph/jsxgraph:main`.

```markdown
An explicit bar label could appear alongside the polygon's automatic label. Suppress that second label only for bars with an explicit label. Keep inherited defaults on the other bars and cover border styling.

Refs #217.

2 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testChartBar.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Retry implicit curve steps that leave the function domain</summary>

Head branch `fix/implicit-domain` targets `jsxgraph/jsxgraph:main`.

```markdown
Near a square-root boundary the implicit plotter could stop short or accept a finite point with an invalid residual. Retry with a smaller step and verify both the semicircle and the corrected-step case.

Refs #734.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testPlot.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Omit shared edges when subtracting a contained path</summary>

Head branch `fix/curve-union-difference` targets `jsxgraph/jsxgraph:main`.

```markdown
Subtracting one of two overlapping circles from their union could stroke the shared boundary twice. Trace the shared chains for a contained single-component path. Check a transformed notch and a neighboring polygon that shares an exterior edge.

Refs #522.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testClip.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep the other components when subtracting a disjoint disk</summary>

Head branch `fix/clip-disjoint-difference` targets `jsxgraph/jsxgraph:main`.

```markdown
Subtracting one disk from a disconnected union could erase both disks or leave an extra outline. Remove an entire matching closed component in either winding order, excluding nested boundaries and partial matches.

Refs #522.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testClip.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Fill both branches of a complete hyperbola</summary>

Head branch `fix/hyperbola-fill` targets `jsxgraph/jsxgraph:main`.

```markdown
A full turn split one branch across the start and end of the sampled path. Join its parts for drawing and interior hit testing while keeping the original parameter order for gliders. Cover SVG fill, highlighting, rotations and explicit full intervals.

Refs #92.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testPlot.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Use the curve parameter for nonidentity JessieCode x terms</summary>

Head branch `fix/jessiecode-parametric-curves` targets `jsxgraph/jsxgraph:main`.

```markdown
The x expression already compiled, but classifying every string x term as a function graph made gliders use the wrong parameter. Keep the graph shortcut for the identity term.

Refs #339.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testJessieCode.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Support erf, erfc and inverse erf in interval expressions</summary>

Head branch `fix/interval-erfi` targets `jsxgraph/jsxgraph:main`.

```markdown
Evaluate monotone endpoint bounds, reverse them for erfc and intersect the inverse function's input with its domain. Use the smaller normal tail so the last representable argument below 1 has a finite inverse.

Refs #590.

3 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testMath.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Restore math libraries and rounding after interval evaluation</summary>

Head branch `fix/plot-interval-state` targets `jsxgraph/jsxgraph:main`.

```markdown
An interval sample could leave shared rounding disabled or leave a board using interval math after an exception. Restore the caller's math libraries and rounding functions on both return and throw.

Refs #590.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testPlot.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Respect line and ray extents at polygon intersections</summary>

Head branch `fix/polygon-line-intersections` targets `jsxgraph/jsxgraph:main`.

```markdown
Apply finite extent checks when alwaysIntersect is false, including endpoints. Test intersections in either parent order, with open chains and polygons without visible border elements.

Refs #172.

3 of 3 new tests failed on upstream `62cb8935`. Added coverage in `test/testIntersection.js`. All 415 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Handle turtle strokes and empty polygons in Point.isOn</summary>

Head branch `fix/point-incidence` targets `jsxgraph/jsxgraph:main`.

```markdown
Use the projected coordinates returned by the turtle projection and handle a polygon with no projectable edges. Both cases could previously throw.

Refs #358.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testGeometry.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Allow text and image gliders to project onto circles</summary>

Head branch `fix/circle-coords-gliders` targets `jsxgraph/jsxgraph:main`.

```markdown
Circle projection assumed a Point distance method that other coordinate elements lack. Project using the shared coordinates so text and images can glide on a circle.

Refs #164.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testGeometry.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Resolve named parents to board element IDs</summary>

Head branch `fix/named-parents` targets `jsxgraph/jsxgraph:main`.

```markdown
addParents and setParents silently ignored valid element names. Resolve names through the board, preserve ID precedence and share the handling of arrays and argument lists with groups.

Refs #19.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testDependencies.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Export data curves created from coordinate pairs</summary>

Head branch `fix/dump-coordinate-pairs` targets `jsxgraph/jsxgraph:main`.

```markdown
When a curve is constructed from coordinate pairs, export the two data arrays produced by the curve. Verify that the JessieCode output can be loaded again.

Refs #71.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testDump.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Keep dynamic text content and coordinates in JessieCode dumps</summary>

Head branch `fix/dump-text-dependencies` targets `jsxgraph/jsxgraph:main`.

```markdown
Register JessieCode dependencies through the existing helper so a dynamic label retains its construction arguments in a dump. Exercise the exported text after its parent moves.

Refs #140.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testDump.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Escape quotes and backslashes in exported text literals</summary>

Head branch `fix/dump-quoted-text` targets `jsxgraph/jsxgraph:main`.

```markdown
Text containing quotes could produce a script that failed to parse. Preserve embedded and leading quotes and literal backslashes in ordinary text when exporting and reloading with JessieCode or JavaScript.

Refs #140.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testDump.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Export the current bounds of an integral</summary>

Head branch `fix/dump-integral-interval` targets `jsxgraph/jsxgraph:main`.

```markdown
Save the numeric interval represented by the current gliders. Reloading the integral of x² over [1, 2] reproduces the area 7/3. Arbitrary JavaScript closures remain outside this change.

Refs #140.

The new regression failed on upstream `62cb8935`. Added coverage in `test/testComposition.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Allow functions for slider range endpoints</summary>

Head branch `fix/slider-dynamic-bounds` targets `jsxgraph/jsxgraph:main`.

```markdown
Evaluate function-valued bounds at creation and on updates. Preserve the handle's relative position, keep a collapsed range finite and let setMin or setMax replace the corresponding callback. Ordinary numeric sliders retain their existing update path.

Refs #471.

2 of 2 new tests failed on upstream `62cb8935`. Added coverage in `test/testSlider.js`. All 414 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Clarify fixed and automatic major tick spacing</summary>

Head branch `fix/ticks-distance-docs` targets `jsxgraph/jsxgraph:main`.

```markdown
Document ticksDistance with insertTicks disabled for fixed spacing. A numeric second parent does not set the spacing. Verify the rendered documentation and a live example with 100-unit ticks.

Refs #768.

Generated JSDoc and checked the example in Chromium. The old numeric-parent example gave a step of 1 where the author expected 100. The working example is covered by `test/testTicks.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>

<details>
<summary>Document updating a bar chart from an external event</summary>

Head branch `fix/chart-update-docs` targets `jsxgraph/jsxgraph:main`.

```markdown
Chart creation returns rendered elements. Mark the internal updateDataArray placeholder as private and show how a button can change function-valued bar heights through board.update(). Include a Karma example for that existing pattern.

Refs #278.

Generated JSDoc and checked the example in Chromium. Assigning updateDataArray to the returned array did not trigger updates. The working example is covered by `test/testChartUpdate.js`. All 413 Karma tests passed with `npm run test` in headless Chromium. `npm run eslint` also passed.
```

</details>
