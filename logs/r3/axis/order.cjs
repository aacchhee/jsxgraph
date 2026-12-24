/**
 * Offline evidence for the ordinary-fill comparison. Read the two existing
 * distributions and saved logs. No code or input in a worktree is changed.
 * The headless boards provide geometry only. RGB comes from the original runs.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const logs = path.resolve(__dirname, '..');
const builds = process.argv.slice(2);
if (builds.length !== 2) throw Error('Pass paths to the native and hooks checkouts, in that order.');
function lines(file) {
    return fs.readFileSync(path.join(logs, file), 'utf8').split('\n');
}

function geometry(JXG, cameras) {
    const board = JXG.JSXGraph.initBoard(null, {
        renderer: 'no', boundingbox: [-4, 4, 4, -4],
        showCopyright: false, showNavigation: false
    });
    const view = board.create('view3d', [[-3, -3], [6, 6], [[-2, 2], [-2, 2], [-2, 2]]],
                              {fills: 'native'});
    const r = [-1.5, 1.5];
    const area = view.create('functiongraph3d', [(x, y) => x * y / 4, r, r], {
        type: 'shader', tiling: 'rectangle', stepsU: 4, stepsV: 3,
        polyhedron: {fillOpacity: 1, strokeWidth: 0}
    }).polyhedron;
    const axis = view.defaultAxes.xAxis;

    function screen(world) {
        const q = view.project3DTo2D(world);
        return [board.origin.scrCoords[1] + board.unitX * q[1],
                board.origin.scrCoords[2] - board.unitY * q[2]];
    }

    console.log('Geometry from the built core with renderer "no"');
    console.log('  x-axis', axis.endpoints.map(p => [p.X(), p.Y(), p.Z()]),
                'stroke', axis.element2D.evalVisProp('strokecolor'),
                'width', axis.element2D.evalVisProp('strokewidth'));
    for (const camera of cameras) {
        view.setView(...camera);
        board.update();
        const rows = area.faceSet().faces;
        const walls = ['x', 'y', 'z'].map(name =>
            view.defaultAxes[name + 'PlaneRear'].polyhedron.faceSet().faces.filter(f => f.visible).length);
        const targets = [area.faces[6], axis, area.faces[7]].sort(view.compareDepth.bind(view));
        console.log('  camera', camera, 'visible rear wall tiles', walls);
        console.log('    ascending order', targets.map(el =>
            (el === axis ? 'x-axis' : 'face ' + el.faceNumber) + ' (' + el.zIndex.toFixed(9) +
            ', layer ' + el.element2D.evalVisProp('layer') + ')').join(' < '));
        for (const number of [6, 7]) {
            const face = rows[number];
            const c = [1, 0, 0, 0];
            for (const corner of face.corners) {
                for (let k = 1; k <= 3; k++) c[k] += corner[k] / face.corners.length;
            }
            const pixel = screen(c);
            console.log('    face', number, 'opacity', face.opacity, 'centre', c.slice(1),
                        'projected', pixel.map(v => +v.toFixed(3)), 'sample', pixel.map(Math.floor));
        }
    }
}

for (const variant of ['native', 'hooks']) {
    const dir = path.resolve(builds[variant === 'native' ? 0 : 1]);
    console.log(variant);
    for (const bundle of ['jsxgraphcore.js', 'jsxgraph-gl3d.js']) {
        const bytes = fs.readFileSync(path.join(dir, 'distrib', bundle));
        console.log(' ', bundle, 'sha256', crypto.createHash('sha256').update(bytes).digest('hex'));
    }

    const file = variant + '-final-pixels.txt';
    const rows = lines(file).filter(line => line.includes('{"kind":'))
                            .map(line => JSON.parse(line.slice(line.indexOf('{'))));
    const measured = rows.filter(r => r.axes);
    const samples = measured.flatMap(r => r.differences);
    console.log('Original browser data', file, 'modes', [...new Set(measured.map(r => r.mode))],
                'within 16', samples.filter(x => x <= 16).length, 'of', samples.length,
                'max', Math.max(...samples));
    const graph = measured.filter(r => r.kind === 'graph');
    for (const m of graph) {
        const diagnostic = rows.find(r => !r.axes && r.kind === 'graph' &&
            String(r.camera) === String(m.camera));
        console.log('  camera', m.camera);
        for (const n of [6, 7]) {
            const noLine = diagnostic.gl[n];
            const delta = Math.max(...noLine.map((v, k) => Math.abs(v - m.svg[n][k])));
            console.log('    face', n, 'SVG', m.svg[n], 'WebGL', m.gl[n],
                        'difference', m.differences[n], 'bare fill RGB', noLine,
                        'difference if the line is fully covered', delta);
        }
    }
    const cameras = graph.map(r => r.camera).concat([[0.9, 1], [5, 1]]);
    geometry(require(path.join(dir, 'distrib/jsxgraphcore.js')), cameras);
    console.log();
}

console.log('Original hit probe (may omit antialiased strokes)');
for (const line of lines('r2-probe.txt').filter(v => v.startsWith('native ['))) {
    for (const {x, y, nodes, face} of JSON.parse(line.slice(7))) {
        console.log('  face', face.number, 'at', [x, y],
                    nodes.map(n => n[5] + ' ' + n[6]).join(' < '));
    }
}
