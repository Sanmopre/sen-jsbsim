// The release with its own window, started the way a person does. Needs APP, the folder of the release, and on Linux a display or xvfb-run.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, root, sleep } from './harness.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const windows = process.platform === 'win32', here = dirname(fileURLToPath(import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'fleet-window-')); // for its settings, so that nothing is left of an earlier run
let debugging, page, child, output = '';

// The microphone hears a recording: "Viper one, turn left heading two seven zero."
function start() {
    const options = [`--user-data-dir=${folder}`, `--remote-debugging-port=${debugging}`, '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(here, 'viper-one.wav')}%noloop`];
    const program = join(root, windows ? 'Fleet.exe' : 'fleet'), screen = windows || process.env.DISPLAY ? [] : ['xvfb-run', '-a', '-s', '-screen 0 1440x900x24'];
    const [first, ...rest] = [...screen, program, ...options];
    const it = spawn(first, rest, { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [it.stdout, it.stderr]) stream.on('data', d => { output += d; });
    it.ended = new Promise(resolve => it.on('exit', resolve));
    return it;
}

const answers = url => fetch(url, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);

before(async () => {
    debugging = await freePort();
    child = start();
    let browser;
    for (let i = 0; i < 120 && !browser; ++i) {
        await sleep(0.5);
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugging}`).catch(() => null);
    }
    assert.ok(browser, output);
    [page] = browser.contexts()[0].pages();
});
after(async () => {
    await page?.evaluate(() => globalThis.close()).catch(() => {});
    await sleep(3);
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

test('the window shows the page with its aircraft', async () => {
    await page.waitForFunction(() => globalThis.fleetPage?.fleet.connected && document.querySelectorAll('#list button').length === 5, null, { timeout: 90000 })
        .catch(error => assert.fail(`${error.message}\n${output}`));
    assert.ok(await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null), 'it can draw');
    await sleep(3);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'window.png') });
});

test('it understands a spoken order by itself', async () => {
    await page.evaluate(() => {
        const t0 = performance.now(), log = globalThis.trace = [], note = (...a) => log.push(`${((performance.now() - t0) / 1000).toFixed(1)} ${a.join(' ')}`), { mouth } = fleetPage.radio;
        note('voices', speechSynthesis.getVoices().map(v => `${v.name}/${v.lang}/${v.localService}`).join('; '));
        const on = mouth.onSpeak; mouth.onSpeak = (who, text) => { note('speaks', who, text); on(who, text); };
        const say = mouth.say.bind(mouth); mouth.say = (from, text, o) => { note('queued', from, text); return say(from, text, o); };
        let frames = 0, last = null; const f = () => { ++frames; requestAnimationFrame(f); }; requestAnimationFrame(f);
        setInterval(() => { const l = mouth.level; if (l > 0.05 !== last > 0.05) note('level', l?.toFixed(2)); last = l; }, 50);
        setInterval(() => { note('frames', frames); frames = 0; }, 5000);
    });
    const heading = () => page.evaluate(() => fleetPage.fleet.aircraft.get('viper1').mission.targetHeadingDeg);
    assert.ok(Math.abs(await heading() - 270) > 1);
    await page.locator('#talk_key').hover();
    await page.mouse.down();
    await sleep(6);
    await page.mouse.up();
    await page.waitForFunction(() => Math.abs(fleetPage.fleet.aircraft.get('viper1').mission.targetHeadingDeg - 270) < 0.5, null, { timeout: 30000 })
        .catch(async () => assert.fail(`${await page.evaluate(() => `${document.querySelector('#hint').textContent} ${JSON.stringify(fleetPage.fleet.conversation)}`)}\n${output}`));
});

test('the assistant speaks with the voice that comes with it', async () => {
    await page.getByLabel('Order in plain language').fill('Talos, how many aircraft?');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForFunction(() => document.querySelector('#talos').dataset.state === 'speaking' && fleetPage.radio.mouth.level > 0.05, null, { timeout: 90000 })
        .catch(() => assert.fail(output)).finally(async () => console.log('TRACE\n' + (await page.evaluate(() => trace)).join('\n')));
});

test('a second start leaves it at one', async () => {
    const second = start();
    await Promise.race([second.ended, sleep(20).then(() => assert.fail('the second one goes on'))]);
    await sleep(2);
    assert.ok(await answers(page.url()));
});

test('closing the window ends everything', async () => {
    const address = page.url();
    await page.evaluate(() => globalThis.close()).catch(() => {});
    for (let i = 0; i < 40 && (await answers(address) || await answers(`http://127.0.0.1:${debugging}/json`)); ++i) await sleep(0.5);
    assert.ok(!await answers(address), 'sen still runs');
    assert.ok(!await answers(`http://127.0.0.1:${debugging}/json`), 'the window is still there');
    if (!windows) assert.equal(await child.ended, 0);
});

test('the fleet does not outlive a window that crashed', async () => {
    child = start();
    let browser;
    for (let i = 0; i < 120 && !browser; ++i) {
        await sleep(0.5);
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugging}`).catch(() => null);
    }
    assert.ok(browser, output);
    const again = browser.contexts()[0].pages()[0];
    await again.waitForFunction(() => globalThis.fleetPage?.fleet.connected, null, { timeout: 90000 }).catch(error => assert.fail(`${error.message}\n${output}`));
    const address = again.url(), session = await browser.newBrowserCDPSession();
    await session.send('Browser.crash').catch(() => {}); // the main process of the window
    for (let i = 0; i < 20 && await answers(address); ++i) await sleep(0.5);
    assert.ok(!await answers(address), 'sen still runs');
});
