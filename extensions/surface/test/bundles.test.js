/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Check webpack's resolved graph, including imports hidden behind re-exports and lazy chunks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import webpack from 'webpack';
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
        externals: graph.filter((m) => m instanceof webpack.ExternalModule)
            .map((m) => m.request)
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
