// Upstream candidate: installs JXG.GL3D (C8). Owner WP3.
//
// install(JXG) is idempotent: a second call (or a second bundle on the same page) returns the
// JXG.GL3D that is already there and changes nothing in JXG. Each successful call binds JXG as this
// bundle's namespace (namespace.js, GLRT-4). Nothing in this module or the modules it imports
// touches JXG, window or document at import time (A1).
//
// Install steps (C8): 1. defaults in JXG.Options; 2. registerElement for glsurface3d, glbox3d,
// polyline3d, contour3d, arrow3d; 3. View3D methods (??=); 4. boxAspect wrappers; 5. creator
// wrappers of point3d, curve3d, line3d, text3d (occlusion) and functiongraph3d,
// parametricsurface3d (renderer: 'webgl').
import { GLLayer, GLBudget } from './layer.js';
import { RAMP, rampColor } from './colors.js';
import * as mesh from './mesh.js';
import * as contour from './contour.js';
import * as projection from './projection.js';
import * as depth from './depth.js';
import * as runs from './runs.js';
import { installViewExtensions, createSurfaceView, toViewAngles, fromViewAngles } from './view-ext.js';
import { occlude, wrapOcclusionCreators } from './occlusion.js';
import { registerGLMesh, GLMESH_DEFAULTS } from './glmesh3d.js';
import { registerGLSurface, GLSURFACE_DEFAULTS } from './glsurface3d.js';
import { registerGLBox, GLBOX_DEFAULTS } from './glbox3d.js';
import { registerPolyline, POLYLINE_DEFAULTS } from './polyline3d.js';
import { registerContour, CONTOUR_DEFAULTS } from './contour3d.js';
import { registerArrow, ARROW_DEFAULTS } from './arrow3d.js';
import { createBoxAxes } from './axes3d.js';
import { bindNamespace } from './namespace.js';

export const VERSION = '0.1.0';

const clone = (o) => JSON.parse(JSON.stringify(o));

function installDefaults(JXG) {
    const O = JXG.Options,
        set = (type, defaults) => {
            if (!O[type]) O[type] = JXG.deepCopy ? JXG.deepCopy(defaults) : clone(defaults);
        };
    set('glsurface3d', GLSURFACE_DEFAULTS);
    set('glmesh3d', GLMESH_DEFAULTS);
    set('glbox3d', GLBOX_DEFAULTS);
    set('polyline3d', POLYLINE_DEFAULTS);
    set('contour3d', CONTOUR_DEFAULTS);
    set('arrow3d', ARROW_DEFAULTS);
    if (O.view3d && !('boxaspect' in O.view3d) && !('boxAspect' in O.view3d)) O.view3d.boxAspect = null;
    if (O.view3d && !('webgllayer' in O.view3d) && !('webglLayer' in O.view3d)) O.view3d.webglLayer = 0;
    for (const type of ['point3d', 'curve3d', 'line3d', 'text3d'])
        if (O[type] && !('occlusion' in O[type])) O[type].occlusion = false;
}

/**
 * Installs the GL3D elements and View3D extensions into JXG and returns JXG.GL3D.
 * @param {object} JXG the JSXGraph namespace (jsxgraphcore.js)
 */
export function install(JXG) {
    if (!JXG) throw Error('GL3D: install(JXG) needs the JSXGraph namespace');
    if (!JXG.View3D || !JXG.GeometryElement3D) throw Error('GL3D: this JSXGraph build has no 3D support');
    if (JXG.GL3D && typeof JXG.GL3D.install === 'function' && JXG.GL3D.version) {
        bindNamespace(JXG);
        return JXG.GL3D;
    }
    installDefaults(JXG);
    registerGLSurface(JXG);
    registerGLMesh(JXG);
    registerGLBox(JXG);
    registerPolyline(JXG);
    registerContour(JXG);
    registerArrow(JXG);
    installViewExtensions(JXG);
    wrapOcclusionCreators(JXG);
    JXG.GL3D = Object.assign(JXG.GL3D && typeof JXG.GL3D === 'object' ? JXG.GL3D : {}, {
        version: VERSION,
        install,
        GLLayer,
        GLBudget,
        createBoxAxes,
        createSurfaceView,
        toViewAngles,
        fromViewAngles,
        occlude,
        ramp: RAMP,
        rampColor,
        mesh,
        contour,
        projection,
        depth,
        runs
    });
    // A failed installation must leave existing callers on the last working core.
    bindNamespace(JXG);
    return JXG.GL3D;
}
