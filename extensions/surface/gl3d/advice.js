import { adviceGeometry, isSvg, projected } from './port.js';

const GRID = 64;
// These are provisional thresholds for visual quality.
const LARGE_FACE_SHARE = 1 / 16;
const MANY_FACES = 400;

const visible = el => el?.visPropCalc?.visible === true;
const opacity = (el, name) => {
    const color = el.evalVisProp(name + 'color');
    return color && color !== 'none' && color !== 'transparent' ? Number(el.evalVisProp(name + 'opacity')) : 0;
};

// Even-odd scan conversion at ray centres. Half-open spans assign a shared
// edge to one tile only. Interpolate depth/w and 1/w for perspective views.
function traceFace(vertices, area, alpha, rays) {
    const first = v => Math.max(0, Math.ceil(v * GRID - 0.5));
    const mix = (x, y, t) => x + (y - x) * t;
    let count = 0;
    const ys = vertices.map(p => p[1]);
    const end = Math.min(GRID, first(Math.max(...ys)));
    for (let row = first(Math.min(...ys)); row < end; row++) {
        const y = (row + 0.5) / GRID, cuts = [];
        let a = vertices[vertices.length - 1];
        for (const b of vertices) {
            if ((a[1] > y) !== (b[1] > y)) {
                const t = (y - a[1]) / (b[1] - a[1]);
                cuts.push([mix(a[0], b[0], t), mix(a[2], b[2], t), mix(a[3], b[3], t)]);
            }
            a = b;
        }
        cuts.sort((u, v) => u[0] - v[0]);
        for (let i = 1; i < cuts.length; i += 2) {
            const l = cuts[i - 1], r = cuts[i];
            for (let col = first(l[0]); col < Math.min(GRID, first(r[0])); col++) {
                const t = ((col + 0.5) / GRID - l[0]) / (r[0] - l[0]);
                const depth = mix(l[1], r[1], t) / mix(l[2], r[2], t);
                rays[row * GRID + col].push({ depth, area, translucent: alpha < 1 });
                count++;
            }
        }
    }
    return count;
}

function overlapsPath(curve, point, rays) {
    let last;
    for (let i = 0; i < curve.dataX?.length; i++) {
        const p = point(curve.dataX[i], curve.dataY[i]);
        if (!p.every(Number.isFinite)) {
            last = null;
            continue;
        }
        if (last) {
            const dx = p[0] - last[0], dy = p[1] - last[1];
            // Clip the segment to the view before walking the sample grid.
            let start = 0, end = 1;
            for (const [a, d] of [[last[0], dx], [last[1], dy]]) {
                if (d) {
                    const s = -a / d, t = (1 - a) / d;
                    start = Math.max(start, Math.min(s, t));
                    end = Math.min(end, Math.max(s, t));
                } else if (a < 0 || a > 1) end = -1;
            }
            if (start <= end) {
                const steps = Math.max(1, Math.ceil(Math.min(1, (end - start) * Math.max(Math.abs(dx), Math.abs(dy))) * GRID * 2));
                for (let j = 0; j <= steps; j++) {
                    const t = start + (end - start) * j / steps;
                    const x = Math.floor((last[0] + dx * t) * GRID);
                    const y = Math.floor((last[1] + dy * t) * GRID);
                    if (x >= 0 && x < GRID && y >= 0 && y < GRID && rays[y * GRID + x].length) return true;
                }
            }
        }
        last = p;
    }
    return false;
}

function layers(rays, inputs) {
    const orders = new Map();
    for (const hits of rays) {
        hits.sort((a, b) => b.depth - a.depth);
        const n = hits.filter(h => h.translucent).length;
        inputs.maxTranslucentLayers = Math.max(n, inputs.maxTranslucentLayers);
        for (let i = 0; i < hits.length; i++) {
            const a = hits[i];
            for (let j = i + 1; j < hits.length; j++) {
                const b = hits[j];
                if (a.area === b.area) continue;
                inputs.overlap = true;
                if (Math.abs(a.depth - b.depth) <= 1e-10 * Math.max(1, Math.abs(a.depth), Math.abs(b.depth))) continue;
                const key = Math.min(a.area, b.area) * inputs.areas + Math.max(a.area, b.area);
                const direction = a.area < b.area ? 1 : 2;
                const [order, translucent] = orders.get(key) || [0, 0];
                orders.set(key, [order | direction, translucent | (a.translucent && b.translucent ? direction : 0)]);
            }
        }
    }
    for (const [order, translucent] of orders.values()) {
        if (translucent === 3) inputs.translucentCrossings++;
        else if (order === 3) inputs.opaqueCrossings++;
    }
}

