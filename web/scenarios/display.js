// A display team of seven over the coast of Huelva, in the manner of the Patrulla Águila: close formations that loop and roll
// together with smoke in the colours of the flag, two soloists, a heart, and a bomb burst to finish. No weapons in it.
import { FORMATIONS, teamOrder } from '../js/catalog.js';
import { bearingTo, distanceBetween, pointFrom } from '../js/fleet.js';

export const title = 'Display team: seven with smoke';
export const about = 'Seven F-16 fly close formations, a loop and a barrel roll together, an opposition pass, a heart and a bomb burst, with smoke. About 13 minutes.';

export const TEAM = Array.from({ length: 7 }, (_, i) => `aguila${i + 1}`);
const [LEADER] = TEAM, SOLOISTS = TEAM.slice(5), OTHERS = TEAM.slice(1, 5);
const STAGE = { lat: 37.12, lon: -6.98 }; // over the sea, just off Punta Umbría
const HEIGHT = 7000, SPACE = 50; // ft, m
// Red on both sides and yellow in the middle.
const colour = place => (Math.abs(place[0]) > SPACE / 2 ? 'red' : 'yellow');

// say(text) tells the audience what is going on. pause(seconds) resolves later; it rejects when the show is stopped.
export async function play(fleet, say, pause) {
    const refused = [];
    const order = async (name, method, ...args) => {
        if (!fleet.aircraft.has(name)) return;
        const reply = await fleet.order(name, method, ...args);
        if (!reply.accepted) refused.push(`${name}: ${reply.message}`);
    };
    const each = (names, act) => Promise.all(names.map(act));
    const task = name => fleet.aircraft.get(name)?.mission?.task ?? '';
    const where = name => { const i = fleet.aircraft.get(name).instruments; return { lat: i.latitudeDeg, lon: i.longitudeDeg }; };
    const wait = async (test, seconds) => { for (let t = 0; !test() && t < seconds; t += 0.5) await pause(0.5); };
    const together = (what, members, options) => each(members, name => order(name, 'flyTogether', teamOrder(what, members, options)));
    // Everybody in this shape behind the leader. They change places if they are together already.
    const form = async (shape, names = TEAM.slice(1)) => {
        const place = i => FORMATIONS[shape](i, SPACE);
        await order(LEADER, 'setSmoke', 'yellow');
        await each(names, async (name, i) => {
            await order(name, 'joinFormation', LEADER, ...place(i));
            await order(name, 'setSmoke', colour(place(i)));
        });
    };
    // The leader brings the formation over the stage.
    const toStage = async (metres = 3500, altitudeFt = HEIGHT) => {
        await order(LEADER, 'flyRoute', [{ latitudeDeg: STAGE.lat, longitudeDeg: STAGE.lon, altitudeFt, speedKt: 0 }], false);
        await wait(() => distanceBetween(where(LEADER), STAGE) < metres, 250);
    };
    const figure = async name => {
        await order(LEADER, 'flyFigure', name, 'right');
        await pause(5);
        await wait(() => /^heading/.test(task(LEADER)), 90);
        await pause(10); // everybody settles before the next turn
    };

    for (const name of [...fleet.aircraft.keys()]) await fleet.remove(name);
    await fleet.until(() => fleet.aircraft.size === 0, 10);
    await fleet.setWeather({ windFromDeg: 230, windKt: 6, turbulence: 0 });

    say('Seven aircraft come in from the west, in the shape of an arrow');
    const start = pointFrom(STAGE, 270, 14000), headingDeg = bearingTo(start, STAGE);
    for (const [i, name] of TEAM.entries()) {
        const [right, behind, above] = i ? FORMATIONS.Arrow(i - 1, SPACE) : [0, 0, 0];
        const at = pointFrom(start, headingDeg + 90 + (Math.atan2(behind, right) * 180) / Math.PI, Math.hypot(right, behind));
        const reply = await fleet.spawn({ name, model: 'f16', team: 'neutral', latitudeDeg: at.lat, longitudeDeg: at.lon, altitudeFt: HEIGHT + above / 0.3048, headingDeg });
        if (!reply.accepted) throw new Error(reply.message);
        await fleet.until(() => fleet.aircraft.has(name), 5);
        if (i) await order(name, 'joinFormation', LEADER, right, behind, above);
    }
    await form('Arrow');
    await toStage();
    say('A loop, all seven together');
    await figure('loop');

    say('From the arrow to a diamond');
    await form('Diamond');
    await pause(5);
    await wait(() => TEAM.slice(1).every(name => /in position/.test(fleet.aircraft.get(name)?.mission?.phase)), 25);
    say('A barrel roll in the diamond');
    await figure('barrelRoll');

    say('The two soloists leave the formation');
    await order(LEADER, 'orbit', STAGE.lat, STAGE.lon, 9, true);
    await order(LEADER, 'setAltitude', HEIGHT + 5000);
    await form('Diamond', OTHERS);
    await each(TEAM.slice(0, 5), name => order(name, 'setSmoke', 'off'));
    const act = async (what, seconds) => {
        await together(what, SOLOISTS, { point: STAGE, headingDeg: 90 });
        await pause(5);
        await wait(() => SOLOISTS.every(name => /^heading/.test(task(name))), seconds);
    };
    await each(SOLOISTS, name => order(name, 'setSmoke', 'white'));
    say('They fly straight at each other, and pass over the stage');
    await act('oppositionPass', 400);
    say('And now they draw a heart, one half each');
    await each(SOLOISTS, name => order(name, 'setSmoke', 'red'));
    await each(SOLOISTS, name => order(name, 'setAltitude', HEIGHT));
    await act('heart', 400);

    await each(SOLOISTS, name => order(name, 'setSmoke', 'off'));
    await each(SOLOISTS, name => order(name, 'orbit', STAGE.lat - 0.25, STAGE.lon, 9, true));

    say('The five come back over the stage');
    await order(LEADER, 'setAltitude', HEIGHT);
    await form('Vic', OTHERS);
    await toStage(5000);
    say('The bomb burst: straight up together, and out in five directions, with flares');
    const five = [LEADER, ...OTHERS];
    await together('bombBurst', five);
    await wait(() => five.some(name => /burst/.test(fleet.aircraft.get(name)?.mission?.phase)), 60);
    await each(five, name => order(name, 'dropFlares', 12));
    await wait(() => five.every(name => /^heading/.test(task(name))), 150);
    await each(five, name => order(name, 'setSmoke', 'off'));
    await order(LEADER, 'orbit', STAGE.lat, STAGE.lon, 9, true);
    await each(OTHERS, (name, i) => order(name, 'joinFormation', LEADER, ...FORMATIONS.Vic(i, SPACE)));
    say('That was the display team');
    return refused;
}
