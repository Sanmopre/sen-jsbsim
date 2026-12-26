// Calls every method of every object with values that make no sense. The methods come from the interface files, so new ones are
// tested too. A wrong call may be refused in words or by sen, but it changes nothing and never ends the program.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceBetween } from '../../web/js/fleet.js';
import { sleep, startSen } from './harness.js';
import { dice, oddValuesOf, readStl, valueOf } from './stl.js';

const IRIS = ['common', 'view', 'gimbal', 'sensors/sensor', 'sensors/eo', 'sensors/ir'].map(name => `iris/stl/iris/${name}.stl`);
const { types, classes } = readStl(...['types', 'fleet', 'cameras'].map(name => `fleet/stl/fleet/${name}.stl`), ...IRIS);
let sen, fleet;
const news = [];

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    await fleet.watchCameras();
    await fleet.until(() => fleet.aircraft.size === 5 && fleet.models.length > 0);
    fleet.addEventListener('detonated', ({ detail }) => news.push(detail.at(-1)));
});
after(async () => {
    fleet?.close();
    await sen?.stop();
});

// Sends the arguments as they are, also what is no JSON. Answers with the reply, or { refused } when sen itself says no.
async function call(interest, object, method, argsJson) {
    try {
        const text = await fleet.sen.call('invoke', { interestName: interest, objectName: object, methodName: method, argsJson });
        return text ? JSON.parse(text) : undefined;
    } catch (error) {
        assert.ok(sen.running, `${object}.${method}(${argsJson.slice(0, 200)}) ended the program:\n${sen.output.slice(-2000)}`);
        return { refused: error.message };
    }
}

function checkReply(reply, call) {
    if (reply.refused !== undefined) return assert.ok(reply.refused.length > 0, call);
    assert.equal(typeof reply.accepted, 'boolean', call);
    assert.ok(reply.message.length > 1, `${call} says nothing`);
}

const isReply = method => method.result === 'fleet.Reply';
// Sensible values, for the arguments that are not being tried.
const random = dice(1);
const sensible = type => valueOf(types, type, random, { string: () => 'viper2', number: (least = 0, most = least + 100) => Math.min(most, Math.max(least, 10)) });

async function tryAll(interest, object, name, { skip = [], afterwards = async () => {} } = {}) {
    let tried = 0;
    for (const method of classes.get(name).methods.filter(m => !skip.includes(m.name))) {
        for (const [i, { name: parameter, type }] of method.parameters.entries()) {
            for (const [what, json] of oddValuesOf(types, type)) {
                const args = method.parameters.map((p, k) => (k === i ? json : JSON.stringify(sensible(p.type))));
                const text = `${object}.${method.name} with ${what} as ${parameter}`;
                const reply = await call(interest, object, method.name, `[${args}]`);
                if (isReply(method)) checkReply(reply, text);
                await afterwards(reply, text);
                ++tried;
            }
        }
        for (const args of ['', '[]', '{}', 'null', '[', '7', `[${'0,'.repeat(20)}0]`]) {
            if (args === '[]' && !method.parameters.length) continue;
            await call(interest, object, method.name, args);
            ++tried;
        }
    }
    assert.ok(sen.running, sen.output.slice(-2000));
    return tried;
}

test('the interface files are read as they should be', () => {
    assert.ok(classes.get('fleet.SmartAircraft').methods.length >= 15);
    assert.deepEqual(classes.get('fleet.FleetManager').methods.find(m => m.name === 'detonate').parameters.map(p => p.type), ['f64', 'f64', 'f64', 'fleet.BlastSize']);
    assert.ok(types.get('fleet.CameraKind').options.length === 3 && types.get('iris.LatitudeDeg').max === 90);
});

test('an aircraft stays itself whatever it is told', { timeout: 300000 }, async t => {
    const task = () => fleet.aircraft.get('viper1').mission.task;
    let refused = 0;
    const tried = await tryAll('aircraft', 'viper1', 'fleet.SmartAircraft', {
        afterwards: async (reply, text) => {
            const { instruments } = fleet.aircraft.get('viper1') ?? assert.fail(`${text}: it is gone`);
            for (const [key, value] of Object.entries(instruments)) assert.notEqual(value, null, `${text}: ${key} is no number`);
            if (reply?.accepted) {
                if (/\.fail /.test(text)) assert.ok((await fleet.order('viper1', 'repair')).accepted, text);
                assert.ok((await fleet.order('viper1', 'levelOff')).accepted);
            }
            else ++refused;
        },
    });
    t.diagnostic(`${tried} calls, ${refused} refused`);
    assert.ok(tried > 300 && refused > 100);
    // It still does what it is told.
    assert.ok((await fleet.order('viper1', 'flyHeading', 200, 'left')).accepted);
    await fleet.until(() => /200/.test(task()), 5);
});

