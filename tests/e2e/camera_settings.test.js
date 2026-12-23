// Every setting of every camera and sensor: what is asked for is what Iris finds on the bus, to the last number.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startSen } from './harness.js';
import { dice, readStl, valueOf } from './stl.js';

const { types, classes } = readStl('fleet/stl/fleet/types.stl', 'fleet/stl/fleet/cameras.stl',
    ...['common', 'view', 'gimbal', 'sensors/sensor', 'sensors/eo', 'sensors/ir'].map(name => `iris/stl/iris/${name}.stl`));
const PUBLISHED = {
    'fleet.FreeCamera': 'iris.FreeView', 'fleet.AttachedCamera': 'iris.AttachView', 'fleet.GimbalCamera': 'iris.GimbalView',
    'fleet.ElectroOptic': 'iris.ElectroOpticSensor', 'fleet.Infrared': 'iris.InfraredSensor',
};
let sen, fleet;
const views = new Map(); // on ig.env, by name: { type, ...settings }

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    await fleet.watchCameras();
    await fleet.sen.watch('views', 'SELECT * FROM ig.env', {
        added: (name, values, type) => views.set(name, { type, ...values }),
        changed: (name, values) => Object.assign(views.get(name) ?? {}, values),
        removed: name => views.delete(name),
    });
});
after(async () => {
    fleet?.close();
    await sen?.stop();
});

// The same up to the rounding of a text. sen writes a struct without fields as null.
function isSame(a, b) {
    if (a && typeof a === 'object' && !Object.keys(a).length) return b === null || !Object.keys(b).length;
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));
    if (a === null || b === null || typeof a !== 'object') return a === b;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => isSame(a[key], b[key]));
}

// Numbers within the limits, now and then the limits themselves.
const settings = seed => {
    const random = dice(seed);
    return {
        random,
        make: (type, texts) => valueOf(types, type, random, {
            string: field => texts[field] ?? '',
            number: (least, most) => {
                const [from, to] = [least ?? -500, most ?? (least ?? 0) + 500];
                return random.next() < 0.15 ? random.pick([least ?? from, most ?? to]) : Math.round(random.between(from, to) * 1000) / 1000;
            },
        }),
    };
};

// Makes sense of what single fields cannot know about each other.
function mend(item) {
    if (item.clip) Object.assign(item.clip, { near: Math.fround(0.5 + (item.clip.near % 100)), far: Math.fround(200 + item.clip.far) });
    const { configuration: c, function: f } = item.kind.value;
    if (c) {
        [c.panMinDeg, c.panMaxDeg] = [c.panMinDeg, c.panMaxDeg].sort((a, b) => a - b);
        [c.tiltMinDeg, c.tiltMaxDeg] = [c.tiltMinDeg, c.tiltMaxDeg].sort((a, b) => a - b);
    }
    if (f?.type === 'iris.GimbalScan') Object.assign(f.value, { bars: 1 + (f.value.bars % 9), rate: 1 + f.value.rate });
    return item;
}

async function check(kind, item) {
    const text = JSON.stringify(item);
    const reply = kind === 'camera' ? await fleet.setCamera(item) : await fleet.setSensor(item);
    assert.ok(reply.accepted, `${reply.message}: ${text}`);
    const { kind: { type, value }, name, ...common } = item, wanted = { ...common, ...value };
    const known = () => (kind === 'camera' ? fleet.cameras : fleet.sensors).get(name);
    const shown = () => views.get(name);
    const there = () => shown()?.type === PUBLISHED[type] && Object.entries(wanted).every(([key, v]) => isSame(v, shown()[key])) && isSame(item, known() ?? null);
    await fleet.until(there, 5).catch(() => assert.deepEqual({ shown: shown(), known: known() }, { shown: { type: PUBLISHED[type], ...wanted }, known: item }, 'is not what was asked for'));
}

for (const [kind, union, names, count] of [['camera', 'fleet.CameraKind', ['one', 'two', 'three'], 150], ['sensor', 'fleet.SensorKind', ['eye', 'heat'], 60]]) {
    test(`${count} ${kind}s with settings of all sorts reach the bus as they are`, { timeout: 200000 }, async () => {
        const seen = new Set();
        const note = ({ type, value }) => {
            seen.add(type);
            if (value.function) seen.add(value.function.type);
        };
        for (let seed = 1; seed <= count; ++seed) {
            const { random, make } = settings(seed);
            // One after the other on a few names, so that kinds take each other's place as well.
            const item = mend({ ...make(kind === 'camera' ? 'fleet.Camera' : 'fleet.Sensor', { entity: 'viper1', profile: 'Any "profile" of señor Iris' }), name: random.pick(names) });
            await check(kind, item);
            note(item.kind);
        }
        for (const type of types.get(union).options) assert.ok(seen.has(type), type);
        if (kind === 'camera') for (const type of types.get('iris.GimbalFunction').options) assert.ok(seen.has(type), type);
        assert.equal([...views.keys()].filter(name => names.includes(name)).length, names.length, 'nothing is there twice or missing');
    });
}

