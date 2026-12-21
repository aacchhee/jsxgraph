// Entry of distrib/jsxgraph-surface.js (C1). The only place that assigns globals.
import { install } from './gl3d/index.js';
import { missingFeatures, unsupportedMessage, refuse } from './gl3d/support.js';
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
const api = {
    SurfaceExplorer: { mount },
    SurfaceScene: { mount: (root, spec) => mountScene(root, spec, JXG) },
    mountSurfaceLesson,
    SurfaceMath: { parse, unit, dot, at, sample, section },
    LinkedBoards: { board },
    SurfaceLessons: { data: scenes, sceneNames, lessonOptions },
    // Shareable links (U10): the Quarto loader and plain pages attach them to mounted handles.
    SurfaceShare: { attach: attachShare, encode: encodeState, decode: decodeState, read: readShare, write: writeShare }
};
// Below the baseline (gl3d/support.js, CRIT-7) every entry point throws a readable message and
// shows it in the figure, instead of failing later with a TypeError.
const missing = missingFeatures();
Object.assign(window, missing.length ? refuse(api, unsupportedMessage(missing)) : api);
