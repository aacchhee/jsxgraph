# 4. Pictures

State: claimed

Session: s-232334-24594

Updated: 2026-12-23 23:49:16 UTC

Branch and revision: proto/pictures at ca0957b65

Next action: Complete the four crossing solids and check interior, edges and fallback in each engine.

## Gates

V1, V2 and V3 are in progress. The face colour checks compared 57,516 interior pixels for each of 12 style and opacity combinations per engine. Passing the finished face colours reduced the largest difference to 1 in [Chromium](logs/p4/colors-chromium.txt) and 0 in [Firefox](logs/p4/colors-firefox.txt) and [WebKitGTK](logs/p4/colors-webkit.txt). Passing the same input attributes alone produced differences above 16 in over 97% of those pixels.

[Shared-edge fault](logs/p4/broken-reference.txt) · [Colour and depth controls](logs/p4/broken-colours-peel.txt)

## Decisions

## Failures

## What works and how to try it
