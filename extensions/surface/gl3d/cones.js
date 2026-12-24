import { namespace } from './namespace.js';
import { batches } from './fills.js';

function facesOf(cone) {
    return batches(namespace(), cone.faceSet());
}

// An explicit surface and a native SVG cone otherwise have no common
// depth buffer. Handle opaque, flat faces in the same draw as the sheet.
// Return the original SVG nodes to core when the layer leaves WebGL.
export function syncCones(layer) {
    layer.detachCones?.();
    if (layer.faceLayer !== undefined) return;
    if (!layer.live || !layer._host || layer.gl.isContextLost() ||
        !layer.drawables.some(d => d.kind === 'surface' && d.visible !== false)) return;
    const nodes = new Map(), items = [];
    for (const el of Object.values(layer.view.objects)) {
        if (el.elType !== 'cone3d') continue;
        const faces = facesOf(el);
        if (!faces.length || faces.some(item => item.opacity !== 1)) continue;
        items.push(...faces);
        for (const face of el.faces) {
            const node = face.element2D.rendNode;
            if (node) nodes.set(node, node.style.opacity);
        }
    }
    if (!items.length || items.length + layer.count > 254) return;
    for (const item of items) layer.add(item);
    for (const node of nodes.keys()) node.style.opacity = '0';
    layer.detachCones = () => {
        delete layer.detachCones;
        for (const node of nodes.keys()) node.style.opacity = nodes.get(node);
        for (const item of items) layer.remove(item);
    };
}
