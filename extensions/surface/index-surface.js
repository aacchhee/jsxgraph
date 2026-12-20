// Entry of distrib/jsxgraph-surface.js (C1). The only place that assigns globals.
import { install } from './gl3d/index.js';
import { mount } from './explorer.js';
import { mount as mountScene } from './scene.js';
import { mountSurfaceLesson, lessonOptions, sceneNames } from './presets.js';
import { parse, unit, dot, at, sample, section } from './math.js';
import { board } from './boards.js';
import { attachShare, encodeState, decodeState, readShare, writeShare } from './share.js';
import scenes from './scenes.json' with { type: 'json' };

const JXG = globalThis.JXG;
if (!JXG) throw Error('Load jsxgraphcore.js before jsxgraph-surface.js');
install(JXG);
window.SurfaceExplorer = { mount };
window.SurfaceScene = { mount: mountScene };
window.mountSurfaceLesson = mountSurfaceLesson;
window.SurfaceMath = { parse, unit, dot, at, sample, section };
window.LinkedBoards = { board };
window.SurfaceLessons = { data: scenes, sceneNames, lessonOptions };
// Shareable links (U10): the Quarto loader and plain pages attach them to mounted handles.
window.SurfaceShare = { attach: attachShare, encode: encodeState, decode: decodeState, read: readShare, write: writeShare };
