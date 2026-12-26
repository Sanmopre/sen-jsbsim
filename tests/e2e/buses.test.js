// The buses come from the configuration: with a bus for everything, each object is on its own and nothing is on the usual ones.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { root, startSen } from './harness.js';

let sen, fleet;
const stop = async () => {
    fleet?.close();
    await sen?.stop();
    fleet = sen = undefined;
};
after(stop);

// Follows everything on a bus: { objects: name -> class, events: [[name, event, arguments]] }
async function listen(bus) {
    const heard = { objects: new Map(), events: [] };
    await fleet.sen.watch(bus, `SELECT * FROM ${bus}`, {
        added: (name, _, type) => heard.objects.set(name, type),
        event: (...event) => heard.events.push(event),
    });
    return heard;
}

test('everything is on the bus that the configuration names', async () => {
    sen = await startSen('tests/e2e/buses.yaml');
    fleet = await sen.connect();
    assert.deepEqual(fleet.buses, {
        aircraftBus: 'my.aircraft', contactBus: 'my.contacts', entityBus: 'my.entities', effectBus: 'my.effects',
        detonationBus: 'my.detonations', platformBus: 'their.platforms',
        recordingBus: 'my.recordings',
    });
    const heard = {};
    for (const bus of ['my.manager', 'my.commands', 'my.aircraft', 'my.entities', 'my.effects', 'my.detonations', 'my.contacts', 'my.recordings',
        'my.cameras', 'my.heights', 'my.views', 'ig.env', 'ig.result', 'fleet.aircraft', 'fleet.control', 'local.contacts']) heard[bus] = await listen(bus);

    await fleet.until(() => fleet.aircraft.has('viper1') && fleet.contacts.has('rafale'));
    assert.ok((await fleet.order('viper1', 'chase', 'rafale', 300)).accepted);
    assert.ok((await fleet.order('viper1', 'dropFlares', 1)).accepted);
    assert.ok((await fleet.order('viper1', 'fireBullets', 1)).accepted);
    assert.ok((await fleet.detonate(47.1, 11.4, 5000)).accepted);
    await fleet.until(() => fleet.flares.size > 0 && fleet.shots.size > 0, 5);
    await fleet.watchCameras();
    const settings = { fov: null, clip: null, mirror: 'none', sensorObject: '' };
    const situation = { position: { x: 3, y: 0, z: 1 }, orientation: { yaw: 0, pitch: 0, roll: 0 } };
    assert.ok((await fleet.setCamera({ name: 'nose', ...settings, kind: { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation } } })).accepted);
    await fleet.report('nobody');
    await fleet.until(() => fleet.online && heard['my.detonations'].events.length > 0 && heard['my.views'].objects.size > 0, 5);

    const seen = Object.fromEntries(Object.entries(heard).map(([bus, { objects }]) => [bus, Object.fromEntries(objects)]));
    assert.deepEqual(seen, {
        'my.manager': { fleetManager: 'fleet.FleetManager' },
        'my.commands': { commandManager: 'fleet.CommandPost' },
        'my.aircraft': { viper1: 'fleet.SmartAircraft' },
        'my.entities': { viper1: 'rpr.Aircraft' },
        'my.effects': { flare_1: 'rpr.Expendables', bullet_1: 'rpr.Munition' },
        'my.detonations': { detonationManager: 'base.MunitionEventSource' },
        'my.contacts': { rafale: 'fleet.Contact' },
        'my.cameras': { cameraManager: 'fleet.CameraManager' },
        'my.heights': { heightManager: 'fleet.HeightManager' },
        'my.views': { nose: 'iris.AttachView' },
        'my.recordings': { recordingManager: 'fleet.RecordingManager' },
        'ig.env': {}, 'ig.result': {}, 'fleet.aircraft': {}, 'fleet.control': {}, 'local.contacts': {},
    });
    assert.equal(heard['my.detonations'].events[0][1], 'munitionDetonation');
    await stop();
});

test('twins cannot share a bus', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'fleet-')), file = join(folder, 'twins.yaml');
    writeFileSync(file, readFileSync(join(root, 'config/fleet.yaml'), 'utf8').replace('aircraftBus: fleet.aircraft', 'aircraftBus: ig.result'));
    try {
        await assert.rejects(startSen(relative(root, file)), /aircraftBus and entityBus have to be different/);
    } finally {
        rmSync(folder, { recursive: true });
    }
});
