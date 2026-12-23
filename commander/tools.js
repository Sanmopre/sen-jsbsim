// What the commander can do: the same commands that the web page has, but for several aircraft at a time.
import { FORMATIONS, FIGURES, kindOf } from '../web/js/orders.js';
import { distanceBetween, pointFrom } from '../web/js/fleet.js';

const text = description => ({ type: 'string', description });
const num = (description, minimum, maximum) => ({ type: 'number', description, minimum, maximum });
const one = (values, description) => ({ type: 'string', enum: values, description });
const list = (items, description) => ({ type: 'array', items, description, minItems: 1 });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const aircraft = list({ type: 'string' }, 'Names of the aircraft that get the command.');
const side = one(['shortest', 'left', 'right'], 'Which way round to turn. The shortest way when left out.');
const point = {
    latitude: num('Degrees north.', -89, 89),
    longitude: num('Degrees east.', -180, 180),
    relative_to: text('Name of an aircraft or a contact. The point is then given by bearing_deg and distance_km from where it is now.'),
    bearing_deg: num('True bearing from there.', 0, 360),
    distance_km: num('Distance from there.', 0, 2000),
};
const altitude = num('Feet above the sea. Keeps the altitude when left out.', 500, 60000);
const speed = num('Knots of calibrated airspeed. Keeps the speed when left out.', 40, 900);

export const TOOLS = [
    tool('look', 'Reads where every aircraft is now and what it is doing. The order already comes with this picture, so use it only after time has passed.', object({})),
    tool('fly', 'Changes heading, altitude or speed, any or all of them. A heading ends the current task; altitude and speed alone do not.',
        object({ aircraft, heading_deg: num('True heading.', 0, 360), side, altitude_ft: altitude, speed_kt: speed }, ['aircraft'])),
    tool('hard_turn', 'Turns to a heading as tightly as asked.',
        object({ aircraft, heading_deg: num('True heading.', 0, 360), side, load_g: num('Load factor. The most the model takes when left out.', 1.2, 9) }, ['aircraft', 'heading_deg'])),
    tool('fly_route', 'Flies along points one after the other, then circles over the last one, or starts again with repeat.',
        object({ aircraft, points: list(object({ ...point, altitude_ft: altitude, speed_kt: speed }), 'The points in order.'), repeat: { type: 'boolean' } }, ['aircraft', 'points'])),
    tool('orbit', 'Circles over a point. Several aircraft sent to the same point get altitudes 1000 ft apart.',
        object({ aircraft, ...point, radius_km: num('8 when left out.', 1, 100), anticlockwise: { type: 'boolean' } }, ['aircraft'])),
    tool('form_up', 'Makes aircraft join a leader in a formation. The leader keeps its task; order it separately where to go. It can be a contact; over one that is too slow, such as a vehicle or a ship, they circle.',
        object({ leader: text('Name of the leader, an aircraft or a contact.'), followers: aircraft, shape: one(Object.keys(FORMATIONS), 'Vic when left out.'), spacing_m: num('60 when left out. Use 150 or more for airliners and transports.', 15, 2000) }, ['leader', 'followers'])),
    tool('fly_figure', 'Flies an aerobatic figure, then goes on straight and level. Only for models marked aerobatic.',
        object({ aircraft, figure: one(Object.keys(FIGURES)), side: one(['left', 'right'], 'Where to roll, for figures that roll.') }, ['aircraft', 'figure'])),
    tool('chase', 'Gets behind another aircraft or a contact and stays there, whatever it does. Circles over what is too slow for that, such as a vehicle or a ship.',
        object({ aircraft, target: text('Name of the aircraft or contact to follow.'), distance_m: num('300 when left out.', 100, 5000) }, ['aircraft', 'target'])),
    tool('evade', 'Shakes off these rivals whenever they come up from behind.', object({ aircraft, rivals: list({ type: 'string' }, 'Names of aircraft or contacts.') }, ['aircraft', 'rivals'])),
    tool('mock_fight', 'A contest of flying, in which nobody fires: each aircraft tries to get behind one of the rivals and shakes off those behind it. For a fight between two sides call it once for each side. Rivals can be contacts, which are not yours to command; vehicles and ships get low passes.',
        object({ aircraft, rivals: list({ type: 'string' }, 'Names of aircraft or contacts.') }, ['aircraft', 'rivals'])),
    tool('drop_flares', 'Drops burning flares, four a second. They are only for show.', object({ aircraft, count: num('6 when left out.', 1, 20) }, ['aircraft'])),
    tool('fire_missile', 'Fires one missile, as in a video game, from each aircraft at a target. It follows the target and explodes there, only for show: nobody is harmed and the target flies on.',
        object({ aircraft, target: text('Name of an aircraft or a contact.') }, ['aircraft', 'target'])),
    tool('fire_bullets', 'Fires bullets straight ahead, ten a second. Only for show, nobody is harmed.', object({ aircraft, count: num('20 when left out.', 1, 50) }, ['aircraft'])),
    tool('level_off', 'Ends the task and flies straight and level.', object({ aircraft }, ['aircraft'])),
    tool('add_aircraft', 'Puts a new aircraft in the air, already flying.',
        object({ name: text('Unique, letters, digits and _, starting with a letter.'), model: text('One of the model ids in the picture.'), ...point, altitude_ft: altitude, heading_deg: num('True heading. 0 when left out.', 0, 360), team: one(['neutral', 'blue', 'red'], 'neutral when left out.') }, ['name', 'model'])),
    tool('remove_aircraft', 'Takes aircraft out of the simulation. Only when the order asks for it.', object({ aircraft }, ['aircraft'])),
    tool('set_weather', 'Sets wind and turbulence for everyone.',
        object({ wind_from_deg: num('Where the wind comes from.', 0, 360), wind_kt: num('', 0, 150), turbulence: num('0 calm, 1 light, 3 moderate, 5 severe, 7 extreme.', 0, 7) }, ['wind_from_deg', 'wind_kt', 'turbulence'])),
    tool('wait', 'Lets time pass before the next step of an order, then gives the new picture. Ends early when a new order comes in.', object({ seconds: num('', 1, 120) }, ['seconds'])),
];