function inspect(view, inputs) {
    const { elements, point, corners } = adviceGeometry(view);
    const owners = new Map(), paths = [], rays = Array.from({ length: GRID * GRID }, () => []);
    for (const el of elements) {
        if (el.polyhedron?.elType === 'polyhedron3d') owners.set(el.polyhedron, el);
    }
    for (const el of elements) {
        const type = el.elType, shape = projected(el.curve || el);
        if (visible(shape)) {
            if (['sphere3d', 'plane3d', 'circle3d', 'intersectioncircle3d', 'polygon3d'].includes(type) &&
                opacity(shape, 'fill') > 0) inputs.unsupported.push(type);
            if ((type === 'curve3d' || type === 'surface3d' || type === 'functiongraph3d') &&
                shape.evalVisProp('strokewidth') > 0 && opacity(shape, 'stroke') > 0) paths.push(shape);
        }
        if (type !== 'polyhedron3d') continue;
        const owner = owners.get(el);
        if (owner?.elType === 'axisplane3d') continue;
        let used = false;
        for (const face of el.faces) {
            const curve = projected(face);
            if (!visible(curve)) continue;
            const alpha = opacity(curve, 'fill');
            if (!(alpha > 0)) continue;
            const v = corners(face);
            if (v.length < 3 || !v.every(p => p && p.every(Number.isFinite))) continue;
            used = true;
            inputs.faces++;
            const covered = traceFace(v, inputs.areas, alpha, rays);
            inputs.largestFaceShare = Math.max(inputs.largestFaceShare, covered / rays.length);
            const gradient = curve.evalVisProp('gradient');
            if (gradient && gradient !== 'none') inputs.gradient = true;
            if (opacity(curve, 'stroke') > 0) inputs.border = Math.max(inputs.border, Number(curve.evalVisProp('strokewidth')) || 0);
        }
        if (used) {
            inputs.areas++;
            if (owner?.elType === 'plane3d') inputs.unsupported.push('plane3d');
            if (['colormap', 'colorarray'].includes(owner?.evalVisProp('type'))) inputs.mapped = true;
        }
    }
    layers(rays, inputs);
    inputs.pathOverlap = paths.some(path => overlapsPath(path, point, rays));
}

/**
 * Suggest a renderer for ordinary fills in a finished 3D view. Never changes
 * the renderer or the scene. The grid is in view coordinates, independent of
 * the browser window and screen density. Only visible paint counts.
 */
export function suggestRenderer(view, { vectorOnly = false } = {}) {
    const inputs = { svg: isSvg(view.board), vectorOnly };
    const answer = (rule, renderer, reason) => ({ renderer, rule, reason, inputs });
    if (!inputs.svg) return answer(0, 'native', 'the board is not SVG');
    if (vectorOnly) return answer(1, 'native', 'vector output requested');
    Object.assign(inputs, {
        areas: 0, faces: 0, unsupported: [], mapped: false, gradient: false, border: 0,
        rays: GRID * GRID, maxTranslucentLayers: 0, translucentCrossings: 0, opaqueCrossings: 0,
        pathOverlap: false, overlap: false, largestFaceShare: 0
    });
    inspect(view, inputs);
    if (!inputs.areas && !inputs.unsupported.length) return answer(2, 'native', 'no visible fills');
    if (inputs.unsupported.length) return answer(3, 'native', 'no triangles for this type');
    if (inputs.mapped || inputs.gradient || inputs.border > 0.1) return answer(4, 'as written', 'the pictures differ');
    if (inputs.translucentCrossings || inputs.maxTranslucentLayers >= 3)
        return answer(5, 'native', 'translucent layers need at least 10 by 10 cells');
    if (inputs.opaqueCrossings) return answer(6, 'webgl', 'crossing fills need at least 20 steps');
    if (inputs.pathOverlap) return answer(7, 'webgl', 'a path overlaps a fill, use at least 20 steps');
    if (inputs.overlap && inputs.largestFaceShare > LARGE_FACE_SHARE)
        return answer(8, 'webgl', 'large overlapping faces, or use smaller faces');
    if (inputs.faces >= MANY_FACES) return answer(9, 'webgl', 'many filled faces');
    return answer(10, 'native', 'ordinary fills');
}
