/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Install GL3D on the namespace supplied by jsxgraphcore.js.
import { install } from './gl3d/index.js';

const JXG = globalThis.JXG;
if (!JXG) throw Error('Load jsxgraphcore.js before jsxgraph-gl3d.js');
install(JXG);
