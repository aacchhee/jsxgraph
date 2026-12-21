// Fix b guard (FEATURES §7b): the box aspect [1, 1, 0.74] is defined once, in scene-shared.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOX_ASPECT } from '../scene-shared.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function* sources(dir) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (name === 'node_modules' || name.startsWith('.')) continue;
        if (statSync(path).isDirectory()) {
            if (relative(ROOT, path) !== 'test') yield* sources(path);
        } else if (name.endsWith('.js')) yield path;
    }
}

test('0.74 and 1.48 appear only in scene-shared.js', () => {
    assert.deepEqual([...BOX_ASPECT], [1, 1, 0.74]);
    assert.ok(Object.isFrozen(BOX_ASPECT));
    const offenders = [];
    let count = 0;
    for (const path of sources(ROOT)) {
        const rel = relative(ROOT, path);
        if (rel === 'scene-shared.js') continue;
        count++;
        const text = readFileSync(path, 'utf8');
        if (text.includes('0.74') || text.includes('1.48')) offenders.push(rel);
    }
    assert.ok(count > 30, 'scanned ' + count + ' files');
    assert.deepEqual(offenders, []);
});
