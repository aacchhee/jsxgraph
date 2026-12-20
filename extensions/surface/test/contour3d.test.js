import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contourLines, toNaNSeparated } from '../gl3d/contour.js';
import { registerContour } from '../gl3d/contour3d.js';
import { sampleGraph } from '../gl3d/mesh.js';

test('wave playback reads the triangle indices once per mesh for all seven levels', () => {
    const JXG = {
        elements: {},
        GeometryElement: function (board, attr) {
            this.board = board;
            this.visProp = attr;
        },
        copyPrototypeMethods(Ctor) {
            Object.assign(Ctor.prototype, {
                constructor3D(view) { this.view = view; },
                evalVisProp(key) { return this.visProp[key]; },
                setParents() {},
                addChild() {}
            });
        },
        extend: Object.assign,
        copyAttributes: (attr) => attr,
        registerElement(name, create) { this.elements[name] = create; }
    };
    registerContour(JXG);

    const board = { finalizeAdding() {} },
        view = {
            board,
            bbox3D: [[-3, 3], [-3, 3], [-2, 2]],
            create(type, [path]) {
                assert.equal(type, 'polyline3d');
                return { path, setPath(next) { this.path = next; }, setParents() {} };
            }
        },
        levels = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5],
        surface = {
            drawable: { kind: 'surface' },
            mesh() { return this.current; },
            paramRange() { return view.bbox3D.slice(0, 2); },
            style: () => ({ colorRange: [-2, 2] }),
            version: 0,
            addChild() {}
        };

    let contour;
    for (const amplitude of [0.75, 1.75, 0]) {
        const mesh = sampleGraph((x, y) => amplitude * Math.sin(x) * Math.cos(y), ...surface.paramRange(), { nu: 64 });
        let reads = 0;
        surface.current = {
            ...mesh,
            indices: new Proxy(mesh.indices, {
                get(indices, key) {
                    if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
                    return indices[key];
                }
            })
        };
        surface.version++;
        contour ??= JXG.elements.contour3d(board, [view, surface], { levels, position: 'floor' });
        contour.compute();
        assert.deepEqual(contour.levels, levels);
        for (const [i, level] of levels.entries()) {
            const curve = contour.curves.floor[i],
                lines = contourLines(mesh, level);
            assert.deepEqual(contour.path('surface', i), toNaNSeparated(lines, { dims: 5 }));
            assert.deepEqual(curve.path(), toNaNSeparated(lines).map((p) => p && [p[0], p[1], -2]));
        }
        assert.ok(reads <= mesh.indices.length, `a=${amplitude}: ${reads} index reads for ${mesh.indices.length} indices`);
    }
});
