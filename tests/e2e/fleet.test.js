// The fleet on sen, as any other program on the bus sees it: commands go in, rpr.Aircraft come out.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startSen } from './harness.js';
import { placeOf } from '../../web/js/fleet.js';

let sen, fleet;
const blasts = []; // arguments of munitionDetonation, in the order of the FOM
const fired = []; // arguments of weaponFire, in the order of the FOM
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
        event: (name, event, args) => { if (event === 'weaponFire') fired.push({ name, args }); },
    });
    await fleet.sen.watch('munitions', 'SELECT base.MunitionEventSource FROM ig.result', {
        event: (name, event, args) => { if (event === 'munitionDetonation') blasts.push(args); },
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
    // Up to 29 % were seen on a computer whose processors were all busy, and next to none on an idle one.
    assert.ok(mixed <= 0.5 * all, `${mixed} of ${all} positions came with the time of another`);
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
    const first = [];
    await fleet.sen.watch('newcomers', 'SELECT fleet.SmartAircraft FROM fleet.aircraft WHERE name = "extra"', {
        properties: ['instruments', 'mission'], events: false, added: (_, values) => first.push(values),
    });
    assert.ok((await fleet.spawn(start)).accepted);
    assert.equal((await fleet.spawn({ ...start, name: 'other', model: 'ufo' })).accepted, false);
    await fleet.until(() => fleet.aircraft.has('extra') && twins.has('extra') && first.length > 0);
    assert.ok(first[0].instruments.altitudeFt > 1000 && first[0].mission.task, 'it is in its place from the first moment');
    assert.equal((await fleet.spawn(start)).accepted, false, 'the name is taken');
    assert.equal((await fleet.spawn({ ...start, name: 'no good' })).accepted, false);
    assert.ok((await fleet.order('extra', 'setSpeed', 330)).accepted, 'the first one flies on');
    assert.equal(twins.get('extra').values.forceIdentifier, 'opposing');
    assert.ok((await fleet.remove('extra')).accepted);
    await fleet.until(() => !fleet.aircraft.has('extra') && !twins.has('extra'));
    assert.equal((await fleet.remove('extra')).accepted, false);
});

test('flares fall from the aircraft and burn out', async () => {
    const seen = new Map();
    await fleet.sen.watch('expendables', 'SELECT rpr.Expendables FROM ig.result', {
        added: (name, values) => seen.set(name, { values, removed: false }),
        removed: name => { seen.get(name).removed = true; },
    });
    assert.equal((await fleet.order('viper1', 'dropFlares', 0)).accepted, false);
    assert.ok((await fleet.order('viper1', 'dropFlares', 4)).accepted);
    await fleet.until(() => seen.size === 4 && fleet.flares.size === 4, 5);
    const { latitudeDeg, longitudeDeg, altitudeFt } = fleet.aircraft.get('viper1').instruments;
    for (const { values } of seen.values()) {
        assert.deepEqual([values.entityType.entityKind, values.entityType.domain, values.entityType.category], [8, 2, 2]);
        const at = placeOf(values.spatial.value.worldLocation);
        assert.ok(Math.abs(at.lat - latitudeDeg) < 0.05 && Math.abs(at.lon - longitudeDeg) < 0.05 && Math.abs(at.alt - altitudeFt * 0.3048) < 400, JSON.stringify(at));
    }
    await fleet.until(() => [...seen.values()].every(f => f.removed) && fleet.flares.size === 0, 10);
});

