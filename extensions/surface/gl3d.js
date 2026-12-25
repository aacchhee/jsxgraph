/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
/* global JXG */
'use strict';

const byId = (id) => document.getElementById(id);
const boardOptions = {
    boundingbox: [-1.68, 1.62, 1.68, -1.74], axis: false, showCopyright: false,
    pan: {enabled: false}, zoom: {enabled: false}, showNavigation: false
};
const board = JXG.JSXGraph.initBoard('board', boardOptions);
const height = board.create('slider', [[-1.26, -1.49], [0.75, -1.49], [-0.35, -0.125, 0.35]], {
    name: 'h', tabindex: 0, size: 6, digits: 3, fillColor: '#08675e', strokeColor: '#fff',
    baseline: {strokeWidth: 4, strokeColor: '#c4d9d9'},
    highline: {strokeWidth: 4, strokeColor: '#08675e'}, label: {fontSize: 15}
});
board.create('circle', [[0, 0], 1.4], {
    layer: 0, fixed: true, highlight: false, fillColor: '#eef5f4', fillOpacity: 1,
    strokeColor: '#dceae7', strokeWidth: 1, center: {visible: false}
});
const guide = board.create('segment', [[-1.49, 0.54], [1.49, 0.15]], {
    layer: 2, strokeColor: '#dd5926', strokeWidth: 3, fixed: true, highlight: false,
    point1: {visible: false}, point2: {visible: false}
});

function saddle(board, height) {
    const view = JXG.GL3D.createSurfaceView(board, {
        webglLayer: 1, boxAspect: [1, 1, 0.92], navigation: 'view3d', trackball: true
    });
    const f = (x, y) => 0.6 * (x * x - y * y) + height.Value();
    const surface = view.create('glsurface3d', [f, [-1, 1], [-1, 1]], {
        resolution: 64, dataKey: () => height.Value(), colorRange: [-0.78, 0.56]
    });
    const probe = view.create('point3d', [0.4, -0.3, f(0.4, -0.3), surface], {
        name: 'P', tabindex: 0, size: 7, gradient: null, strokeWidth: 2,
        fillColor: '#d64118', strokeColor: 'white',
        label: {fontSize: 18, offset: [9, 14]}
    });
    JXG.GL3D.occlude(probe, {opacity: 0.4});
    const line = view.create('polyline3d', [[[-1, 0, 0], [1, 0, 0]]], {
        strokeWidth: 4, strokeColor: '#102d42', occlusion: {dash: [6, 4], opacity: 0.65}
    });
    return {view, surface, probe, line};
}

const {view, surface, probe, line} = saddle(board, height);
const q = board.create('glider', [1.18, 0.19, guide], {
    name: 'Q', tabindex: 0, size: 6, fillColor: 'white', strokeColor: '#dd5926',
    strokeWidth: 3, label: {fontSize: 17, offset: [9, 14]}
});
byId('code').textContent = saddle.toString();
height.rendNode.setAttribute('aria-label', 'Saddle height');
probe.element2D.rendNode.setAttribute('aria-label', 'Point P');
q.rendNode.setAttribute('aria-label', 'Point Q on the guide');

function readPoint() {
    byId('coords').textContent = '(' + probe.coords.slice(1).map(n => n.toFixed(2)).join(', ') + ')';
}
board.on('update', readPoint);
readPoint();

function order(front) {
    view.setAttribute({webglLayer: front ? 3 : 1});
    const stack = front ? 'Guide and ticks 2 → Surface 3' : 'Surface 1 → Guide and ticks 2';
    byId('order').textContent = 'Disk 0 → ' + stack +
        ' → Dark line 5 → Slider track 7 → Q and h 9 → P 13. HTML labels sit above the board.';
    byId('layer').setAttribute('aria-pressed', front);
    byId('layer').textContent = front ? 'Send surface back' : 'Bring surface forward';
}
order(false);
byId('layer').onclick = () => order(view.evalVisProp('webgllayer') === 1);
byId('reset').onclick = () => {
    const {az, el} = JXG.GL3D.toViewAngles();
    view.bank_slide.setValue(0);
    view.setView(az, el);
};
byId('export').onclick = () => {
    const save = document.createElement('a');
    save.href = board.renderer.dumpToDataURI();
    save.download = 'saddle.svg';
    save.click();
};
byId('print').onclick = () => window.print();

