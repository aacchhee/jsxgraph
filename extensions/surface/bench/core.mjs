// Upstream diagnostics. Only the core script runs in this page. Count work,
// without patching the source or turning shared-machine timings into a gate.
/* global JXG */
import assert from 'node:assert/strict';
import process from 'node:process';
import { serve, launch, page } from '../test/browser/helpers.js';

const browser = await launch(), server = await serve(process.argv[2]);
try {
    const p = await page(browser);
    await p.setContent('<div id="board" style="width:600px;height:480px;position:relative"></div>');
    await p.addScriptTag({ url: server.url + '/distrib/jsxgraphcore.js' });
    console.log('Core only, Chromium', browser.version(), '600 x 480, DPR 1');
    // Older cores treat unknown types as shaded planes, so opt in explicitly.
    const types = ['default', 'wireframe'];
    if (process.argv.includes('--none')) types.push('none');
    for (const type of types) {
        const result = await p.evaluate((type) => {
            if (JXG.GL3D) throw Error('Expected unextended JSXGraph');
            const board = JXG.JSXGraph.initBoard('board', {
                boundingbox: [-2, 1.6, 2, -1.6], axis: false, grid: false,
                showNavigation: false, showCopyright: false
            });
            const options = { axesPosition: 'none', projection: 'parallel', trackball: { enabled: true } };
            for (const axis of ['x', 'y', 'z']) {
                for (const side of ['Rear', 'Front']) {
                    const name = axis + 'Plane' + side;
                    options[name] = { visible: false };
                    if (type !== 'default') options[name].type = type;
                    if (type === 'wireframe') options[name].mesh3d = { visible: false, stepWidthU: 4, stepWidthV: 4 };
                    for (const other of ['X', 'Y', 'Z']) {
                        if (other.toLowerCase() !== axis) options[name + other + 'Axis'] = { visible: false };
                    }
                }
            }
            const view = board.create('view3d', [[-1, -1], [2, 2], [[-2, 2], [-2, 2], [-2, 2]]], options);
            const P = view.create('point3d', [0.25, 0.5, 0], { withLabel: false });
            const planes = ['x', 'y', 'z'].map((axis) => view.defaultAxes[axis + 'PlaneRear']);
            const faces = planes.flatMap((plane) => plane.polyhedron?.faces ?? []);
            let updates = 0, forwards = 0, faceUpdates = 0;
            board.on('update', () => updates++);
            const original = P.element2D.setAttribute;
            P.element2D.setAttribute = function (...args) {
                forwards++;
                return original.apply(this, args);
            };
            P.setAttribute({ size: 4, strokeColor: 'red', fillOpacity: 0.8 });
            const style = { forwards, updates, size: P.element2D.evalVisProp('size') };
            for (const face of faces) {
                const update = face.update;
                if (typeof update !== 'function') continue;
                face.update = function (...args) {
                    faceUpdates++;
                    return update.apply(this, args);
                };
            }
            // GeometryElement3D forwards style keys before applying a trailing
            // 3D-only attribute. Record both the getter and the drawn sample count.
            const curve = view.create('curve3d', [(t) => [t, t * t, 0], [0, 1]], { numberPointsHigh: 5 });
            updates = 0;
            curve.setAttribute({ strokeColor: '#0077aa', strokeWidth: 3, numberPointsHigh: 9 });
            const curveStyle = { updates, requested: curve.getAttribute('numberPointsHigh'), samples: curve.points.length };
            board.update();
            curveStyle.nextSamples = curve.points.length;
            const observer = new MutationObserver(() => {});
            observer.observe(board.renderer.svgRoot, { attributes: true, subtree: true, attributeOldValue: true });
            function writes(run) {
                observer.takeRecords();
                updates = faceUpdates = 0;
                run();
                const changes = observer.takeRecords();
                const paths = changes.filter((m) => m.attributeName === 'd');
                const samePath = paths.filter((m) => m.oldValue === m.target.getAttribute('d')).length;
                return { updates, faceUpdates, attributes: changes.length, paths: paths.length, samePath };
            }
            const idle = writes(() => board.update());
            const rotate = writes(() => view.setView(view.angles.az + 0.1, view.angles.el));
            // One pointer delta, then a board update while the button is
            // still down. A redraw should not apply the same delta again.
            const el = board.containerObj, r = el.getBoundingClientRect();
            const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
                bubbles: true, pointerType: 'mouse', pointerId: 1, isPrimary: true,
                screenX: x, screenY: 75, clientX: r.left + x, clientY: r.top + 75,
                buttons: type === 'pointerup' ? 0 : 1
            }));
            const angle = () => +view.angles.az.toFixed(7);
            const trackball = [angle()];
            send('pointerdown', 80);
            send('pointermove', 100);
            trackball.push(angle());
            board.update();
            trackball.push(angle());
            send('pointerup', 100);
            const line = board.create('curve', [[0, 1], [0, 1]]);
            line.dataX = [];
            line.dataY = [];
            board.update();
            observer.takeRecords();
            for (let i = 0; i < 5; i++) board.update();
            const empty = {
                points: line.numberPoints, allocated: line.points.length, real: line.isReal,
                path: line.rendNode.getAttribute('d'),
                writes: observer.takeRecords().filter((m) => m.target === line.rendNode && m.attributeName === 'd').length
            };
            observer.disconnect();
            const stats = {
                objects: board.objectsList.length, faces: faces.length,
                visible: planes.map((plane) => plane.evalVisProp('visible')),
                style, curveStyle, idle, rotate, trackball, empty
            };
            board.suspendUpdate();
            updates = 0;
            view.create('polyhedron3d', [
                [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
                [[0, 1, 2], [0, 3, 1], [1, 3, 2], [0, 2, 3]]
            ]);
            stats.nested = { updates, suspended: board.isSuspendedUpdate };
            board.unsuspendUpdate();
            JXG.JSXGraph.freeBoard(board);
            return stats;
        }, type);
        console.log('hidden planes', type, JSON.stringify(result));
        assert.deepEqual(result.visible, [false, false, false]);
        assert.equal(result.style.size, 4);
        assert.ok(result.rotate.updates > 0);
        assert.deepEqual(p.errors, []);
    }
    for (const renderer of ['svg', 'canvas']) {
        const result = await p.evaluate((renderer) => {
            const board = JXG.JSXGraph.initBoard('board', {
                renderer, boundingbox: [-3, 2.4, 3, -2.4], axis: false, grid: false,
                showNavigation: false, showCopyright: false
            });
            const point = board.create('point', [0, 0], { withLabel: false, showInfobox: false });
            const r = board.containerObj.getBoundingClientRect();
            const event = (type, x) => new PointerEvent(type, {
                pointerId: 3, pointerType: 'mouse', isPrimary: true,
                clientX: r.left + x, clientY: r.top + 240, buttons: type === 'pointerup' ? 0 : 1
            });
            board.pointerDownListener(event('pointerdown', 300));
            const calls = { updates: 0, pointPaints: 0, clears: 0 };
            board.on('update', () => calls.updates++);
            const watch = (object, method, name) => {
                const fn = object[method];
                object[method] = function (...args) {
                    calls[name]++;
                    return fn.apply(this, args);
                };
            };
            watch(board.renderer, 'updatePoint', 'pointPaints');
            if (renderer === 'canvas') watch(board.renderer.context, 'clearRect', 'clears');
            board.pointerMoveListener(event('pointermove', 400));
            const move = { ...calls, x: point.X(), y: point.Y() };
            board.pointerUpListener(event('pointerup', 400));
            JXG.JSXGraph.freeBoard(board);
            return move;
        }, renderer);
        console.log(renderer + ' point drag', JSON.stringify(result));
        assert.ok(Math.abs(result.x - 1) < 1e-6 && Math.abs(result.y) < 1e-6);
        assert.deepEqual(p.errors, []);
    }
} finally {
    await browser.close();
    await server.close();
}
