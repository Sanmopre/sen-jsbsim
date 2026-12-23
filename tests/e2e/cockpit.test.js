// A person flies: the cockpit view, gamepad, joystick and keyboard, and the mock fights. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { sleep, startSen } from './harness.js';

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
const flown = () => page.evaluate(() => fleetPage.app.cockpit.name);
const pad = change => page.evaluate(({ axes, buttons = {}, ...rest }) => {
    Object.assign(globalThis.pad, rest);
    if (axes) globalThis.pad.axes = axes;
    for (const [i, value] of Object.entries(buttons)) globalThis.pad.buttons[i] = { pressed: value > 0.5, value };
}, change);
const press = async button => { await pad({ buttons: { [button]: 1 } }); await sleep(0.3); await pad({ buttons: { [button]: 0 } }); await sleep(0.2); };
const open = async what => {
    await page.getByRole('button', { name: 'Fly yourself' }).click();
    if (what) await page.locator('#fly').getByLabel('Flight').selectOption(what);
};
const fly = () => page.locator('#fly').getByRole('button', { name: 'Fly', exact: true }).click();

test('taking over an aircraft with a gamepad', async () => {
    await open();
    assert.ok(await page.locator('#fly [value=chosen]').isDisabled(), 'nobody is chosen yet');
    assert.match(await page.locator('#fly_pad').textContent(), /No gamepad/);
    await page.locator('#fly').getByRole('button', { name: 'Close' }).click();
    await page.locator('#list button').filter({ hasText: 'viper1' }).click();
    await pad({ connected: true });
    await open('chosen');
    await page.waitForFunction(() => /Test pad/.test(document.querySelector('#fly_pad').textContent));
    await shot('dialog');
    await fly();
    await fleet.until(() => task('viper1') === 'flown by hand', 5);
    assert.equal(await flown(), 'viper1');
    assert.ok(!(await page.locator('header').isVisible()) && (await page.locator('#hud').isVisible()));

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

test('flares, bullets, a missile, looking around and the view from behind', async () => {
    const flares = fleet.flares.size;
    await press(1);
    await fleet.until(() => fleet.flares.size > flares, 5);
    await pad({ buttons: { 0: 1 } });
    await fleet.until(() => [...fleet.shots.values()].some(s => !s.missile), 5);
    await pad({ buttons: { 0: 0 } });
    // A blue aircraft among neutral ones and friends has nobody to fire at, until the person picks somebody.
    await page.evaluate(() => fleetPage.app.cockpit.aim('mustang'));
    await press(2);
    await fleet.until(() => [...fleet.shots.values()].some(s => s.missile), 5);
    const ahead = await page.evaluate(() => fleetPage.world.eye.yaw);
    await pad({ axes: [0, 0, 0.6, 0] });
    await sleep(2);
    const aside = await page.evaluate(() => fleetPage.world.eye.yaw);
    assert.ok(Math.abs(((aside - ahead + 540) % 360) - 180) > 30, `the head turned from ${ahead} to ${aside}`);
    await shot('aside');
    await pad({ axes: [0, 0, 0, 0] });
    await press(8);
    await shot('behind');
    assert.equal(await flown(), 'viper1', 'the other view does not end it');
    await press(9);
    assert.equal(await flown(), null);
    await fleet.until(() => task('viper1') !== 'flown by hand', 5);
    assert.ok(await page.locator('header').isVisible());
});

test('a joystick, whose axes one has to choose', async () => {
    await pad({ mapping: '', id: 'Test stick', axes: [0, 0, 0, -0.5], buttons: {} });
    await open('chosen');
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
    await page.evaluate(() => { fleetPage.select(['low']); fleetPage.app.cockpit.enter('low'); });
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

test('an aircraft that goes away ends it, and offers another go', async () => {
    await fleet.remove('low');
    await page.waitForFunction(() => !fleetPage.app.cockpit.name);
    await page.locator('#fly_ended').waitFor({ timeout: 6000 });
    assert.match(await page.locator('#fly_ended').textContent(), /low is gone/);
    await page.locator('#fly').getByRole('button', { name: 'Close' }).click();
});

test('whoever stays behind the other wins the round', async () => {
    const at = { model: 'f16', latitudeDeg: 47.6, altitudeFt: 15000, headingDeg: 90, speedKt: 330 };
    assert.ok((await fleet.spawn({ ...at, name: 'ahead', team: 'red', longitudeDeg: 11 })).accepted);
    assert.ok((await fleet.spawn({ ...at, name: 'after', team: 'blue', longitudeDeg: 10.99 })).accepted); // 750 m behind
    await page.waitForFunction(() => ['ahead', 'after'].every(n => fleetPage.fleet.aircraft.has(n)));
    await page.evaluate(() => {
        globalThis.said = [];
        const { cockpit } = fleetPage.app, say = cockpit.say.bind(cockpit);
        cockpit.say = (text, ...rest) => { globalThis.said.push(text); say(text, ...rest); };
        fleetPage.select(['after']);
        cockpit.enter('after', ['ahead']);
    });
    await sleep(8);
    await shot('tail');
    await page.waitForFunction(() => globalThis.said.includes('This round is yours'), null, { timeout: 25000 });
    // The other way round it is theirs.
    await page.evaluate(() => { fleetPage.app.cockpit.leave(); fleetPage.select(['ahead']); fleetPage.app.cockpit.enter('ahead', ['after']); });
    await page.waitForFunction(() => globalThis.said.includes('This round is theirs'), null, { timeout: 25000 });
    await page.keyboard.press('Escape');
});

test('alone and one against one, one sits in the cockpit and stays there', async () => {
    for (const [what, size] of [['free', 1], ['duel', 2]]) {
        await open(what);
        await fly();
        await page.waitForFunction(() => fleetPage.app.cockpit.name === 'pilot1', null, { timeout: 30000 });
        await sleep(1.5); // the page looks at everybody once the first ones are there
        assert.equal(await page.evaluate(() => fleetPage.world.view), 'cockpit', what);
        assert.equal(fleet.aircraft.size, size);
        await page.keyboard.press('Escape');
    }
});

test('two against two, with rounds, and the pilot fights on afterwards', async () => {
    await open('pairs');
    await fly();
    await page.waitForFunction(() => fleetPage.app.cockpit.name === 'pilot1', null, { timeout: 30000 });
    assert.deepEqual([...fleet.aircraft.keys()].sort(), ['pilot1', 'rival1', 'rival2', 'wingman1']);
    assert.deepEqual(['rival1', 'rival2', 'wingman1'].map(task), Array(3).fill('mock fight'));
    // T still reaches the radio, so that one can talk while flying.
    assert.deepEqual(await page.evaluate(() => {
        const { radio } = fleetPage, talk = radio.talk, heard = [];
        radio.talk = on => heard.push(on);
        for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code: 'KeyT', key: 't', bubbles: true, cancelable: true }));
        radio.talk = talk;
        return heard;
    }), [true, false]);
    await sleep(6);
    await shot('fight');
    await page.keyboard.press('Escape');
    await fleet.until(() => task('pilot1') === 'mock fight', 5);
    assert.equal(await page.locator('#fly').isVisible(), false);
});

test('a seat in the big fight over Huelva', { timeout: 120000 }, async () => {
    await open('huelva');
    await page.locator('#fly').getByLabel('Aircraft').selectOption('f15');
    await fly();
    await page.waitForFunction(() => fleetPage.app.cockpit.name === 'lince4', null, { timeout: 60000 });
    assert.equal(fleet.aircraft.get('lince4').model.id, 'f15');
    await fleet.until(() => fleet.aircraft.size === 23 && task('lince4') === 'flown by hand', 20);
    await sleep(3);
    await shot('huelva');
    await page.keyboard.press('Escape');
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
