// What breaks on an aircraft, seen from the page, from the bus and from the chair of the pilot. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { startSen } from './harness.js';
import * as on from './page.js';
import { FAILURES } from '../../web/js/catalog.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, fleet, browser, page;
const problems = [], news = [];
const twins = new Map(); // what Iris sees of each rpr.Aircraft

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    fleet.addEventListener('news', ({ detail: { name, text } }) => news.push(`${name}: ${text}`));
    await fleet.sen.watch('entities', 'SELECT rpr.Aircraft FROM ig.result', {
        added: (name, values) => twins.set(name, values),
        changed: (name, values) => Object.assign(twins.get(name), values),
        removed: name => twins.delete(name),
    });
    await fleet.until(() => fleet.aircraft.size === 5 && twins.size === 5 && fleet.models.length > 0);
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
    page.on('pageerror', error => problems.push(error.message));
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});
after(async () => {
    await browser?.close();
    fleet?.close();
    await sen?.stop();
});

const troubles = name => fleet.aircraft.get(name).troubles ?? [];
const said = pattern => fleet.until(() => news.some(n => pattern.test(n)), 60);
const look = name => { const { flamesPresent, smokePlumePresent, damageState, trailingEffectsCode } = twins.get(name); return [flamesPresent, smokePlumePresent, damageState, trailingEffectsCode]; };
const burning = count => page.waitForFunction(n => {
    let fires = 0;
    fleetPage.world.route.parent.traverse(it => { fires += it.name === 'fire' && it.visible; });
    return fires === n;
}, count);
const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };

test('every model says what can fail on it, and the page has a name for all of that', () => {
    for (const { id, failures, engines, category } of fleet.models) {
        assert.ok(failures.length >= 3, id);
        assert.equal(failures.includes('engineFire'), category !== 'glider', id);
        assert.equal(engines, { a320: 2, b737: 2, c310: 2, f15: 2, t38: 2, c130: 4, sgs233: 0 }[id] ?? 1, id);
        for (const failure of failures) assert.ok(FAILURES[failure], `${id}: ${failure}`);
    }
});

test('a burning engine from the menu: the pilot, the page and Iris all notice, until the fire is out', { timeout: 120000 }, async () => {
    assert.deepEqual(look('herky'), [false, false, 'noDamage', 'noTrail']);
    await on.pick(page, 'herky', { button: 'right' });
    await on.choose(page, 'Failures', 'Engine fire');
    await page.locator('#orders').getByLabel('Which').selectOption({ label: 'Engine 2' });
    await page.locator('#menu').getByRole('button', { name: 'Break it', exact: true }).click();
    await fleet.until(() => troubles('herky').length === 1, 10);
    assert.deepEqual(troubles('herky'), [{ failure: 'engineFire', engine: 2, burning: true }]);
    await fleet.until(() => twins.get('herky').flamesPresent, 5);
    assert.deepEqual(look('herky'), [true, true, 'moderateDamage', 'noTrail']);
    await page.waitForFunction(() => /fire/i.test(document.querySelector('#troubles').textContent));
    // Something burns in the picture, at one engine and no other.
    await burning(1);
    await shot('fire');
    await said(/herky: fire in engine 2, shutting it down/);
    await said(/herky: the fire is out/);
    await fleet.until(() => !twins.get('herky').flamesPresent, 5);
    assert.deepEqual(look('herky'), [false, false, 'slightDamage', 'noTrail']);
    await burning(0);
    assert.deepEqual([(await fleet.order('herky', 'fail', 'engineFailure', 2)).accepted, (await fleet.order('herky', 'fail', 'engineFailure', 5)).accepted], [false, false]);
});

test('losing fuel leaves a trail, and a repair ends everything', { timeout: 60000 }, async () => {
    await on.pick(page, 'viper1', { button: 'right' });
    await on.choose(page, 'Failures', 'Fuel leak');
    await page.locator('#menu').getByRole('button', { name: 'Break it', exact: true }).click();
    await fleet.until(() => twins.get('viper1').trailingEffectsCode === 'smallTrail', 10);
    await said(/viper1: losing fuel/);
    assert.equal((await fleet.order('viper1', 'flyFigure', 'loop', 'left')).accepted, false, 'not with a leak');
    assert.equal((await fleet.order('viper1', 'fail', 'fuelLeak', 0)).accepted, false, 'it has one already');
    await on.pick(page, 'viper1', { button: 'right' });
    await on.choose(page, 'Failures', 'Repair');
    await page.locator('#menu').getByRole('button', { name: 'Repair everything', exact: true }).click();
    await fleet.until(() => troubles('viper1').length === 0 && twins.get('viper1').trailingEffectsCode === 'noTrail', 10);
    await page.waitForFunction(() => document.querySelector('#troubles').textContent.trim() === '');
    assert.equal((await fleet.order('viper1', 'repair')).accepted, false, 'nothing is broken');
});

test('something at random for everybody, and nobody falls', { timeout: 60000 }, async () => {
    const names = [...fleet.aircraft.keys()];
    await fleet.order('herky', 'repair');
    await on.pick(page, names[0]);
    for (const name of names.slice(1)) await on.pick(page, name, { modifiers: ['Control'] });
    await on.choose(page, 'Failures', 'Something at random');
    await page.locator('#menu').getByRole('button', { name: 'Break something', exact: true }).click();
    await fleet.until(() => names.every(n => troubles(n).length === 1), 10);
    await new Promise(resolve => setTimeout(resolve, 15000));
    assert.deepEqual([...fleet.aircraft.keys()].sort(), names.sort());
    for (const name of names) assert.ok((await fleet.order(name, 'repair')).accepted || !troubles(name).length, name);
    await fleet.until(() => names.every(n => troubles(n).length === 0), 10);
});

test('nothing went wrong in the page', () => {
    assert.deepEqual(problems, []);
    assert.ok(sen.running, sen.output.slice(-2000));
});