function tool(name, description, input_schema) {
    return { name, description, input_schema };
}

// Returns what is wrong with a value, or nothing. Covers the part of JSON Schema that is used above.
export function wrong(schema, value, where = 'input') {
    const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (type !== schema.type) return `${where} must be of type ${schema.type}`;
    if (schema.enum && !schema.enum.includes(value)) return `${where} must be one of ${schema.enum.join(', ')}`;
    if (type === 'number' && !(value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity))) return `${where} must be from ${schema.minimum} to ${schema.maximum}`;
    if (type === 'array') {
        if (value.length < (schema.minItems ?? 0)) return `${where} is empty`;
        for (const [i, item] of value.entries()) {
            const problem = wrong(schema.items, item, `${where}[${i}]`);
            if (problem) return problem;
        }
    }
    if (type === 'object') {
        for (const key of schema.required) if (!(key in value)) return `${where} lacks ${key}`;
        for (const [key, item] of Object.entries(value)) {
            if (!schema.properties[key]) return `${where} has an unknown field ${key}`;
            const problem = wrong(schema.properties[key], item, key);
            if (problem) return problem;
        }
    }
}

const MOST_CONTACTS = 100;
const near = (value, digits = 0) => Number(value.toFixed(digits));

// The fleet as text, short enough to send with every order.
export function picture(fleet) {
    const { windFromDeg, windKt, turbulence } = fleet.weather;
    const lines = [...fleet.aircraft.values()].map(a => {
        const i = a.instruments, m = a.mission;
        return JSON.stringify({
            name: a.name, team: a.team, model: a.model.id, lat: near(i.latitudeDeg, 4), lon: near(i.longitudeDeg, 4), altitude_ft: near(i.altitudeFt),
            heading: near(i.headingDeg), speed_kt: near(i.speedKt), climb_fpm: near(i.verticalFpm), fuel_percent: near(i.fuelPercent),
            task: m.phase ? `${m.task}, ${m.phase}` : m.task,
        });
    });
    return `Weather: wind from ${near(windFromDeg)} at ${near(windKt)} kt, turbulence ${turbulence}\nAircraft (${lines.length}):\n${lines.join('\n')}${contactsText(fleet)}`;
}

