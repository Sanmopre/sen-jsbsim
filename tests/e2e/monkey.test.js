// Somebody who presses everything on the page in no order at all. Nothing breaks. MONKEY sets another order.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, sleep, startSen } from './harness.js';
import { dice } from './stl.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const seed = Number(process.env.MONKEY ?? 1), folder = mkdtempSync(join(tmpdir(), 'monkey-'));
const problems = [], done = [], used = new Set();
let sen, fleet, browser, page;

before(async () => {
    const config = join(folder, 'fleet.yaml');
    writeFileSync(config, readFileSync(join(root, 'config/fleet.yaml'), 'utf8').replace('recordingFolder: recordings', () => `recordingFolder: '${join(folder, 'recordings')}'`));
    sen = await startSen(config);
    fleet = await sen.connect();
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => problems.push(`${error.stack ?? error.message}\n  after ${done.slice(-5).join(', ')}`));
    page.on('dialog', dialog => dialog.accept());
    // The browser that Playwright brings has no speech service, and crashes when it is asked for one.
    await page.addInitScript(() => { globalThis.SpeechRecognition.available = async () => 'unavailable'; });
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});
after(async () => {
    await browser?.close();
    fleet?.close();
    await sen?.stop();
    rmSync(folder, { recursive: true, force: true });
});

// Presses, fills or chooses one of the things that a person could reach now. Answers with what it was.
const act = ([choice, much, odd]) => {
    // Whoever has opened the menu of an aircraft mostly picks an order in it, and fills in what that needs.
    const order = document.querySelector('#menu:not([hidden]) #orders:not(:empty)'), choices = document.querySelector('#menu:not([hidden]) #choices:not(:empty)');
    const luck = (choice * 31) % 1, where = order && luck < 0.7 ? order : choices && luck < 0.8 ? choices : document;
    const all = [...where.querySelectorAll('button, input, select, textarea, summary, canvas')].filter(e => !e.disabled && !e.closest('[inert]') && e.checkVisibility() && e.type !== 'file');
    // First a kind of thing, then one of them, so that long lists do not take all the turns.
    const kinds = Map.groupBy(all, e => e.closest('section, details, dialog, form, [id]')?.id || e.tagName);
    const list = [...kinds.values()][Math.floor(choice * kinds.size)], e = list[Math.floor(((choice * 997) % 1) * list.length)];
    const what = `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.labels?.[0]?.textContent ?? e.textContent).trim().replace(/\s+/g, ' ').slice(0, 40)}`;
    const tell = (...names) => names.forEach(name => e.dispatchEvent(new Event(name, { bubbles: true })));
    if (e.tagName === 'CANVAS') {
        const at = { bubbles: true, pointerId: 1, button: 0, clientX: 300 + much * 700, clientY: 100 + odd * 600 };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) e.dispatchEvent(new (/pointer/.test(type) ? PointerEvent : MouseEvent)(type, at));
        e.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 400 * (much - 0.5), clientX: 600, clientY: 400 }));
    } else if (e.tagName === 'SELECT') {
        e.selectedIndex = Math.floor(much * e.options.length);
        tell('input', 'change');
    } else if (e.type === 'checkbox' || e.type === 'radio') e.click();
    else if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') {
        const number = (Number(e.min) || 0) + much * ((Number(e.max) || 1000) - (Number(e.min) || 0));
        e.value = /number|range/.test(e.type) ? (odd < 0.1 ? '' : odd < 0.2 ? '-99999' : String(Math.round(number * 10) / 10)) : odd < 0.3 ? '' : odd < 0.6 ? '<img src=x onerror=boom()> ñ "' : `x${Math.floor(much * 5)}`;
        tell('input', 'change');
    } else e.click();
    return what;
};

test('900 times anything', { timeout: 240000 }, async t => {
    const random = dice(seed);
    for (let i = 0; i < 900; ++i) {
        const what = await page.evaluate(act, [random.next(), random.next(), random.next()]);
        done.push(what);
        used.add(what);
        if (i % 10 === 0) await sleep(0.05);
        assert.ok(sen.running, `${done.slice(-10).join(', ')} ended the program:\n${sen.output.slice(-1500)}`);
        assert.deepEqual(problems, []);
        if (i % 100 === 99) {
            // From time to time somebody tidies up: no recording that plays, nobody missing, a fresh page every third time.
            await fleet.stopRecorder();
            await fleet.until(() => fleet.recorder.state === 'idle' && (fleet.aircraft.size > 0 || i), 5);
            await sleep(0.7);
            for (const name of [...fleet.aircraft.keys()].slice(12)) await fleet.remove(name);
            if (fleet.aircraft.size < 3) for (const n of [1, 2, 3]) await fleet.spawn({ name: `again${i}_${n}`, model: 'f16', latitudeDeg: 47 + n / 20, longitudeDeg: 11 });
            if (i % 300 === 299) await page.reload();
            await page.waitForFunction(() => document.querySelectorAll('#list button').length > 0);
        }
    }
    t.diagnostic(`${used.size} different things were used`);
    assert.ok(used.size > 100, `only ${used.size} different things: ${[...used].join(', ')}`);
    assert.equal(await page.locator('img[src=x]').count(), 0, 'what is typed is text and nothing else');
});

test('the page and the fleet still work', async () => {
    await fleet.stopRecorder();
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#list button').length > 0);
    const [name] = fleet.aircraft.keys();
    assert.ok((await fleet.order(name, 'flyHeading', 123, 'shortest')).accepted);
    await fleet.until(() => /123/.test(fleet.aircraft.get(name).mission.task), 5);
    assert.deepEqual(problems, []);
    assert.ok(sen.running);
});
