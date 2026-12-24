// The fleet together with another program that publishes platforms of its own. They only meet on the network, through sen.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Sen } from '../../web/js/sen.js';
import { distanceBetween } from '../../web/js/fleet.js';
import { sleep, startSen, startTogether } from './harness.js';
import { choose, openMenu, pick } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, guests, fleet, other, browser;
const truth = new Map(); // what the other program publishes, by name

const setUp = async () => {
    [sen, guests] = await Promise.all([startSen('config/fleet.yaml', { online: true }), startSen('tests/guests/guests.yaml')]);
    fleet = await sen.connect();
    other = await new Sen(guests.socket).open();
    await other.watch('host', 'SELECT guests.GuestHost FROM local.guests');
    await other.watch('platforms', 'SELECT rpr.Platform FROM ig.result', {
        properties: ['spatial'], events: false,
        added: (name, _, type) => truth.set(name, type),
        removed: name => truth.delete(name),
    });
    await fleet.until(() => fleet.aircraft.size === 5 && fleet.contacts.size === 6 && truth.has('viper1') && truth.has('rafale'));
};
const tearDown = async () => {
    fleet?.close();
    other?.close();
    await Promise.all([sen?.stop(), guests?.stop()]);
    truth.clear();
};
before(() => startTogether(setUp, tearDown));
after(async () => {
    await browser?.close();
    await tearDown();
});

const at = name => {
    const { latitudeDeg: lat, longitudeDeg: lon } = fleet.find(name).instruments;
    return { lat, lon };
};
const mission = name => fleet.aircraft.get(name).mission;
const height = name => fleet.find(name).instruments.altitudeFt;

test('every platform of the other program is a contact, and none of our own', async () => {
    const seen = Object.fromEntries([...fleet.contacts.values()].map(c => [c.name, [c.kind, c.team, c.entityType, c.marking]]));
    assert.deepEqual(seen, {
        rafale: ['aircraft', 'red', '1.2.225.1.0.0.0', 'RAFALE01'], leopard: ['groundVehicle', 'red', '1.1.225.1.0.0.0', 'LEO 2'],
        fragata: ['surfaceVessel', 'neutral', '1.3.225.1.0.0.0', 'F101'], tritone: ['submersibleVessel', 'neutral', '1.4.225.1.0.0.0', 'S1'],
        pizarro: ['amphibiousVehicle', 'blue', '1.1.225.1.0.0.0', 'AAV'], dron: ['multiDomainPlatform', 'red', '1.0.225.1.0.0.0', 'UAV'],
    });
    assert.ok([...fleet.contacts.values()].every(c => c.source === 'guests'));
    // The other program sees both sides.
    for (const name of ['viper1', 'rafale']) assert.match(truth.get(name), /Aircraft/);
    await sleep(3); // the first position can be old: a program only sends a new one when it has to
    const before = at('leopard'), start = Date.now();
    await sleep(4);
    const speed = distanceBetween(before, at('leopard')) / ((Date.now() - start) / 1000);
    assert.ok(Math.abs(speed - 12.9) < 2, `the leopard drives at ${speed} m/s`);
    assert.ok(Math.abs(fleet.contacts.get('rafale').instruments.speedKt - 380) < 5);
    assert.ok(Math.abs(height('fragata')) < 5);
});

test('names are checked', async () => {
    assert.match((await fleet.order('viper1', 'chase', 'nobody', 300)).message, /nobody called nobody/);
    assert.equal((await fleet.order('viper1', 'evade', ['rafale', 'nobody'])).accepted, false);
    assert.match((await fleet.spawn({ name: 'rafale', model: 'f16', latitudeDeg: 47, longitudeDeg: 11 })).message, /another program/);
});

