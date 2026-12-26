// A person flies, and sees the aircraft from behind: gamepad, joystick and keyboard, in a mock fight or not. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { sleep, startSen } from './harness.js';
import { more } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, fleet, browser, page;
const problems = [];

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
    page.on('pageerror', error => problems.push(error.message));
    await page.route(/amazonaws/, route => route.abort());
    // A gamepad that the test holds in its hands.
    await page.addInitScript(() => {
        globalThis.pad = { connected: false, id: 'Test pad', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
        navigator.getGamepads = () => [null, globalThis.pad];
    });
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});
after(async () => {
    await browser?.close();
    fleet?.close();
    await sen?.stop();
});

const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };
const seen = name => fleet.aircraft.get(name).instruments;
const task = name => fleet.aircraft.get(name)?.mission.task ?? '';
const flown = () => page.evaluate(() => fleetPage.app.flying.name);
const pad = change => page.evaluate(({ axes, buttons = {}, ...rest }) => {
    Object.assign(globalThis.pad, rest);
    if (axes) globalThis.pad.axes = axes;
    for (const [i, value] of Object.entries(buttons)) globalThis.pad.buttons[i] = { pressed: value > 0.5, value };
}, change);
// Until the page has read the gamepad, which takes longer on a slow computer.
const read = seconds => page.evaluate(ms => new Promise(done => { setTimeout(done, ms); }), seconds * 1000);
const press = async button => { await pad({ buttons: { [button]: 1 } }); await read(0.3); await pad({ buttons: { [button]: 0 } }); await read(0.2); };
const open = async name => {
    await more(page, 'Fly yourself');
    if (name) await page.locator('#fly').getByLabel('Aircraft').selectOption(name);
};
const names = () => [...fleet.aircraft.keys()].sort();
const fly = () => page.locator('#fly').getByRole('button', { name: 'Fly', exact: true }).click();

test('taking over an aircraft with a gamepad', async () => {
    await open();
    const before = names();
    assert.deepEqual(await page.locator('#fly [name=name] option').evaluateAll(all => all.map(o => o.value).sort()), before);
    assert.match(await page.locator('#fly_pad').textContent(), /No gamepad/);
    await page.locator('#fly').getByRole('button', { name: 'Close' }).click();
    await page.locator('#list button').filter({ hasText: 'viper1' }).click();
    await pad({ connected: true });
    await open();
    assert.equal(await page.locator('#fly').getByLabel('Aircraft').inputValue(), 'viper1', 'the chosen one is proposed');
    await page.waitForFunction(() => /Test pad/.test(document.querySelector('#fly_pad').textContent));
    await shot('dialog');
    await fly();
    await fleet.until(() => task('viper1') === 'flown by hand', 5);
    assert.equal(await flown(), 'viper1');
    assert.deepEqual(names(), before, 'nobody came or went');
    assert.ok(!(await page.locator('header').isVisible()) && (await page.locator('#hud').isVisible()));
    const { y, height } = await page.locator('#talos').boundingBox();
    assert.ok(y + height < 820 - 184, 'the assistant leaves the scope at the bottom left free');

    // The stick to the right rolls it, and towards the pilot pulls.
    await pad({ axes: [0.7, 0, 0, 0] });
    await fleet.until(() => seen('viper1').rollDeg > 50 && seen('viper1').stickRoll > -1, 6);
    await pad({ axes: [0, 0.7, 0, 0] });
    await fleet.until(() => seen('viper1').loadG > 3, 6);
    await shot('turning');
    await pad({ axes: [0, 0, 0, 0] });
    // The right trigger opens the throttle until the afterburner lights, the left one closes it.
    await pad({ buttons: { 7: 1 } });
    await fleet.until(() => seen('viper1').afterburner, 12);
    await pad({ buttons: { 7: 0, 6: 1, 13: 1 } });
    await fleet.until(() => seen('viper1').throttle < 0.1 && seen('viper1').speedbrake > 0.5, 12);
    await pad({ buttons: { 6: 0, 13: 0 } });
    await fleet.until(() => seen('viper1').speedbrake < 0.1, 5);
});

