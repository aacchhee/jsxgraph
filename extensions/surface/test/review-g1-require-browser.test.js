// JXG_REQUIRE_BROWSER turns the browser suite's "Playwright is missing" skip into
// a failure (test/browser/helpers.js), so a CI step without Playwright cannot pass
// with every browser test skipped. Each case runs a copy of helpers.js in a child
// process from an empty temporary directory, with no NODE_PATH and a
// JXG_TEST_PLAYWRIGHT that names a missing file, so Playwright cannot resolve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HELPERS = fileURLToPath(new URL('./browser/helpers.js', import.meta.url));

function probe(require) {
    const dir = mkdtempSync(join(tmpdir(), 'jxg-require-browser-'));
    try {
        const copy = join(dir, 'helpers.mjs');
        copyFileSync(HELPERS, copy);
        const source = `
            import { skipUnlessPlaywright } from ${JSON.stringify(pathToFileURL(copy).href)};
            let reason = null;
            const skipped = skipUnlessPlaywright({ skip(text) { reason = text; } });
            console.log(JSON.stringify({ skipped, reason }));`;
        const env = { ...process.env, NODE_PATH: '', JXG_TEST_PLAYWRIGHT: join(dir, 'missing.mjs') };
        delete env.JXG_REQUIRE_BROWSER;
        if (require !== undefined) env.JXG_REQUIRE_BROWSER = require;
        return spawnSync(process.execPath, ['--input-type=module', '-e', source], {
            cwd: dir,
            env,
            encoding: 'utf8'
        });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('without JXG_REQUIRE_BROWSER a missing Playwright skips the test', (t) => {
    const run = probe();
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    if (!result.skipped) return t.skip('Playwright resolves from the temporary directory');
    assert.deepEqual(result, { skipped: true, reason: 'Playwright is not available' });
});

for (const value of ['1', 'true']) {
    test(`JXG_REQUIRE_BROWSER=${value} makes a missing Playwright fail instead of skip`, (t) => {
        if (!JSON.parse(probe().stdout || '{}').skipped)
            return t.skip('Playwright resolves from the temporary directory');
        const run = probe(value);
        assert.notEqual(run.status, 0, 'expected a failure, got ' + run.stdout);
        assert.equal(run.stdout, '');
        assert.match(run.stderr, /Playwright is not available, and JXG_REQUIRE_BROWSER forbids skipping/);
    });
}

test('JXG_REQUIRE_BROWSER=0 or empty keeps the skip', () => {
    for (const value of ['0', '']) {
        const run = probe(value);
        assert.equal(run.status, 0, run.stderr);
        const result = JSON.parse(run.stdout);
        assert.equal(result.skipped, result.reason !== null);
    }
});
