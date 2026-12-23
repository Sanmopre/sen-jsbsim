// Recordings as another program sees them, wherever they are kept and however damaged they are.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, sleep, startSen } from './harness.js';
import { dice } from './stl.js';

const folder = mkdtempSync(join(tmpdir(), 'recordings-')), mine = join(folder, 'my recordings');
let sen, fleet, recorded;
const log = []; // what happens on the bus for image generators: [ms, what]
const objects = new Map(); // on that bus now: name -> class

const isIdle = () => fleet.recorder.state === 'idle';
const isBack = () => isIdle() && fleet.aircraft.size === 5;

async function begin() {
    const file = join(folder, 'fleet.yaml');
    writeFileSync(file, readFileSync(join(root, 'config/fleet.yaml'), 'utf8').replace('recordingFolder: recordings', () => `recordingFolder: '${mine}'`));
    sen = await startSen(file);
    fleet = await sen.connect();
    objects.clear();
    await fleet.sen.watch('everything', 'SELECT * FROM ig.result', {
        added: (name, values, type) => { objects.set(name, type); log.push([Date.now(), `+ ${name} ${type}`]); },
        removed: name => { objects.delete(name); log.push([Date.now(), `- ${name}`]); },
        event: (name, event, args) => log.push([Date.now(), `! ${name} ${event} ${JSON.stringify(args)}`]),
    });
    await fleet.until(isBack);
}
before(begin);
after(async () => {
    fleet?.close();
    await sen?.stop();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
});

test('another program sees the same objects and events, in the same order and at the same pace', { timeout: 120000 }, async () => {
    const started = await fleet.record();
    assert.ok(started.accepted, started.message);
    await sleep(1);
    const from = log.length;
    assert.ok((await fleet.spawn({ name: 'late', model: 't38', latitudeDeg: 47, longitudeDeg: 11, team: 'red' })).accepted);
    await sleep(1);
    for (const order of [['viper1', 'dropFlares', 3], ['viper2', 'fireBullets', 4], ['viper1', 'fireMissile', 'viper2']]) assert.ok((await fleet.order(...order)).accepted);
    await sleep(3);
    assert.ok((await fleet.detonate(47, 11, 1000, 'small')).accepted);
    assert.ok((await fleet.remove('late')).accepted);
    await fleet.until(() => [...objects.keys()].every(name => !/^(flare|bullet|missile)_/.test(name)), 40);
    await sleep(0.5);
    const live = log.slice(from);
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(() => isIdle() && fleet.recorder.recordings.length === 1, 5);
    recorded = fleet.recorder.path;
    assert.deepEqual(fleet.recorder.recordings, [recorded]);

    log.length = 0;
    assert.ok((await fleet.play(recorded)).accepted);
    await fleet.until(() => fleet.recorder.state === 'playing', 5);
    await fleet.until(isBack, 60);
    const firstLive = live[0][1], begins = log.findIndex(([, what]) => what === firstLive);
    assert.ok(begins >= 0, `${firstLive} was not played`);
    const played = log.slice(begins, begins + live.length);
    // What happens in one step may be told in another order.
    const sorted = list => list.map(([, what]) => what).sort();
    assert.deepEqual(sorted(played), sorted(live));
    const when = list => new Map(list.map(([ms, what]) => [what, ms - list[0][0]]));
    const [a, b] = [when(live), when(played)];
    for (const [what, ms] of a) assert.ok(Math.abs(b.get(what) - ms) < 600, `${what.slice(0, 80)}: ${b.get(what)} instead of ${ms} ms`);
    for (const pattern of [/late rpr\.Aircraft/, /- late/, /rpr\.Expendables/, /rpr\.Munition/, /weaponFire/, /munitionDetonation/]) assert.ok(live.some(([, what]) => pattern.test(what)), String(pattern));
});

test('it is found however its path is written', { timeout: 60000 }, async () => {
    const odd = join(folder, 'De Málaga a Íñigo, 100% (2)');
    cpSync(recorded, odd, { recursive: true });
    for (const path of [recorded, `${recorded}/`, `  ${recorded}  `, `"${recorded}"`, `'${recorded}'`, join(recorded, 'runtime'), join(recorded, '..', '..', 'my recordings', recorded.split(/[\\/]/).at(-1)), odd]) {
        const reply = await fleet.play(path);
        assert.ok(reply.accepted, `${path}: ${reply.message}`);
        await fleet.until(() => fleet.recorder.state === 'playing' && fleet.recorder.seconds > 0, 5);
        assert.ok((await fleet.stopRecorder()).accepted);
        await fleet.until(isBack, 5);
    }
});

test('what is not a recording is refused in words', async () => {
    const empty = join(folder, 'empty'), hollow = join(folder, 'hollow');
    mkdirSync(empty);
    mkdirSync(hollow);
    for (const name of readdirSync(recorded)) writeFileSync(join(hollow, name), '');
    for (const path of ['', ' ', '/', '""', '.', 'nowhere', empty, hollow, join(folder, 'fleet.yaml'), 'x'.repeat(3000), '\u0000', '?*|<>']) {
        const reply = await fleet.play(path);
        assert.equal(reply.accepted, false, `accepted ${path.slice(0, 50)}`);
        assert.ok(reply.message.length > 10);
        assert.ok(isBack());
    }
});

