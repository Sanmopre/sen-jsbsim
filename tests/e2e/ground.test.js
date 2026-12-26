// The map on the page: the flat one with symbols, and the ground from one's own 3D Tiles or from Cesium, both made up here. Set SHOTS to a folder to keep pictures.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Frame } from '../../web/js/earth.js';
import { codeOf } from '../../web/js/nato.js';
import { sleep, startSen } from './harness.js';
import { more, pick } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, fleet, browser, page, tiles, address;
const problems = [], HEIGHT = 3210;

// A plate of one colour, 60 km wide and HEIGHT above the sea, as a glTF file and a tileset with it.
function plate(lat, lon) {
    const frame = new Frame(lat, lon), centre = frame.matrix.elements.slice(12, 15), N = 20, points = [], index = [];
    for (let j = 0; j <= N; ++j) for (let i = 0; i <= N; ++i) {
        const [x, y, z] = frame.at(lat + (j / N - 0.5) * 0.54, lon + (i / N - 0.5) * 0.8, HEIGHT).applyMatrix4(frame.matrix).toArray().map((v, k) => v - centre[k]);
        points.push(x, z, -y); // glTF has y up
        const k = j * (N + 1) + i;
        if (i < N && j < N) index.push(k, k + 1, k + N + 1, k + 1, k + N + 2, k + N + 1);
    }
    const axis = k => points.filter((_, i) => i % 3 === k), range = f => [0, 1, 2].map(k => Math.fround(f(...axis(k))));
    const buffer = Buffer.concat([Buffer.from(new Float32Array(points).buffer), Buffer.from(new Uint16Array(index).buffer)]), split = points.length * 4;
    const gltf = {
        asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
        extensionsUsed: ['KHR_materials_unlit'], materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [1, 0.1, 0, 1] }, extensions: { KHR_materials_unlit: {} } }],
        accessors: [{ bufferView: 0, componentType: 5126, count: points.length / 3, type: 'VEC3', min: range(Math.min), max: range(Math.max) }, { bufferView: 1, componentType: 5123, count: index.length, type: 'SCALAR' }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: split, target: 34962 }, { buffer: 0, byteOffset: split, byteLength: buffer.length - split, target: 34963 }],
        buffers: [{ byteLength: buffer.length, uri: `data:application/octet-stream;base64,${buffer.toString('base64')}` }],
    };
    const tileset = {
        asset: { version: '1.1' }, geometricError: 5000,
        root: { transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...centre, 1], boundingVolume: { sphere: [0, 0, 0, 60000] }, geometricError: 0, refine: 'ADD', content: { uri: 'plate.gltf' } },
    };
    return { '/tileset.json': JSON.stringify(tileset), '/plate.gltf': JSON.stringify(gltf) };
}

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    const { latitudeDeg, longitudeDeg } = fleet.aircraft.get('viper1').instruments, files = plate(latitudeDeg, longitudeDeg);
    tiles = createServer(({ url }, answer) => {
        answer.writeHead(files[url] ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
        answer.end(files[url]);
    });
    await new Promise(resolve => { tiles.listen(0, '127.0.0.1', resolve); });
    address = `http://127.0.0.1:${tiles.address().port}/tileset.json`;
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => { if (/cannot be drawn/.test(message.text())) problems.push(message.text()); });
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
});
after(async () => {
    await browser?.close();
    tiles?.close();
    fleet?.close();
    await sen?.stop();
});

