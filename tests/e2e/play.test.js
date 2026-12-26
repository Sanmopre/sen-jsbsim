// The release without its window, started the way a person does. Needs APP, the folder of the release.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Fleet } from '../../web/js/fleet.js';
import { end, root, sleep } from './harness.js';

const started = [];
after(() => started.forEach(end));

async function play(env = {}) {
    // An almost empty path shows that nothing is taken from the computer.
    const windows = process.platform === 'win32';
    const clean = windows ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PATH: `${process.env.SystemRoot}\\System32` }
        : { HOME: process.env.HOME, PATH: '/usr/bin:/bin' };
    const [program, args] = windows ? ['cmd.exe', ['/d', '/c', 'tools\\browser.bat', '--no-browser']] : [join(root, 'tools', 'browser.sh'), ['--no-browser']];
    const child = spawn(program, args, { cwd: root, env: { ...clean, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    started.push(child);
    const it = { child, output: '', ended: new Promise(resolve => child.on('exit', resolve)) };
    child.stdout.on('data', d => { it.output += d; });
    child.stderr.on('data', d => { it.output += d; });
    for (let i = 0; i < 300 && !it.page; ++i) {
        it.page = /(?:is flying:|already running at) (http\S+)/.exec(it.output)?.[1];
        await sleep(0.1);
    }
    assert.ok(it.page, it.output);
    return it;
}

const fly = async page => {
    const fleet = await new Fleet(page.replace('http', 'ws').replace('/fleet/', '')).connect();
    await fleet.until(() => fleet.aircraft.size === 5);
    return fleet;
};

test('it finds another port, starts the commander, and a second start uses the running fleet', async () => {
    const other = createServer((_, response) => response.end('somebody else'));
    await new Promise(resolve => other.listen(8080, '127.0.0.1', resolve));
    const first = await play({ ANTHROPIC_API_KEY: 'stand-in' });
    assert.match(first.page, /:8081\//);
    const fleet = await fly(first.page);
    await fleet.until(() => fleet.online, 20).catch(() => assert.fail(first.output));
    fleet.close();
    end(first.child);
    await first.ended;
    await new Promise(resolve => other.close(resolve));

    await sleep(1);
    const second = await play();
    assert.match(second.page, /:8080\//);
    (await fly(second.page)).close();
    const third = await play();
    assert.match(third.output, /already running/);
    assert.equal(await third.ended, 0);
    end(second.child);
    await second.ended;
    await sleep(1);
    await assert.rejects(fetch(second.page), 'nothing may be left running');
});
