// Recording and playing, from the web page. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { distanceBetween } from '../../web/js/fleet.js';
import { repository, root, sleep, startSen, withoutGuests } from './harness.js';
import { more } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const folder = mkdtempSync(join(tmpdir(), 'recordings-'));
const problems = [], heard = { news: [], detonated: [] };
let sen, fleet, browser, page, recorded;

function configure(name, text) {
    writeFileSync(join(folder, name), text);
    return join(folder, name);
}

before(async () => {
    const config = readFileSync(join(root, 'config/fleet.yaml'), 'utf8');
    sen = await startSen(configure('fleet.yaml', config.replace('recordingFolder: recordings', () => `recordingFolder: '${join(folder, 'mine')}'`)));
    fleet = await sen.connect({ rateHz: 60 });
    fleet.addEventListener('news', ({ detail: { name, text } }) => heard.news.push(`${name}: ${text}`));
    fleet.addEventListener('detonated', ({ detail }) => heard.detonated.push(detail));
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => problems.push(error.message));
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

const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };
const placeOf = ({ latitudeDeg: lat, longitudeDeg: lon }) => ({ lat, lon });
const isIdle = () => fleet.recorder.state === 'idle';

// Everything that the instruments of an aircraft show from now on: [text, clock in ms]
function follow(name) {
    const seen = [], timer = setInterval(() => {
        const now = JSON.stringify(fleet.aircraft.get(name)?.instruments);
        if (now && now !== seen.at(-1)?.[0]) seen.push([now, Date.now()]);
    }, 5).unref();
    return () => { clearInterval(timer); return seen; };
}

// Where on the way that was flown a place is: how far beside it, in m, and at what time it was there, in ms.
// A busy computer does not show every step, neither live nor played, so not every place was seen twice.
function onTheWay(values, flown, times) {
    const at = JSON.parse(values), metresPerDeg = 111320, east = metresPerDeg * Math.cos(at.latitudeDeg * Math.PI / 180);
    const [xs, ys, zs] = [['longitudeDeg', east], ['latitudeDeg', metresPerDeg], ['altitudeFt', 0.3048]]
        .map(([key, scale]) => flown.map(place => (place[key] - at[key]) * scale));
    let nearest = { metres: Infinity };
    for (let i = 1; i < flown.length; ++i) {
        const [x, y, z] = [xs, ys, zs].map(all => all[i] - all[i - 1]);
        const part = Math.min(1, Math.max(0, -(xs[i - 1] * x + ys[i - 1] * y + zs[i - 1] * z) / (x * x + y * y + z * z || 1)));
        const metres = Math.hypot(xs[i - 1] + part * x, ys[i - 1] + part * y, zs[i - 1] + part * z);
        if (metres < nearest.metres) nearest = { metres, time: times[i - 1] + part * (times[i] - times[i - 1]) };
    }
    return nearest;
}

async function playFromPage(path) {
    await more(page, 'Play recording');
    await page.getByLabel('Folder of the recording').fill(path);
    await page.locator('#recording').getByRole('button', { name: 'Play', exact: true }).click();
}

