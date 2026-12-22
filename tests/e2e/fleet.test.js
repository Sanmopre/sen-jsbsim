// The fleet on sen, as any other program on the bus sees it: commands go in, rpr.Aircraft come out.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startSen } from './harness.js';

let sen, fleet;
const twins = new Map(); // rpr.Aircraft by name: { values, track: [{ time, spatial }] }

before(async () => {
    sen = await startSen();
    fleet = await sen.connect();
    const keep = (name, values, time) => {
        const twin = twins.get(name);
        Object.assign(twin.values, values);
        if (values.spatial && time) twin.track.push({ time: time / 1000, ...values.spatial.value });
    };
    await fleet.sen.watch('entities', 'SELECT rpr.Aircraft FROM ig.result', {
        added: (name, values) => { twins.set(name, { values: {}, track: [] }); keep(name, values); },
        changed: keep,
        removed: name => twins.delete(name),
    });
    await fleet.until(() => fleet.aircraft.size === 5 && twins.size === 5);
});
after(async () => {
    fleet?.close();
    await sen?.stop();
});

const parts = name => twins.get(name).values.articulatedParametersArray.map(p => p.parameterValue.value);

test('every aircraft has a complete twin on the entity bus', () => {
    for (const [name, { values }] of twins) {
        const { model, team } = fleet.aircraft.get(name);
        assert.equal(values.entityType.entityKind, 1, name);
        assert.equal(values.entityType.domain, 2, name);
        assert.ok(values.entityType.category > 0 && values.entityType.countryCode > 0, name);
        assert.equal(values.forceIdentifier, { blue: 'friendly', red: 'opposing', neutral: 'neutral' }[team]);
        assert.ok(values.propulsionSystemsData.length > 0 && values.powerPlantOn, name);
        const names = parts(name).map(p => p.classVal);
        for (const part of ['rudder', 'leftAileron', 'rightAileron', 'landingGearNose']) assert.ok(names.includes(part), `${model.id} lacks ${part}`);
        // The web page shows the same parts.
        assert.deepEqual(fleet.aircraft.get(name).parts.map(p => p.part), names);
    }
    assert.equal(parts('herky').filter(p => p.typeMetric === 'rotationRate' && p.value > 50).length, 4, 'propellers of the C-130');
});

test('the parts move when the aircraft manoeuvres', async () => {
    const before = parts('viper1');
    assert.deepEqual(await fleet.order('viper1', 'flyHeading', 180, 'right').then(r => r.accepted), true);
    let most = 0;
    for (let i = 0; i < 20; ++i) {
        await sleep(0.1);
        parts('viper1').forEach((p, k) => { most = Math.max(most, Math.abs(p.value - before[k].value)); });
    }
    assert.ok(most > 0.01, `moved ${most} rad`);
});

test('the movement is smooth, also for a receiver that extrapolates', async () => {
    await fleet.order('viper2', 'hardTurn', 270, 'left', 6);
    await fleet.order('mustang', 'flyFigure', 'barrelRoll', 'left');
    for (const { track } of twins.values()) track.length = 0;
    await sleep(15);
    let mixed = 0, all = 0;
    for (const [name, { track }] of twins) {
        assert.ok(track.length >= 3, `${name} sent ${track.length} positions`);
        let worst = 0;
        for (let i = 1; i < track.length; ++i) {
            const a = track[i - 1], b = track[i], dt = b.time - a.time;
            assert.ok(dt > 0 && dt < 6, `${name}: ${dt} s between two positions`);
            // Straight flight is sent without an acceleration.
            const off = later => {
                const t = dt + later;
                return Math.hypot(...['x', 'y', 'z'].map(k => a.worldLocation[k] + a.velocityVector[`${k}Velocity`] * t + ((a.accelerationVector?.[`${k}Acceleration`] ?? 0) * t * t) / 2 - b.worldLocation[k]));
            };
            // The web server of sen notes the time of a change first and reads its value a moment later. On a busy computer
            // the value can then be one frame newer than its time. Programs on the bus itself get both together.
            const frame = 1 / 60, late = Math.min(off(frame), off(-frame));
            if (off(0) > 0.5 && late < 0.5) ++mixed;
            ++all;
            worst = Math.max(worst, Math.min(off(0), late));
        }
        assert.ok(worst < 0.5, `${name} jumps by ${worst.toFixed(2)} m`);
    }
    assert.ok(mixed <= 0.1 * all, `${mixed} of ${all} positions came with the time of another`);
});

test('commands are checked and answered', async () => {
    const refusals = [
        ['viper1', 'setSpeed', 5000], ['viper1', 'setAltitude', 90000], ['herky', 'flyFigure', 'loop', 'left'],
        ['viper1', 'joinFormation', 'nobody', 50, 50, 0], ['viper1', 'chase', 'viper1', 300],
    ];
    for (const [name, ...command] of refusals) {
        const reply = await fleet.order(name, ...command);
        assert.equal(reply.accepted, false, command.join(' '));
        assert.ok(reply.message.length > 5);
    }
    assert.ok((await fleet.order('airbus', 'setAltitude', 31000)).accepted);
    await fleet.until(() => Math.abs(fleet.aircraft.get('airbus').mission.targetAltitudeFt - 31000) < 1);
});

test('aircraft come and go', async () => {
    const start = { name: 'extra', model: 't38', latitudeDeg: 47, longitudeDeg: 11, team: 'red' };
    assert.ok((await fleet.spawn(start)).accepted);
    assert.equal((await fleet.spawn({ ...start, name: 'other', model: 'ufo' })).accepted, false);
    await fleet.until(() => fleet.aircraft.has('extra') && twins.has('extra'));
    assert.equal((await fleet.spawn(start)).accepted, false, 'the name is taken');
    assert.equal((await fleet.spawn({ ...start, name: 'no good' })).accepted, false);
    assert.ok((await fleet.order('extra', 'setSpeed', 330)).accepted, 'the first one flies on');
    assert.equal(twins.get('extra').values.forceIdentifier, 'opposing');
    assert.ok((await fleet.remove('extra')).accepted);
    await fleet.until(() => !fleet.aircraft.has('extra') && !twins.has('extra'));
    assert.equal((await fleet.remove('extra')).accepted, false);
});

test('the weather changes for everyone', async () => {
    assert.ok((await fleet.setWeather({ windFromDeg: 270, windKt: 60, turbulence: 1 })).accepted);
    await fleet.until(() => fleet.weather.windKt === 60);
    assert.equal((await fleet.setWeather({ windFromDeg: 270, windKt: 900, turbulence: 1 })).accepted, false);
});