test('flares, bullets, a missile, and looking around', async () => {
    const flares = fleet.flares.size;
    await press(1);
    await fleet.until(() => fleet.flares.size > flares, 5);
    await pad({ buttons: { 0: 1 } });
    await fleet.until(() => [...fleet.shots.values()].some(s => !s.missile), 5);
    await pad({ buttons: { 0: 0 } });
    // A blue aircraft among neutral ones and friends has nobody to fire at, until the person picks somebody.
    await page.evaluate(() => fleetPage.app.flying.aim('mustang'));
    await press(2);
    await fleet.until(() => [...fleet.shots.values()].some(s => s.missile), 5);
    const ahead = await page.evaluate(() => fleetPage.world.eye.yaw);
    await pad({ axes: [0, 0, 0.6, 0] });
    await sleep(2);
    const aside = await page.evaluate(() => fleetPage.world.eye.yaw);
    assert.ok(Math.abs(((aside - ahead + 540) % 360) - 180) > 30, `the head turned from ${ahead} to ${aside}`);
    await shot('aside');
    await pad({ axes: [0, 0, 0, 0] });
    await sleep(1.5);
    // The mouse turns the view, also with the right button, which otherwise takes it off the aircraft. The Back button puts it straight.
    const middle = () => page.evaluate(() => { const { at } = fleetPage.world.where('viper1'), { x, y } = fleetPage.world.project(at); return [x / innerWidth, y / innerHeight]; });
    await page.mouse.move(600, 500);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(900, 500, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await sleep(1);
    const dragged = await page.evaluate(() => fleetPage.world.eye.yaw), [x, y] = await middle();
    assert.ok(Math.abs(((dragged - ahead + 540) % 360) - 180) > 60, `the mouse turned it from ${ahead} to ${dragged}`);
    assert.ok(Math.abs(x - 0.5) < 0.05 && y > 0.5 && y < 0.8, `it is still there, at ${x}, ${y}`);
    await press(8);
    await sleep(1.5);
    const straight = await page.evaluate(() => fleetPage.world.eye.yaw);
    assert.ok(Math.abs(((straight - ahead + 540) % 360) - 180) < 20, `it is behind again: ${straight}`);
    // Held down, the right stick keeps the rival in view.
    await pad({ buttons: { 11: 1 } });
    await sleep(2);
    const rival = await page.evaluate(() => { const { at } = fleetPage.world.where('mustang'), p = fleetPage.world.project(at); return { ...p, w: innerWidth, h: innerHeight }; });
    assert.ok(rival.front && rival.x > 0 && rival.x < rival.w && rival.y > 0 && rival.y < rival.h, JSON.stringify(rival));
    await shot('watching');
    await pad({ buttons: { 11: 0 } });
    await press(9);
    assert.equal(await flown(), null);
    await fleet.until(() => task('viper1') !== 'flown by hand', 5);
    assert.ok(await page.locator('header').isVisible());
});

test('a joystick, whose axes one has to choose', async () => {
    await pad({ mapping: '', id: 'Test stick', axes: [0, 0, 0, -0.5], buttons: {} });
    await open('viper1');
    await page.waitForFunction(() => /Axis 3: -0.5/.test(document.querySelector('[name=throttleAxis]').textContent));
    await page.getByLabel('Rudder axis').selectOption('2');
    await page.getByLabel('Throttle axis').selectOption('3');
    await page.getByLabel('Turn the pitch').check();
    await fly();
    await fleet.until(() => task('viper1') === 'flown by hand', 5);
    await pad({ axes: [0, -0.6, 0, 1] });
    await fleet.until(() => seen('viper1').loadG > 2 && seen('viper1').throttle < 0.05, 6);
    await pad({ axes: [0, 0, 0, -1] });
    await fleet.until(() => seen('viper1').throttle > 0.95, 6);
    await page.getByRole('button', { name: 'Give it back' }).click();
    assert.equal(await flown(), null);
    await pad({ mapping: 'standard', connected: false, axes: [0, 0, 0, 0] });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});

test('near the ground the pilot takes the stick, and gives it back', async () => {
    const start = { name: 'low', model: 'f16', team: 'blue', latitudeDeg: 47.2, longitudeDeg: 11.3, altitudeFt: 5000, headingDeg: 90, speedKt: 350 };
    assert.ok((await fleet.spawn(start)).accepted);
    await fleet.until(() => fleet.aircraft.has('low'), 5);
    await page.waitForFunction(() => fleetPage.fleet.aircraft.has('low'));
    await page.evaluate(() => { fleetPage.app.fly('low'); });
    const news = [];
    fleet.addEventListener('news', ({ detail }) => { if (detail.name === 'low') news.push(detail.text); });
    await page.keyboard.down('ArrowUp');
    await fleet.until(() => news.some(n => /pulling up/.test(n)), 30);
    await sleep(0.5);
    await shot('pull-up');
    await page.keyboard.up('ArrowUp');
    await fleet.until(() => seen('low').verticalFpm > 1000, 15);
    await page.keyboard.down('ArrowRight');
    await fleet.until(() => seen('low').rollDeg > 60, 10);
    await page.keyboard.up('ArrowRight');
    assert.equal(await flown(), 'low');
});

test('an aircraft that goes away ends it, and nothing else begins', async () => {
    await fleet.remove('low');
    await page.waitForFunction(() => !fleetPage.app.flying.name);
    await page.locator('#hint', { hasText: /low is gone/ }).waitFor({ timeout: 6000 });
    assert.equal(await page.locator('#fly').isVisible(), false);
    assert.ok(await page.locator('header').isVisible());
});

test('whoever stays behind the other wins the round', async () => {
    const at = { model: 'f16', latitudeDeg: 47.6, altitudeFt: 15000, headingDeg: 90, speedKt: 330 };
    assert.ok((await fleet.spawn({ ...at, name: 'ahead', team: 'red', longitudeDeg: 11 })).accepted);
    assert.ok((await fleet.spawn({ ...at, name: 'after', team: 'blue', longitudeDeg: 10.99 })).accepted); // 750 m behind
    await page.waitForFunction(() => ['ahead', 'after'].every(n => fleetPage.fleet.aircraft.has(n)));
    await page.evaluate(() => {
        globalThis.said = [];
        const { flying } = fleetPage.app, say = flying.say.bind(flying);
        flying.say = (text, ...rest) => { globalThis.said.push(text); say(text, ...rest); };
    });
    // Its pilot was in a mock fight, so whoever takes over is in it too.
    assert.ok((await fleet.order('after', 'mockFight', ['ahead'])).accepted);
    await page.waitForFunction(() => fleetPage.fleet.aircraft.get('after').mission.task === 'mock fight');
    await page.evaluate(() => fleetPage.app.fly('after'));
    // Its pilot hurried after the other one. Without less throttle it would fly past.
    await page.keyboard.down('s');
    await fleet.until(() => seen('after').throttle < 0.45, 10);
    await page.keyboard.up('s');
    await sleep(8);
    await shot('tail');
    await page.waitForFunction(() => globalThis.said.includes('This round is yours'), null, { timeout: 25000 });
    // The pilot fights on afterwards, and whoever takes over the other one has a rival behind.
    await page.keyboard.press('Escape');
    await fleet.until(() => task('after') === 'mock fight', 5);
    assert.ok((await fleet.order('ahead', 'levelOff')).accepted);
    await page.evaluate(() => fleetPage.app.fly('ahead'));
    await page.waitForFunction(() => globalThis.said.includes('This round is theirs'), null, { timeout: 60000 });
    await page.keyboard.press('Escape');
});

test('every model can be taken over, also while flying another one', { timeout: 120000 }, async () => {
    for (const [i, { id }] of fleet.models.entries()) {
        const reply = await fleet.spawn({ name: `one_${id}`, model: id, team: 'neutral', latitudeDeg: 47.8 + 0.02 * i, longitudeDeg: 11.5, altitudeFt: 9000, headingDeg: 90 });
        assert.ok(reply.accepted, reply.message);
    }
    const all = fleet.models.map(({ id }) => `one_${id}`);
    await page.waitForFunction(all => all.every(n => fleetPage.fleet.aircraft.has(n)), all);
    for (const [i, name] of all.entries()) {
        await page.evaluate(name => fleetPage.app.fly(name), name);
        await fleet.until(() => task(name) === 'flown by hand', 5);
        assert.equal(await page.evaluate(() => fleetPage.world.view), 'behind', name);
        if (i) await fleet.until(() => task(all[i - 1]) !== 'flown by hand', 5);
    }
    await page.keyboard.press('Escape');
    for (const name of all) await fleet.remove(name);
});

// Waits like the fleet, and says what was awaited in vain, and what these two were doing then.
const during = (what, met, seconds) => fleet.until(met, seconds).catch(error => {
    throw new Error(`${what}: ${error.message}; lince4: ${task('lince4')}, zorro3: ${task('zorro3')}, zorro1: ${task('zorro1')}`);
});

test('a seat in the mock fight over Huelva, while the scenario goes on', { timeout: 150000 }, async () => {
    await page.evaluate(() => { fleetPage.playScenario({ fightSeconds: 60 }); });
    await during('everybody is there', () => fleet.aircraft.size === 23 && fleet.aircraft.has('lince4'), 60);
    await page.waitForFunction(() => fleetPage.fleet.aircraft.size === 23);
    const before = names();
    // Well behind the diamond first: nobody holds the stick here, and the others are only 60 m away.
    assert.ok((await fleet.order('lince4', 'joinFormation', 'lince1', 0, 600, 100)).accepted);
    await sleep(8);
    await page.evaluate(() => fleetPage.app.fly('lince4'));
    await during('taking lince4', () => task('lince4') === 'flown by hand', 5);
    // T still reaches the radio, so that one can talk while flying.
    assert.deepEqual(await page.evaluate(() => {
        const { radio } = fleetPage, talk = radio.talk, heard = [];
        radio.talk = on => heard.push(on);
        for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code: 'KeyT', key: 't', bubbles: true, cancelable: true }));
        radio.talk = talk;
        return heard;
    }), [true, false]);
    // The scenario orders everybody to fight, also the one that a person flies, who keeps it.
    await during('the fight begins', () => task('zorro1') === 'mock fight', 90);
    await sleep(3);
    await shot('huelva');
    assert.equal(await flown(), 'lince4');
    assert.equal(task('lince4'), 'flown by hand');
    assert.equal(await page.evaluate(() => fleetPage.world.view), 'behind');
    assert.deepEqual(names(), before, 'nobody came or went');
    // Another one in the middle of it.
    await page.evaluate(() => fleetPage.app.fly('zorro3'));
    await during('taking zorro3', () => task('zorro3') === 'flown by hand' && task('lince4') === 'mock fight', 5);
    await page.keyboard.press('Escape');
    await during('giving zorro3 back', () => task('zorro3') === 'mock fight', 5);
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
