// Entry of distrib/jsxgraph-time.js (C1): 2D time lessons only, no surface or WebGL code.
import { board } from './boards.js';
import { mountTimeLesson } from './time.js';
import { bindNamespace } from './gl3d/namespace.js';

if (!globalThis.JXG) throw Error('Load jsxgraphcore.js before jsxgraph-time.js');
// Code that reads JXG through gl3d/namespace.js keeps this one after another core replaced
// globalThis.JXG (GLRT-4).
bindNamespace(globalThis.JXG);
window.LinkedBoards = { board };
window.mountTimeLesson = mountTimeLesson;
