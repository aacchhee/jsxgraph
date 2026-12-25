/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, page, serve } from './helpers.js';

test('the isolated Jasmine suite passes on the selected browser', async (t) => {
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/test/integration.html');
    await p.waitForFunction(() => window.gl3dResult || null, null, { timeout: 180000 });
    const result = await p.evaluate(() => window.gl3dResult);
    t.diagnostic(result.passed + ' integration specs passed');
    assert.deepEqual(p.errors, []);
    assert.deepEqual(result.failures, []);
    assert.equal(result.status, 'passed');
    assert.ok(result.passed > 0);
});
