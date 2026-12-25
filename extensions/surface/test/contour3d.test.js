/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contourLines, toNaNSeparated } from '../gl3d/contour.js';
import { registerContour } from '../gl3d/contour3d.js';
import { motionMesh, sampleGraph } from '../gl3d/mesh.js';

function fixture() {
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
        surface = {
            drawable: { kind: 'surface' },
            mesh() { return this.current; },
            paramRange() { return view.bbox3D.slice(0, 2); },
            style: () => ({ colorRange: [-2, 2] }),
            version: 0,
            addChild() {}
        };

    return { surface, create: (attr) => JXG.elements.contour3d(board, [view, surface], attr) };
}

test('automatic contours span the clip range even with extreme heights', () => {
    const { surface, create } = fixture();
    let clip = [-6, 5];
    surface.style = () => ({ clip });
    surface.current = sampleGraph((x, y) => Math.exp(x + y), [-3, 3], [-3, 3]);
    const contour = create({ levels: 12 });
    assert.deepEqual(contour.levels.filter((z) => z > 0), [1, 2, 3, 4]);
    clip = [-6, 3];
    contour.compute();
    assert.deepEqual(contour.levels.filter((z) => z > 0), [1, 2]);
});

test('clipping preserves explicit level indices and floor paths', () => {
    const { surface, create } = fixture(), domain = [-1.5, 1.5];
    surface.current = sampleGraph((x, y) => (x * x - y * y) / 2, domain, domain);
    const clip = [-4.5, 0];
    surface.style = () => ({ clip });
    const explicit = [0.5, -0.5];
    for (const levels of [explicit, (lo, hi) => {
        assert.deepEqual([lo, hi], clip);
        return explicit;
    }]) {
        const c = create({ levels, position: 'both' });
        assert.deepEqual(c.levels, explicit);
        assert.deepEqual(c.path('surface', 0), []);
        assert.ok(c.path('floor', 0).length);
        assert.ok(c.path('surface', 1).length);
    }
});

test('wave playback reads the triangle indices once per mesh for all seven levels', () => {
    const { surface, create } = fixture(), levels = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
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
        contour ??= create({ levels, position: 'floor' });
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

test('plot3d follows the displayed mesh during an orbit and restores the full paths at release', () => {
    const { surface, create } = fixture();
    const full = sampleGraph((x, y) => Math.sin(x) * Math.cos(y), ...surface.paramRange(), { nu: 123 });
    const preview = motionMesh(full);
    surface.current = full;
    let displayed = full, calls = 0;
    surface.drawable.mesh = () => displayed;
    const contour = create({
        levels: () => {
            calls++;
            return [-0.25, 0.25];
        },
        position: 'both',
        colormap: 'ramp'
    });
    const paths = () => [...contour.curves.surface, ...contour.curves.floor].map((c) => c.path());
    const colors = () => contour.levels.map((level, i) => contour.color('surface', i));
    const original = paths(), ramp = colors();
    displayed = preview;
    const moving = paths();
    assert.ok(moving[0].length < original[0].length / 2, 'reduce contour work at the source');
    for (const [i, level] of contour.levels.entries()) {
        const lines = contourLines(preview, level);
        assert.deepEqual(moving[i], toNaNSeparated(lines, { dims: 5 }));
        assert.deepEqual(moving[i + 2], toNaNSeparated(lines).map((p) => p && [p[0], p[1], -2]));
    }
    assert.deepEqual(colors(), ramp);
    assert.equal(paths()[0], moving[0]);
    displayed = full;
    assert.deepEqual(paths(), original);
    assert.equal(paths()[0], original[0], 'release reuses the unmodified paths');
    assert.equal(calls, 1, 'switching mesh density does not change level heights');
});
