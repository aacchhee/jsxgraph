// Self-contained scenes, also used by the browser regression and the report.
export function example(board, rule) {
    const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]]);
    const square = (height = 0, slope = 0, alpha = 1, border = 0) => {
        const corners = [[-1.65, -1.65], [1.65, -1.65], [1.65, 1.65], [-1.65, 1.65]];
        return view.create('polyhedron3d', [
            corners.map(([x, y]) => [x, y, height + x * slope]), [[0, 1, 2, 3]]
        ], { fillColorArray: ['#1a86b3'], fillOpacity: alpha, strokeWidth: border });
    };
    switch (rule) {
        case 0:
        case 1:
        case 2:
            break; // The board or vector request takes precedence over an empty view.
        case 3:
            view.create('sphere3d', [[0, 0, 0], 1], { fillColor: '#125fa4' });
            break;
        case 4:
            square(0, 0, 1, 2);
            break;
        case 5:
        case 6:
            square(0, 0.09, 0.6);
            square(0, -0.09, rule === 5 ? 0.6 : 1);
            break;
        case 7:
            square();
            view.create('curve3d', [(x) => x, () => 0, () => 0, [-1, 1]]);
            break;
        case 8:
            square(0.03);
            square(-0.03);
            break;
        case 9:
            view.create('functiongraph3d', [() => 0, [-1, 1], [-1, 1]], {
                type: 'shader', tiling: 'rectangle', stepsU: 20, stepsV: 20,
                polyhedron: { strokeWidth: 0, fillOpacity: 1 }
            });
            break;
        case 10:
            square();
            break;
        default:
            throw Error('Unknown fixture');
    }
    board.update();
    return view;
}

// Distinguish layer count from crossing and check the actual face paint.
export function variants(board, name) {
    const r = [-1.2, 1.2];
    const attrs = { type: 'shader', stepsU: 5, stepsV: 5, polyhedron: { strokeWidth: 0.1, fillOpacity: 1 } };
    const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]], {
        projection: name === 'perspective' ? 'central' : 'parallel'
    });
    const add = (z = 0, style = attrs) =>
        view.create('functiongraph3d', [typeof z === 'function' ? z : () => z, r, r], style);
    const origin = [0, 0, 0];
    switch (name) {
        case 'layers':
            for (const z of [0, 0.05, 0.1]) add(z, { ...attrs, polyhedron: { strokeWidth: 0, fillOpacity: 0.8 } });
            break;
        case 'hidden':
            add().setAttribute({ visible: false });
            break;
        case 'clear':
            add(0, { ...attrs, polyhedron: { fillOpacity: 0 } });
            break;
        case 'circle':
        case 'disk':
            add();
            view.create('circle3d', [origin, [0, 0, 1], 0.8], name === 'disk' ? { fillColor: '#ff1234' } : {});
            break;
        case 'plane':
            view.create('plane3d', [origin, [1, 0, 0], [0, 1, 0], r, r], attrs);
            break;
        case 'polygon':
            view.create('polygon3d', [origin, [1, 0, 0], [0, 1, 0]], { fillColor: '#ff1234' });
            break;
        case 'colormap':
        case 'colorarray':
            add(0, { ...attrs, type: name });
            break;
        case 'gradient':
            add(0, { ...attrs, polyhedron: { gradient: 'linear', strokeWidth: 0 } });
            break;
        case 'wire':
            add();
            add(0, { type: 'wireframe' });
            break;
        case 'perspective':
            add(x => x * 0.15);
            add(x => -x * 0.15);
            break;
        case 'separate':
            add();
            view.create('curve3d', [x => x, () => 20, () => 0, r]);
            break;
        case 'coincident':
            add();
            add();
            break;
        case 'thin':
            add();
            break;
        default:
            throw Error('Unknown variant');
    }
    view.setView(0.7, 0.6);
    board.update();
    return view;
}