test('the buttons in an order that makes no sense', async () => {
    const refused = async promise => { const reply = await promise; assert.equal(reply.accepted, false, reply.message); };
    await refused(fleet.stopRecorder());
    assert.ok((await fleet.record()).accepted);
    await refused(fleet.record());
    await refused(fleet.play(recorded));
    assert.ok((await fleet.stopRecorder()).accepted);
    await refused(fleet.stopRecorder());
    // At once again, in the same second and before the last one is put away.
    for (let i = 0; i < 3; ++i) {
        const reply = await fleet.record();
        assert.ok(reply.accepted, reply.message);
        assert.ok((await fleet.stopRecorder()).accepted);
    }
    await fleet.until(() => fleet.recorder.recordings.length === 5, 5);
    assert.equal(new Set(fleet.recorder.recordings).size, 5);
    for (const path of fleet.recorder.recordings) assert.ok(existsSync(join(path, 'runtime')), path);
    // Even the shortest one can be played.
    assert.ok((await fleet.play(fleet.recorder.recordings[0])).accepted);
    await refused(fleet.record());
    await refused(fleet.play(recorded));
    await fleet.until(isBack, 10);
    assert.ok((await fleet.play(recorded)).accepted);
    assert.ok((await fleet.stopRecorder()).accepted);
    assert.ok((await fleet.play(recorded)).accepted, 'before the fleet is back');
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(isBack, 5);
});

test('while one plays, the rest goes on working', { timeout: 60000 }, async () => {
    await fleet.watchCameras();
    assert.ok((await fleet.play(recorded)).accepted);
    await fleet.until(() => fleet.recorder.state === 'playing' && fleet.aircraft.size >= 5 && fleet.recorder.seconds > 0.5, 5);
    const kind = { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation: { position: { x: 0, y: 0, z: 0 }, orientation: { yaw: 0, pitch: 0, roll: 0 } } } };
    assert.ok((await fleet.setCamera({ name: 'watcher', fov: null, clip: null, mirror: 'none', sensorObject: '', kind })).accepted);
    assert.ok((await fleet.giveOrder('are you there?')) > 0);
    assert.equal((await fleet.remove('viper1')).accepted, false);
    assert.equal((await fleet.detonate(47, 11, 0, 'small')).accepted, false);
    await sleep(0.5);
    const second = await sen.connect(); // somebody who opens the page in the middle of it
    assert.equal(second.recorder.state, 'playing');
    assert.ok(second.aircraft.size >= 5);
    second.close();
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(isBack, 5);
    assert.ok(fleet.cameras.has('watcher'));
    assert.ok((await fleet.removeCamera('watcher')).accepted);
});

// Whatever is wrong with the files, playing them is refused or ends, and the fleet comes back.
let copies = 0;
async function survives(what, damage) {
    const copy = join(folder, `damaged_${++copies}`); // always another one, as Windows does not let go of a file that is open
    cpSync(recorded, copy, { recursive: true });
    damage(copy);
    try {
        const reply = await fleet.play(copy);
        if (reply.accepted) {
            await fleet.until(() => fleet.recorder.state === 'playing' || isBack(), 5);
            await sleep(0.7);
            await fleet.stopRecorder();
        } else assert.ok(reply.message.length > 10);
        await fleet.until(isBack, 5);
    } catch (error) {
        assert.ok(sen.running, `${what} ended the program:\n${sen.output.slice(-1500)}`);
        throw new Error(`${what}: ${error.message}`);
    }
}

test('files that end too early', { timeout: 120000 }, async () => {
    for (const name of readdirSync(recorded)) {
        const { size } = statSync(join(recorded, name));
        for (const part of [0, 0.01, 0.1, 0.3, 0.5, 0.7, 0.9, 0.99]) await survives(`${name} cut to ${part}`, copy => truncateSync(join(copy, name), Math.floor(size * part)));
        for (const bytes of [1, 7, 16]) if (size > bytes) await survives(`${name} without the last ${bytes} bytes`, copy => truncateSync(join(copy, name), size - bytes));
        await survives(`no ${name}`, copy => rmSync(join(copy, name)));
    }
});

// Not in `runtime` and `types`: the web server of sen 0.7.2 ends the program when a value or a text from them makes no sense.
test('files with wrong bytes in them', { timeout: 240000 }, async () => {
    const random = dice(7);
    for (const name of readdirSync(recorded).filter(name => !/runtime|types/.test(name))) {
        for (let i = 0; i < 12; ++i) {
            await survives(`${name} with wrong bytes, ${i}`, copy => {
                const bytes = readFileSync(join(copy, name));
                for (let k = 0; k < 1 + i && bytes.length; ++k) bytes[Math.floor(random.next() ** 2 * bytes.length)] = Math.floor(random.between(0, 256));
                writeFileSync(join(copy, name), bytes);
            });
        }
    }
});

test('a folder that cannot be written to is told', async () => {
    const away = join(folder, 'away');
    renameSync(mine, away);
    writeFileSync(mine, 'a file where the folder should be');
    try {
        const reply = await fleet.record();
        assert.equal(reply.accepted, false);
        assert.match(reply.message, /cannot write/);
    } finally {
        rmSync(mine);
        renameSync(away, mine);
    }
    assert.ok((await fleet.record()).accepted, 'and it works again afterwards');
    assert.ok((await fleet.stopRecorder()).accepted);
});

test('a fleet that is started again finds and plays them', { timeout: 60000 }, async () => {
    await sleep(1);
    const before = fleet.recorder.recordings;
    fleet.close();
    await sen.stop();
    await begin();
    assert.deepEqual(fleet.recorder.recordings, before);
    assert.ok((await fleet.play(recorded)).accepted);
    await fleet.until(() => fleet.aircraft.has('late'), 10);
    assert.ok((await fleet.stopRecorder()).accepted);
    await fleet.until(isBack, 5);
});