test('missiles and bullets fly, explode and harm nobody', async () => {
    const seen = new Map(), told = [];
    blasts.length = 0;
    fleet.addEventListener('detonated', ({ detail }) => told.push(detail.at(-1)));
    await fleet.sen.watch('munition', 'SELECT rpr.Munition FROM ig.result', {
        added: (name, values) => seen.set(name, { values, removed: false }),
        removed: name => { seen.get(name).removed = true; },
    });
    const before = fleet.aircraft.size;
    assert.equal((await fleet.order('viper1', 'fireBullets', 0)).accepted, false);
    assert.equal((await fleet.order('viper1', 'fireMissile', 'viper1')).accepted, false);
    assert.equal((await fleet.order('viper1', 'fireMissile', 'nobody')).accepted, false);
    assert.ok((await fleet.order('viper1', 'fireBullets', 10)).accepted);
    assert.ok((await fleet.order('viper1', 'fireMissile', 'viper2')).accepted);
    await fleet.until(() => seen.size === 11, 5);
    const missiles = [...seen].filter(([name]) => name.startsWith('missile_'));
    assert.equal(missiles.length, 1);
    for (const [name, { values }] of seen) {
        const missile = name === missiles[0][0];
        assert.deepEqual([values.entityType.entityKind, values.entityType.category], [2, missile ? 1 : 2]);
        const { xVelocity: x, yVelocity: y, zVelocity: z } = values.spatial.value.velocityVector;
        assert.ok(Math.abs(Math.hypot(x, y, z) - (missile ? 500 : 900)) < 1, name);
    }
    await fleet.until(() => [...seen.values()].every(s => s.removed) && fleet.shots.size === 0, 35);
    // The explosion can be told just after the missile is gone.
    await fleet.until(() => blasts.some(b => b[7] === missiles[0][0]) && told.includes('a missile from viper1 reached viper2'), 5);
    const blast = blasts.find(b => b[7] === missiles[0][0]);
    // One weaponFire of the aircraft for the burst and one for the missile, which has the number of its explosion.
    assert.deepEqual(fired.map(({ name, args: [event, , , , from, , , munition, type, rounds, rate, target] }) => [name, event.issuingObjectIdentifier, from, munition, type.category, rounds, rate, target]), [
        ['viper1', 'viper1', 'viper1', '', 2, 10, 600, ''], ['viper1', 'viper1', 'viper1', missiles[0][0], 1, 1, 0, 'viper2'],
    ]);
    assert.notEqual(fired[0].args[0].eventCount, fired[1].args[0].eventCount);
    assert.deepEqual(blast[3], fired[1].args[0]);
    const { xVelocity, yVelocity, zVelocity } = fired[0].args[6];
    assert.ok(Math.abs(Math.hypot(xVelocity, yVelocity, zVelocity) - 900) < 1);
    assert.ok(Math.abs(placeOf(fired[0].args[3]).alt - 6096) < 1000);
    assert.deepEqual([blast[2], blast[4], blast[12]], ['heHitMedium', 'viper1', 'viper2']);
    assert.equal(fleet.aircraft.size, before);
});

test('an explosion that was asked for is on the entity bus', async () => {
    blasts.length = 0;
    const before = fleet.aircraft.size;
    assert.equal((await fleet.detonate(95, 0, 0)).accepted, false);
    assert.ok((await fleet.detonate(37.26, -6.95, 1000, 'large')).accepted);
    await fleet.until(() => blasts.length === 1, 5);
    const [, location, result, event, , , , , munition] = blasts[0], at = placeOf(location);
    assert.ok(Math.abs(at.lat - 37.26) < 1e-6 && Math.abs(at.lon + 6.95) < 1e-6 && Math.abs(at.alt - 304.8) < 0.01, JSON.stringify(at));
    assert.equal(result, 'heHitLarge');
    assert.equal(munition.entityKind, 2);
    assert.equal(event.issuingObjectIdentifier, 'detonationManager');
    assert.equal(fleet.aircraft.size, before);
});

test('two aircraft that collide explode and are gone', async () => {
    blasts.length = 0;
    const told = [];
    fleet.addEventListener('detonated', ({ detail }) => told.push(detail.at(-1)));
    // Airliners in the same place are too big to get out of each other's way in time.
    const start = { model: 'a320', latitudeDeg: 46.5, longitudeDeg: 12, team: 'red' };
    await Promise.all(['crash1', 'crash2'].map(name => fleet.spawn({ ...start, name })));
    await fleet.until(() => blasts.length === 1 && !twins.has('crash1') && !twins.has('crash2') && !fleet.aircraft.has('crash1') && !fleet.aircraft.has('crash2') && told.length, 15);
    assert.equal(blasts[0][2], 'entityImpact');
    assert.deepEqual([blasts[0][4], blasts[0][12]], ['crash1', 'crash2']);
    assert.ok(Math.abs(placeOf(blasts[0][1]).lat - 46.5) < 0.1);
    assert.deepEqual(told, ['crash1 and crash2 collided']);
    assert.ok(sen.running);
});

test('the weather changes for everyone', async () => {
    assert.ok((await fleet.setWeather({ windFromDeg: 270, windKt: 60, turbulence: 1 })).accepted);
    await fleet.until(() => fleet.weather.windKt === 60);
    assert.equal((await fleet.setWeather({ windFromDeg: 270, windKt: 900, turbulence: 1 })).accepted, false);
});
