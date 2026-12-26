// The ground from files on this computer, without internet: heightManager, and the page with it. The files are made up here. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { idOf, Writer } from '../../tools/heights/pmtiles.js';
import { sleep, startSen } from './harness.js';
import { more } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const folder = mkdtempSync(join(tmpdir(), 'heights-')), making = mkdtempSync(join(tmpdir(), 'making-'));
const INNSBRUCK = { lat: 47.26, lon: 11.36 }, FAR = { lat: 40, lon: -100 };
const problems = [];
let sen, fleet, browser, page;

// A square with one height, as a picture.
function plain(metres) {
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), check = Buffer.alloc(4);
        size.writeUInt32BE(data.length);
        check.writeUInt32BE(crc32(body));
        return Buffer.concat([size, body, check]);
    };
    const value = metres + 32768, row = Buffer.from([0, ...Array(256).fill([value >> 8, value & 255, 0]).flat()]);
    const head = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 2, 0, 0, 0]);
    return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(256).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const squareOf = ({ lat, lon }, z) => {
    const n = 2 ** z;
    return [z, Math.floor(((lon + 180) / 360) * n), Math.floor((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * n)];
};

// squares: [z, x, y, picture]
async function make(name, squares) {
    const path = join(making, name), writer = new Writer(path);
    for (const square of squares.sort((a, b) => idOf(...a) - idOf(...b))) writer.add(...square);
    await writer.finish('png', { west: -180, south: -85, east: 180, north: 85 }, { name, attribution: name === 'small.pmtiles' ? `the maker of ${name} (and all the others)` : undefined });
    return path;
}
const install = path => copyFileSync(path, join(folder, path.split(/[\\/]/).at(-1)));

const text = (x, y) => Buffer.from(`square ${x} ${y}`);
const files = () => fleet.sen.invoke('heights', 'heightManager', 'getFiles');
const square = async (...at) => Buffer.from(await fleet.sen.invoke('heights', 'heightManager', 'square', ...at), 'base64');

before(async () => {
    // The whole world is 1000 m high, the land around Innsbruck 2000 m, down to level 12.
    const world = [[0, 0, 0], ...[0, 1].flatMap(x => [0, 1].map(y => [1, x, y]))].map(at => [...at, plain(1000)]), alps = [];
    for (let z = 6; z <= 12; ++z) {
        const [, x, y] = squareOf(INNSBRUCK, z);
        for (let i = -4; i <= 4; ++i) for (let j = -4; j <= 4; ++j) alps.push([z, x + i, y + j, plain(2000)]);
    }
    install(await make('small.pmtiles', [...world, ...alps]));
    sen = await startSen('config/fleet.yaml', { edit: yaml => yaml.replace('folder: heights', `folder: '${folder.replaceAll('\\', '/')}'`) });
    fleet = await sen.connect();
    const { heightBus } = await (await fetch(new URL('buses.json', sen.page))).json();
    const seen = new Promise(resolve => { fleet.sen.watch('heights', `SELECT fleet.HeightManager FROM ${heightBus}`, { added: resolve }); });
    await seen;
});
after(async () => {
    await browser?.close();
    fleet?.close();
    await sen?.stop();
    for (const one of [folder, making]) rmSync(one, { recursive: true, force: true, maxRetries: 5 });
});

test('a square comes out of the file as it went in', async () => {
    assert.deepEqual(await files(), ['small.pmtiles']);
    assert.equal(JSON.parse(await fleet.sen.invoke('heights', 'heightManager', 'about', 'small.pmtiles')).name, 'small.pmtiles');
    assert.ok(!await fleet.sen.invoke('heights', 'heightManager', 'about', 'none.pmtiles'));
    assert.deepEqual(await square(0, 0, 0), plain(1000));
    assert.deepEqual(await square(...squareOf(INNSBRUCK, 12)), plain(2000));
    for (const none of [[2, 0, 0], [12, 0, 0], [0, 1, 0], [1, 0, 2], [31, 5, 5], [4294967295, 4294967295, 4294967295]]) assert.equal((await square(...none)).length, 0, `${none}`);
});

test('files can come while it runs, also large ones, and broken ones do no harm', async () => {
    // Enough of them for more than one directory, and each different.
    const many = [];
    for (let x = 1000; x < 1100; ++x) for (let y = 300; y < 400; ++y) if ((x + y) % 3) many.push([11, x, y, text(x, y)]);
    const large = await make('large.pmtiles', many), bytes = readFileSync(large);
    assert.ok(bytes.readBigUInt64LE(48) > 0, 'it has further directories');
    writeFileSync(join(folder, 'half.pmtiles'), bytes.subarray(0, bytes.length - 100));
    writeFileSync(join(folder, 'other.pmtiles'), 'something else');
    writeFileSync(join(folder, 'empty.pmtiles'), '');
    const wrong = Buffer.from(bytes);
    wrong.fill(255, 127, 160); // in the first directory
    writeFileSync(join(folder, 'wrong.pmtiles'), wrong);
    install(large);
    for (let i = 0; i < 40 && (await files()).length < 2; ++i) await sleep(0.25);
    assert.deepEqual(await files(), ['large.pmtiles', 'small.pmtiles']);
    for (const [z, x, y, picture] of many.filter((_, i) => i % 37 === 0)) assert.equal(String(await square(z, x, y)), String(picture));
    assert.equal((await square(11, 1000, 302)).length, 0);
    assert.deepEqual(await square(0, 0, 0), plain(1000));
    // The rest of the one that was cut off arrives.
    writeFileSync(join(folder, 'half.pmtiles'), bytes);
    for (let i = 0; i < 40 && (await files()).length < 3; ++i) await sleep(0.25);
    assert.deepEqual(await files(), ['half.pmtiles', 'large.pmtiles', 'small.pmtiles']);
});

const heightAt = at => page.evaluate(place => fleetPage.world.heightAt(place), at);
async function goTo(at, metres) {
    await page.evaluate(({ lat, lon }) => {
        const { world } = fleetPage;
        fleetPage.setView('flat', null);
        world.follow(null);
        world.begin(lat, lon);
        world.camera = { turn: 0, tilt: 89.9, away: 60000 };
    }, at);
    for (let i = 0; i < 60 && Math.abs(await heightAt(at) - metres) > 5; ++i) await sleep(0.5);
    const height = await heightAt(at);
    assert.ok(Math.abs(height - metres) < 5, `${height} m instead of ${metres}`);
}

test('the page shows them without internet, the coarse ones where there is nothing better', async () => {
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => { if (/cannot be drawn|No heights/.test(message.text())) problems.push(message.text()); });
    // Nothing but this computer.
    await page.route(url => url.hostname !== '127.0.0.1', route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
    await goTo(INNSBRUCK, 2000);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'heights.png') });
    await goTo(FAR, 1000);
    await more(page, 'Ground');
    assert.match(await page.locator('#ground_files').textContent(), /^On this computer: half, large, small\. Download/);
    // The credits are short on the map, and complete behind it.
    assert.match(await page.locator('#credit').textContent(), /Heights on this computer: the maker of small\.pmtiles\. Credits$/);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('#credit button').click();
    await page.waitForFunction(() => /Copernicus/.test(document.querySelector('#credits_relief').textContent));
    assert.equal(await page.locator('#credits_files').textContent(), 'small.pmtiles\nthe maker of small.pmtiles (and all the others)');
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'credits.png') });
    await page.locator('#credits').getByRole('button', { name: 'Close' }).click();
});

test('the page takes a new file at once, and says where to get one when there is none', async () => {
    const [z, x, y] = squareOf(FAR, 8), higher = [];
    for (let i = -2; i <= 2; ++i) for (let j = -2; j <= 2; ++j) higher.push([z, x + i, y + j, plain(3000)]);
    install(await make('far.pmtiles', higher));
    await goTo(FAR, 3000);
    for (const name of ['far', 'half', 'large', 'small', 'other', 'empty', 'wrong']) rmSync(join(folder, `${name}.pmtiles`), { maxRetries: 5 });
    await page.waitForFunction(() => fleetPage.world.stored.files.length === 0);
    await goTo(FAR, 0);
    await more(page, 'Ground');
    assert.match(await page.locator('#ground_files').textContent(), /^On this computer: none\. Download Spain and Portugal every 15 m or every 30 m, and put the file into the folder “.*heights-.*” of the fleet\.$/);
    for (const link of await page.locator('#ground_files a').all()) assert.match(await link.getAttribute('href'), /^https:\/\/github\.com\/Sanmopre\/sen-jsbsim\/releases\/tag\/heights-\d+$/);
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
