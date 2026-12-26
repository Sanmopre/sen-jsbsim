// The assistant on the page, with the real simulation: asked by text and by voice, passing orders on, telling what happens, and with a
// language model behind it that uses the page. Ears, voices and the model are played by stand-ins.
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
const call = (id, name, input) => ({ content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(input) } }] });
const replies = [call('a', 'use_page', { request: 'dance' }), call('b', 'use_page', { request: 'follow herky' }), { content: 'Hay cinco aviones, y le muestro a herky.' }];

function standIns() {
    globalThis.spoken = [];
    globalThis.SpeechRecognition = class {
        static available = async () => 'unavailable';
        start() {}
        abort() {}
        stop() { this.onresult({ results: [globalThis.next.map(transcript => ({ transcript }))] }); this.onend(); }
    };
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(globalThis, 'speechSynthesis', { value: {
        getVoices: () => ['en-US Bob', 'en-GB Hazel', 'en-GB George', 'es-ES Eva'].map(v => ({ lang: v.slice(0, 5), name: v.slice(6), localService: true })),
        speak(words) { globalThis.spoken.push([words.text, words.voice?.name]); setTimeout(() => words.onend(), 5); },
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
const isSaid = (text, who = 'George') => page.waitForFunction(([t, w]) => globalThis.spoken.some(([s, v]) => new RegExp(t).test(s) && v === w), [text, who], { timeout: 20000 });
const write = async text => { await page.getByLabel('Order in plain language').fill(text); await page.getByRole('button', { name: 'Send' }).click(); };
const last = pattern => fleet.until(() => pattern.test(fleet.conversation.at(-1)?.text), 10).catch(() => assert.fail(JSON.stringify(fleet.conversation.slice(-3))));

test('a question is answered aloud, in a calm British voice, and shown beside its sign', async () => {
    await write('Talos, who is the highest?');
    await last(/^airbus, at 33,000 ft\.$/);
    await isSaid('^airbus, at thirty three thousand feet\\.$');
    assert.match(await page.locator('#says').textContent(), /^airbus/);
    assert.ok(await page.locator('#talos').evaluate(e => e.classList.contains('open')));
});

test('spoken, it shows what is asked for', async () => {
    await page.evaluate(() => { globalThis.next = ['Jarvis, show me viper two']; });
    await page.locator('#core').hover();
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector('#talos').dataset.state === 'listening');
    await page.mouse.up();
    await isSaid('viper two');
    assert.deepEqual(await page.evaluate(() => [...fleetPage.selected]), ['viper2']);
    await page.waitForFunction(() => document.querySelector('#talos').dataset.state === 'idle');
});

test('a new question ends the old answer, but not an alarm, and answers go before chatter', async () => {
    const said = await page.evaluate(async () => {
        const { Mouth } = await import('./js/voice.js'), mouth = new Mouth(), said = [], room = { important: true, assistant: true };
        mouth.crackle = false;
        mouth.onSpeak = who => { if (who) said.push(globalThis.spoken.length); };
        const from = globalThis.spoken.length;
        mouth.say('assistant', 'First.', room);
        mouth.say('assistant', 'Old.', room);
        mouth.say('assistant', 'Fire!', { ...room, alarm: true });
        mouth.hold(true);
        mouth.say('viper1', 'chatter');
        mouth.say('assistant', 'New.', room);
        mouth.hold(false);
        for (let i = 0; i < 100 && said.length < 3; ++i) await new Promise(resolve => setTimeout(resolve, 50));
        await new Promise(resolve => setTimeout(resolve, 400));
        return globalThis.spoken.slice(from).map(([text]) => text).filter(text => /^(First|Old|Fire|chatter|New)/.test(text));
    });
    assert.deepEqual(said.filter(text => text !== 'First.'), ['Fire!', 'New.', 'chatter']);
});

test('it passes orders on, and the pilots still answer', async () => {
    await write('Talos, tell viper1 to climb to 24,000 feet');
    await fleet.until(() => Math.abs(mission('viper1').targetAltitudeFt - 24000) < 1, 5);
    await isSaid('^(Right away|Of course|Consider it done|As you wish)');
    await page.waitForFunction(() => globalThis.spoken.some(([s]) => s.startsWith('viper one, climbing')));
    await write('viper1, turn left heading 200');
    await fleet.until(() => Math.abs(mission('viper1').targetHeadingDeg - 200) < 0.5, 5);
    assert.notEqual(fleet.conversation.at(-1).from, 'commander', 'who calls a pilot gets the pilot');
});

test('it adds aircraft, and says what breaks without being asked', async () => {
    await write('Talos, add two F-16s to the red team');
    await fleet.until(() => ['f16_1', 'f16_2'].every(n => fleet.aircraft.get(n)?.team === 'red'), 10);
    await write('engine fire on mustang');
    await isSaid('mustang, engine is on fire');
    await fleet.until(() => fleet.aircraft.get('mustang').troubles.length === 1, 5);
    await write('Talos, what happened?');
    await last(/mustang: Engine is on fire/);
});

test('without a language model it says what it does not know', async () => {
    await write('Talos, why is the sky blue?');
    await last(/beyond me without a language model/);
});

test('its settings are kept', async () => {
    await write('Talos, call me captain');
    await last(/Very well, Captain/);
    await write('Talos, be quiet');
    await last(/only speak when spoken to/);
    await page.reload();
    await page.waitForFunction(() => globalThis.fleetPage?.fleet.connected);
    await page.getByRole('button', { name: 'Settings' }).click();
    assert.equal(await page.getByLabel('It calls you').inputValue(), 'Captain');
    assert.equal(await page.getByLabel('It tells by itself').inputValue(), 'none');
    await page.getByLabel('It tells by itself').selectOption('all');
    await page.getByLabel('Its name').fill('Computer');
    await page.getByLabel('You speak').selectOption('es-ES');
    await page.locator('#radio_settings').getByRole('button', { name: 'Close' }).click();
    await write('Computer, how many aircraft?');
    await last(/^7 aircraft/);
});

test('with a language model it understands the rest, and the model uses the page', async () => {
    commander = spawn(process.execPath, [join(root, 'commander', 'main.js'), '--sen', sen.socket, '--use', 'ollama', '--model', 'small', '--url', `http://127.0.0.1:${model.address().port}/v1`], { env: { ...process.env, NO_PROXY: '127.0.0.1' } });
    commander.stdout.on('data', d => { output += d; });
    commander.stderr.on('data', d => { output += d; });
    await fleet.until(() => fleet.online, 20).catch(() => assert.fail(output));
    await page.waitForFunction(() => fleetPage.fleet.online);
    await fleet.order('viper1', 'fail', 'fuelLeak', 0);
    await fleet.until(() => fleet.aircraft.get('viper1').troubles.length === 1, 5);
    await write('¿Cuántos aviones hay? Enséñame el Hércules');
    await isSaid('^Hay cinco aviones', 'Eva');
    assert.deepEqual(await page.evaluate(() => [fleetPage.world.view, ...fleetPage.selected]), ['behind', 'herky']);
    const order = requests[0].messages.at(-1).content;
    assert.match(order, /your name: Computer; call the person: Captain\)$/);
    assert.match(order, /Lately:\n\d+ s ago: viper1: Fuel leak/);
    assert.match(JSON.stringify(requests[1].messages.at(-1)), /did not understand/);
    assert.match(JSON.stringify(requests[2].messages.at(-1)), /herky/);
    assert.equal(await page.locator('#talk .you').last().textContent(), '¿Cuántos aviones hay? Enséñame el Hércules', 'the notes for the model are not shown');
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
