// Install GL3D on the namespace supplied by jsxgraphcore.js.
import { install } from './gl3d/index.js';

const JXG = globalThis.JXG;
if (!JXG) throw Error('Load jsxgraphcore.js before jsxgraph-gl3d.js');
install(JXG);
