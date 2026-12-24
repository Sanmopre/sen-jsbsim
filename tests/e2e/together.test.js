// Everything at once, with three programs on the network: the fleet, one with platforms of its own, and a stand-in for Iris.
// A fight against the guests is watched by cameras and recorded, and then played while the others go on.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Sen } from '../../web/js/sen.js';
import { root, sleep, startSen, startTogether, tryCamera } from './harness.js';

const folder = mkdtempSync(join(tmpdir(), 'together-'));
let sen, guests, iris, fleet, there;
const seen = new Map(), views = new Map(); // what reaches the program of Iris: name -> class, and the cameras
const events = [];

const setUp = async () => {
    const config = join(folder, 'fleet.yaml');
    writeFileSync(config, readFileSync(join(root, 'config/fleet.yaml'), 'utf8').replace('recordingFolder: recordings', () => `recordingFolder: '${join(folder, 'recordings')}'`));
    [sen, guests, iris] = await Promise.all([startSen(config, { online: true }), startSen('tests/guests/guests.yaml'), startSen('tests/guests/iris.yaml')]);
    fleet = await sen.connect();
    await fleet.watchCameras();
    there = await new Sen(iris.socket).open();
    await there.watch('entities', 'SELECT * FROM ig.result', {
        properties: ['spatial'],
        added: (name, _, type) => seen.set(name, type),
        removed: name => seen.delete(name),
        event: (name, event) => events.push(`${name} ${event}`),
    });
    await there.watch('views', 'SELECT * FROM ig.env', {
        added: (name, values, type) => views.set(name, { type, ...values }),
        changed: (name, values) => Object.assign(views.get(name) ?? {}, values),
        removed: name => views.delete(name),
    });
    await fleet.until(() => fleet.aircraft.size === 5 && fleet.contacts.size === 6 && fleet.iris && seen.has('viper1') && seen.has('rafale'));
    await tryCamera(fleet, views);
};
const tearDown = async () => {
    fleet?.close();
    there?.close();
    await Promise.all([sen?.stop(), guests?.stop(), iris?.stop()]);
    for (const all of [seen, views]) all.clear();
    events.length = 0;
};
before(() => startTogether(setUp, tearDown));
after(async () => {
    await tearDown();
    rmSync(folder, { recursive: true, force: true });
});

const plain = { fov: null, clip: null, mirror: 'none', sensorObject: '' };
const level = { position: { x: -30, y: 0, z: 5 }, orientation: { yaw: 0, pitch: 0, roll: 0 } };
const shown = name => fleet.feedback.get(name)?.status === '';

test('cameras on our aircraft and on those of others', async () => {
    const eye = { type: 'fleet.ElectroOptic', value: { focalLengthMm: 50, horizontalFovDeg: 0, focusDistanceM: 0, gainMode: 'automatic', manualGainDb: 0, exposureTimeS: 0, exposureCompensationEv: 0, visibilityKm: 40, turbulence: 0, stages: null } };
    for (const reply of [
        await fleet.setSensor({ name: 'eye', kind: eye }),
        await fleet.setCamera({ name: 'behind', ...plain, kind: { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation: level } } }),
        await fleet.setCamera({ name: 'guest', ...plain, kind: { type: 'fleet.AttachedCamera', value: { entity: 'rafale', situation: level } } }),
        await fleet.setCamera({ name: 'turret', ...plain, sensorObject: 'eye', kind: { type: 'fleet.GimbalCamera', value: { entity: 'herky', position: { x: 0, y: 0, z: -2 }, profile: '', configuration: null, function: { type: 'iris.GimbalTrack', value: { entity: 'rafale' } } } } }),
    ]) assert.ok(reply.accepted, reply.message);
    await fleet.until(() => ['behind', 'guest', 'turret'].every(shown) && views.size === 4, 10);
    assert.equal(fleet.feedback.get('turret').gimbal.target, 'rafale');
});