const budget = JXG.GL3D.GLBudget;
const maxContexts = budget.max;
const drawing = view.glLayer();
const modeNames = {
    pending: 'Waiting for view', cpu: 'CPU wireframe', released: 'Snapshot',
    lost: 'Context lost', webgl2: 'WebGL 2', webgl1: 'WebGL 1'
};
function modeLabel(layer) {
    const label = modeNames[layer.mode];
    if (!layer.live) return label;
    const gl = layer.gl, info = gl.getExtension('WEBGL_debug_renderer_info');
    const device = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(device) ? label + ' · software' : label;
}

let lossExtension;
function showMode() {
    const lost = drawing.mode === 'lost';
    if (!lost) lossExtension = drawing.gl?.getExtension('WEBGL_lose_context');
    byId('mode').textContent = modeLabel(drawing);
    byId('opacity').disabled = drawing.mode === 'cpu' || lost;
    byId('cpu').textContent = budget.max ? 'Disable WebGL' : 'Enable WebGL';
    byId('cpu').setAttribute('aria-pressed', !budget.max);
    byId('cpu').disabled = lost || (budget.max && drawing.mode === 'cpu');
    byId('loss').textContent = lost ? 'Restore context' : 'Lose context';
    byId('loss').disabled = !lossExtension;
    byId('status').textContent = lost ? 'P and the dashed line still work. Press Restore context if the wireframe persists.'
        : drawing.mode === 'cpu' ? 'The CPU draws the wireframe and tests depth. Try moving P.'
        : !lossExtension ? 'This browser cannot simulate a context loss here.'
        : 'Disable WebGL for the page, or lose this context. GL3D tries one replacement after a second.';
}
board.on('glmode', showMode);
showMode();
byId('cpu').onclick = () => {
    budget.max = budget.max ? 0 : maxContexts;
    showMode();
};
byId('loss').onclick = () => {
    byId('loss').disabled = true;
    if (drawing.mode === 'lost') lossExtension.restoreContext();
    else lossExtension.loseContext();
};

function smoothDrag(board, view) {
    // Keep depth current without waiting for GPU readback on every move.
    // Begin on movement so an ordinary click still picks at full detail.
    board.containerObj.addEventListener('pointerdown', (down) => {
        if (!down.isPrimary) return;
        const layer = view.glLayer(), drag = new AbortController();
        const options = { capture: true, signal: drag.signal };
        let timer, moving = false;
        function restore() {
            clearTimeout(timer);
            if (!moving || layer.destroyed) return;
            layer.setMotion(false);
            moving = false;
            board.update();
        }
        function finish(event) {
            if (event.pointerId !== undefined && event.pointerId !== down.pointerId) return;
            drag.abort();
            queueMicrotask(restore);
        }
        document.addEventListener('pointermove', (move) => {
            if (move.pointerId !== down.pointerId) return;
            if (!move.buttons) return finish(move);
            if (!layer.previewDepth) {
                moving = true;
                layer.setMotion(true);
            }
            clearTimeout(timer);
            timer = setTimeout(restore, 150);
        }, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            document.addEventListener(type, finish, options);
        }
        window.addEventListener('blur', finish, options);
    }, { capture: true });
}
smoothDrag(board, view);
byId('motion-code').textContent = smoothDrag.toString() + '\n\nsmoothDrag(board, view);';

// Transparency example
byId('opacity').onclick = () => {
    const translucent = surface.evalVisProp('fillopacity') === 1;
    surface.setAttribute(translucent ? {fillOpacity: 0.55, occluder: true} : {fillOpacity: 1, occluder: 'auto'});
    byId('opacity').setAttribute('aria-pressed', translucent);
    byId('opacity').textContent = translucent ? 'Restore opaque surface' : 'Try 55% opacity on the saddle';
    if (translucent) order(true);
    byId('saddle').scrollIntoView();
};

