// The ground from Iris: a stand-in in a program of its own knows a mountain, the fleet asks it over the network, and the pilots stay above.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Sen } from '../../web/js/sen.js';
import { sleep, startSen, startTogether, withoutGuests } from './harness.js';

const options = { skip: withoutGuests && 'there is no stand-in for Iris in a release' };
let sen, iris, fleet, there;
let asked = 0; // questions that the stand-in has answered

// The same ground as in tests/guests/iris.cpp, metres.
const ground = ({ latitudeDeg, longitudeDeg }) => {
    const north = (latitudeDeg - 47.10) * 111200, east = (longitudeDeg - 11.20) * 75700;
    return 600 + 100 * Math.sin(north / 900) + 3400 * Math.exp(-((Math.hypot(north, east - 12000) / 5000) ** 2));
};
const height = a => a.instruments.altitudeFt * 0.3048 - ground(a.instruments);

before(async () => {
    if (options.skip) return;
    sen = await startSen('config/fleet.yaml', { online: true });
    fleet = await sen.connect();
});
after(async () => {
    fleet?.close();
    there?.close();
    await Promise.all([sen?.stop(), iris?.stop()]);
});

test('without Iris the ground is the sea level', options, async () => {
    await fleet.until(() => fleet.aircraft.get('viper1')?.instruments);
    await sleep(2);
    assert.deepEqual(fleet.terrain, { connected: false, places: 0, questions: 0 });
    const { altitudeFt, heightFt } = fleet.aircraft.get('viper1').instruments;
    assert.ok(Math.abs(altitudeFt - heightFt) < 1);
});

test('with Iris there, a low aircraft climbs over the mountain in its way and comes down behind it', options, async () => {
    await startTogether(async () => {
        iris = await startSen('tests/guests/iris.yaml');
        there = await new Sen(iris.socket).open();
        const count = (_, values) => { asked = values.questions ?? asked; };
        await there.watch('iris', 'SELECT guests.IrisStandIn FROM local.guests', { added: count, changed: count });
        await fleet.until(() => fleet.terrain.connected && fleet.terrain.places > 0, 15);
    }, () => { there.close(); return iris.stop(); });

    const start = { name: 'low', model: 'f16', latitudeDeg: 47.10, longitudeDeg: 11.1, altitudeFt: 8000, headingDeg: 90 };
    const reply = await fleet.spawn(start);
    assert.ok(reply.accepted, reply.message);
    await fleet.until(() => fleet.aircraft.get('low')?.instruments);
    const low = fleet.aircraft.get('low');
    const crashes = [];
    fleet.addEventListener('detonated', e => crashes.push(e.detail));
    let least = Infinity, highest = 0, most = 0, off = 0;
    const began = asked, time = Date.now();
    await fleet.until(() => {
        const i = low.instruments;
        least = Math.min(least, height(low));
        highest = Math.max(highest, i.altitudeFt);
        most = Math.max(most, fleet.terrain.questions);
        if (Date.now() - time > 10000) off = Math.max(off, Math.abs(i.heightFt * 0.3048 - height(low)));
        return i.longitudeDeg > 11.50;
    }, 300);
    const rate = (asked - began) / ((Date.now() - time) / 1000);
    console.log(`least height ${Math.round(least)} m, highest ${Math.round(highest)} ft, ${rate.toFixed(1)} questions a second, ${most} at most, height off by ${Math.round(off)} m at most`);
    assert.deepEqual(crashes, []);
    assert.ok(least > 100, `only ${least} m over the ground`);
    assert.ok(highest * 0.3048 > 4000, 'it did not go over the mountain');
    assert.ok(off < 300, `the instruments show a height that is ${off} m off`);
    assert.ok(rate < 8 && most <= 22, `${rate} questions a second, up to ${most}`);
    await fleet.until(() => low.instruments.altitudeFt < 8300, 200);
});

test('what is known stays when Iris leaves, and nobody is asked any more', options, async () => {
    there.close();
    await iris.stop();
    await fleet.until(() => !fleet.terrain.connected && fleet.terrain.questions === 0, 15);
    assert.ok(fleet.terrain.places > 50);
    assert.ok(sen.running);
});
