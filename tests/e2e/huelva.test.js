// Plays the Huelva scenario from beginning to end, with a shorter fly-past, and watches every aircraft all the time.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { metres, startSen } from './harness.js';
import * as huelva from '../../web/scenarios/huelva.js';

// Seconds. The fight has its full length: how often somebody gets behind somebody is chance, and in half of it that was now and then too rare.
const FIGHT = 200, FLY_PAST = 45;

let sen, fleet;
before(async () => {
    sen = await startSen();
    fleet = await sen.connect({ rateHz: 10 });
    await fleet.until(() => fleet.models.length > 0 && fleet.aircraft.size === 5);
});
after(async () => {
    fleet?.close();
    await sen?.stop();
});

test('nineteen aircraft fight for position, two show aerobatics, and nobody gets hurt', { timeout: 500000 }, async t => {
    const twins = new Set(), news = [], said = [];
    await fleet.sen.watch('entities', 'SELECT rpr.Aircraft FROM ig.result', { properties: ['forceIdentifier'], events: false, added: n => twins.add(n), removed: n => twins.delete(n) });
    fleet.addEventListener('news', ({ detail: { name, text } }) => news.push(`${name}: ${text}`));

    const shots = { missile: new Set(), bullet: new Set() }, flying = new Set(), reached = [];
    await fleet.sen.watch('munitions', 'SELECT rpr.Munition FROM ig.result', {
        properties: false, events: false,
        added: name => { shots[name.split('_')[0]].add(name); flying.add(name); },
        removed: name => flying.delete(name),
    });
    fleet.addEventListener('detonated', ({ detail }) => { if (/^a missile/.test(detail.at(-1))) reached.push(detail.at(-1)); });

    const seen = { nearest: Infinity, pair: '', lowest: Infinity, load: 0, inverted: new Set(), steepest: 0, burning: new Set(), behind: 0 };
    let latest = 0, longestGap = 0, watched = 0;
    const lag = [];
    fleet.sen.watch('clock', 'SELECT fleet.SmartAircraft FROM fleet.aircraft WHERE name = "lince1"', {
        properties: ['instruments'], events: false, rateHz: 5,
        changed: (_, values, time) => {
            if (latest) longestGap = Math.max(longestGap, time - latest);
            latest = time;
            lag.push(Date.now() - time);
        },
    });
    const watch = setInterval(() => {
        const all = [...fleet.aircraft.values()];
        if (all.length < 23) return;
        ++watched;
        all.forEach((a, i) => {
            const now = a.instruments;
            seen.lowest = Math.min(seen.lowest, now.heightFt * 0.3048);
            seen.load = Math.max(seen.load, now.loadG);
            seen.steepest = Math.max(seen.steepest, Math.abs(now.pitchDeg));
            if (Math.abs(now.rollDeg) > 120) seen.inverted.add(a.name);
            if (now.afterburner) seen.burning.add(a.name);
            if (/^on the tail/.test(a.mission.phase)) seen.behind += 0.1;
            for (let k = 0; k < i; ++k) {
                const d = metres(now, all[k].instruments);
                if (d < seen.nearest) [seen.nearest, seen.pair] = [d, `${a.name} and ${all[k].name}`];
            }
        });
    }, 100);

    const pause = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));
    const refused = await huelva.play(fleet, text => said.push(text), pause, { fightSeconds: FIGHT, flyPastSeconds: FLY_PAST });
    clearInterval(watch);

    t.diagnostic(`nearest ${seen.nearest.toFixed(0)} m (${seen.pair}), lowest ${seen.lowest.toFixed(0)} m, up to ${seen.load.toFixed(1)} g, ${seen.inverted.size} flew on their back, ${seen.behind.toFixed(0)} s behind a rival, longest gap ${longestGap} ms`);
    assert.ok(sen.running, sen.output.slice(-2000));
    assert.deepEqual(refused, []);
    assert.equal(fleet.aircraft.size, 23, 'everybody is still flying');
    assert.equal(twins.size, 23, 'everybody is on the entity bus');
    assert.equal(huelva.team('blue').length, 14);
    assert.equal(huelva.team('red').length, 5);
    assert.ok(watched > 1000);
    assert.ok(said.length >= 6);

    assert.ok(seen.nearest > 15, `${seen.pair} came as close as ${seen.nearest.toFixed(0)} m`);
    assert.ok(seen.lowest > 60, `${seen.lowest.toFixed(0)} m above the sea`);
    // It has to look like something.
    assert.ok(seen.load > 5 && seen.steepest > 60 && seen.inverted.size >= 5 && seen.burning.size >= 5);
    const heard = pattern => news.filter(n => pattern.test(n)).length;
    t.diagnostic(`${heard(/is behind me, breaking/)} times somebody had a rival behind, and shook it off ${heard(/shook off/)} times`);
    assert.ok(heard(/is behind me, breaking/) >= 5 && heard(/shook off/) >= 5, news.join('\n'));
    assert.ok(heard(/(loop|roll|eight) finished/) >= 3);
    t.diagnostic(`${shots.missile.size} missiles, ${reached.filter(text => !/nobody/.test(text)).length} of them reached somebody, ${shots.bullet.size} bullets`);
    assert.ok(shots.missile.size >= 15 && shots.bullet.size >= 45, `${shots.missile.size} missiles and ${shots.bullet.size} bullets`);
    assert.ok(reached.filter(text => !/nobody/.test(text)).length >= 10, reached.join('\n'));
    assert.equal(flying.size, 0, 'they are all gone at the end');
    // The simulation keeps up with the clock on the wall.
    assert.ok(longestGap < 1500, `the simulation stood still for ${longestGap} ms`);
    assert.ok(lag.at(-1) - Math.min(...lag) < 1000, `it fell behind by ${lag.at(-1) - Math.min(...lag)} ms`);
});
