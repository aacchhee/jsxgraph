// Check webpack's resolved graph, including imports hidden behind re-exports and lazy chunks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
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
    const graph = [...stats.compilation.modules];
    return {
        files: graph.filter((m) => m.resource).map((m) => relative(root, m.resource).split(sep).join('/')),
        externals: graph.filter((m) => m instanceof webpack.ExternalModule).map((m) => m.request).sort()
    };
}

test('the WebGL entry builds solely from the GL3D source tree', async (t) => {
    const { files, externals } = await modules(t, gl3d);
    assert.deepEqual(externals, []);
    assert.ok(files.includes('gl3d/renderer.js'));
    assert.deepEqual(files.filter((file) => file !== 'index-gl3d.js' && !file.startsWith('gl3d/')), []);
});

test('the scene entry excludes the rendering engine and the explorer', async (t) => {
    const { files, externals } = await modules(t, scene);
    assert.deepEqual(externals, ['(globalThis.JXG?.GL3D?.contour ?? {})', '(globalThis.JXG?.GL3D?.mesh ?? {})']);
    assert.ok(files.includes('scene.js'));
    const helpers = ['gl3d/namespace.js', 'gl3d/ticks.js'];
    assert.deepEqual(files.filter((file) => file.startsWith('gl3d/') && !helpers.includes(file)), []);
    assert.deepEqual(files.filter((file) => /^(?:\.\.\/|(?:explorer|panel3d|analysis|state|presets)\.js$)/.test(file)), []);
});
