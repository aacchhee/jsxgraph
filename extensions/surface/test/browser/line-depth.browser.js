/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Compose the actual GL and SVG pixels. A passing test needs a live GL layer.
/* global JXG */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, launch, nextFrame, page } from './helpers.js';

async function open(t, projection, axes = false) {
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser);
    await p.setContent(`<!doctype html><style>
        body{margin:0}#box{position:relative;width:500px;height:500px}
        #swap{position:absolute;left:520px}
        #swap:checked ~ #box .testVector { stroke:rgb(235,0,85) }
        </style><input id="swap" type="checkbox"><div id="box"></div>`);
    for (const name of ['jsxgraphcore', 'jsxgraph-gl3d']) {
        await p.addScriptTag({ path: join(ROOT, 'distrib', name + '.js') });
    }
    await p.evaluate(
        ({ projection, axes }) => {
            const b = JXG.JSXGraph.initBoard('box', {
                boundingbox: [-4, 4, 4, -4],
                showCopyright: false,
                showNavigation: false
            });
            const hiddenPlane = { visible: false, type: 'wireframe' };
            const v = b.create(
                'view3d',
                [
                    [-3, -3],
                    [6, 6],
                    [
                        [-2, 2],
                        [-2, 2],
                        [-2, 2]
                    ]
                ],
                {
                    projection,
                    ...(axes === 'bare' ? {
                        xPlaneRear: hiddenPlane, yPlaneRear: hiddenPlane, zPlaneRear: hiddenPlane,
                        xPlaneFront: hiddenPlane, yPlaneFront: hiddenPlane, zPlaneFront: hiddenPlane
                    } : {}),
                    axesPosition: axes ? 'center' : 'none',
                    webglLines: true,
                    xAxis: { strokeColor: '#0000ff', strokeWidth: 6 }
                }
            );
            const state = (window.scene = { b, v, h: axes ? -0.5 : 0 });
            const r = [-1.8, 1.8];
            state.surface = v.create('glsurface3d', [() => state.h, r, r], {
                resolution: axes === 'bare' ? 60 : 24,
                colorMap: '#ffbb55',
                lighting: false,
                wire: { visible: false },
                dataKey: () => state.h
            });
            state.line = axes
                ? v.defaultAxes.xAxis
                : v.create(
                      'line3d',
                      [
                          [-1.4, 0, -0.8],
                          [1.4, 0, 0.8]
                      ],
                      {
                          strokeColor: '#0000ff',
                          strokeWidth: 6,
                          lastArrow: true,
                          tabindex: 0
                      }
                  );
            state.node = state.line.element2D.rendNode;
            v.setView(0.28, 1.06);
        },
        { projection, axes }
    );
    await p.waitForFunction(() => window.scene.v.glLayer().live);
    await p.evaluate(() => window.scene.b.update());
    await nextFrame(p);
    return p;
}

const blue = [0, 0, 255],
    pink = [235, 0, 85],
    plate = [255, 187, 85];

