import { PNG } from './png.mjs';
import { writeFileSync } from 'node:fs';
import { launch, engine, out, page } from './browser.mjs';
import assert from 'node:assert/strict';

const br = await launch();
const styles = {
    colorarray: { type: 'colorarray' },
    colormap: { type: 'colormap', colormap: { min: [-1.5, 240], max: [1.5, 0], s: 0.5, v: 0.9 } },
    zindex: { type: 'shader', polyhedron: { shader: { type: 'zindex' } } }
};
for (const type of [1, 2, 3])
    styles['angle-' + type] = {
        type: 'shader',
        polyhedron: { shader: { type: 'angle', light: { type, az: 30, el: 40, bank: 0, dir: 0 } } }
    };
const failures = [];
console.log(engine, br.version());
console.log('style opacity mode pixels same-attrs(%>2 %>16 max mean) face-colours(%>2 %>16 max mean)');
for (const [name, st] of Object.entries(styles))
    for (const op of [1, 0.8]) {
        if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
        const shots = [],
            info = {};
        for (const side of ['svg', 'same', 'faces']) {
            const { p, close } = await page(br);
            const r = await p.evaluate(
                async ({ side, st, op, rec }) => {
                    const f = (x, y) => Math.sin(x) * Math.cos(0.7 * y),
                        off = { visible: false },
                        ax = {},
                        sl = (v) => ({ slider: { visible: false, start: v } }),
                        n = 8;
                    for (const s of ['Rear', 'Front']) for (const c of 'xyz') ax[c + 'Plane' + s] = off;
                    for (const a of [
                        'xPlaneRearYAxis',
                        'xPlaneRearZAxis',
                        'yPlaneRearXAxis',
                        'yPlaneRearZAxis',
                        'zPlaneRearXAxis',
                        'zPlaneRearYAxis'
                    ])
                        ax[a] = off;
                    ax.axesPosition = 'none';
                    const board = JXG.JSXGraph.initBoard('box', {
                            boundingbox: [-5, 5, 5, -5],
                            axis: false,
                            showNavigation: false,
                            showCopyright: false
                        }),
                        view = board.create(
                            'view3d',
                            [
                                [-4, -4],
                                [8, 8],
                                [
                                    [-3, 3],
                                    [-3, 3],
                                    [-3, 3]
                                ]
                            ],
                            {
                                projection: 'parallel',
                                az: sl(0.9),
                                el: sl(0.9),
                                bank: { slider: { visible: false } },
                                ...ax
                            }
                        );
                    const at = JXG.deepCopy ? JXG.deepCopy(st) : JSON.parse(JSON.stringify(st));
                    Object.assign(at, { tiling: 'rectangle', stepsU: n, stepsV: n });
                    at.polyhedron = { ...(at.polyhedron || {}), fillOpacity: op };
                    let s = null,
                        data = null;
                    if (side !== 'faces')
                        s = view.create(
                            'functiongraph3d',
                            [f, [-2.5, 2.5], [-2.5, 2.5]],
                            side === 'same' ? { ...at, renderer: 'webgl' } : at
                        );
                    board.fullUpdate();
                    if (side === 'faces') {
                        const D = rec;
                        let i = 0;
                        view.create(
                            'glsurface3d',
                            [
                                {
                                    n: D.m,
                                    vertices: D.V,
                                    triangles: D.T,
                                    domain: [
                                        [-3, 3],
                                        [-3, 3]
                                    ],
                                    lo: -3,
                                    hi: 3
                                }
                            ],
                            {
                                lighting: false,
                                wire: { visible: false },
                                fillOpacity: op,
                                colorMap: () => D.C[i++ % D.V.length]
                            }
                        );
                    }
                    const raf = () => new Promise((r) => requestAnimationFrame(() => r())),
                        L = view.glLayer(false);
                    for (let i = 0; i < 900 && L && L.mode === 'pending'; i++) await raf();
                    board.fullUpdate();
                    await new Promise((r) => setTimeout(r, 200));
                    await raf();
                    await raf();
                    if (side === 'svg') {
                        // finished colours and corners as core draws them
                        const V = [],
                            T = [],
                            C = [],
                            cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
                        for (const fc of s.polyhedron.faces) {
                            const css = fc.element2D.rendNode.getAttribute('fill');
                            cv.clearRect(0, 0, 1, 1);
                            cv.fillStyle = css;
                            cv.fillRect(0, 0, 1, 1);
                            const rgb = [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3),
                                b = V.length;
                            for (const i of fc.polyhedron.faces[fc.faceNumber]) {
                                const q = fc.polyhedron.coords[i];
                                V.push([q[1], q[2], q[3]]);
                                C.push(rgb);
                            }
                            T.push([b, b + 1, b + 2], [b, b + 2, b + 3]);
                        }
                        const m = Math.ceil(Math.sqrt(V.length)) - 1;
                        while (V.length < (m + 1) ** 2) {
                            V.push([0, 0, 0]);
                            C.push([0, 0, 0]);
                        }
                        data = { m, V, T, C };
                    }
                    const out = { mode: L ? L.mode : 'svg', data };
                    if (side === 'svg') {
                        const pf = s.polyhedron.faces;
                        out.polys = pf.map((fc) => {
                            const e = fc.element2D;
                            return e.points ? e.points.map((q) => [q.scrCoords[1], q.scrCoords[2]]) : null;
                        });
                    }
                    return out;
                },
                { side, st, op, rec: info.svg && info.svg.data }
            );

            info[side] = r;
            const image = await p.locator('#box').screenshot();
            assert.equal(image.readUInt32BE(16), 500);
            assert.equal(image.readUInt32BE(20), 500);
            writeFileSync(out + '/' + engine + '-' + name + '-' + op + '-' + side + '.png', image);
            shots.push(PNG(image));
            await close();
        }
        // inside of a face: the 5 x 5 neighbours belong to the same face and only one face covers the pixel
        const W = 500,
            id = new Int32Array(W * W).fill(-1);
        info.svg.polys.forEach((P, k) => {
            if (!P) return;
            const Q = P.filter((q) => q.every(Number.isFinite));
            const x0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[0])))),
                x1 = Math.min(W - 1, Math.ceil(Math.max(...Q.map((q) => q[0])))),
                y0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[1])))),
                y1 = Math.min(W - 1, Math.ceil(Math.max(...Q.map((q) => q[1]))));
            for (let y = y0; y <= y1; y++)
                for (let x = x0; x <= x1; x++) {
                    let c = false;
                    for (let i = 0, j = Q.length - 1; i < Q.length; j = i++)
                        if (
                            Q[i][1] > y + 0.5 !== Q[j][1] > y + 0.5 &&
                            x + 0.5 < ((Q[j][0] - Q[i][0]) * (y + 0.5 - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]
                        )
                            c = !c;
                    if (c) id[y * W + x] = id[y * W + x] === -1 ? k : -2;
                }
        });
        const inner = [];
        for (let y = 2; y < W - 2; y++)
            for (let x = 2; x < W - 2; x++) {
                const k = id[y * W + x];
                if (k < 0) continue;
                let ok = true;
                for (let j = -2; j <= 2 && ok; j++)
                    for (let i = -2; i <= 2; i++)
                        if (id[(y + j) * W + x + i] !== k) {
                            ok = false;
                            break;
                        }
                if (ok) inner.push(y * W + x);
            }
        const cmp = (A, B2) => {
            let b2 = 0,
                b16 = 0,
                mx = 0,
                s = 0;
            for (const i of inner) {
                let m = 0;
                for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(A[3 * i + k] - B2[3 * i + k]));
                s += m;
                mx = Math.max(mx, m);
                if (m > 2) b2++;
                if (m > 16) b16++;
            }
            const n = inner.length;
            return { p2: ((100 * b2) / n).toFixed(4), p16: ((100 * b16) / n).toFixed(4), mx, mean: (s / n).toFixed(4) };
        };
        const a = cmp(shots[0], shots[1]),
            b = cmp(shots[0], shots[2]);

        console.log(name, op, info.same.mode, inner.length, ...Object.values(a), ...Object.values(b));
        if (!inner.length || !a.mx || b.mx > 2) failures.push([name, op, inner.length, a, b]);
    }
await br.close();
assert.deepEqual(failures, []);
