// The cameras for Iris: made on the web page, published by the fleet, and answered by a stand-in for Iris in a program of its own.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { Sen } from '../../web/js/sen.js';
import { root, sleep, startSen, startTogether, tryCamera } from './harness.js';
import { more } from './page.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let sen, iris, fleet, there, browser, page, box, exported;
const views = new Map(); // what is on ig.env, as the other program sees it: name to { type, ...settings }
const problems = [];

const setUp = async () => {
    [sen, iris] = await Promise.all([startSen('config/fleet.yaml', { online: true }), startSen('tests/guests/iris.yaml')]);
    fleet = await sen.connect();
    await fleet.watchCameras();
    there = await new Sen(iris.socket).open();
    await there.watch('views', 'SELECT * FROM ig.env', {
        added: (name, values, type) => views.set(name, { type, ...values }),
        changed: (name, values) => Object.assign(views.get(name) ?? {}, values),
        removed: name => views.delete(name),
    });
    await fleet.until(() => fleet.aircraft.size === 5 && fleet.iris);
    await tryCamera(fleet, views);
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => problems.push(error.message));
    await page.route(/amazonaws/, route => route.abort());
    await page.goto(sen.page);
    await page.waitForFunction(() => document.querySelectorAll('#list button').length === 5 && fleetPage.fleet.iris).catch(() => { throw new Error('waited in vain'); });
    box = page.locator('#cameras');
};
const tearDown = async () => {
    await browser?.close();
    fleet?.close();
    there?.close();
    await Promise.all([sen?.stop(), iris?.stop()]);
    views.clear();
};
before(() => startTogether(setUp, tearDown));
after(tearDown);

const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); };
const until = test => fleet.until(test, 8).catch(() => { throw new Error(`waited in vain for ${test}`); });
const add = kind => box.getByRole('button', { name: kind, exact: true }).click();
const open = async title => { if (!await box.locator('details', { hasText: title }).first().evaluate(d => d.open)) await box.locator('summary', { hasText: title }).click(); };
const fill = async (label, value) => { const input = box.getByLabel(label, { exact: true }); await input.fill(String(value)); await input.blur(); };
const choose = (label, value) => box.getByLabel(label, { exact: true }).selectOption({ label: value });

test('a camera attached to the selected aircraft reaches Iris', async () => {
    await page.locator('#list button', { hasText: 'viper1' }).click();
    await more(page, 'Cameras');
    assert.match(await box.locator('#iris_link').textContent(), /Iris is here/);
    await add('Attached');
    await until(() => views.has('camera_1'));
    assert.equal(views.get('camera_1').type, 'iris.AttachView');
    assert.equal(views.get('camera_1').entity, 'viper1');
    await fill('Forward, m', -40);
    await fill('Pitch, °', -12.5);
    await until(() => views.get('camera_1').situation.position.x === -40 && views.get('camera_1').situation.orientation.pitch === -12.5);
    await page.waitForFunction(() => /on viper1: shown by Iris/.test(document.querySelector('#camera_list').textContent));
    await shot('camera-attached');
});

test('its image: field of view, mirror and planes', async () => {
    await open('Image');
    await choose('Field of view', 'Width and height');
    await fill('Width, °', 40);
    await fill('Height, °', 22);
    await until(() => views.get('camera_1').fov?.right === 20 && views.get('camera_1').fov.bottom === -11);
    await choose('Field of view', 'Each edge');
    await fill('Left, °', -5);
    await choose('Mirror', 'Left to right');
    await choose('Nearest and furthest', 'My own');
    await fill('Far, m', 5000);
    await until(() => views.get('camera_1').clip?.far === 5000);
    const { fov, mirror } = views.get('camera_1');
    assert.deepEqual(fov, { left: -5, right: 20, top: 11, bottom: -11 });
    assert.equal(mirror, 'horizontal');
    // What makes no sense is refused with a reason, and Iris never sees it.
    await fill('Near, m', 9000);
    await page.waitForFunction(() => /near plane/.test(document.querySelector('.says').textContent));
    assert.notEqual(views.get('camera_1').clip.near, 9000);
    await fill('Near, m', 2);
    await until(() => views.get('camera_1').clip.near === 2);
    // Outside of the range the browser says so already.
    await box.getByLabel('Left, °', { exact: true }).fill('-300');
    await box.getByLabel('Left, °', { exact: true }).blur();
    await sleep(0.5);
    assert.equal(views.get('camera_1').fov.left, -5);
});

