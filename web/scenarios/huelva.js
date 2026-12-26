// Huelva: fourteen aircraft of the blue team meet five of the red team over the coast of Huelva, Spain.
// Formations fly in, two pilots show aerobatics over the city, both sides try to get behind each other for a few minutes,
// and then everybody forms up again and flies past, dropping flares. The missiles and bullets are
// effects as in a video game: whoever they reach flies on.
import { FORMATIONS } from '../js/catalog.js';
import { bearingTo, distanceBetween, pointFrom } from '../js/fleet.js';

const CLOSE = /^(on the tail of|yo-yo over|[01]\.\d km from) /; // what a pilot says less than 2 km from the rival
// How often there is something to see in the fight, in seconds.
const MISSILE_EVERY = 5, BURST_EVERY = 8, FLARES_EVERY = 6;

export const title = 'Huelva: the big mock fight';
export const about = '14 aircraft against 5 over the coast of Huelva: formations, aerobatics and a mock fight with missiles and bullets that harm nobody. About 6 minutes.';

export const HUELVA = { lat: 37.26, lon: -6.95 };
const MEETING = { lat: 37.12, lon: -6.98 }; // over the sea, just off Punta Umbría

// Each flight starts in formation behind its first aircraft: how far from the meeting point, and where.
export const FLIGHTS = [
    { name: 'lince', model: 'f16', count: 4, team: 'blue', from: 262, km: 20, altitudeFt: 17000, shape: 'Diamond', space: 60 },
    { name: 'aguila', model: 'f15', count: 2, team: 'blue', from: 272, km: 20, altitudeFt: 19000, shape: 'Echelon right', space: 80 },
    { name: 'halcon', model: 't38', count: 2, team: 'blue', from: 280, km: 19, altitudeFt: 15000, shape: 'Echelon left', space: 50 },
    { name: 'gavilan', model: 'a4', count: 3, team: 'blue', from: 250, km: 18, altitudeFt: 14000, shape: 'Vic', space: 50 },
    { name: 'cernicalo', model: 'p51d', count: 3, team: 'blue', from: 290, km: 13, altitudeFt: 12000, shape: 'Vic', space: 40 },
    { name: 'toro', model: 'f15', count: 2, team: 'red', from: 88, km: 22, altitudeFt: 20000, shape: 'Line abreast', space: 150 },
    { name: 'zorro', model: 'f16', count: 3, team: 'red', from: 100, km: 20, altitudeFt: 16000, shape: 'Vic', space: 80 },
];
const SHOW = [
    { name: 'solista1', model: 't38', from: 330, km: 9, altitudeFt: 15000 },
    { name: 'solista2', model: 'p51d', from: 20, km: 7, altitudeFt: 11000 },
];
const OTHERS = [
    { name: 'hercules', model: 'c130', from: 340, km: 25, altitudeFt: 12000, headingDeg: 90 },
    { name: 'iberica', model: 'a320', from: 30, km: 60, altitudeFt: 33000, headingDeg: 230 },
];

const members = f => Array.from({ length: f.count }, (_, i) => `${f.name}${i + 1}`);
export const team = colour => FLIGHTS.filter(f => f.team === colour).flatMap(members);

