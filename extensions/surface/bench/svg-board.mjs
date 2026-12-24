// Compare two unextended core bundles. Include SVG layout in the timed loop.
// No WebGL, profiler hooks, screenshot cost or pass/fail timing thresholds.
/* global JXG */
import assert from 'node:assert/strict';
import process from 'node:process';
import { launch, nextFrame, page } from '../test/browser/helpers.js';

const batches = {
    traces: 20, vary: 14, short: 450, points: 24, moving: 19, text: 55,
    depth: 6, orbit: 6, cloud: 9, turn: 9
};

function setup(task) {
    const board = JXG.JSXGraph.initBoard('box', {
        renderer: 'svg', axis: false, grid: false, registerEvents: false,
        showNavigation: false, showCopyright: false, resize: { enabled: false },
        boundingbox: [-5, 5, 5, -5]
    });
    const options = { fixed: true, withLabel: false, name: '', highlight: false };
    let t = 0, change;
    board.suspendUpdate();
    if (['traces', 'vary', 'short'].includes(task)) {
        const length = task === 'short' ? 4 : 501;
        const curves = [];
        for (let i = 0; i < 16; i++) {
            const x = Array.from({ length }, (_, k) => 9 * k / (length - 1) - 4.5);
            const y = x.map(u => Math.sin(u * 1.5 + i / 4) + (i - 7.5) / 3);
            curves.push(board.create('curve', [x, y], { ...options, strokeWidth: 1 }).dataY);
        }
        board.create('point', [() => Math.sin(t), () => Math.cos(t)], options);
        if (task === 'vary') {
            change = () => {
                for (const y of curves) {
                    for (let j = 0; j < y.length; j++) y[j] += 0.001 * Math.sin(t + j);
                }
            };
        }
    } else if (task === 'text') {
        for (let i = 0; i < 130; i++) {
            board.create('text', [
                () => -4.6 + (i % 13) * 0.74 + 0.12 * Math.sin(t),
                () => -4 + Math.floor(i / 13) * 0.8 + 0.2 * Math.cos(t), 'P' + i
            ], { ...options, display: 'internal', fontSize: 12, parse: false });
        }
    } else if (task === 'points' || task === 'moving') {
        for (let i = 0; i < 400; i++) {
            const x = (i % 20) * 0.44 - 4.2, y = Math.floor(i / 20) * 0.44 - 4.2;
            const move = i === 0 || task === 'moving';
            board.create('point', move
                ? [() => x + 0.07 * Math.sin(t), () => y + 0.06 * Math.cos(t)]
                : [x, y], options);
        }
    } else {
        const cloud = task === 'cloud' || task === 'turn';
        const viewOptions = { axesPosition: 'none', depthOrder: { enabled: true, layers: [12, 13] } };
        if (cloud) {
            for (const axis of ['x', 'y', 'z']) {
                for (const side of ['Front', 'Rear']) {
                    viewOptions[axis + 'Plane' + side] = {
                        type: 'wireframe', visible: false,
                        mesh3d: { visible: false, stepWidthU: 4, stepWidthV: 4 }
                    };
                }
            }
        }
        const view = board.create('view3d', [
            [-4, -4], [8, 8], [[-2, 2], [-2, 2], [-2, 2]]
        ], viewOptions);
        const cols = cloud ? 16 : 10, gap = cloud ? 0.21 : 0.36;
        for (let i = 0; i < (cloud ? 250 : 100); i++) {
            const x = (i % cols) * gap - 1.6, y = Math.floor(i / cols) * gap - 1.6;
            const z = () => Math.sin(x * 2 + y) + (cloud || !i ? 0.02 * Math.cos(t) : 0);
            view.create('point3d', [x, y, z], { ...options, layer: 12 });
        }
        if (task === 'orbit' || task === 'turn') {
            change = () => view.az_slide.setValue(1 + (cloud ? 2 : 0.02) * t);
        }
    }
    board.unsuspendUpdate();
    window.measure = (steps, layout = true) => {
        const start = performance.now();
        for (let i = 0; i < steps; i++) {
            t += 0.011;
            if (change) change();
            board.update();
            if (layout) board.renderer.svgRoot.getBBox();
        }
        return (performance.now() - start) / steps;
    };
    window.measure(6, false);
}

function median(a) {
    const b = a.slice().sort((x, y) => x - y);
    return (b[5] + b[6]) / 2;
}

async function compare(browser, paths, task) {
    const n = batches[task], samples = [[], []], pages = [];
    for (const path of paths) {
        const p = await page(browser, undefined, { viewport: { width: 1280, height: 940 } });
        pages.push(p);
        await p.setContent('<!doctype html><div style="position:relative;width:640px;height:520px" id="box"></div>');
        await p.addScriptTag({ path });
        await p.evaluate(setup, task);
        await p.evaluate(steps => window.measure(steps), 2 * n);
        await p.waitForTimeout(70);
    }
    for (let i = 0; i < 12; i++) {
        for (const j of i % 2 ? [1, 0] : [0, 1]) {
            samples[j].push(await pages[j].evaluate(steps => window.measure(steps), n));
            await pages[j].waitForTimeout(25);
        }
    }
    const [before, after] = samples.map(median), wins = samples[1].filter((ms, i) => ms < samples[0][i]).length;
    console.log(task, before.toFixed(3), after.toFixed(3), `ms per update, second build faster in ${wins} of 12 pairs`);
    console.log('  pairs in measured order', samples[0].map((ms, i) => ms.toFixed(2) + '/' + samples[1][i].toFixed(2)).join(' '));

    // Compare final rendered boards after outstanding timers and paint have settled.
    // Repaint them completely: partial repaints of one build can differ in a few pixels.
    const images = [];
    for (const p of pages) {
        await nextFrame(p);
        await p.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)));
        for (const display of ['none', 'block']) {
            await p.evaluate(value => { document.getElementById('box').style.display = value; }, display);
            await nextFrame(p);
        }
        images.push(await p.locator('#box').screenshot());
        assert.deepEqual(p.errors, []);
        await p.context().close();
    }
    assert.ok(images[0].equals(images[1]), task + ' produced different final pixels');
}

const [before, after, ...tasks] = process.argv.slice(2);
assert.ok(before && after, 'Usage: node svg-board.mjs BEFORE.js AFTER.js [task ...]');
const browser = await launch();
try {
    console.log('Chromium', browser.version(), 'median of 12 alternating batches, 640 × 520 SVG');
    for (const task of tasks.length ? tasks : Object.keys(batches)) {
        assert.ok(Object.hasOwn(batches, task), 'Unknown workload ' + task);
        await compare(browser, [before, after], task);
    }
} finally {
    await browser.close();
}