test('sensors: daylight and infrared', async () => {
    await add('Infrared');
    await until(() => views.get('ir_1')?.type === 'iris.InfraredSensor');
    await open('Image of the sensor');
    await choose('Colours', 'Ironbow');
    await open('Stages of the image');
    await choose('Stages', 'My own choice');
    await box.getByLabel('Dead pixels').uncheck();
    await until(() => views.get('ir_1').palette === 'ironbow' && views.get('ir_1').stages?.defects === false);
    assert.deepEqual([views.get('ir_1').stages.noise, views.get('ir_1').stages.symbology], [true, false]);

    await add('Daylight');
    await until(() => views.get('eo_1')?.type === 'iris.ElectroOpticSensor');
    await choose('Zoom by', 'Focal length');
    await fill('Focal length, mm', 120);
    // A section that has just been opened stays open when a choice draws the form again at once.
    assert.ok(await page.evaluate(() => {
        const section = () => [...document.querySelectorAll('#cameras details')].find(d => d.firstChild.textContent === 'Exposure');
        section().firstChild.click();
        const gain = section().querySelector('select');
        gain.value = 'manual';
        gain.dispatchEvent(new Event('change'));
        return section().open;
    }));
    await fill('Gain, dB', 12);
    await until(() => views.get('eo_1').manualGainDb === 12);
    assert.deepEqual([views.get('eo_1').focalLengthMm, views.get('eo_1').horizontalFovDeg, views.get('eo_1').gainMode], [120, 0, 'manual']);
    await shot('camera-sensor');

    await box.locator('#camera_list button').click();
    await choose('Sensor', 'eo_1 (daylight)');
    await until(() => views.get('camera_1').sensorObject === 'eo_1');
});

test('a gimbal: functions, mechanics and steering', async () => {
    await add('Gimbal');
    await until(() => views.get('camera_2')?.type === 'iris.GimbalView');
    const gimbal = () => views.get('camera_2');
    for (const [name, type] of [['Hold a direction in space', 'GimbalAzimuthElevation'], ['Look at a point', 'GimbalLookAt'], ['Look at the ground at a place', 'GimbalLookAtGround'],
        ['Lock what is in the centre now', 'GimbalLockPoint'], ['Scan a sector', 'GimbalScan'], ['Turn at a constant rate', 'GimbalRates'], ['Stow', 'GimbalStow'],
        ['Release', 'GimbalRelease'], ['Hold angles to the mount', 'GimbalAngles'], ['Track an entity', 'GimbalTrack']]) {
        await choose('Function', name);
        // The form stays while the fleet answers. If it were drawn again, whatever somebody chooses at that moment would be lost.
        await page.evaluate(() => { window.form = document.querySelector('#cameras form').firstChild; });
        await until(() => gimbal().function.type === `iris.${type}`);
        await page.waitForFunction(type => fleetPage.fleet.cameras.get('camera_2').kind.value.function.type === type, `iris.${type}`);
        assert.ok(await page.evaluate(() => window.form.isConnected), name);
    }
    await fill('Entity', 'herky');
    await until(() => gimbal().function.value.entity === 'herky');
    await page.waitForFunction(() => /Track herky: tracking/.test(document.querySelector('.feedback').textContent));

    // The profiles and the numbers to start from are the ones that Iris tells.
    await open('Mechanics');
    await choose('Profile', 'Only in this test');
    await until(() => gimbal().profile === 'Only in this test');
    await choose('Settings', 'My own');
    await until(() => gimbal().configuration?.panRateMaxDegS === 77);

    const stick = await box.locator('.stick').boundingBox();
    await page.mouse.move(stick.x + stick.width / 2, stick.y + stick.height / 2);
    await page.mouse.down();
    await page.mouse.move(stick.x + stick.width - 5, stick.y + stick.height / 2);
    await until(() => gimbal().joystick.x === 1);
    await sleep(1.5); // longer than the fleet waits for somebody who is gone
    await until(() => gimbal().joystick.x === 1); // it may have let go for a moment if the page was too busy to tell
    await shot('camera-gimbal');
    await page.mouse.up();
    await page.evaluate(() => fleetPage.fleet.steer('nobody', 0, 0)); // refused, but only after all that the page has sent before
    await until(() => gimbal().joystick.x === 0);
    // Somebody who leaves with the stick held does not leave it turning.
    assert.ok((await fleet.steer('camera_2', 0, -1)).accepted);
    await until(() => gimbal().joystick.y === -1);
    await until(() => gimbal().joystick.y === 0);
});

