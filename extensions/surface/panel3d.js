// 3D panel seam (C10). WP0: a legacy adapter around surface.js. WP6 replaces
// it with a View3D board, glsurface3d and SVG overlays.
import { view } from './surface.js';

export function createSurfacePanel(el, { select, visibility, fmt, movable, camera } = {}) {
    el.append(...['canvas', 'canvas', 'canvas'].map((tag) => document.createElement(tag)));
    // Throws when WebGL 2 is unavailable; the explorer degrades as before.
    const panel = view(el, select, fmt, movable, camera, visibility);
    return {
        load: panel.load,
        overlay: panel.overlay,
        reset: panel.reset,
        camera: panel.camera,
        inspect: () => null,
        destroy: panel.destroy,
        board: null,
        view: null,
        get mode() {
            return 'webgl2';
        }
    };
}

export function orbitKeys() {
    throw Error('not implemented: orbitKeys');
}