// say(text) tells the audience what is going on. pause(seconds) resolves later; it rejects when the scenario is stopped.
export async function play(fleet, say, pause, { fightSeconds = 200, flyPastSeconds = 90 } = {}) {
    const refused = [];
    const spawn = async start => {
        const reply = await fleet.spawn(start);
        if (!reply.accepted) throw new Error(reply.message);
    };
    const order = async (name, method, ...args) => {
        if (!fleet.aircraft.has(name)) return;
        const reply = await fleet.order(name, method, ...args);
        if (!reply.accepted) refused.push(`${name}: ${reply.message}`);
    };
    const each = (names, act) => Promise.all(names.map(act));

    for (const name of [...fleet.aircraft.keys()]) await fleet.remove(name);
    await fleet.until(() => fleet.aircraft.size === 0, 10);

    await fleet.setWeather({ windFromDeg: 230, windKt: 12, turbulence: 0.5 });
    say('Two teams get ready for a contest of flying over Huelva');
    const cruise = id => fleet.models.find(m => m.id === id).cruiseSpeedKt;
    for (const f of FLIGHTS) {
        const lead = pointFrom(MEETING, f.from, f.km * 1000), headingDeg = bearingTo(lead, MEETING);
        const [leader] = members(f);
        for (const [i, name] of members(f).entries()) {
            const [right, behind, above] = i ? FORMATIONS[f.shape](i - 1, f.space) : [0, 0, 0];
            const at = pointFrom(lead, headingDeg + 90 + (Math.atan2(behind, right) * 180) / Math.PI, Math.hypot(right, behind));
            await spawn({ name, model: f.model, team: f.team, latitudeDeg: at.lat, longitudeDeg: at.lon, altitudeFt: f.altitudeFt + above / 0.3048, headingDeg });
            await fleet.until(() => fleet.aircraft.has(name), 5);
            if (i) await order(name, 'joinFormation', leader, right, behind, above);
            else await order(leader, 'flyRoute', [{ latitudeDeg: MEETING.lat, longitudeDeg: MEETING.lon, altitudeFt: 0, speedKt: 0 }], false);
        }
    }
    for (const a of [...SHOW, ...OTHERS]) {
        const at = pointFrom(HUELVA, a.from, a.km * 1000);
        await spawn({ name: a.name, model: a.model, team: 'neutral', latitudeDeg: at.lat, longitudeDeg: at.lon, altitudeFt: a.altitudeFt, headingDeg: a.headingDeg ?? bearingTo(at, HUELVA) });
    }
    const all = FLIGHTS.flatMap(members).length + SHOW.length + OTHERS.length;
    await fleet.until(() => fleet.aircraft.size === all, 15);

    say('The blue team comes from Portugal, the red team from Doñana');
    await order('hercules', 'orbit', 37.45, -6.95, 12, true);
    await pause(8);

    say('Meanwhile, over the city: a loop and a barrel roll');
    await order('solista1', 'flyFigure', 'loop', 'right');
    await order('solista2', 'flyFigure', 'barrelRoll', 'left');

    // The fight begins when the two sides are about to meet.
    const where = name => { const i = fleet.aircraft.get(name).instruments; return { lat: i.latitudeDeg, lon: i.longitudeDeg }; };
    // Whoever is left: a person who flies in the middle of a formation may have collided with somebody.
    const left = colour => team(colour).filter(name => fleet.aircraft.has(name));
    const met = () => {
        const [ours, theirs] = [left('blue')[0], left('red')[0]];
        return !ours || !theirs || distanceBetween(where(ours), where(theirs)) < 14000;
    };
    for (let waited = 0; !met() && waited < 150; ++waited) await pause(1);
    say('The teams meet: fourteen against five, everybody after somebody\'s tail');
    const blue = left('blue'), red = left('red');
    await each(blue, name => order(name, 'mockFight', red));
    await each(red, name => order(name, 'mockFight', blue));

    // All for show, by the clock: the pilots take turns with the missiles, and whoever is close to a rival fires bullets.
    const fighters = [...blue, ...red], last = new Map(); // when somebody did something last
    const again = (key, t, seconds) => {
        if (t - (last.get(key) ?? -Infinity) < seconds) return false;
        last.set(key, t);
        return true;
    };
    // A person at the stick decides alone when to fire and when to drop flares.
    const byHand = name => fleet.aircraft.get(name)?.mission?.task === 'flown by hand';
    const missile = async (name, target, t) => {
        if (byHand(name)) return;
        await order(name, 'fireMissile', target);
        if (!byHand(target) && again(`flares ${target}`, t, FLARES_EVERY)) await order(target, 'dropFlares', 6);
    };
    const shoot = async t => {
        const after = name => { const rival = fleet.aircraft.get(name)?.mission?.chasing; return fleet.aircraft.has(rival) ? rival : undefined; };
        await each(fighters, async name => {
            if (CLOSE.test(fleet.aircraft.get(name)?.mission?.phase) && again(`bullets ${name}`, t, BURST_EVERY)) await order(name, 'fireBullets', 15);
        });
        if (t % MISSILE_EVERY) return;
        const i = fighters.findIndex(name => after(name));
        if (i < 0) return;
        const [name] = fighters.splice(i, 1);
        fighters.push(name); // to the end of the queue
        await missile(name, after(name), t);
    };
    await pause(2);
    await each([['lince1', 'toro1'], ['aguila1', 'zorro1'], ['toro2', 'halcon1'], ['zorro2', 'gavilan1']], ([name, target]) => missile(name, target, 0));

    const figures = [['solista1', 'halfCubanEight'], ['solista2', 'wingover'], ['solista1', 'aileronRoll'], ['solista2', 'loop'], ['solista1', 'immelmann'], ['solista2', 'aileronRoll']];
    for (let t = 1, next = 0; t <= fightSeconds; ++t) {
        await pause(1);
        await shoot(t);
        if (t % 40 === 0 && figures[next]) {
            await order(figures[next][0], 'flyFigure', figures[next][1], 'left');
            ++next;
        }
    }

    say('The fight is over. Everybody back into formation for the fly-past');
    let level = 0;
    for (const f of FLIGHTS) {
        const [leader, ...wing] = members(f), minimum = 9000 + 2000 * level++;
        // Along the coast, each flight at its own height, then round the city.
        const fast = cruise(f.model);
        await order(leader, 'flyRoute', [
            { latitudeDeg: 37.13, longitudeDeg: -7.3, altitudeFt: minimum, speedKt: fast },
            { latitudeDeg: HUELVA.lat, longitudeDeg: HUELVA.lon, altitudeFt: minimum, speedKt: fast },
            { latitudeDeg: 37.0, longitudeDeg: -6.55, altitudeFt: minimum, speedKt: fast },
        ], true);
        await each(wing, (name, i) => order(name, 'joinFormation', leader, ...FORMATIONS[f.shape](i, f.space)));
    }
    await pause(flyPastSeconds / 2);
    for (const f of FLIGHTS) await order(members(f)[0], 'dropFlares', 8);
    await pause(flyPastSeconds / 2);
    say('That was Huelva. The aircraft go on along the coast');
    return refused;
}
