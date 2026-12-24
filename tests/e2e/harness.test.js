// The harness itself: a program that is left behind would keep its test file from ending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSen } from './harness.js';

test('nothing is left behind when only the first process of sen ends', { skip: process.platform !== 'win32', timeout: 90000 }, async () => {
    const sen = await startSen();
    process.kill(sen.pid);
    await sen.stop();
    assert.equal(sen.running, false);
    await assert.rejects(fetch(sen.page), 'the second process still serves the page');
});