test('what was recorded happens again, and then the fleet goes on from where it was', async () => {
    const live = follow('viper1');
    await more(page, 'Record');
    await fleet.until(() => fleet.recorder.state === 'recording', 5);
    const began = Date.now();
    await sleep(1);
    assert.ok((await fleet.order('viper1', 'flyFigure', 'aileronRoll', 'left')).accepted);
    assert.ok((await fleet.order('viper1', 'dropFlares', 4)).accepted);
    assert.ok((await fleet.order('viper2', 'fireBullets', 5)).accepted);
    await sleep(3);
    assert.ok((await fleet.detonate(47.1, 11.4, 5000, 'large')).accepted);
    assert.ok((await fleet.remove('mustang')).accepted);
    await sleep(2);
    await shot('recording');
    await page.locator('#record', { hasText: /Stop \d/ }).click();
    await fleet.until(isIdle, 5);
    const took = (Date.now() - began) / 1000; // a slow computer takes its time to press a button
    const flown = live();
    recorded = fleet.recorder.path;
    await fleet.until(() => fleet.recorder.recordings.includes(recorded), 5);
    assert.ok(readdirSync(recorded).includes('runtime'));

    // Fly on, so that now and then differ.
    await sleep(3);
    const flying = follow('viper2');
    let left; // where it was at the moment that the recording began to play
    fleet.addEventListener('recorder', () => { left = placeOf(JSON.parse(flying().at(-1)[0])); }, { once: true });
    heard.news.length = heard.detonated.length = 0;
    await playFromPage(`"${recorded}${sep}"`); // as pasted from a file manager
    await fleet.until(() => fleet.recorder.state === 'playing', 5);
    await fleet.until(() => fleet.aircraft.has('mustang'), 5);
    const again = follow('viper1');
    const { length } = fleet.recorder;
    assert.ok(Math.abs(length - took) < 1, `${length} s instead of ${took} s`);
    await fleet.until(() => fleet.flares.size === 4 && fleet.shots.size > 0, 5);
    await fleet.until(() => !fleet.others.length, 5); // the twins on the entity bus are not strangers
    assert.ok(await page.locator('[data-open=weather]').isDisabled());
    assert.equal((await fleet.spawn({ name: 'late', model: 'f16', latitudeDeg: 47, longitudeDeg: 11 })).accepted, false);
    await assert.rejects(fleet.order('viper1', 'levelOff'), 'nobody is there to take orders');
    await shot('playing');
    await fleet.until(() => !fleet.aircraft.has('mustang'), 8);
    const seen = again();
    let back; // where it came back, however late this test looks
    const cameBack = ({ detail: name }) => { if (name === 'viper2') back ??= placeOf(fleet.aircraft.get(name).instruments); };
    fleet.addEventListener('recorder', () => fleet.addEventListener('added', cameBack), { once: true });
    await fleet.until(isIdle, length + 5);

    const way = flown.map(([values]) => JSON.parse(values)), times = flown.map(([, time]) => time);
    const places = seen.map(([values]) => onTheWay(values, way, times));
    const furthest = Math.max(...places.map(({ metres }) => metres));
    assert.ok(seen.length > 10 && furthest < 5, `${seen.length} places, up to ${furthest} m from where it flew`);
    const pace = (seen.at(-1)[1] - seen[0][1]) / (places.at(-1).time - places[0].time);
    assert.ok(Math.abs(pace - 1) < 0.1, `it plays at ${pace} times the speed`);
    assert.equal(heard.detonated.filter(([, , , size]) => size === 'large').length, 1);
    assert.ok(heard.news.some(text => /the recording is over/.test(text)), heard.news.join('\n'));

    await fleet.until(() => fleet.aircraft.size === 4, 5);
    fleet.removeEventListener('added', cameBack);
    const between = distanceBetween(left, back);
    assert.ok(between < 500, `it did not wait: it came back ${between} m from where it left`);
    assert.ok((await fleet.order('viper1', 'levelOff')).accepted);
    await sleep(1);
    assert.ok(distanceBetween(back, placeOf(fleet.aircraft.get('viper2').instruments)) > 100, 'it flies on');
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 4 && !document.querySelector('#orders').inert);
});

test('it can be stopped, played again and recorded again', async () => {
    for (let i = 0; i < 2; ++i) {
        await playFromPage(recorded);
        await fleet.until(() => fleet.recorder.seconds > 0.5 && fleet.aircraft.size === 5, 5);
        await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
        await page.locator('#replay', { hasText: /Stop \d/ }).click();
        await fleet.until(() => isIdle() && fleet.aircraft.size === 4, 5);
    }
    const before = fleet.recorder.recordings.length;
    assert.ok((await fleet.record()).accepted);
    assert.equal((await fleet.record()).accepted, false);
    assert.equal((await fleet.play(recorded)).accepted, false);
    await sleep(1);
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(() => fleet.recorder.recordings.length === before + 1, 5);
});

