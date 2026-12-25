// Talking to the pilots: from the microphone, through the page, the bus and a model like those of Ollama, and back as a voice.
// The ears and the voices of the browser are played by stand-ins, because a test has neither microphone nor loudspeaker.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { end, root, startSen } from './harness.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, fleet, browser, page, model, commander, output = '';
const problems = [], requests = [];

const replies = [
    { content: '', tool_calls: [{ id: 'a', type: 'function', function: { name: 'orbit', arguments: '{"aircraft": "herky", "latitude": "47.3", "longitude": 11.4}' } }] },
    { content: 'Herky circles over Innsbruck.' },
];

function standIns() {
    globalThis.spoken = [];
    // What the next one hears: a list of ways to understand it, or an error.
    globalThis.SpeechRecognition = class {
        static available = async () => 'downloadable';
        static install = async () => true;
        start() { globalThis.ears = this; }
        abort() {}
        stop() {
            const { next } = globalThis;
            if (Array.isArray(next)) this.onresult({ results: [next.map(transcript => ({ transcript }))] });
            else this.onerror({ error: next });
            this.onend();
        }
    };
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(globalThis, 'speechSynthesis', { value: {
        getVoices: () => [{ name: 'Ann', lang: 'en-GB', localService: true }, { name: 'Bob', lang: 'en_US', localService: true }, { name: 'Eva', lang: 'es-ES', localService: true }],
        speak(words) { globalThis.spoken.push([words.text, words.voice?.lang]); setTimeout(() => words.onend(), 5); },
        cancel() {}, addEventListener() {},
    } });
}

before(async () => {
    model = createServer((request, response) => {
        let body = '';
        request.on('data', d => { body += d; });
        request.on('end', () => {
            requests.push(JSON.parse(body));
            response.end(JSON.stringify({ choices: [{ message: replies.shift() ?? { content: 'Nothing more.' }, finish_reason: 'stop' }] }));
        });
    });
    await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
    sen = await startSen();
    fleet = await sen.connect();
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
    page.on('pageerror', error => problems.push(error.message));
    await page.addInitScript(standIns);
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => globalThis.fleetPage?.fleet.connected && document.querySelectorAll('#list button').length === 5);
    page.setDefaultTimeout(10000);
});
after(async () => {
    if (commander) end(commander);
    await browser?.close();
    fleet?.close();
    await sen?.stop();
    model?.close();
});

const mission = name => fleet.aircraft.get(name).mission;
const hears = next => page.evaluate(n => { globalThis.next = n; }, next);
const isSaid = text => page.waitForFunction(t => globalThis.spoken.some(([s]) => s.includes(t)), text, { timeout: 20000 });
const holdKey = async () => { await page.keyboard.down('t'); await page.waitForFunction(() => /Listening/.test(document.querySelector('#talk_key').textContent)); await page.keyboard.up('t'); };

test('a spoken order is flown at once, and the pilot answers aloud', async () => {
    await hears(['Viper 1 turn left heading 200 and climb to 24000 feet']);
    const button = page.locator('#talk_key');
    await button.hover();
    await page.mouse.down();
    await page.waitForFunction(() => /Listening/.test(document.querySelector('#talk_key').textContent));
    await page.mouse.up();
    await fleet.until(() => Math.abs(mission('viper1').targetHeadingDeg - 200) < 0.5 && Math.abs(mission('viper1').targetAltitudeFt - 24000) < 1, 5);
    await isSaid('viper one, heading two zero zero, climbing to two four thousand feet');
    assert.equal(await button.textContent(), 'Hold to talk');
    assert.match(await page.locator('#talk .pilot').last().textContent(), /^viper1 heading 200/);
    assert.ok(fleet.conversation.at(-1).finished);
});

