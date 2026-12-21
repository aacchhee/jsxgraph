// Entry of distrib/jsxgraph-gl3d.js (C1): the standalone upstream candidate.
import { install } from './gl3d/index.js';

const JXG = globalThis.JXG;
if (!JXG) throw Error('Load jsxgraphcore.js before jsxgraph-gl3d.js');
install(JXG);
