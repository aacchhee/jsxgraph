// Ordinary faces already have their final colours. Give each face its own
// vertices so a shared corner never interpolates between adjacent tiles.
import { GLLayer } from './layer.js';
import { rgb01 } from './glsurface3d.js';
import { faceLayer, releaseFills } from './port.js';

export function batches(JXG, set) {
    const groups = new Map();
    for (const face of set.faces) {
        if (!face.visible || !(face.opacity > 0) || !face.color || face.color === 'none') continue;
        const rgb = rgb01(JXG, face.color);
        if (!rgb) continue;
        const alpha = /^#[0-9a-f]{8}$/i.test(face.color) ? Number.parseInt(face.color.slice(7), 16) / 255 : 1;
        const opacity = Math.min(1, alpha * face.opacity);
        if (!opacity) continue;
        let group = groups.get(opacity);
        if (!group) {
            const mesh = { positions: [], indices: [] };
            const style = { colors: [], lighting: false };
            group = {
                kind: 'surface', version: set.revision, visible: true, opacity,
                mesh: () => mesh, style: () => style
            };
            groups.set(opacity, group);
        }
        const { positions, indices } = group.mesh(), { colors } = group.style();
        const start = positions.length / 3;
        for (const [w, x, y, z] of face.corners) {
            positions.push(x / w, y / w, z / w);
            colors.push(...rgb);
        }
        // The regular surface tiles and convex solid faces share this fan.
        for (let i = 2; i < face.corners.length; i++) indices.push(start, start + i - 1, start + i);
    }
    return Array.from(groups.values());
}

function attach(JXG, view) {
    const layer = GLLayer.of(view), drawn = new Map();
    const remove = (entry) => {
        for (const drawable of entry.items) layer.remove(drawable);
    };

    function draw(sets) {
        const ready = sets && layer.live && !layer.gl.isContextLost();
        const current = new Set();
        if (ready) {
            layer.faceLayer = faceLayer(view);
            for (const set of sets) {
                current.add(set.id);
                const old = drawn.get(set.id);
                if (old?.revision === set.revision) continue;
                if (old) remove(old);
                const items = batches(JXG, set);
                drawn.set(set.id, { revision: set.revision, items });
                for (const item of items) layer.add(item);
            }
        } else {
            delete layer.faceLayer;
        }
        for (const [id, old] of drawn) {
            if (!current.has(id)) {
                remove(old);
                drawn.delete(id);
            }
        }
        return !!ready;
    }

    return {
        api: {},
        render() {
            view.paintFills(draw);
        },
        detach() {
            if (!layer.destroyed) draw(null);
            releaseFills(view);
        }
    };
}

export function registerFills(JXG) {
    JXG.registerView3DExtension('fills', {
        api: 1,
        attach: (view) => attach(JXG, view)
    });
}