test('a fight against the guests is recorded, with everything that happens in it', async () => {
    const reply = await fleet.record();
    assert.ok(reply.accepted, reply.message);
    await sleep(0.5);
    for (const [name, ...order] of [
        ['viper1', 'mockFight', ['rafale']], ['viper2', 'joinFormation', 'viper1', 60, 40, 0], ['mustang', 'chase', 'leopard', 300], ['airbus', 'flyHeading', 0, 'left'],
        ['viper1', 'fireMissile', 'rafale'], ['viper1', 'dropFlares', 6], ['viper2', 'fireBullets', 10],
    ]) {
        const answer = await fleet.order(name, ...order);
        assert.ok(answer.accepted, `${name} ${order}: ${answer.message}`);
    }
    assert.ok((await fleet.spawn({ name: 'late', model: 'f15', latitudeDeg: 47, longitudeDeg: 11, altitudeFt: 25000, team: 'red' })).accepted);
    await fleet.until(() => seen.has('late') && events.includes('viper1 weaponFire') && events.includes('viper2 weaponFire') && [...seen.values()].includes('rpr.Expendables'), 10);
    assert.ok((await fleet.detonate(47, 11, 2000, 'large')).accepted);
    await sleep(4);
    assert.ok(events.includes('detonationManager munitionDetonation'));
    assert.ok((await fleet.remove('late')).accepted);
    await sleep(0.5);
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(() => fleet.recorder.recordings.length === 1, 5);
});

test('it is played to Iris while the cameras stay', async () => {
    const [path] = fleet.recorder.recordings;
    events.length = 0;
    await fleet.until(() => !seen.has('late'), 5);
    const reply = await fleet.play(path);
    assert.ok(reply.accepted, reply.message);
    await fleet.until(() => seen.has('late'), 10);
    // Our own aircraft of the recording and nobody twice; the guests that fly now are the only ones of their names.
    for (const name of ['viper1', 'viper2', 'mustang', 'herky', 'airbus']) assert.match(seen.get(name) ?? '', /Aircraft/, name);
    assert.equal([...seen.keys()].filter(name => name === 'rafale').length, 1);
    assert.equal(views.size, 4);
    await fleet.until(() => ['behind', 'turret'].every(shown), 5);
    // Cameras can be changed in the meantime.
    assert.ok((await fleet.setCamera({ name: 'behind', ...plain, mirror: 'vertical', kind: { type: 'fleet.AttachedCamera', value: { entity: 'late', situation: level } } })).accepted);
    await fleet.until(() => views.get('behind').mirror === 'vertical' && views.get('behind').entity === 'late', 5);
    await fleet.until(() => fleet.recorder.state === 'idle' && fleet.aircraft.size === 5, 30);
    for (const what of ['viper1 weaponFire', 'viper2 weaponFire', 'detonationManager munitionDetonation']) assert.ok(events.includes(what), `${what} was not played`);
});

test('afterwards the fight goes on, and everybody is where they belong', async () => {
    await fleet.until(() => ['viper1', 'viper2', 'mustang', 'herky', 'airbus'].every(name => seen.has(name)) && !seen.has('late'), 5);
    await fleet.until(() => fleet.contacts.size === 6, 5);
    const { mission } = fleet.aircraft.get('viper1');
    assert.match(mission.task, /rafale|fight/, mission.task);
    assert.equal(fleet.aircraft.get('viper2').mission.leader, 'viper1');
    assert.ok((await fleet.order('viper1', 'levelOff')).accepted);
    for (const name of ['behind', 'guest', 'turret']) assert.ok((await fleet.removeCamera(name)).accepted);
    assert.ok((await fleet.removeSensor('eye')).accepted);
    await fleet.until(() => views.size === 0, 5);
    for (const program of [sen, guests, iris]) assert.ok(program.running, program.output.slice(-1500));
});

test('Iris and the guests can leave', async () => {
    there.close();
    await Promise.all([iris.stop(), guests.stop()]);
    await fleet.until(() => !fleet.iris && fleet.contacts.size === 0 && fleet.feedback.size === 0, 20);
    assert.ok((await fleet.order('viper1', 'flyHeading', 90, 'shortest')).accepted);
    assert.ok(sen.running);
});