// The platforms of other programs. If there are very many, the ones closest to our aircraft.
function contactsText(fleet) {
    if (!fleet.others.length) return '';
    const at = ({ instruments: i }) => ({ lat: i.latitudeDeg, lon: i.longitudeDeg });
    const ours = [...fleet.aircraft.values()].map(at);
    const closest = fleet.others.map(c => [Math.min(...ours.map(a => distanceBetween(a, at(c)))), c]).sort(([a], [b]) => a - b).slice(0, MOST_CONTACTS);
    const lines = closest.map(([, c]) => {
        const i = c.instruments;
        return JSON.stringify({
            name: c.name, kind: kindOf(c), team: c.team, dis_type: c.entityType, marking: c.marking || undefined, lat: near(i.latitudeDeg, 4), lon: near(i.longitudeDeg, 4),
            altitude_ft: near(i.altitudeFt), heading: near(i.headingDeg), ground_speed_kt: near(i.speedKt),
        });
    });
    return `\nContacts of other programs (${lines.length} of ${fleet.others.length}):\n${lines.join('\n')}`;
}

export function modelsText(fleet) {
    return fleet.models.map(m => `${m.id}: ${m.name}, ${m.category}, ${near(m.minSpeedKt)} to ${near(m.maxSpeedKt)} kt, cruises at ${near(m.cruiseSpeedKt)} kt, ceiling ${near(m.ceilingFt)} ft, up to ${m.maxLoadG} g, ${m.aerobatic ? 'aerobatic' : 'not aerobatic'}`).join('\n');
}

export class Mistake extends Error {}

