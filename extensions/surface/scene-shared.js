// Displayed box proportions [x, y, z] of the explorer's 3D panel (B9) and of SurfaceScene's
// boxAspect 'box'. The only place this number is written down (checklist 3d).
export const BOX_ASPECT = Object.freeze([1, 1, 0.74]);

// Own keys only: an author string such as 'toString' or 'constructor' (an example name, a
// slider label) must not read Object.prototype.
export function translator(labels = {}) {
    return (s) => (labels && Object.hasOwn(labels, s) && labels[s]) || s;
}
