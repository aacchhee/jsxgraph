// Track function identity on the same objects. A board can install its own
// functions during construction, including ones that shadow prototype methods.
const { chromium } = require('playwright');
const path = require('node:path');

async function inventory(root) {
    const browser = await chromium.launch({
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        executablePath: process.env.CHROMIUM
    });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route('**/*', (route) => route.abort());
        await page.setContent('<!doctype html><div id="box" style="width:500px;height:500px"></div>');
        const add = (name) => page.addScriptTag({ path: path.join(root, 'distrib', name + '.js') });
        await add('jsxgraphcore');
        await page.evaluate(() => {
            const b = JXG.JSXGraph.initBoard('box', { boundingbox: [-8, 8, 8, -8], axis: false });
            const r = [-2, 2],
                o = [0, 0, 0],
                x = [1, 0, 0],
                y = [0, 1, 0],
                z = [0, 0, 1];
            const v = b.create('view3d', [
                [-6, -3],
                [8, 8],
                [r, r, r]
            ]);
            const objects = { board: b, renderer: b.renderer, view: v, axes3d: v.defaultAxes };
            const make = (kind, parents, attrs) => (objects[kind] = v.create(kind, parents, attrs));
            b.suspendUpdate();
            make('point3d', o);
            make('line3d', [x, y]);
            make('text3d', [z, 'sample']);
            make('curve3d', [Math.sin, Math.cos, (t) => t, r]);
            make('circle3d', [x, z, 1]);
            const sphere = make('sphere3d', [o, 1]);
            const plane = make('plane3d', [o, x, y, r, r]);
            make('polygon3d', [o, x, y]);
            const poly = make('polyhedron3d', [
                [o, x, y, z],
                [
                    [0, 1, 2],
                    [0, 1, 3],
                    [1, 2, 3],
                    [0, 2, 3]
                ]
            ]);
            objects.face3d = poly.faces[0];
            make('parametricsurface3d', [(u) => u, (u, w) => w, (u, w) => u * w, r, r], {
                stepsU: 3,
                stepsV: 3
            });
            make('functiongraph3d', [(u, w) => u * w, r, r], { type: 'shader', stepsU: 3, stepsV: 3 });
            make('intersection3d', [plane, sphere]);
            make('intersectionline3d', [plane, v.create('plane3d', [o, x, z])]);
            make('intersectioncircle3d', [sphere, v.create('sphere3d', [x, 1])]);
            make('vectorfield3d', [(a, b, c) => [b, c, a], [-1, 2, 1], [-1, 2, 1], [-1, 2, 1]]);
            make('axis3d', [o, x]);
            make('ticks3d', [o, x, 1, y]);
            make('mesh3d', [() => [1, 0, 0, 0], () => x, () => y, r, r]);
            b.unsuspendUpdate();

            function snapshot() {
                const functions = new Map(),
                    prototypes = new Map(),
                    inheritedFrom = new Map();
                function scan(label, target, inherited) {
                    if (!target) throw Error('Missing object ' + label);
                    const seen = new Set();
                    for (
                        let obj = target;
                        obj && obj !== Object.prototype;
                        obj = inherited ? Object.getPrototypeOf(obj) : null
                    ) {
                        for (const key of Object.getOwnPropertyNames(obj)) {
                            if (seen.has(key)) continue;
                            seen.add(key);
                            const d = Object.getOwnPropertyDescriptor(obj, key);
                            if (typeof d.value !== 'function') continue;
                            const name = label + '.' + key;
                            functions.set(name, d.value);
                            if (obj !== target && prototypes.has(obj)) {
                                inheritedFrom.set(name, prototypes.get(obj) + '.' + key);
                            }
                        }
                    }
                }
                scan('JXG', JXG);
                for (const [key, value] of Object.entries(JXG)) {
                    if (typeof value === 'function' && value.prototype) {
                        prototypes.set(value.prototype, key + '.prototype');
                        scan(key + '.prototype', value.prototype);
                    }
                }
                for (const [key, entry] of Object.entries(JXG.elements)) {
                    functions.set('elements.' + key, entry.creator || entry);
                }
                for (const [key, obj] of Object.entries(objects)) scan(key, obj, true);
                return { functions, inheritedFrom };
            }
            let previous = snapshot();
            window.check = () => {
                const current = snapshot(),
                    replaced = [],
                    added = [];
                const inherited = [];
                for (const [key, f] of previous.functions) {
                    if (current.functions.get(key) === f) continue;
                    // Count a change on the prototype once, but retain the instance trace.
                    const owner = current.inheritedFrom.get(key);
                    if (owner && owner === previous.inheritedFrom.get(key)) inherited.push(key);
                    else replaced.push(key);
                }
                for (const key of current.functions.keys())
                    if (!previous.functions.has(key)) added.push(key);
                previous = current;
                return { replaced: replaced.sort(), inherited: inherited.sort(), added: added.sort() };
            };
            window.subjects = objects;
        });
        await add('jsxgraph-gl3d');
        const report = await page.evaluate(() => {
            const load = window.check(),
                { board, view: v, point3d } = window.subjects;
            const s = v.create('glsurface3d', [(u, w) => Math.sin(u * w), [-2, 2], [-2, 2]], {
                resolution: 8
            });
            v.create('glbox3d', []);
            v.create('polyline3d', [
                [
                    [0, 0, 0],
                    [1, 1, 1]
                ]
            ]);
            v.create('contour3d', [s], { levels: [0] });
            v.create('arrow3d', [
                [0, 0, 0],
                [1, 0, 1]
            ]);
            board.update();
            const run = window.check();
            const projection = point3d.element2D;
            const guard = projection.setAttribute;
            JXG.GL3D.occlude(point3d, {});
            const guarded = projection.setAttribute !== guard;
            const explicit = window.check();
            if (guarded) explicit.replaced.push('point3d.element2D.setAttribute');
            return { objects: Object.keys(window.subjects), load, run, explicit };
        });
        await add('jsxgraph-scene');
        report.scene = await page.evaluate(() => {
            // Snapshot the actual board and view as they enter the scene. Separate
            // changes to these fresh instances from those on the first GL3D board.
            const root = document.body.appendChild(document.createElement('div'));
            root.style.cssText = 'width:500px;height:500px';
            const gl = JXG.GL3D;
            const create = gl.createSurfaceView;
            let scene;
            gl.createSurfaceView = function (board, ...args) {
                const view = create.call(this, board, ...args);
                Object.assign(window.subjects, {
                    sceneView: view,
                    sceneBoard: board,
                    sceneRenderer: board.renderer
                });
                window.check();
                return view;
            };
            try {
                scene = JXG.SurfaceScene.mount(root, {
                    objects: [{ id: 'S', type: 'graph', z: 'x*y' }]
                });
                if (scene.view !== window.subjects.sceneView || scene.board !== window.subjects.sceneBoard)
                    throw Error('Scene view and board not observed');
                return window.check();
            } finally {
                gl.createSurfaceView = create;
                scene?.destroy();
                root.remove();
            }
        });
        if (errors.length) throw Error(errors.join('\n'));
        return report;
    } finally {
        await browser.close();
    }
}

module.exports = inventory;
if (require.main === module)
    inventory(process.argv[2]).then((r) => console.log(JSON.stringify(r, null, 2)));
