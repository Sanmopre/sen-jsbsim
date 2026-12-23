// Plays the show of the display team from beginning to end, and watches every aircraft all the time.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { metres, startSen } from './harness.js';
import * as display from '../../web/scenarios/display.js';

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

test('seven aircraft fly the whole show close together, and nobody gets hurt', { timeout: 1200000 }, async t => {
    const news = [], phases = new Set(), seen = { nearest: Infinity, pair: '', lowest: Infinity, inverted: new Set(), smoke: new Set() };
    const began = Date.now(), clock = () => `${((Date.now() - began) / 1000).toFixed(0)} s`;
    const note = text => { // VERBOSE shows the show as it goes on
        news.push(`${clock()} ${text}`);
        if (process.env.VERBOSE) console.error(news.at(-1));
    };
    fleet.addEventListener('news', ({ detail: { name, text } }) => note(`${name}: ${text}`));
    const watch = setInterval(() => {
        const all = display.TEAM.map(name => fleet.aircraft.get(name)).filter(a => a?.instruments);
        all.forEach((a, i) => {
            const now = a.instruments;
            seen.lowest = Math.min(seen.lowest, now.heightFt * 0.3048);
            if (Math.abs(now.rollDeg) > 120) seen.inverted.add(a.name);
            seen.smoke.add(now.smoke);
            phases.add(a.mission?.phase);
            for (let k = 0; k < i; ++k) {
                const d = metres(now, all[k].instruments);
                if (d < seen.nearest) [seen.nearest, seen.pair] = [d, `${a.name} and ${all[k].name}, ${clock()}`];
            }
        });
    }, 100);
    const pause = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));
    const refused = await display.play(fleet, text => note(`*** ${text}`), pause);
    clearInterval(watch);

    t.diagnostic(`${clock()}, nearest ${seen.nearest.toFixed(0)} m (${seen.pair}), lowest ${seen.lowest.toFixed(0)} m, ${seen.inverted.size} flew on their back`);
    assert.ok(sen.running, sen.output.slice(-2000));
    assert.deepEqual(refused, []);
    assert.deepEqual([...fleet.aircraft.keys()].sort(), display.TEAM, 'everybody is still flying');
    assert.ok(seen.nearest > 15, `${seen.pair}: ${seen.nearest.toFixed(0)} m`);
    assert.ok(seen.lowest > 150, `${seen.lowest.toFixed(0)} m above the sea`);
    assert.equal(seen.inverted.size, 7, 'the whole formation looped');
    for (const smoke of ['red', 'yellow', 'white']) assert.ok(seen.smoke.has(smoke), smoke);
    const heard = pattern => news.filter(n => pattern.test(n)).length;
    assert.ok(heard(/aguila1: loop finished/) === 1 && heard(/aguila1: barrel roll finished/) === 1, news.join('\n'));
    assert.ok(heard(/opposition pass finished/) === 2 && heard(/bomb burst finished/) === 7 && heard(/drawing the/) === 2, news.join('\n'));
    assert.ok(display.TEAM.slice(1).every(name => /in position/.test(fleet.aircraft.get(name).mission.phase)), 'together at the end');
});
