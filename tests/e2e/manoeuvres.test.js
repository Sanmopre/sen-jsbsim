// All manoeuvres, tactics and displays over the bus, also against the aircraft of another program, and in a recording.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { distanceBetween, placeOf } from '../../web/js/fleet.js';
import { readStl } from './stl.js';
import { metres, root, sleep, startSen, startTogether, withoutGuests } from './harness.js';

const { types } = readStl('fleet/stl/fleet/types.stl');
const all = name => types.get(`fleet.${name}`).values;
const folder = mkdtempSync(join(tmpdir(), 'manoeuvres-'));
const twins = new Map(); // rpr.Aircraft of ig.result by name: their properties, and in `furthest` the longest step seen, in m/s
let sen, guests, fleet;

const setUp = async () => {
    const config = join(folder, 'fleet.yaml');
    writeFileSync(config, readFileSync(join(root, 'config/fleet.yaml'), 'utf8')
        .replace('recordingFolder: recordings', () => `recordingFolder: '${join(folder, 'recordings')}'`)
        .replace(/( {8}scenario:)\n( {10}- .*\n)+/, '$1 []\n'));
    [sen, guests] = await Promise.all([startSen(config, { online: !withoutGuests }), withoutGuests ? undefined : startSen('tests/guests/guests.yaml')]);
    fleet = await sen.connect();
    const keep = (name, values, time) => {
        const twin = twins.get(name);
        if (!twin) return;
        if (values.spatial && time) {
            const place = placeOf(values.spatial.value.worldLocation);
            if (twin.place && time > twin.time) twin.furthest = Math.max(twin.furthest, distanceBetween(twin.place, place) / ((time - twin.time) / 1000));
            Object.assign(twin, { place, time });
        }
        Object.assign(twin, values);
    };
    await fleet.sen.watch('entities', 'SELECT rpr.Aircraft FROM ig.result', {
        properties: ['spatial', 'engineSmokeOn'], events: false,
        added: (name, values) => {
            if (name === 'rafale') return; // of the guests
            twins.set(name, { furthest: 0 });
            keep(name, values);
        },
        changed: keep,
        removed: name => twins.delete(name),
    });
    if (guests) await fleet.until(() => fleet.contacts.has('rafale'));
};
const tearDown = async () => {
    fleet?.close();
    await Promise.all([sen?.stop(), guests?.stop()]);
    twins.clear();
};
before(() => startTogether(setUp, tearDown));
after(async () => {
    await tearDown();
    rmSync(folder, { recursive: true, force: true });
});

const accepted = async promise => {
    const reply = await promise;
    assert.ok(reply.accepted, reply.message);
    return reply;
};
const spawn = (name, model, east, altitudeFt, others = {}) =>
    accepted(fleet.spawn({ name, model, team: 'blue', latitudeDeg: 47, longitudeDeg: 10 + east / 76000, altitudeFt, headingDeg: 0, ...others }));
const empty = async () => {
    for (const name of [...fleet.aircraft.keys()]) await fleet.remove(name);
    await fleet.until(() => !fleet.aircraft.size && !twins.size, 5);
};
beforeEach(empty);
const mission = name => fleet.aircraft.get(name).mission;

test('every figure and every exercise, by an aircraft of each kind', async () => {
    const figures = all('Figure'), exercises = all('Exercise'), flown = new Set();
    assert.ok(figures.length > 25 && exercises.length > 7);
    const orders = [...figures.map(f => ['flyFigure', f, 'left']), ...exercises.map(e => ['flyExercise', e])];
    for (const { id: model, ceilingFt } of fleet.models) {
        // One aircraft for each order, far enough from each other to have the sky to themselves.
        for (const [i] of orders.entries()) await spawn(`a${i}`, model, i * 5000, Math.min(25000, ceilingFt * 0.8));
        await fleet.until(() => fleet.aircraft.size === orders.length, 10);
        const replies = await Promise.all(orders.map((order, i) => fleet.order(`a${i}`, ...order)));
        await sleep(5);
        for (const [i, { accepted, message }] of replies.entries()) {
            assert.ok(message, `${model} says nothing about ${orders[i]}`);
            assert.ok(fleet.aircraft.has(`a${i}`), `${model} is gone after ${orders[i]}`);
            assert.ok(Object.values(fleet.aircraft.get(`a${i}`).instruments).every(value => value !== null), `${model}, ${orders[i]}`);
            if (accepted) flown.add(orders[i][1]);
        }
        await empty();
    }
    assert.deepEqual([...figures, ...exercises].filter(what => !flown.has(what)), ['cobra'], 'nobody can fly these');
});

test('every tactic, against one of ours and against one of another program', async () => {
    const tactics = all('Tactic');
    const rivals = ['bandit', ...(guests ? ['rafale'] : [])];
    const near = guests ? fleet.contacts.get('rafale').instruments : { latitudeDeg: 47, longitudeDeg: 11 };
    for (const rival of rivals) {
        await spawn('bandit', 'f15', 0, 26000, { team: 'red', latitudeDeg: near.latitudeDeg + 0.3 });
        for (const [i] of tactics.entries()) await spawn(`t${i}`, i % 2 ? 'f16' : 'f15', i * 1500, 20000 + 300 * i, { latitudeDeg: near.latitudeDeg + 0.2 });
        for (const [i, tactic] of tactics.entries()) await accepted(fleet.order(`t${i}`, 'useTactic', tactic, rival));
        await sleep(4);
        assert.equal(fleet.aircraft.size, tactics.length + 1);
        await empty();
    }
});