test('with the key T, and with what was heard in second place', async () => {
    await hears(['Hercules drop to fares', 'herky drop two flares']);
    await holdKey();
    await isSaid('herky, dropping 2 flares');
    // In a field T is a letter.
    await page.getByLabel('Order in plain language').fill('');
    await page.getByLabel('Order in plain language').press('t');
    assert.equal(await page.getByLabel('Order in plain language').inputValue(), 't');
    await page.getByLabel('Order in plain language').fill('airbus, do a loop');
    await page.getByRole('button', { name: 'Send' }).click();
    await isSaid('airbus, unable, ');
});

test('later news of who was called is spoken too, and nobody else\'s', async () => {
    await fleet.order('viper2', 'flyFigure', 'aileronRoll', 'left');
    await hears(['viper 1 aileron roll']);
    await page.locator('body').click({ position: { x: 700, y: 400 } }).catch(() => {});
    await holdKey();
    await isSaid('viper one, aileron roll finished');
    assert.ok(!(await page.evaluate(() => globalThis.spoken)).some(([s]) => s.startsWith('viper two')));
});

test('trouble with the microphone is explained', async () => {
    await hears('not-allowed');
    await holdKey();
    await page.waitForFunction(() => /may not use the microphone/.test(document.querySelector('#hint').textContent));
    await hears([]);
});

test('the settings: language, on this computer, and silence', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Understand speech on this computer').check();
    await page.waitForFunction(() => /stays on this computer/.test(document.querySelector('#local_note').textContent));
    await page.getByLabel('You speak').selectOption('es-ES');
    await page.getByRole('button', { name: 'Close' }).last().click();
    await page.reload();
    await page.waitForFunction(() => globalThis.fleetPage?.fleet.connected);
    assert.equal(await page.evaluate(() => fleetPage.radio.settings.language), 'es-ES');
    await hears(['viper1 radio check']);
    await holdKey();
    await isSaid('viper one, loud and clear');
    assert.equal(await page.evaluate(() => globalThis.ears.lang), 'es-ES');
    // Nothing of the old conversation is said again.
    assert.ok(!(await page.evaluate(() => globalThis.spoken)).some(([s]) => /flares|unable/.test(s)));
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Voices' }).click();
    await page.locator('#radio_settings').getByRole('button', { name: 'Close' }).click();
    const before = (await page.evaluate(() => globalThis.spoken)).length;
    await hears(['viper1 say fuel']);
    await holdKey();
    await fleet.until(() => /fuel/.test(fleet.conversation.at(-1).text), 5);
    assert.equal((await page.evaluate(() => globalThis.spoken)).length, before);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Voices' }).click();
    await page.locator('#radio_settings').getByRole('button', { name: 'Close' }).click();
});

test('what takes more thought goes to a model on this computer', async () => {
    commander = spawn(process.execPath, [join(root, 'commander', 'main.js'), '--sen', sen.socket, '--use', 'ollama', '--model', 'small', '--url', `http://127.0.0.1:${model.address().port}/v1`], { env: { ...process.env, NO_PROXY: '127.0.0.1' } });
    commander.stdout.on('data', d => { output += d; });
    commander.stderr.on('data', d => { output += d; });
    await fleet.until(() => fleet.online, 20).catch(() => assert.fail(output));
    await page.waitForFunction(() => document.querySelector('#commander').textContent === 'small');
    await hears(['herky, da vueltas sobre Innsbruck']);
    await holdKey();
    await fleet.until(() => /^Herky circles/.test(fleet.conversation.at(-1).text), 20).catch(() => assert.fail(output));
    await isSaid('Herky circles over Innsbruck.');
    assert.match(mission('herky').task, /orbit|circl/i);
    const said = await page.evaluate(() => globalThis.spoken);
    assert.ok(said.some(([s, lang]) => s.startsWith('herky, circling clockwise') && lang.startsWith('en')), JSON.stringify(said));
    assert.deepEqual(said.at(-1), ['Herky circles over Innsbruck.', 'es-ES'], 'the commander speaks the language of the person');
    assert.equal(requests[0].model, 'small');
    assert.match(requests[0].messages.at(-1).content, /Order: herky, da vueltas sobre Innsbruck/);
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