const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };
const news = text => page.waitForFunction(t => document.querySelector('#news').textContent.includes(t), text);
// The colour in the picture, a little off the middle, where no aircraft is.
const colour = () => page.evaluate(() => {
    const { world } = fleetPage, canvas = world.canvas, gl = canvas.getContext('webgl2'), pixel = new Uint8Array(4);
    world.draw(performance.now());
    gl.readPixels(canvas.width * 0.55, canvas.height * 0.3, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [...pixel];
});
const heightUnder = name => page.evaluate(n => {
    const { latitudeDeg: lat, longitudeDeg: lon } = fleetPage.fleet.find(n).instruments;
    return fleetPage.world.heightAt({ lat, lon });
}, name);

async function choose(source, fields = {}) {
    await more(page, 'Ground');
    await page.locator('#ground select').selectOption(source);
    for (const [name, value] of Object.entries(fields)) await page.locator(`#ground [name=${name}]`).fill(value);
    await page.getByRole('button', { name: 'Show', exact: true }).click();
}

test('the codes of the symbols', () => {
    const code = (id, category, team) => codeOf({ model: { id, category }, team });
    assert.equal(code('f16', 'fighter', 'blue'), '10030100001101040000');
    assert.equal(code('a4', 'fighter', 'red'), '10060100001101020000');
    assert.equal(code('a320', 'transport', 'neutral'), '10040100001201000000');
    assert.equal(code('new', 'trainer', 'neutral'), '10040100001101120000');
    assert.equal(codeOf({ kind: 'groundVehicle', team: 'red', entityType: '1.1.225.1.0.0.0' }), '10061500001202000000');
    assert.equal(codeOf({ kind: 'surfaceVessel', team: 'blue', entityType: '1.3.225.6.0.0.0' }), '10033000001202040000');
    assert.equal(codeOf({ kind: 'other', team: 'red', entityType: '0.0.0.0.0.0.0' }), '10060000000000000000');
});

test('the flat map shows a symbol for every aircraft where it is, and takes clicks', async () => {
    await pick(page, 'viper1');
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('#labels .symbol svg').length === 5);
    const text = await page.locator('#labels .symbol.on').textContent();
    assert.match(text, /viper1/);
    assert.match(text, /F-16C/);
    assert.match(text, /\d+ kt\/\d+ ft/);
    // North is up, and distances are the same everywhere: compare two aircraft with their places.
    const [off, seen] = await page.evaluate(() => {
        const { world, fleet } = fleetPage;
        world.frame([...fleet.aircraft.keys()]);
        world.draw(performance.now());
        const at = name => world.project(world.where(name).at), a = at('viper1'), b = at('herky');
        const i = fleet.aircraft.get('viper1').instruments, k = fleet.aircraft.get('herky').instruments;
        const metres = (2 * world.away * Math.tan(Math.PI / 8)) / world.canvas.clientHeight;
        return [[(b.x - a.x) * metres, (a.y - b.y) * metres], [(k.longitudeDeg - i.longitudeDeg) * 111320 * Math.cos((i.latitudeDeg * Math.PI) / 180), (k.latitudeDeg - i.latitudeDeg) * 111320]];
    });
    for (const k of [0, 1]) assert.ok(Math.abs(off[k] - seen[k]) < 300, `${off} instead of ${seen} m`);
    assert.equal(await page.evaluate(() => fleetPage.world.view), 'flat');
    await shot('flat');
    // A click on the symbol chooses, with the other button it opens the menu.
    const click = async button => {
        const { x, y } = await page.evaluate(() => fleetPage.world.project(fleetPage.world.where('mustang').at));
        await page.mouse.click(x, y, { button });
    };
    await click('left');
    await page.waitForFunction(() => /mustang/.test(document.querySelector('#who').textContent));
    await click('right');
    await page.waitForFunction(() => !document.querySelector('#menu').hidden);
    await page.locator('#menu_close').click();
    // A drag moves it: what was in the middle goes with the mouse.
    const before = await page.evaluate(() => ({ ...fleetPage.world.centre, away: fleetPage.world.away }));
    await page.mouse.move(500, 560);
    await page.mouse.down();
    await page.mouse.move(500, 400, { steps: 4 });
    await page.mouse.up();
    const after = await page.evaluate(() => fleetPage.world.centre);
    const moved = (before.lat - after.lat) * 111320, wanted = (160 * 0.83 * before.away) / 640;
    assert.ok(Math.abs(moved - wanted) < 0.05 * wanted, `${moved} m instead of ${wanted}`);
    // A point that is marked lies under the mouse.
    const away = await page.evaluate(() => {
        const { world } = fleetPage;
        world.draw(performance.now());
        const { lat, lon } = world.groundAt(600, 300), { x, y } = world.project(world.earth.at(lat, lon, world.heightAt({ lat, lon })));
        return Math.hypot(x - 600, y - 300);
    });
    assert.ok(away < 1, `${away} pixels off`);
    await page.getByRole('button', { name: 'Around', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#labels .symbol') && /viper1 {2}\d+ kt/.test(document.querySelector('#labels').textContent));
});

test('the chart: airports and beacons, what is under the mouse, and layers that can be switched off', async () => {
    await page.waitForFunction(() => fleetPage.world.earth);
    await page.evaluate(() => {
        const { world } = fleetPage;
        fleetPage.setView('flat', null);
        world.follow(null);
        world.begin(47.26, 11.36); // Innsbruck
        world.camera = { turn: 0, tilt: 89.9, away: 60000 };
    });
    // The card of the airport opens at a click, and closes at the next one elsewhere.
    const click = async (lat, lon) => {
        const { x, y } = await page.evaluate(at => { const { world } = fleetPage; world.draw(performance.now()); return world.project(world.earth.at(...at)); }, [lat, lon]);
        await page.mouse.click(x, y);
    };
    const card = page.locator('#labels .fix');
    for (let i = 0; i < 20 && !await card.isVisible(); ++i) { await click(47.2602, 11.344); await sleep(0.7); }
    assert.match(await card.textContent(), /LOWI +Innsbruck Airport.*47°15\.\d′N 011°20\.\d′E, 1,9\d\d ft.*RWY 08\/26 +6,5\d\d × 148 ft.*TWR +120\.100/);
    await shot('chart');
    await page.waitForFunction(() => /^47°1\d\.\d′N 011°2\d\.\d′E$/.test(document.querySelector('#read_place').textContent));
    assert.match(await page.locator('#read_height').textContent(), /^\d+ ft$/);
    await click(47.2, 11.55);
    await page.waitForFunction(() => document.querySelector('#labels .fix').hidden);
    // Without its layer there is nothing to click on, also after the page is loaded again.
    await more(page, 'Ground');
    await page.getByLabel('Airports').uncheck();
    await page.getByLabel('Height lines').uncheck();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#read_lines').textContent === '');
    await sleep(1);
    await click(47.2602, 11.344);
    await sleep(1);
    assert.equal(await card.isVisible(), false);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5);
    await more(page, 'Ground');
    assert.equal(await page.getByLabel('Airports').isChecked(), false);
    for (const name of ['Airports', 'Height lines']) await page.getByLabel(name).check();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('the ground can come from a tileset.json', async () => {
    await pick(page, 'viper1');
    assert.equal(await heightUnder('viper1'), 0);
    await choose('tiles', { tiles: address });
    await page.waitForFunction(() => fleetPage.world.ground.source === 'tiles');
    await page.locator('#list button').first().dblclick();
    for (let i = 0; i < 40 && Math.abs(await heightUnder('viper1') - HEIGHT) > 20; ++i) await sleep(0.5);
    const height = await heightUnder('viper1');
    assert.ok(Math.abs(height - HEIGHT) < 20, `${height} m`); // the plate is made of flat pieces
    for (const view of ['Around', 'Map', '2D']) {
        await page.getByRole('button', { name: view, exact: true }).click();
        await sleep(1);
        const [r, g, b] = await colour();
        assert.ok(r > 200 && g < 130 && b < 60, `${view}: ${[r, g, b]}`);
        await shot(`tiles-${view}`);
    }
    // The browser remembers it.
    await page.reload();
    await page.waitForFunction(() => globalThis.fleetPage?.world.ground.source === 'tiles');
});

test('without an answer it says why, and shows the relief', async () => {
    await choose('tiles', { tiles: address.replace('tileset', 'nothing') });
    await news('nothing.json cannot be read: the answer was 404');
    assert.equal(await page.evaluate(() => fleetPage.world.ground.source), 'relief');
});

test('Cesium from the internet, and one\'s own tiles when that fails', async () => {
    await page.route('https://api.cesium.com/**', route => route.fulfill({ status: 401, json: { code: 'InvalidCredentials' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await choose('online', { token: 'wrong', tiles: address });
    await news('The maps of Cesium cannot be had: the token is not valid');
    await page.waitForFunction(() => fleetPage.world.ground.source === 'tiles');

    // What the servers of Cesium answer, with one height and one colour for the whole earth.
    const open = { 'Access-Control-Allow-Origin': '*' }, METRES = 1500;
    await page.unroute('https://api.cesium.com/**');
    await page.route('https://api.cesium.com/**', route => {
        const id = route.request().url().match(/assets\/(\d+)\/endpoint/)?.[1];
        route.fulfill({ headers: open, json: { type: id === '1' ? 'TERRAIN' : 'IMAGERY', url: `https://assets.ion.cesium.com/${id}/`, accessToken: 'right', attributions: [{ html: '<span>By Cesium</span>', collapsible: false }] } });
    });
    const picture = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
        canvas.width = canvas.height = 256;
        pen.fillStyle = '#40d040';
        pen.fillRect(0, 0, 256, 256);
        return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const heights = Buffer.concat([Buffer.from(new Uint16Array(65 * 65).fill((METRES + 1000) * 5).buffer), Buffer.from([15, 0])]);
    await page.route('https://assets.ion.cesium.com/**', route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/1/layer.json') return route.fulfill({ headers: open, json: { tilejson: '2.1.0', format: 'heightmap-1.0', version: '1.0.0', scheme: 'tms', tiles: ['{z}/{x}/{y}.terrain'] } });
        if (pathname.startsWith('/1/')) return route.fulfill({ headers: open, contentType: 'application/octet-stream', body: heights });
        if (pathname.endsWith('.xml')) return route.fulfill({ status: 404, headers: open });
        return route.fulfill({ headers: open, contentType: 'image/png', body: picture });
    });
    await choose('online', { token: 'right' });
    await page.waitForFunction(() => fleetPage.world.ground.source === 'online');
    await pick(page, 'viper1');
    await page.getByRole('button', { name: '2D', exact: true }).click();
    for (let i = 0; i < 40 && Math.abs(await heightUnder('viper1') - METRES) > 5; ++i) await sleep(0.5);
    assert.ok(Math.abs(await heightUnder('viper1') - METRES) < 5, `${await heightUnder('viper1')} m`);
    const [r, g, b] = await colour();
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 12 && r > 20 && r < 110, `dark and without colour, not ${[r, g, b]}`);
    assert.match(await page.locator('#credit').textContent(), /By Cesium/);
    await shot('online');
    await choose('relief');
    await page.waitForFunction(() => fleetPage.world.ground.source === 'relief');
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));
