import { bindNamespace } from './gl3d/namespace.js';
import { mount } from './scene.js';

const JXG = globalThis.JXG;
if (!JXG?.GL3D?.mesh || !JXG.GL3D.contour)
    throw Error('Load jsxgraphcore.js and jsxgraph-gl3d.js before jsxgraph-scene.js');
bindNamespace(JXG);
JXG.SurfaceScene ??= { mount };
