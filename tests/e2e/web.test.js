// The web page in a real browser. Set SHOTS to a folder to keep pictures.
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
    // The relief comes from the internet. The page has to work without it, and here it always has to.
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});
after(async () => {
    await browser?.close();
    fleet?.close();
    await sen?.stop();
});

const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };
const mission = name => fleet.aircraft.get(name).mission;
const pick = (name, options) => page.locator('#list button', { hasText: name }).click(options);
const tab = name => page.getByRole('tab', { name }).click();

test('it lists the aircraft and shows the instruments', async () => {
    await pick('viper1');
    await page.waitForFunction(() => /\d+ kt/.test(document.querySelector('#numbers dd').textContent));
    assert.match(await page.locator('#who').textContent(), /viper1, F-16C/);
    // The view really draws something: land, sky and aircraft are not one colour.
    await sleep(3);
    const colours = await page.evaluate(() => {
        fleetPage.world.draw(performance.now());
        const gl = document.querySelector('#view').getContext('webgl2'), pixel = new Uint8Array(4), seen = new Set();
        for (let x = 0.05; x < 1; x += 0.05) for (let y = 0.05; y < 1; y += 0.05) {
            gl.readPixels(x * gl.drawingBufferWidth, y * gl.drawingBufferHeight, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            seen.add(pixel.join());
        }
        return seen.size;
    });
    assert.ok(colours > 3, `${colours} colours`);
    await shot('one');
});

test('orders to one aircraft', async () => {
    await pick('viper1');
    await page.getByLabel('Heading, °').first().fill('200');
    await page.getByRole('button', { name: 'Turn', exact: true }).click();
    await fleet.until(() => Math.abs(mission('viper1').targetHeadingDeg - 200) < 0.5, 5);
    await page.locator('#orders').getByLabel('Altitude, ft').fill('24000');
    await page.getByRole('button', { name: 'Climb or descend' }).click();
    await fleet.until(() => Math.abs(mission('viper1').targetAltitudeFt - 24000) < 1, 5);
    await tab('Aerobatics');
    await page.getByRole('button', { name: 'Barrel roll' }).click();
    await fleet.until(() => /barrel roll/.test(mission('viper1').task), 5);
    await tab('Parts');
    await page.waitForFunction(() => document.querySelectorAll('.parts i').length === 15);
});

test('orders to several at once: a formation', async () => {
    await pick('viper2');
    await pick('mustang', { modifiers: ['Control'] });
    await pick('herky', { modifiers: ['Control'] });
    assert.equal(await page.locator('#who').textContent(), '3 aircraft');
    await tab('Formation');
    await page.getByLabel('Leader').selectOption('herky');
    await page.getByLabel('Spacing, m').fill('200');
    await page.getByRole('button', { name: 'Join up' }).click();
    await fleet.until(() => ['viper2', 'mustang'].every(n => mission(n).leader === 'herky'), 5);
    assert.equal(mission('herky').leader, '');
});

test('flares and an explosion', async () => {
    await pick('airbus');
    await tab('Fly');
    await page.getByRole('button', { name: 'Around' }).click();
    await page.getByLabel('Flares').fill('12');
    await page.getByRole('button', { name: 'Drop flares' }).click();
    await page.waitForFunction(() => fleetPage.fleet.flares.size >= 6);
    await shot('flares');
    await page.getByRole('button', { name: 'Explosion' }).click();
    await page.mouse.click(620, 600);
    await page.waitForFunction(() => /an explosion/.test(document.querySelector('#news').textContent));
    await shot('explosion');
    assert.equal(await page.locator('#hint').isVisible(), false);
});

test('a missile and bullets', async () => {
    await pick('viper1');
    await tab('Fly');
    await page.getByRole('button', { name: 'Fire bullets' }).click();
    await page.waitForFunction(() => fleetPage.fleet.shots.size >= 3);
    await tab('Chase');
    await page.getByLabel('Get behind').selectOption('herky');
    await page.getByRole('button', { name: 'Fire missile' }).click();
    await page.waitForFunction(() => [...fleetPage.fleet.shots.values()].some(s => s.missile));
    await sleep(1);
    await shot('missile');
    await page.waitForFunction(() => /a missile from viper1/.test(document.querySelector('#news').textContent), null, { timeout: 40000 });
});

test('a route marked on the ground', async () => {
    await pick('airbus');
    await page.getByRole('button', { name: 'Map' }).click();
    await tab('Route');
    await page.getByRole('button', { name: 'Mark points' }).click();
    await page.mouse.click(560, 300);
    await page.mouse.click(800, 480);
    await page.waitForFunction(() => document.querySelectorAll('#labels .point').length === 2);
    await shot('route');
    await page.getByRole('button', { name: 'Fly the route' }).click();
    await fleet.until(() => mission('airbus').route.length === 2, 5);
    const [a, b] = mission('airbus').route;
    // On the map north is up and east is right.
    assert.ok(a.latitudeDeg > b.latitudeDeg && a.longitudeDeg < b.longitudeDeg);
});

test('adding a group, a mock fight against another team, and removing it', async () => {
    await page.getByRole('button', { name: 'Add aircraft' }).click();
    const dialog = page.locator('#spawn');
    await dialog.getByLabel('Model').selectOption('a4');
    await dialog.getByLabel('Name').fill('halcon_1');
    await dialog.getByLabel('How many').fill('3');
    await dialog.getByLabel('Team').selectOption('red');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await fleet.until(() => ['halcon_1', 'halcon_2', 'halcon_3'].every(n => fleet.aircraft.has(n)), 8);
    await page.waitForFunction(() => document.querySelector('#who').textContent === '3 aircraft');
    await tab('Chase');
    await page.getByRole('button', { name: 'Mock fight' }).click();
    await fleet.until(() => /mock fight/.test(mission('halcon_2').task), 5);
    await page.getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('button', { name: 'Remove all 3?' }).click();
    await fleet.until(() => fleet.aircraft.size === 5, 5);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});

test('weather and the conversation with the commander', async () => {
    await page.getByRole('button', { name: 'Weather' }).click();
    await page.locator('#weather').getByLabel('Wind, kt').fill('35');
    await page.locator('#weather').getByRole('button', { name: 'Set' }).click();
    await fleet.until(() => fleet.weather.windKt === 35, 5);
    await page.getByLabel('Order in plain language').fill('<b>climb</b>');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForFunction(() => /Start the commander/.test(document.querySelector('#talk').textContent));
    // What people write is shown as text, never as part of the page.
    assert.match(await page.locator('#talk .you').first().textContent(), /<b>climb/);
});

test('the scenario starts from the page', async () => {
    await page.getByRole('button', { name: 'Scenario' }).click();
    await page.locator('#scenario').getByRole('button', { name: 'Play' }).click();
    await fleet.until(() => fleet.aircraft.size === 23, 40);
    await page.getByRole('button', { name: 'Tour' }).click();
    await sleep(4);
    await shot('scenario');
    assert.equal(await page.locator('#list button').count(), 23);
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
