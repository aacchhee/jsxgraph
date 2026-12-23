// Check webpack's resolved graph, including imports hidden behind re-exports and lazy chunks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import webpack from 'webpack';
import scene from '../../../config/webpack.config.scene.js';
import gl3d from '../../../config/webpack.config.gl3d.js';

const root = fileURLToPath(new URL('../', import.meta.url));

async function modules(t, config) {
    const path = await mkdtemp(join(tmpdir(), 'jsxgraph-build-'));
    t.after(() => rm(path, { recursive: true, force: true }));
    const stats = await new Promise((resolve, reject) => {
        webpack({
            ...config,
            output: { ...config.output, path },
            optimization: { ...config.optimization, minimize: false, concatenateModules: false }
        }, (error, result) => error ? reject(error) : resolve(result));
    });
    assert.equal(stats.hasErrors(), false, stats.toString({ all: false, errors: true }));
    const graph = [...stats.compilation.modules], { moduleGraph } = stats.compilation;
    function imports(external) {
        // Include references from helpers that production tree-shaking would discard.
        const names = new Set(moduleGraph.getUsedExports(external));
        for (const { dependency } of moduleGraph.getIncomingConnections(external)) {
            for (const id of dependency.getIds?.(moduleGraph) ?? []) names.add(id);
        }
        return [...names].sort();
    }
    return {
        files: graph.filter((m) => m.resource).map((m) => relative(root, m.resource).split(sep).join('/')),
        externals: graph.filter((m) => m instanceof webpack.ExternalModule)
            .map((m) => [m.request, imports(m)])
            .sort(([a], [b]) => a.localeCompare(b))
    };
}

test('the WebGL entry builds solely from the GL3D source tree', async (t) => {
    const { files, externals } = await modules(t, gl3d);
    assert.deepEqual(externals, []);
    assert.ok(files.includes('gl3d/renderer.js'));
    const shipped = (await readdir(join(root, 'gl3d'))).filter((name) => name.endsWith('.js'));
    assert.deepEqual(shipped.filter((name) => !files.includes('gl3d/' + name)), [], 'unreachable renderer modules');
    assert.deepEqual(files.filter((file) => file !== 'index-gl3d.js' && !file.startsWith('gl3d/')), []);
});

test('the scene entry resolves only its own modules and the required GL3D helpers', async (t) => {
    const { files, externals } = await modules(t, scene);
    assert.deepEqual(files.sort(), [
        'boards.js',
        'curves.js',
        'geom3d.js',
        'gl3d/namespace.js',
        'gl3d/ticks.js',
        'index-scene.js',
        'math.js',
        'navigation.js',
        'param-controls.js',
        'params.js',
        'scene-objects/common.js',
        'scene-objects/curve.js',
        'scene-objects/cylindrical.js',
        'scene-objects/frame.js',
        'scene-objects/gradient.js',
        'scene-objects/graph.js',
        'scene-objects/index.js',
        'scene-objects/intersection.js',
        'scene-objects/levels.js',
        'scene-objects/line.js',
        'scene-objects/normal.js',
        'scene-objects/parametric.js',
        'scene-objects/plane.js',
        'scene-objects/point.js',
        'scene-objects/registry.js',
        'scene-objects/spherical.js',
        'scene-objects/vector.js',
        'scene-shared.js',
        'scene-spec.js',
        'scene.js'
    ]);
    assert.deepEqual(externals, [
        ['(globalThis.JXG?.GL3D?.contour ?? {})', ['niceStep']],
        ['(globalThis.JXG?.GL3D?.mesh ?? {})', ['MAX_STEPS', 'detectWrap']]
    ]);
});

test('the scene source exposes only the math and board helpers it uses', async () => {
    assert.deepEqual(Object.keys(await import('../math.js')), ['PARAM_NAMES', 'at', 'parse']);
    assert.deepEqual(Object.keys(await import('../boards.js')), ['board']);
});