test('recordings right after each other are all there', async () => {
    const paths = [];
    for (let i = 0; i < 4; ++i) {
        assert.ok((await fleet.record()).accepted);
        if (i === 3) await sleep(0.5);
        paths.push(/in (.*)/.exec((await fleet.stopRecorder()).message)[1]);
    }
    assert.equal(new Set(paths).size, 4);
    await fleet.until(() => paths.every(path => fleet.recorder.recordings.includes(path)), 5);
    for (const path of paths) {
        const reply = await fleet.play(path);
        assert.ok(reply.accepted, reply.message);
        await fleet.until(() => fleet.recorder.state === 'playing', 5); // the news of it can come after the answer
        await fleet.until(isIdle, 5);
    }
    await fleet.until(() => fleet.aircraft.size === 4, 5);
});

test('the tools of sen can read it', { skip: process.platform === 'win32' }, () => {
    const program = process.env.APP ? join(root, 'bin', 'sen') : process.env.SEN;
    const text = execFileSync(program, ['archive', 'info', recorded], { encoding: 'utf8' });
    assert.match(text, /objects:\s+[1-9]/);
});

test('what is no recording, or a damaged one, is refused or ends', async () => {
    await playFromPage(folder);
    await page.waitForFunction(() => /there is no sen recording in/.test(document.querySelector('#replay_problem').textContent));
    await page.locator('#replay_cancel').click();
    assert.ok(isIdle() && fleet.aircraft.size === 4);

    const cut = join(folder, 'cut');
    cpSync(recorded, cut, { recursive: true });
    truncateSync(join(cut, 'runtime'), Math.floor(statSync(join(cut, 'runtime')).size / 2));
    assert.ok((await fleet.play(cut)).accepted);
    await fleet.until(() => fleet.recorder.state === 'playing', 5);
    await fleet.until(() => isIdle() && fleet.aircraft.size === 4, 10);

    const broken = join(folder, 'broken');
    cpSync(recorded, broken, { recursive: true });
    writeFileSync(join(broken, 'types'), 'nonsense');
    const reply = await fleet.play(broken);
    assert.equal(reply.accepted, false);
    assert.match(reply.message, /cannot open/);
    assert.ok(sen.running && fleet.aircraft.size === 4);
});

// The other program is not in a release.
test('a recording that another program made with the recorder of sen', { skip: withoutGuests }, async () => {
    const guests = readFileSync(join(repository, 'tests/guests/guests.yaml'), 'utf8').replace('- name: ether\n    group: 2', `- name: recorder
    group: 2
    recordings:
      - {name: theirs, folder: '${folder}', indexKeyframes: true, indexObjects: true, keyframePeriod: 1 s, autoStart: true,
         selections: [SELECT * FROM ig.result, SELECT * FROM local.kernel]}`);
    const other = await startSen(configure('guests.yaml', guests));
    await sleep(10); // long enough that it still plays when a slow computer has drawn it
    await other.stop(); // in the middle of it
    await playFromPage(join(folder, 'theirs'));
    await fleet.until(() => fleet.others.length === 6, 5);
    assert.equal(fleet.aircraft.size, 0);
    const rafale = fleet.contacts.get('rafale');
    await fleet.until(() => rafale.samples.length, 5);
    const from = rafale.samples.at(-1);
    assert.deepEqual([rafale.kind, rafale.team, rafale.marking], ['aircraft', 'red', 'RAFALE01']);
    await page.waitForFunction(() => document.querySelectorAll('#others button').length === 6);
    await sleep(1.5);
    const to = rafale.samples.at(-1); // also if it has played to the end by now
    await shot('playing_others');
    const speed = distanceBetween(placeOf(from), placeOf(to)) / ((to.time - from.time) / 1000);
    assert.ok(speed > 100 && speed < 350, `${speed} m/s`);
    await fleet.until(() => isIdle() && fleet.aircraft.size === 4 && !fleet.others.length, 20);
});

test('nothing went wrong on the page', () => {
    assert.deepEqual(problems, []);
    assert.ok(sen.running, sen.output);
});