// Carries out one tool call. Returns text for the model; throws a Mistake when the call makes no sense.
// wait(seconds) resolves when the time is over, or earlier.
export async function carryOut(fleet, name, input, wait) {
    const schema = TOOLS.find(t => t.name === name)?.input_schema;
    if (!schema) throw new Mistake(`there is no tool ${name}`);
    const problem = wrong(schema, input);
    if (problem) throw new Mistake(problem);
    const known = names => {
        const missing = names.filter(n => !fleet.aircraft.has(n));
        if (missing.length) throw new Mistake(`there is no aircraft ${missing.join(', ')}; there are ${[...fleet.aircraft.keys()].join(', ') || 'none'}`);
        return names;
    };
    // For those who are followed or watched, which can be contacts too.
    const seen = names => {
        const missing = names.filter(n => !fleet.find(n));
        if (missing.length) throw new Mistake(`there is no aircraft or contact ${missing.join(', ')}`);
        return names;
    };
    const place = p => {
        if (p.relative_to !== undefined) {
            seen([p.relative_to]);
            if (p.bearing_deg === undefined || p.distance_km === undefined) throw new Mistake('relative_to needs bearing_deg and distance_km');
            const { latitudeDeg: lat, longitudeDeg: lon } = fleet.find(p.relative_to).instruments;
            return pointFrom({ lat, lon }, p.bearing_deg, p.distance_km * 1000);
        }
        if (p.latitude === undefined || p.longitude === undefined) throw new Mistake('a point needs latitude and longitude, or relative_to');
        return { lat: p.latitude, lon: p.longitude };
    };
    const answers = [];
    const tell = async (names, method, args) => {
        answers.push(...await Promise.all(names.map(async (n, i) => {
            const reply = await fleet.order(n, method, ...(typeof args === 'function' ? args(n, i) : args));
            return `${n}: ${reply.accepted ? reply.message : `REFUSED, ${reply.message}`}`;
        })));
    };
    const who = input.aircraft ? known(input.aircraft) : [];

    switch (name) {
    case 'look':
        return picture(fleet);
    case 'fly':
        if (input.heading_deg === undefined && input.altitude_ft === undefined && input.speed_kt === undefined) throw new Mistake('give a heading, an altitude or a speed');
        // The heading first: it begins a new task, which altitude and speed then belong to.
        if (input.heading_deg !== undefined) await tell(who, 'flyHeading', [input.heading_deg, input.side ?? 'shortest']);
        if (input.altitude_ft !== undefined) await tell(who, 'setAltitude', [input.altitude_ft]);
        if (input.speed_kt !== undefined) await tell(who, 'setSpeed', [input.speed_kt]);
        break;
    case 'hard_turn':
        await tell(who, 'hardTurn', n => [input.heading_deg, input.side ?? 'shortest', input.load_g ?? fleet.aircraft.get(n).model.maxLoadG]);
        break;
    case 'fly_route': {
        const route = input.points.map(p => ({ latitudeDeg: place(p).lat, longitudeDeg: place(p).lon, altitudeFt: p.altitude_ft ?? 0, speedKt: p.speed_kt ?? 0 }));
        await tell(who, 'flyRoute', [route, input.repeat ?? false]);
        break;
    }
    case 'orbit': {
        const at = place(input);
        await tell(who, 'orbit', [at.lat, at.lon, input.radius_km ?? 8, !input.anticlockwise]);
        if (who.length > 1) {
            const base = Math.round(fleet.aircraft.get(who[0]).instruments.altitudeFt / 1000) * 1000;
            await tell(who, 'setAltitude', (_, i) => [base + 1000 * i]);
        }
        break;
    }
    case 'form_up':
        seen([input.leader]);
        known(input.followers);
        await tell(input.followers.filter(n => n !== input.leader), 'joinFormation', (_, i) => [input.leader, ...FORMATIONS[input.shape ?? 'Vic'](i, input.spacing_m ?? 60)]);
        break;
    case 'fly_figure':
        await tell(who, 'flyFigure', [input.figure, input.side ?? 'right']);
        break;
    case 'chase':
        seen([input.target]);
        await tell(who, 'chase', [input.target, input.distance_m ?? 300]);
        break;
    case 'evade':
        await tell(who, 'evade', [seen(input.rivals)]);
        break;
    case 'mock_fight':
        await tell(who, 'mockFight', [seen(input.rivals)]);
        break;
    case 'drop_flares':
        await tell(who, 'dropFlares', [Math.round(input.count ?? 6)]);
        break;
    case 'fire_missile':
        seen([input.target]);
        await tell(who.filter(n => n !== input.target), 'fireMissile', [input.target]);
        break;
    case 'fire_bullets':
        await tell(who, 'fireBullets', [Math.round(input.count ?? 20)]);
        break;
    case 'level_off':
        await tell(who, 'levelOff', []);
        break;
    case 'add_aircraft': {
        const model = fleet.models.find(m => m.id === input.model);
        if (!model) throw new Mistake(`there is no model ${input.model}; there are ${fleet.models.map(m => m.id).join(', ')}`);
        const at = place(input);
        const reply = await fleet.spawn({
            name: input.name, model: input.model, latitudeDeg: at.lat, longitudeDeg: at.lon, altitudeFt: input.altitude_ft ?? model.cruiseAltitudeFt,
            headingDeg: input.heading_deg ?? 0, team: input.team ?? 'neutral',
        });
        if (!reply.accepted) throw new Mistake(reply.message);
        await fleet.until(() => fleet.aircraft.has(input.name), 5);
        return reply.message;
    }
    case 'remove_aircraft':
        for (const n of who) answers.push(`${n}: ${(await fleet.remove(n)).message}`);
        break;
    case 'set_weather':
        return (await fleet.setWeather({ windFromDeg: input.wind_from_deg, windKt: input.wind_kt, turbulence: input.turbulence })).message;
    case 'wait':
        return `${await wait(input.seconds)}\n${picture(fleet)}`;
    }
    return answers.join('\n');
}