test('a refused order does not change the task', async () => {
    assert.ok((await fleet.order('viper2', 'flyHeading', 45, 'shortest')).accepted);
    await fleet.until(() => fleet.flares.size + fleet.shots.size === 0, 40); // the ones of the last test
    await sleep(0.3);
    const { mission } = fleet.aircraft.get('viper2');
    for (const [method, ...args] of [
        ['setAltitude', -100], ['setAltitude', 1e9], ['setSpeed', 0], ['setSpeed', -300], ['flyRoute', [], false],
        ['flyRoute', [{ latitudeDeg: 91, longitudeDeg: 0, altitudeFt: 0, speedKt: 0 }], true], ['orbit', 47, 200, 10, true], ['orbit', 47, 11, 0, true], ['orbit', 47, 11, -5, true],
        ['joinFormation', 'viper2', 50, 50, 0], ['joinFormation', 'viper1', 0, 0, 0], ['hardTurn', 90, 'left', 50], ['hardTurn', 90, 'left', -2],
        ['chase', 'viper2', 300], ['chase', 'viper1', -5], ['evade', []], ['evade', ['viper2']], ['mockFight', []], ['mockFight', ['viper1', 'nobody']],
        ['dropFlares', 21], ['fireBullets', 51], ['fireMissile', ''],
    ]) {
        const reply = await fleet.order('viper2', method, ...args);
        assert.equal(reply.accepted, false, `${method} ${JSON.stringify(args)}: ${reply.message}`);
    }
    await sleep(0.3);
    assert.deepEqual(fleet.aircraft.get('viper2').mission, mission);
    assert.equal(fleet.flares.size + fleet.shots.size, 0);
});

test('the fleet manager keeps its fleet', { timeout: 120000 }, async () => {
    // Anything that it accepts is taken away again.
    const known = new Set(['viper1', 'viper2', 'mustang', 'herky', 'airbus']);
    const tidy = async () => {
        await sleep(0.05);
        for (const name of fleet.aircraft.keys()) if (!known.has(name)) await fleet.remove(name);
    };
    await tryAll('fleet', 'fleetManager', 'fleet.FleetManager', { afterwards: tidy });
    const start = { name: 'extra', model: 'f16', latitudeDeg: 47, longitudeDeg: 12, altitudeFt: 15000, headingDeg: 0, speedKt: 0, team: 'red' };
    for (const { name: field, type } of types.get('fleet.Start').fields) {
        for (const [what, json] of oddValuesOf(types, type)) {
            const text = JSON.stringify([{ ...start, [field]: '?' }]).replace('"?"', json);
            checkReply(await call('fleet', 'fleetManager', 'spawn', text), `spawn with ${what} as ${field}`);
            await tidy();
        }
    }
    await fleet.until(() => fleet.aircraft.size === known.size, 5);
    assert.deepEqual(new Set(fleet.aircraft.keys()), known);
    assert.ok((await fleet.setWeather({ windFromDeg: 0, windKt: 0, turbulence: 0 })).accepted);
});

test('the other managers survive too', { timeout: 120000 }, async () => {
    await tryAll('cameras', 'cameraManager', 'fleet.CameraManager');
    for (const name of [...fleet.cameras.keys()]) await fleet.removeCamera(name);
    for (const name of [...fleet.sensors.keys()]) await fleet.removeSensor(name);
    // A recording in between would only be in the way of the others.
    await tryAll('recordings', 'recordingManager', 'fleet.RecordingManager', { afterwards: () => fleet.stopRecorder() });
    await tryAll('command', 'commandManager', 'fleet.CommandPost');
    assert.equal(fleet.recorder.state, 'idle');
    await fleet.sen.watch('heights', 'SELECT fleet.HeightManager FROM fleet.control', {});
    await tryAll('heights', 'heightManager', 'fleet.HeightManager');
});

test('objects and methods that are not there', async () => {
    for (const [interest, object, method] of [['aircraft', 'nobody', 'levelOff'], ['aircraft', 'viper1', 'selfDestruct'], ['nothing', 'viper1', 'levelOff'], ['', '', ''], ['aircraft', 'viper1', '']]) {
        const reply = await call(interest, object, method, '[]');
        assert.ok(reply?.refused, `${interest} ${object} ${method}`);
    }
});

test('after all that everybody flies on', async () => {
    const place = ({ instruments: { latitudeDeg: lat, longitudeDeg: lon } }) => ({ lat, lon });
    const before = new Map([...fleet.aircraft].map(([name, a]) => [name, place(a)]));
    await sleep(3);
    assert.equal(fleet.aircraft.size, 5);
    for (const [name, a] of fleet.aircraft) {
        const metres = distanceBetween(before.get(name), place(a));
        assert.ok(metres > 100 && metres < 1500, `${name} moved by ${metres} m in 3 s`);
        assert.ok(a.instruments.heightFt > 1000, `${name} is at ${a.instruments.heightFt} ft`);
    }
    assert.deepEqual(news.filter(text => /hit the ground|collided/.test(text)), []);
    assert.ok(sen.running);
});
