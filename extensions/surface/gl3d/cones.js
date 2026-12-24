import { namespace } from './namespace.js';
import { rgb01 } from './glsurface3d.js';

// Copy each face separately to keep neighbouring solid colours distinct.
function facesOf(cone) {
    const mesh = { positions: [], indices: [] };
    const style = { colors: [], lighting: false };
    for (const face of cone.faces) {
        const curve = face.element2D;
        if (!curve.visPropCalc.visible) continue;
        const rgb = rgb01(namespace(), curve.evalVisProp('fillcolor'));
        if (!rgb || curve.evalVisProp('fillopacity') !== 1) return [];
        const ring = cone.def.faces[face.faceNumber];
        const start = mesh.positions.length / 3;
        for (const id of ring) {
            const [w, x, y, z] = cone.def.coords[id];
            mesh.positions.push(x / w, y / w, z / w);
            style.colors.push(...rgb);
        }
        for (let i = 2; i < ring.length; i++) mesh.indices.push(start, start + i - 1, start + i);
    }
    return mesh.indices.length ? [{
        kind: 'surface', version: 1, visible: true, opacity: 1,
        mesh: () => mesh, style: () => style
    }] : [];
}

// An explicit surface and a native SVG cone otherwise have no common
// depth buffer. Handle opaque, flat faces in the same draw as the sheet.
// Return the original SVG nodes to core when the layer leaves WebGL.
export function syncCones(layer) {
    layer.detachCones?.();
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