async function check(t, p, label, probes, target = '#box') {
    const png = await p.locator(target).screenshot();
    const colors = await p.evaluate(
        async ({ data, probes, targetLabel }) => {
            const { v, b } = window.scene;
            if (targetLabel !== 'removed' && !v.glLayer(false)?.live) throw Error('Lost GL frame');
            const img = new Image();
            img.src = 'data:image/png;base64,' + data;
            await img.decode();
            const g = new OffscreenCanvas(500, 500).getContext('2d');
            g.drawImage(img, 0, 0);
            return probes.map(([world]) => {
                const q = v.project3DTo2D(world);
                const x = Math.floor(b.origin.scrCoords[1] + b.unitX * q[1]),
                    y = Math.floor(b.origin.scrCoords[2] - b.unitY * q[2]);
                return [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
            });
        },
        { data: png.toString('base64'), probes, targetLabel: label }
    );
    t.diagnostic(JSON.stringify({ label, colors }));
    for (let i = 0; i < probes.length; i++) {
        const [xyz, expected] = probes[i];
        assert.ok(
            colors[i].every((c, k) => Math.abs(c - expected[k]) <= 16),
            label + ' at ' + xyz + ' got ' + colors[i] + ' expected ' + expected
        );
    }
    assert.deepEqual(p.errors, []);
}

for (const projection of ['parallel', 'central']) {
    test('the plate hides the far part of a crossing vector in ' + projection, async (t) => {
        const p = await open(t, projection);
        const a = [-0.7, 0, -0.4],
            c = [0.7, 0, 0.4];
        await check(t, p, 'crossing', [
            [a, plate],
            [c, blue]
        ]);
        // Use the documented capture path, then inspect the decoded image.
        await p.evaluate(async () => {
            const { b } = window.scene;
            const img = new Image();
            img.id = 'capture';
            img.src = JXG.GL3D.GLLayer.withExportFrames(b, (r) => r.dumpToDataURI());
            await img.decode();
            img.style.cssText = 'position:absolute;top:0;left:520px';
            document.body.appendChild(img);
        });
        await check(
            t,
            p,
            'export',
            [
                [a, plate],
                [c, blue]
            ],
            '#capture'
        );
        await p.evaluate(() => {
            window.scene.node.classList.add('testVector');
            document.querySelector('#swap').checked = true;
        });
        await p.waitForFunction(() => getComputedStyle(window.scene.node).stroke === 'rgb(235, 0, 85)');
        await check(t, p, 'CSS without update', [
            [a, plate],
            [c, pink]
        ]);
        await p.evaluate(() => {
            const { v, node, line } = window.scene;
            if (node !== line.element2D.rendNode) throw Error('replaced line');
            node.classList.remove('testVector');
            window.scene.h = 0.65;
            v.setView(1.22, 1.1);
        });
        await check(t, p, 'turn and raise plate', [
            [a, plate],
            [c, plate]
        ]);
        await p.evaluate(() => {
            window.scene.h = -0.65;
            window.scene.b.update();
        });
        await check(t, p, 'lower plate', [
            [a, blue],
            [c, blue]
        ]);
        await p.evaluate(() => {
            const { b, v, surface } = window.scene;
            window.scene.h = 0;
            b.update();
            v.removeObject(surface);
            b.update();
        });
        await check(t, p, 'removed', [
            [a, blue],
            [c, blue]
        ]);
        assert.equal(await p.locator('clipPath[id$="-gl-depth"]').count(), 0);
    });
}

test('unchanged depth clips keep focus, transitions and the same nodes in their layer', async (t) => {
    const p = await open(t, 'parallel');
    const result = await p.evaluate(async () => {
        const { b, v, node } = window.scene;
        // SVG updates with markers reinsert the line even on a plain board.
        window.scene.line.setAttribute({ lastArrow: false });
        b.update();
        const frame = () => new Promise(requestAnimationFrame);
        node.setAttribute('tabindex', '0');
        node.focus();
        b.fullUpdate();
        b.update();
        await frame();
        const observer = new MutationObserver(() => {});
        observer.observe(b.containerObj, { childList: true, subtree: true });
        b.update();
        const changes = observer.takeRecords().reduce(
            (n, m) => n + m.addedNodes.length + m.removedNodes.length, 0
        );
        observer.disconnect();
        v.setView(0.35, 1.04);
        const focused = document.activeElement === node;
        node.style.transition = 'none';
        node.style.stroke = 'rgb(0, 0, 0)';
        const start = getComputedStyle(node).stroke;
        node.style.transition = 'stroke 60s linear';
        node.style.stroke = 'rgb(250, 0, 0)';
        await frame();
        const before = getComputedStyle(node).stroke;
        b.update();
        return {
            clipped: node.style.clipPath.includes('-gl-depth'),
            changes, focused, start, before, after: getComputedStyle(node).stroke
        };
    });
    t.diagnostic(JSON.stringify(result));
    assert.equal(result.clipped, true);
    assert.equal(result.changes, 0);
    assert.equal(result.focused, true);
    assert.equal(result.start, 'rgb(0, 0, 0)');
    assert.notEqual(result.before, 'rgb(250, 0, 0)');
    assert.notEqual(result.after, 'rgb(250, 0, 0)');
});

test('a clipped segment can be raised explicitly or by starting a drag', async (t) => {
    const p = await open(t, 'parallel');
    const result = await p.evaluate(() => {
        const { b, v, line } = window.scene;
        v.removeObject(line);
        v.setAttribute({ depthOrder: { enabled: false } });
        const lines = [[1.5, 0], [0, 1.5], [1.2, 1.2]].map(([x, y], i) =>
            v.create('line3d', [[-x, -y, -0.75], [x, y, 1.75]], {
                fixed: false, dragToTopOfLayer: true, highlight: false,
                strokeWidth: 8, strokeColor: ['red', 'blue', 'green'][i],
                point1: { visible: false }, point2: { visible: false }
            }).element2D
        );
        b.update();
        const order = () => {
            const all = [...b.renderer.layer[12].querySelectorAll('line')];
            return lines.map((el, i) => [all.indexOf(el.rendNode), i])
                .sort((a, b) => a[0] - b[0]).map((item) => item[1]);
        };
        const before = order();
        lines[0].toTopOfLayer();
        const raised = order();
        // The second line is clear of the crossing and above the plate here.
        const pos = new JXG.Coords(JXG.COORDS_BY_USER, v.project3DTo2D(0, 0.9, 1.25), b);
        const [, x, y] = pos.scrCoords;
        const [drag] = b.initMoveObject(x, y, new MouseEvent('mousedown'), 'mouse');
        b.update();
        return {
            clipped: lines.every((el) => el.rendNode.style.clipPath.includes('-gl-depth')),
            before, raised, selected: drag === lines[1], dragged: order()
        };
    });
    t.diagnostic(JSON.stringify(result));
    assert.deepEqual(result, {
        clipped: true, before: [0, 1, 2], raised: [1, 2, 0], selected: true, dragged: [2, 0, 1]
    });
    await check(t, p, 'dragged crossing', [[[0, 0, 0.5], blue]]);
});

test('a depth-clipped arrow respects rounded corners and stays in its renderer layer', async (t) => {
    const p = await open(t, 'parallel');
    const result = await p.evaluate(() => {
        const { b, v, line } = window.scene;
        v.removeObject(line);
        const defs = b.renderer.defs;
        const rect = defs.querySelector('clipPath[id$="_ClipFull"] rect');
        rect.setAttribute('rx', '250');
        rect.setAttribute('ry', '250');
        const arrow = v.create('line3d', [[1.8, -1.65, -1.8], [-1.8, -1.65, 1.8]], {
            strokeWidth: 6, lastArrow: true
        });
        v.setView(0, Math.PI / 4);
        b.update();
        const node = arrow.element2D.rendNode;
        const inLayer = node.parentNode === b.renderer.layer[12];
        const depth = defs.querySelector('clipPath[id$="-gl-depth"]');
        const clipped = node.style.clipPath.includes('-gl-depth');
        const nestedClip = depth.style.clipPath;
        // The circle of radius 250 crosses x = 400 at y = 50.
        const samples = [49, 51].map((y) => depth.firstElementChild.isPointInFill(new DOMPoint(400, y)));

        v.setAttribute({ webglLines: false });
        b.update();

        return {
            clipped, inLayer, nestedClip, samples,
            restored: node.style.clipPath.includes('_ClipFull'),
            depthRemoved: !depth.isConnected,
            backInLayer: node.parentNode === b.renderer.layer[12]
        };
    });
    assert.deepEqual(result, {
        clipped: true, inLayer: true, nestedClip: '', samples: [false, true],
        restored: true, depthRemoved: true, backInLayer: true
    });
});

test('the exposed stroke and arrowheads of vertical segments and the z axis survive clipping', async (t) => {
    const p = await open(t, 'parallel', 'bare');
    await p.evaluate(() => {
        const { v, b } = window.scene;
        window.scene.h = 0.25;
        v.defaultAxes.zAxis.setAttribute({ strokeColor: '#000000', strokeWidth: 6 });
        v.create('line3d', [[-1, 0, -1.6], [-1, 0, 1.6]], {
            strokeColor: '#0000ff', strokeWidth: 6
        });
        v.create('line3d', [[1, 0, -1.6], [1, 0, 1.6]], {
            strokeColor: '#000000', strokeWidth: 6, lastArrow: true
        });
        v.setView(0, Math.PI / 4);
        b.update();
    });
    // In this view 0.02 in x is about two pixels from the centre of the
    // stroke. The probes 0.09 away are inside the heads but outside the shaft.
    const black = [0, 0, 0];
    await check(t, p, 'vertical clips', [
        [[-0.98, 0, 0.8], blue],
        [[-1, 0, -0.6], plate],
        [[1, 0, 0.8], black],
        [[1.09, 0, 1.2], black],
        [[1, 0, -0.6], plate],
        [[0, 0, 0.8], black],
        [[0.09, 0, 1.6], black]
    ]);
});

test('the centre axis in front of a plate stays visible, including a grazing tie', async (t) => {
    const p = await open(t, 'parallel', true);
    const x = [0.8, 0, 0];
    await check(t, p, 'front axis', [[x, blue]]);
    await p.evaluate(() => {
        window.scene.h = 0.5;
        window.scene.b.update();
    });
    await check(t, p, 'rear axis', [[x, plate]]);
    await p.evaluate(() => {
        window.scene.h = 0;
        window.scene.v.setView(0, 0.12);
    });
    await check(t, p, 'axis on plane', [[x, blue]]);
});

test('parallel silhouette covers half a thick stroke without a centreline jump', async (t) => {
    const p = await open(t, 'parallel');
    await p.evaluate(() => {
        const { v, line, surface } = window.scene;
        v.removeObject(line);
        surface.setData([() => 0, [-1.6, 1.6], [-1.5, 0.6]]);
        v.create(
            'line3d',
            [
                [-1.4, 0, -0.6],
                [1.4, 0, -0.6]
            ],
            { strokeWidth: 8, strokeColor: '#0000ff' }
        );
    });
    for (const step of [-0.001, 0, 0.001]) {
        await p.evaluate((k) => window.scene.v.setView(0, Math.PI / 4 + k), step);
        // One point on each side of the centre, both inside the stroke.
        await check(t, p, 'edge ' + step, [
            [[0, 0, -0.57], plate],
            [[0, 0, -0.63], blue]
        ]);
    }
});


test('three centre axes without the box keep plane geometry and follow preview and release', async (t) => {
    const p = await open(t, 'parallel', 'bare');
    const x = [0.8, 0, 0];
    await check(t, p, 'bare front', [[x, blue]]);
    const counts = await p.evaluate(() => {
        const { v } = window.scene;
        const axes = v.defaultAxes;
        const planes = Object.keys(axes).filter((s) => /Plane(Rear|Front)$/.test(s));
        return [
            Object.keys(axes).filter((s) => /^[xyz]Axis$/.test(s)).sort(),
            planes.length,
            planes.some((s) => axes[s].visPropCalc.visible)
        ];
    });
    assert.deepEqual(counts, [['xAxis', 'yAxis', 'zAxis'], 6, false]);
    for (const [motion, h] of [[true, 0.5], [true, -0.5], [false, 0.5], [false, -0.5]]) {
        const detail = await p.evaluate(([active, z]) => {
            const { b, v } = window.scene;
            const layer = v.glLayer();
            if (layer.motion !== active) layer.setMotion(active);
            window.scene.h = z;
            b.update();
            return layer.drawables[0].mesh().indices.length / 3;
        }, [motion, h]);
        assert.equal(detail, motion ? 2048 : 7200);
        await check(t, p, (motion ? 'preview ' : 'full ') + h, [[x, h > 0 ? plate : blue]]);
    }
    // An unbounded plane still needs the retained box normals to find its four corners.
    const polygon = await p.evaluate(() => {
        const { b, v } = window.scene;
        const sheet = v.create('plane3d', [[0, 0, 0.2], [1, 0, 0], [0, 1, 0]]);
        b.update();
        return [sheet.dataX, sheet.dataY];
    });
    for (const coords of polygon) {
        assert.equal(coords.length, 5);
        assert.ok(coords.every(Number.isFinite));
        assert.equal(coords[0], coords[4]);
    }
});
