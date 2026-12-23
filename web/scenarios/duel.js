// A mock fight for a person at the stick, or an empty sky to fly in, off the coast of Huelva, Spain.
import { pointFrom } from '../js/fleet.js';

const MIDDLE = { lat: 37.0, lon: -7.0 }; // over the sea
const ALTITUDE = 15000; // ft

// Takes away everybody and puts the person's aircraft there, with `rivals` rivals and `mates` others on its side, two sides that
// come towards each other. Answers with { name, rivals }.
export async function meet(fleet, { model, rivals = 0, mates = 0 }) {
    for (const name of [...fleet.aircraft.keys()]) await fleet.remove(name);
    await fleet.until(() => fleet.aircraft.size === 0, 10);
    const ceiling = fleet.models.find(m => m.id === model)?.ceilingFt ?? ALTITUDE, altitudeFt = Math.min(ALTITUDE, 0.7 * ceiling);
    const side = async (names, team, from, headingDeg) => {
        for (const [i, name] of names.entries()) {
            // Past each other, not into each other: each side keeps to its right.
            const start = pointFrom(pointFrom(MIDDLE, from, 4500), headingDeg + 90, 400 + 400 * i);
            const reply = await fleet.spawn({ name, model, team, latitudeDeg: start.lat, longitudeDeg: start.lon, altitudeFt: altitudeFt + 500 * i, headingDeg });
            if (!reply.accepted) throw new Error(reply.message);
        }
    };
    const count = (word, n) => Array.from({ length: n }, (_, i) => `${word}${i + 1}`);
    const ours = ['pilot1', ...count('wingman', mates)], theirs = count('rival', rivals);
    await side(ours, 'blue', 270, 90);
    await side(theirs, 'red', 90, 270);
    await fleet.until(() => [...ours, ...theirs].every(n => fleet.aircraft.has(n)), 10);
    const fight = async (names, others) => {
        for (const name of names) {
            const reply = await fleet.order(name, 'mockFight', others);
            if (!reply.accepted) throw new Error(`${name}: ${reply.message}`);
        }
    };
    if (theirs.length) await fight(ours.slice(1), theirs), await fight(theirs, ours);
    return { name: ours[0], rivals: theirs };
}
