// The harness itself: a program that is left behind would keep its test file from ending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sleep, startSen } from './harness.js';

test('nothing is left behind when only the first process of sen ends', { skip: process.platform !== 'win32', timeout: 90000 }, async () => {
    const sen = await startSen();
    process.kill(sen.pid);
    await sen.stop();
    assert.equal(sen.running, false);
    await assert.rejects(fetch(sen.page), 'the second process still serves the page');
});

test('a test file ends, and its sen with it, when nobody stops that', { timeout: 60000 }, async () => {
    const harness = new URL('./harness.js', import.meta.url).href;
    const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', `
        const { startSen } = await import('${harness}');
        console.log((await startSen()).page);
    `], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8', timeout: 40000 });
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^http/);
    let there = true; // it takes sen a moment to end
    for (let i = 0; i < 50 && there; ++i) {
        await sleep(0.2);
        there = await fetch(stdout.trim()).then(() => true, () => false);
    }
    assert.ok(!there, 'sen still serves the page');
});
