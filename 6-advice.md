# 6. Advice

State: claimed

Session: s-232334-24594

Updated: 2026-12-24 13:36:25 UTC

Branch and revision: proto/advice from proto/port 2423592a5

Next action: Check all rules and a deliberate rule swap in Chromium, then compare each scene before and after calling the function.

## Gates

The [eleven-rule fixture](logs/advice/before.txt) first failed on the unchanged port because it had no suggestion function. The browser checks 33 combinations of rule and camera.

## Decisions

The renderer choice is advice only. Both ordinary fill variants failed the axis check, so automatic selection is excluded.

## Failures

## What works and how to try it

## Third snapshot at 2423592a5

Both [browser regressions](logs/advice/negative.txt) failed on the merged port before the function existed. The second fixture distinguishes crossings from three translucent sheets and checks paint, projection, visibility and curves.
