import { bindNamespace } from './gl3d/namespace.js';
import { mount, requireGL3D } from './scene.js';

const JXG = globalThis.JXG;
requireGL3D(JXG);
bindNamespace(JXG);
// Keep a saved API on its own core if the same modules later install another one.
JXG.SurfaceScene ??= { mount: (root, spec) => mount(root, spec, JXG) };
