// Entry of distrib/jsxgraph-time.js (C1): 2D time lessons only, no surface or WebGL code.
import { board } from './boards.js';
import { mountTimeLesson } from './time.js';

if (!globalThis.JXG) throw Error('Load jsxgraphcore.js before jsxgraph-time.js');
window.LinkedBoards = { board };
window.mountTimeLesson = mountTimeLesson;