// The native factory returns JXG.Surface3D. Both sample the same lattice. GL splits each cell diagonally.
function comparisonView(id, steps) {
    const b = JXG.JSXGraph.initBoard(id, {...boardOptions, boundingbox: [-1.5, 1.5, 1.5, -1.5]});
    const v = JXG.GL3D.createSurfaceView(b, {boxAspect: [1, 1, 0.92]});
    const data = [(x, y) => 0.6 * (x * x - y * y), [-1, 1], [-1, 1]];
    if (id === 'native') {
        v.create('functiongraph3d', data, {
            type: 'shader', tiling: 'rectangle', stepsU: steps, stepsV: steps,
            polyhedron: {fillOpacity: 1, strokeWidth: 0.5, strokeColor: '#135667',
                shader: {enabled: true, hue: 175, saturation: 54, minLightness: 32, maxLightness: 74}}
        });
    } else {
        v.create('glsurface3d', data, {
            resolution: steps, colorMap: '#36ac9f', wire: {lines: steps, strength: 0.36}
        });
    }
    return v;
}

const grid = byId('grid');
let nativeView, glView, compareLayer;

function backend() {
    byId('backend').textContent = modeLabel(compareLayer);
}

function setGrid() {
    const steps = Number(grid.value);
    // The SVG surface builds its faces at creation. Start both views at the same angle.
    if (nativeView) JXG.JSXGraph.freeBoard(nativeView.board);
    if (glView) JXG.JSXGraph.freeBoard(glView.board);
    nativeView = comparisonView('native', steps);
    glView = comparisonView('gl', steps);
    compareLayer = glView.glLayer();
    glView.board.on('glmode', backend);
    backend();
    byId('faces').textContent = steps * steps;
    byId('triangles').textContent = 2 * steps * steps;
    byId('native-time').textContent = byId('gl-time').textContent = '';
    byId('results').textContent = 'Run the measurement on this device.';
}
grid.onchange = setGrid;
setGrid();

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
async function trial(v, step) {
    const angle = Math.PI + 0.55 + step * 2 * Math.PI / 30;
    const start = performance.now();
    v.setView(angle % (2 * Math.PI), 0.52);
    const work = performance.now() - start;
    await nextFrame();
    return [work, performance.now() - start];
}
function summary(times) {
    const median = k => {
        const values = times.map(t => t[k]).sort((a, b) => a - b);
        return ((values[14] + values[15]) / 2).toFixed(2);
    };
    return median(0) + ' ms update · ' + median(1) + ' ms to next frame';
}
byId('measure').onclick = async () => {
    const run = byId('measure'), results = byId('results');
    run.disabled = grid.disabled = true;
    document.querySelector('.twins').scrollIntoView({block: 'center'});
    byId('native-time').textContent = byId('gl-time').textContent = '';
    results.textContent = 'Warming up both views…';
    try {
        await nextFrame();
        await nextFrame();
        const mode = compareLayer.mode;
        const width = glView.board.canvasWidth, ratio = devicePixelRatio;
        const views = [nativeView, glView], samples = [[], []];
        for (let step = -4; step <= 30; step++) {
            if (step > 0) results.textContent = 'Measuring turn ' + step + ' of 30…';
            for (const i of step % 2 ? [0, 1] : [1, 0]) {
                const time = await trial(views[i], step);
                if (step > 0) samples[i].push(time);
                if (compareLayer.mode !== mode || mode === 'pending' || mode === 'released' ||
                    glView.board.canvasWidth !== width || devicePixelRatio !== ratio || document.hidden) {
                    results.textContent = 'Keep both drawings visible and run again with a stable rendering mode.';
                    return;
                }
            }
        }
        byId('native-time').textContent = summary(samples[0]);
        byId('gl-time').textContent = summary(samples[1]);
        results.textContent = 'Medians of 30 turns · ' + grid.selectedOptions[0].text + ' grid · ' + modeLabel(compareLayer) + ' · ' +
            glView.board.canvasWidth + ' × ' + glView.board.canvasHeight + ' CSS pixels per board · pixel ratio ' + devicePixelRatio;
    } finally {
        run.disabled = grid.disabled = false;
    }
};
