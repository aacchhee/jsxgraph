import { discGrid, planeGrid, polygonGrid, sphereGrid } from './fill-grid.js';
import { lowerKeys } from './occlusion.js';
import { xyzOf } from './view-ext.js';

const value = (p) => typeof p === 'function' ? p() : p;
function point(parent) {
    const p = value(parent);
    const q = xyzOf(p?.is3D ? p : Array.from(p, value));
    if (!q || !q.every(Number.isFinite)) throw RangeError('Expected finite 3D coordinates');
    return q;
}

function source(JXG, view, name, parents, attrs) {
    const input = parents.map((p) => typeof p === 'string' ? view.select(p) || p : p);
    if (name === 'glpolygon3d' && input.length === 1 && Array.isArray(input[0])) input.splice(0, 1, ...input[0]);
    const [a, b, c, u, v] = input,
        direction = (p) => point(p?.elType === 'line3d' ? p.vec : p),
        between = (p, q) => q.map((x, i) => x - p[i]),
        range = (r) => r && value(r).map(value);
    let read, build;
    if (name === 'glplane3d') {
        const three = attrs.threepoints || b?.elType === 'point3d' || c?.elType === 'point3d';
        read = () => {
            const p = point(a);
            return [p, three ? between(p, point(b)) : direction(b), three ? between(p, point(c)) : direction(c),
                [range(u), range(v)]];
        };
        build = planeGrid;
    } else if (name === 'glpolygon3d') {
        read = () => [input.map(point)];
        build = polygonGrid;
    } else {
        const sphere = name === 'glsphere3d', r = sphere ? b : c;
        const radius = typeof r === 'string' ? JXG.createFunction(r, view.board) : r;
        read = () => {
            const p = point(a), v = value(radius);
            const size = sphere && (v?.is3D || Array.isArray(v)) ? Math.hypot(...between(p, point(v))) : Math.abs(v);
            if (!Number.isFinite(size)) throw RangeError(name + ': expected a finite radius');
            return sphere ? [p, size] : [p, direction(b), size];
        };
        build = sphere ? sphereGrid : discGrid;
    }

    // Keep the grid object passed to glsurface3d. Its dataKey is evaluated
    // before drawing and depth queries, including queries by earlier elements.
    const grid = {};
    let key;
    function update() {
        const box = view.bbox3D, data = read(), next = String([box, data]);
        if (key !== next) {
            Object.assign(grid, build(box, ...data));
            key = next;
        }
        return key;
    }
    update();
    const dataKey = () => {
        try {
            return update();
        } catch (e) {
            // A drag can temporarily make a polygon cross itself. Do not
            // leave its old fill visible or abort other board updates.
            if (key !== null) {
                JXG.warn(e.message);
                grid.triangles = [];
                key = null;
            }
            return key;
        }
    };
    return { grid, dataKey, input };
}

/**
 * Independent glsurface3d grid creators. Sphere takes centre and radius
 * or two points, circle takes centre, normal and radius, plane takes three
 * points or origin and two directions. Polygon takes a ring of points.
 */
export function registerFills(JXG) {
    for (const name of ['glsphere3d', 'glplane3d', 'glcircle3d', 'glpolygon3d']) {
        JXG.registerElement(name, (board, [view, ...parents], attributes) => {
            const attrs = lowerKeys(attributes), { grid, dataKey, input } = source(JXG, view, name, parents, attrs);
            const el = JXG.elements.glsurface3d(board, [view, grid], {
                ...attrs, datakey: dataKey, fillcolor: attrs.fillcolor ?? attrs.colormap ?? '#2050d0',
                lighting: false, wire: { visible: false }
            }, false, name);
            for (const p of input) if (p?.is3D) p.addChild(el);
            return el;
        });
    }
}