test('nothing that Iris can be told is left out', () => {
    // The joystick is not a setting: steer() moves it.
    for (const [ours, theirs] of Object.entries(PUBLISHED)) {
        const mine = new Set(types.get(ours).fields.map(f => f.name));
        if (!/Sensor$/.test(theirs)) for (const { name } of types.get('fleet.Camera').fields) mine.add(name);
        for (const { name } of classes.get(theirs).properties) if (name !== 'joystick') assert.ok(mine.has(name), `${ours} lacks ${name}`);
    }
});

test('settings beyond their limits are refused and change nothing', async () => {
    const { make } = settings(1);
    const free = { name: 'one', fov: null, clip: null, mirror: 'none', sensorObject: '', kind: { type: 'fleet.FreeCamera', value: { position: { lat: 47, lon: 11, alt: 3000 }, orientation: { yaw: 0, pitch: 0, roll: 0 } } } };
    await check('camera', free);
    const wrong = [];
    // Every number that has limits, just outside of them, wherever it is in a camera or sensor.
    const visit = (type, value, change) => {
        const known = types.get(type);
        if (known?.kind === 'number') {
            if (known.min !== undefined && known.max !== undefined) for (const n of [known.min - 0.01, known.max + 0.01]) wrong.push([`${type} ${n}`, change(n)]);
        } else if (known?.kind === 'struct') {
            for (const f of known.fields) visit(f.type, value[f.name], inner => change({ ...value, [f.name]: inner }));
        } else if (known?.kind === 'optional') {
            const inner = value ?? make(known.element, {});
            visit(known.element, inner, change);
        }
    };
    for (const type of types.get('fleet.CameraKind').options) visit(type, make(type, { entity: 'viper1' }), value => ({ ...free, kind: { type, value } }));
    visit('fleet.Camera', free, camera => camera);
    assert.ok(wrong.length > 30, `${wrong.length} cases`);
    const refused = async (what, promise) => {
        const reply = await promise.catch(error => ({ accepted: false, message: error.message }));
        assert.equal(reply.accepted, false, `accepted ${what}`);
        assert.ok(reply.message.length > 5);
    };
    for (const [what, camera] of wrong) await refused(what, fleet.setCamera(camera));
    for (const clip of [{ near: 0, far: 100 }, { near: 10, far: 10 }, { near: 100, far: 10 }]) await refused(JSON.stringify(clip), fleet.setCamera({ ...free, clip }));
    for (const name of ['', '1st', 'two words', 'ñu', 'a.b', '"', '<b>', 'eye']) await refused(`the name ${name}`, fleet.setCamera({ ...free, name }));
    await refused('a camera that is not there', fleet.removeCamera('nobody'));
    await refused('a sensor that is not there', fleet.removeSensor('one'));
    await refused('steering a free camera', fleet.steer('one', 0, 0));
    await check('camera', { ...free, mirror: 'vertical' });
    assert.ok(sen.running);
});

test('many cameras come and go', { timeout: 60000 }, async () => {
    for (const name of [...fleet.cameras.keys()]) assert.ok((await fleet.removeCamera(name)).accepted);
    for (const name of [...fleet.sensors.keys()]) assert.ok((await fleet.removeSensor(name)).accepted);
    await fleet.until(() => views.size === 0, 5);
    const camera = name => ({ name, fov: null, clip: null, mirror: 'none', sensorObject: '', kind: { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation: { position: { x: 0, y: 0, z: 0 }, orientation: { yaw: 0, pitch: 0, roll: 0 } } } } });
    const names = Array.from({ length: 50 }, (_, i) => `camera_${i}`);
    for (const reply of await Promise.all(names.map(name => fleet.setCamera(camera(name))))) assert.ok(reply.accepted, reply.message);
    await fleet.until(() => views.size === 50 && fleet.cameras.size === 50, 5);
    // Made, changed to another kind and removed without waiting in between.
    await Promise.all(names.flatMap(name => [
        fleet.setCamera({ ...camera(name), kind: { type: 'fleet.FreeCamera', value: { position: { lat: 0, lon: 0, alt: 0 }, orientation: { yaw: 0, pitch: 0, roll: 0 } } } }),
        fleet.setCamera(camera(name)), fleet.removeCamera(name),
    ]));
    await fleet.until(() => views.size === 0 && fleet.cameras.size === 0, 5);
    assert.ok(sen.running);
});
