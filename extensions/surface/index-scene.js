import { bindNamespace } from './gl3d/namespace.js';
import { mount } from './scene.js';

const JXG = globalThis.JXG;
if (!JXG?.GL3D?.mesh || !JXG.GL3D.contour)
    throw Error('Load jsxgraphcore.js and jsxgraph-gl3d.js before jsxgraph-scene.js');
bindNamespace(JXG);
// Keep a saved API on its own core if the same modules later install another one.
JXG.SurfaceScene ??= { mount: (root, spec) => mount(root, spec, JXG) };