test('our aircraft fly with, over and against them', async () => {
    const start = (name, model, near, km, altitudeFt, speedKt) => fleet.spawn({
        name, model, latitudeDeg: at(near).lat - km / 111.2, longitudeDeg: at(near).lon, altitudeFt, headingDeg: 90, speedKt,
    });
    for (const reply of await Promise.all([
        start('wing', 'f16', 'rafale', 1.5, 21000, 270), start('hunter', 'f15', 'rafale', 3, 21000, 270), start('scout', 'p51d', 'leopard', 3, 6000, 0),
        start('guard', 'c130', 'fragata', 6, 4500, 0), start('attacker', 'f16', 'pizarro', 6, 7000, 0),
    ])) assert.ok(reply.accepted, reply.message);
    await fleet.until(() => ['wing', 'hunter', 'scout', 'guard', 'attacker'].every(n => fleet.aircraft.has(n)));
    const news = [];
    fleet.addEventListener('news', ({ detail: { name, text } }) => news.push(`${name}: ${text}`));
    for (const [name, ...order] of [
        ['wing', 'joinFormation', 'rafale', 60, 40, 0], ['hunter', 'chase', 'rafale', 500], ['scout', 'chase', 'leopard', 300],
        ['guard', 'joinFormation', 'fragata', 60, 60, 0], ['attacker', 'mockFight', ['pizarro']], ['airbus', 'evade', ['rafale']],
    ]) assert.ok((await fleet.order(name, ...order)).accepted, order.join(' '));

    await fleet.until(() => mission('wing').phase === 'in position' && /on the tail of rafale/.test(mission('hunter').phase)
        && mission('scout').phase === 'circling over leopard' && mission('guard').phase === 'circling over fragata'
        && news.includes('attacker: passed over pizarro'), 150);
    assert.equal(mission('wing').leader, 'rafale');
    // The pilot believes to be in position; here is what the rest of the world sees.
    await sleep(15);
    let worst = 0, compared = 0;
    for (let i = 0; i < 50; ++i) {
        await sleep(0.1);
        for (const a of fleet.aircraft.get('wing').samples) {
            // Only positions of the same moment can be compared: they fly 200 m in a second.
            const b = fleet.contacts.get('rafale').samples.find(s => Math.abs(s.time - a.time) < 2);
            if (!b) continue;
            const place = s => ({ lat: s.latitudeDeg, lon: s.longitudeDeg });
            worst = Math.max(worst, Math.abs(distanceBetween(place(a), place(b)) - Math.hypot(60, 40)));
            ++compared;
        }
    }
    assert.ok(compared > 20, `${compared} positions compared`);
    assert.ok(worst < 10, `${worst} m off its place`);
    assert.ok(distanceBetween(at('scout'), at('leopard')) < 4000);
    assert.ok(height('scout') > height('leopard') + 2000);
});

test('the page shows them and gives orders about them', async () => {
    const problems = [];
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
    page.on('pageerror', error => problems.push(error.message));
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#others button').length === 6 && document.querySelectorAll('#list button').length === 10);
    // Without aircraft of ours there is nothing to order.
    await openMenu(page, 'fragata');
    assert.match(await page.locator('#menu_note').textContent(), /takes no orders/);
    assert.equal(await page.locator('#choices select').count(), 0);
    await pick(page, 'viper1');
    await openMenu(page, 'fragata');
    assert.equal(await page.locator('#menu_who').textContent(), 'viper1, about fragata');
    assert.match(await page.locator('#others button', { hasText: 'fragata' }).textContent(), /ship, guests, F101/);
    await choose(page, 'Chase, fight', 'Chase');
    assert.equal(await page.getByLabel('Get behind').inputValue(), 'fragata');
    await page.getByRole('button', { name: 'Chase', exact: true }).click();
    await fleet.until(() => mission('viper1').chasing === 'fragata', 5);
    await openMenu(page, 'leopard');
    await choose(page, 'Formation', 'Vic');
    assert.equal(await page.getByLabel('Leader').inputValue(), 'leopard');
    await page.getByRole('button', { name: 'Join up' }).click();
    await fleet.until(() => mission('viper1').leader === 'leopard', 5);
    await openMenu(page, 'dron');
    await choose(page, 'Chase, fight', 'Mock fight');
    assert.equal(await page.getByLabel('Rivals').inputValue(), 'dron');
    await page.getByRole('button', { name: 'Start the mock fight' }).click();
    await fleet.until(() => mission('viper1').chasing === 'dron', 5);
    await openMenu(page, 'fragata');
    await choose(page, 'Chase, fight', 'Chase');
    await sleep(2);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'contacts.png') });

    // Who leaves is gone from everywhere, and the pilots notice.
    await other.invoke('host', 'host', 'leave', 'leopard');
    await fleet.until(() => !fleet.contacts.has('leopard') && !/leopard/.test(mission('scout').task), 5);
    await page.waitForFunction(() => document.querySelectorAll('#others button').length === 5);
    assert.deepEqual(problems, []);
});

test('when the other program ends, the fleet flies on', async () => {
    other.close();
    await guests.stop();
    await fleet.until(() => fleet.contacts.size === 0, 20);
    await fleet.until(() => mission('wing').leader === '' && /heading/.test(mission('wing').task), 5);
    assert.ok(sen.running);
    assert.ok((await fleet.order('wing', 'flyHeading', 90, 'shortest')).accepted);
});