test('a free camera on the ground, and looking through it', async () => {
    await add('Free');
    await until(() => views.get('camera_3')?.type === 'iris.FreeView');
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await box.getByRole('button', { name: 'Put it on the ground' }).click();
    const before = views.get('camera_3').position;
    await page.mouse.click(500, 250);
    await until(() => views.get('camera_3').position.lat !== before.lat);
    assert.ok(views.get('camera_3').position.lat > before.lat && views.get('camera_3').position.lon < before.lon);
    await page.getByRole('button', { name: 'Around' }).click();
    await box.getByRole('button', { name: 'Take this view' }).click();
    await until(() => views.get('camera_3').orientation.pitch < 0);
    await box.getByRole('button', { name: 'Look through' }).click();
    await sleep(0.5);
    const eye = await page.evaluate(() => fleetPage.world.eye), { position, orientation } = views.get('camera_3');
    for (const [a, b] of [[eye.lat, position.lat], [eye.lon, position.lon], [eye.alt / 1e4, position.alt / 1e4], [eye.yaw, orientation.yaw], [eye.pitch, orientation.pitch]])
        assert.ok(Math.abs(a - b) < 1e-3, `${a} ${b}`);
    await shot('camera-free');
    await box.getByRole('button', { name: 'Look through' }).click();
});

test('new names, and copying for the configuration', async () => {
    await box.locator('#camera_list button', { hasText: 'camera_1' }).click();
    await fill('Name', 'nose');
    await until(() => views.has('nose') && !views.has('camera_1'));
    assert.equal(views.get('nose').situation.position.x, -40);
    await box.locator('#sensor_list button', { hasText: 'eo_1' }).click();
    await fill('Name', 'eye');
    await until(() => views.has('eye') && !views.has('eo_1') && views.get('nose').sensorObject === 'eye');
    await box.getByRole('button', { name: 'Copy for the configuration' }).click();
    exported = await page.locator('#camera_export textarea').inputValue();
    await page.locator('#camera_export').getByRole('button', { name: 'Close' }).click();
});

test('removing them', async () => {
    await box.locator('#sensor_list button', { hasText: 'eye' }).click();
    await box.getByRole('button', { name: 'Remove' }).click();
    await until(() => !views.has('eye') && views.get('nose').sensorObject === '');
    for (const name of ['nose', 'camera_2', 'camera_3']) {
        await box.locator('#camera_list button', { hasText: name }).click();
        await box.getByRole('button', { name: 'Remove' }).click();
        await until(() => !views.has(name));
    }
    await box.getByRole('button', { name: 'Close' }).click();
    assert.equal(await page.locator('#panel').isVisible(), true);
});

test('nothing went wrong on the page', () => assert.deepEqual(problems, []));

test('the fleet starts with the cameras that were copied', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'fleet-')), file = join(folder, 'cameras.yaml');
    writeFileSync(file, readFileSync(join(root, 'config/fleet.yaml'), 'utf8').replace(/ +startSensors: \[\]\n +startCameras: \[\]\n/, () => exported));
    let again, mine;
    try {
        again = await startSen(relative(root, file));
        mine = await again.connect();
        await mine.watchCameras();
        assert.deepEqual([...mine.cameras.keys()].sort(), ['camera_2', 'camera_3', 'nose']);
        assert.deepEqual([...mine.sensors.keys()].sort(), ['eye', 'ir_1']);
        assert.equal(mine.cameras.get('camera_2').kind.value.function.value.entity, 'herky');
    } finally {
        mine?.close();
        await again?.stop();
        rmSync(folder, { recursive: true });
    }
});
