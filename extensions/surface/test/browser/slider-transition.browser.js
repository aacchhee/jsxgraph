/* global current */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, page, skipUnlessPlaywright } from './helpers.js';

test('taking over from Play with a slider skips the full frame at the previous value', async (t) => {
    if (skipUnlessPlaywright(t)) return;
    const server = await serve();
    t.after(() => server.close());
    const browser = await launch();
    t.after(() => browser.close());
    const p = await page(browser, server.url + '/extensions/surface/scene.html');
    t.after(() => p.context().close());
    await p.selectOption('#preset', 'wave');
    await p.waitForFunction(() => current.handle.inspect().mode !== 'pending');

    const result = await p.evaluate(async () => {
        const h = current.handle,
            surface = h.object('S'),
            original = h.params().get('a');
        h.setResolution(80);
        h.play();
        for (let i = 0; i < 6 && h.params().get('a') === original; i++) await new Promise(requestAnimationFrame);
        const before = h.params().get('a'),
            preview = surface.mesh().nu,
            frames = [],
            onUpdate = () => frames.push({ value: h.params().get('a'), steps: surface.mesh().nu });
        const slider = document.querySelector('[name=param-a]');
        h.board.on('update', onUpdate);
        slider.value = '0.5';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        h.board.off('update', onUpdate);
        return { before, preview, frames, playing: h.inspect().playing };
    });

    assert.ok(result.before > 1 && result.preview < 80, 'playback had reached a preview frame');
    assert.deepEqual(result.frames, [{ value: 0.5, steps: result.preview }]);
    assert.equal(result.playing, false);
    await p.waitForFunction(() => current.handle.object('S').mesh().nu === 80);
    assert.equal(await p.evaluate(() => current.handle.params().get('a')), 0.5);
    assert.deepEqual(p.errors, []);
});