test('every tactic and display of a team, with smoke that Iris sees too', async () => {
    const members = ['one', 'two', 'three', 'four', 'five'];
    for (const [i, name] of members.entries()) await spawn(name, 'f16', i * 200, 20000);
    for (const i of [0, 1]) await spawn(`red${i}`, 'f15', i * 3000, 22000, { team: 'red', latitudeDeg: 47.3, headingDeg: 180 });
    await spawn('charge', 'c130', 3000, 20000);
    await fleet.until(() => fleet.aircraft.size === 8 && twins.size === 8, 5);
    for (const name of members) await accepted(fleet.order(name, 'setSmoke', 'red'));
    await fleet.until(() => members.every(name => twins.get(name).engineSmokeOn && fleet.aircraft.get(name).instruments.smoke === 'red'), 5);
    assert.ok(!twins.get('red0').engineSmokeOn);
    for (const tactic of all('TeamTactic')) {
        const order = {
            tactic, members, rivals: ['red0', 'red1'], charge: 'charge', hasPoint: true, latitudeDeg: 47.1, longitudeDeg: 10, headingDeg: 0, sizeKm: 20,
            text: tactic === 'skyWriting' ? 'SEN' : '',
        };
        const replies = await Promise.all(members.map(name => fleet.order(name, 'flyTogether', order)));
        assert.ok(replies.every(reply => reply.message), tactic);
        assert.ok(replies.some(reply => reply.accepted), `${tactic}: ${replies.map(reply => reply.message)}`);
        await sleep(1.5);
        assert.equal(fleet.aircraft.size, 8, tactic);
    }
    for (const name of members) await accepted(fleet.order(name, 'setSmoke', 'off'));
    await fleet.until(() => members.every(name => !twins.get(name).engineSmokeOn), 5);
    // Whatever they did, on the bus nobody jumped: 1000 m/s is far more than any of them can fly.
    for (const [name, { furthest }] of twins) if (fleet.aircraft.has(name)) assert.ok(furthest > 50 && furthest < 1000, `${name}: ${furthest} m/s`);
});

test('a glider on its rope is recorded and played, and then goes on being towed', async () => {
    await spawn('tug', 'c172', 0, 9000, { speedKt: 70 });
    await fleet.until(() => fleet.aircraft.has('tug'), 5);
    await accepted(fleet.order('tug', 'towGlider'));
    await fleet.until(() => mission('tug').towing === 'tug_glider' && /on the rope/.test(mission('tug_glider')?.phase), 60);
    await accepted(fleet.record());
    await sleep(3);
    await accepted(fleet.order('tug', 'setSmoke', 'white'));
    await sleep(2);
    await accepted(fleet.stopRecorder());
    await fleet.until(() => fleet.recorder.recordings.length === 1, 5);

    await accepted(fleet.play(fleet.recorder.recordings[0]));
    await fleet.until(() => fleet.recorder.state === 'playing' && fleet.recorder.seconds > 1 && fleet.aircraft.has('tug_glider'), 10);
    const apart = () => metres(fleet.aircraft.get('tug').instruments, fleet.aircraft.get('tug_glider').instruments);
    assert.equal(mission('tug').towing, 'tug_glider');
    assert.ok(apart() > 10 && apart() < 150, `${apart()} m apart in the recording`);
    await fleet.until(() => fleet.aircraft.get('tug')?.instruments.smoke === 'white', 10);
    await fleet.until(() => fleet.recorder.state === 'idle' && fleet.aircraft.size === 2, 20);

    await sleep(3);
    assert.equal(mission('tug').towing, 'tug_glider', 'the rope holds');
    assert.ok(apart() > 10 && apart() < 150, `${apart()} m apart afterwards`);
    // The one without the other.
    await accepted(fleet.remove('tug'));
    await fleet.until(() => /gliding/.test(mission('tug_glider').phase), 10);
});

test('those who are chased, led or guarded can leave', async () => {
    for (const [i, name] of ['a', 'b', 'c', 'd'].entries()) await spawn(name, 'f16', i * 300, 20000);
    await spawn('rival', 'f15', 0, 21000, { team: 'red', latitudeDeg: 47.1 });
    const together = { members: ['a', 'b', 'c', 'd'], rivals: ['rival'], charge: 'rival', hasPoint: true, latitudeDeg: 47.1, longitudeDeg: 10, headingDeg: 0, sizeKm: 20, text: '' };
    for (const tactic of ['bracket', 'escort', 'missingMan']) {
        for (const name of together.members) await fleet.order(name, 'flyTogether', { ...together, tactic });
        await sleep(1);
        for (const name of ['rival', 'a']) {
            await accepted(fleet.remove(name));
            await sleep(1);
        }
        assert.deepEqual([...fleet.aircraft.keys()].sort(), ['b', 'c', 'd']);
        await spawn('a', 'f16', -300, 20000);
        await spawn('rival', 'f15', 0, 21000, { team: 'red', latitudeDeg: 47.1 });
        await fleet.until(() => fleet.aircraft.size === 5, 5);
    }
    for (const name of together.members) await accepted(fleet.order(name, 'levelOff'));
    assert.ok(sen.running, sen.output.slice(-1500));
});
