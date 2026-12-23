// Tests the commander without the simulation and without the Claude API: both are played by stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Commander } from '../../commander/commander.js';
import { TOOLS, carryOut, picture, wrong } from '../../commander/tools.js';
import { bearingTo, distanceBetween, pointFrom } from '../../web/js/fleet.js';

class StandInFleet extends EventTarget {
    connected = true;
    weather = { windFromDeg: 270, windKt: 12, turbulence: 0 };
    models = [
        { id: 'f16', name: 'F-16C', category: 'fighter', minSpeedKt: 170, maxSpeedKt: 750, cruiseSpeedKt: 350, cruiseAltitudeFt: 20000, ceilingFt: 50000, maxLoadG: 9, aerobatic: true },
        { id: 'c130', name: 'C-130H', category: 'transport', minSpeedKt: 115, maxSpeedKt: 280, cruiseSpeedKt: 220, cruiseAltitudeFt: 16000, ceilingFt: 33000, maxLoadG: 2.5, aerobatic: false },
    ];
    aircraft = new Map();
    contacts = new Map();
    orders = [];
    answers = [];

    constructor() {
        super();
        for (const [name, model, lat] of [['viper1', 0, 37], ['viper2', 0, 37.1], ['herky', 1, 38]]) this.#put(name, this.models[model], lat, -7);
    }
    #put(name, model, latitudeDeg, longitudeDeg) {
        this.aircraft.set(name, {
            name, model, team: 'neutral', mission: { task: 'heading 090', phase: '' },
            instruments: { latitudeDeg, longitudeDeg, altitudeFt: 20000, headingDeg: 90, speedKt: 350, verticalFpm: 0, fuelPercent: 60 },
        });
    }
    find(name) { return this.aircraft.get(name) ?? this.contacts.get(name); }
    get others() { return [...this.contacts.values()]; }
    async order(name, method, ...args) {
        this.orders.push([name, method, ...args]);
        if (method === 'flyFigure' && name === 'herky') return { accepted: false, message: 'this model is not made for aerobatics' };
        return { accepted: true, message: `doing ${method}` };
    }
    async spawn(start) {
        this.spawned = start;
        this.#put(start.name, this.models.find(m => m.id === start.model), start.latitudeDeg, start.longitudeDeg);
        return { accepted: true, message: `${start.name} is flying` };
    }
    async until(test) { assert.ok(test()); }
    async answer(...answer) {
        this.answers.push(answer);
        this.answered?.();
    }
    give(order, text) {
        this.dispatchEvent(new CustomEvent('ordered', { detail: [order, text] }));
    }
    // Resolves when so many orders have been answered.
    async answersTo(count) {
        while (this.answers.length < count) await new Promise(resolve => { this.answered = resolve; });
    }
}

// A client that gives these responses one after the other, and keeps a copy of what it was asked.
function standInClient(...responses) {
    const requests = [];
    const create = async request => {
        requests.push(structuredClone(request));
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return typeof next === 'function' ? next(request) : next;
    };
    return { requests, beta: { messages: { create } } };
}

let calls = 0;
const uses = (...tools) => ({ stop_reason: 'tool_use', content: tools.map(([name, input]) => ({ type: 'tool_use', id: `call_${++calls}`, name, input })) });
const says = text => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

test('an order becomes commands and an answer', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(uses(['fly', { aircraft: ['viper1', 'viper2'], heading_deg: 270, altitude_ft: 25000 }], ['orbit', { aircraft: ['herky'], latitude: 37.26, longitude: -6.95 }]), says('Vipers go west, herky circles over Huelva.'));
    new Commander(fleet, client);
    fleet.give(7, 'vipers west at 25000, herky over Huelva');
    await fleet.answersTo(1);
    assert.deepEqual(fleet.answers, [[7, 'Vipers go west, herky circles over Huelva.', true]]);
    assert.deepEqual(fleet.orders, [
        ['viper1', 'flyHeading', 270, 'shortest'], ['viper2', 'flyHeading', 270, 'shortest'],
        ['viper1', 'setAltitude', 25000], ['viper2', 'setAltitude', 25000],
        ['herky', 'orbit', 37.26, -6.95, 8, true],
    ]);
    const [first, second] = client.requests;
    assert.match(first.messages[0].content, /viper1.*\n[^]*Order: vipers west/);
    assert.match(first.system, /f16: F-16C/);
    // Both results go back in one message, each to its own call.
    assert.deepEqual(second.messages[2].content.map(r => [r.type, r.tool_use_id]), second.messages[1].content.map(c => ['tool_result', c.id]));
});

test('the conversation only grows, so that it can be cached', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(uses(['level_off', { aircraft: ['viper1'] }]), says('Done.'), says('Nothing to do.'));
    new Commander(fleet, client);
    fleet.give(1, 'viper1, level off');
    await fleet.answersTo(1);
    fleet.give(2, 'thanks');
    await fleet.answersTo(2);
    const [a, b, c] = client.requests;
    assert.deepEqual(b.messages.slice(0, a.messages.length), a.messages);
    assert.deepEqual(c.messages.slice(0, b.messages.length), b.messages);
    assert.equal(a.system, c.system);
    assert.deepEqual(a.tools, c.tools);
});

test('mistakes and refusals go back to the model', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(
        uses(['fly', { aircraft: ['viper9'], heading_deg: 10 }], ['fly', { aircraft: ['viper1'], heading_deg: 400 }], ['fly_figure', { aircraft: ['herky'], figure: 'loop' }], ['land', {}]),
        says('herky cannot do that.'));
    new Commander(fleet, client);
    fleet.give(1, 'nonsense');
    await fleet.answersTo(1);
    const [unknown, range, refused, tool] = client.requests[1].messages[2].content;
    assert.ok(unknown.is_error && /no aircraft viper9/.test(unknown.content));
    assert.ok(range.is_error && /heading_deg must be from 0 to 360/.test(range.content));
    assert.ok(!refused.is_error && /REFUSED, this model is not made/.test(refused.content));
    assert.ok(tool.is_error);
});

test('trouble with the API is explained, and the next order works again', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(Object.assign(new Error('no'), { status: 401 }), Object.assign(new Error('no'), { status: 429 }), { stop_reason: 'refusal', content: [] }, says('Here again.'));
    new Commander(fleet, client);
    for (let i = 1; i <= 4; ++i) fleet.give(i, 'hello');
    await fleet.answersTo(4);
    assert.match(fleet.answers[0][1], /sign in/);
    assert.match(fleet.answers[1][1], /limit/);
    assert.match(fleet.answers[2][1], /declined/);
    assert.equal(fleet.answers[3][1], 'Here again.');
    assert.equal(client.requests[3].messages.length, 1);
});

test('a new order cuts a wait short', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(uses(['wait', { seconds: 60 }]), says('First done.'), says('Second done.'));
    new Commander(fleet, client);
    const begin = Date.now();
    fleet.give(1, 'wait a minute, then turn');
    await new Promise(resolve => setTimeout(resolve, 50));
    fleet.give(2, 'forget it');
    await fleet.answersTo(2);
    assert.ok(Date.now() - begin < 5000);
    assert.match(client.requests[1].messages[2].content[0].content, /new order has come in/);
});

test('an order that never ends is stopped', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(...Array.from({ length: 60 }, () => () => uses(['look', {}])));
    new Commander(fleet, client);
    fleet.give(1, 'loop for ever');
    await fleet.answersTo(1);
    assert.match(fleet.answers[0][1], /too many steps/);
    assert.equal(client.requests.length, 40);
});

test('every tool reaches the aircraft', async () => {
    const fleet = new StandInFleet(), two = ['viper1', 'viper2'];
    const run = (name, input) => carryOut(fleet, name, input, async s => `${s} s`);
    const last = async (name, input) => { fleet.orders = []; await run(name, input); return fleet.orders; };
    assert.deepEqual(await last('hard_turn', { aircraft: ['herky'], heading_deg: 90 }), [['herky', 'hardTurn', 90, 'shortest', 2.5]]);
    assert.deepEqual(await last('form_up', { leader: 'herky', followers: two, shape: 'Echelon right', spacing_m: 100 }), [['viper1', 'joinFormation', 'herky', 100, 100, 0], ['viper2', 'joinFormation', 'herky', 200, 200, 0]]);
    assert.deepEqual(await last('chase', { aircraft: ['viper1'], target: 'herky' }), [['viper1', 'chase', 'herky', 300]]);
    assert.deepEqual(await last('mock_fight', { aircraft: ['viper1'], rivals: ['viper2'] }), [['viper1', 'mockFight', ['viper2']]]);
    assert.deepEqual(await last('evade', { aircraft: ['herky'], rivals: two }), [['herky', 'evade', two]]);
    assert.deepEqual(await last('drop_flares', { aircraft: two, count: 3 }), [['viper1', 'dropFlares', 3], ['viper2', 'dropFlares', 3]]);
    assert.deepEqual(await last('fire_missile', { aircraft: two, target: 'viper2' }), [['viper1', 'fireMissile', 'viper2']]);
    assert.deepEqual(await last('fire_bullets', { aircraft: two }), [['viper1', 'fireBullets', 20], ['viper2', 'fireBullets', 20]]);
    const [[, , route, repeat]] = await last('fly_route', { aircraft: ['viper1'], points: [{ latitude: 37, longitude: -7, altitude_ft: 9000 }, { relative_to: 'herky', bearing_deg: 90, distance_km: 10 }] });
    assert.equal(repeat, false);
    assert.deepEqual(route[0], { latitudeDeg: 37, longitudeDeg: -7, altitudeFt: 9000, speedKt: 0 });
    assert.ok(Math.abs(distanceBetween({ lat: 38, lon: -7 }, { lat: route[1].latitudeDeg, lon: route[1].longitudeDeg }) - 10000) < 1);
    // Aircraft over the same point get different altitudes.
    const orbit = await last('orbit', { aircraft: two, latitude: 37, longitude: -7 });
    assert.deepEqual(orbit.filter(o => o[1] === 'setAltitude').map(o => o[2]), [20000, 21000]);
    await run('add_aircraft', { name: 'new1', model: 'f16', latitude: 37, longitude: -7, team: 'red' });
    assert.equal(fleet.spawned.team, 'red');
    assert.match(picture(fleet), /new1/);
    assert.match(await run('wait', { seconds: 5 }), /^5 s\n.*Weather|^5 s/);
    await assert.rejects(run('orbit', { aircraft: two }), /latitude/);
});

test('contacts can be targets but take no orders', async () => {
    const fleet = new StandInFleet(), run = (name, input) => carryOut(fleet, name, input);
    assert.doesNotMatch(picture(fleet), /Contacts/);
    const add = (name, kind, latitudeDeg) => fleet.contacts.set(name, {
        name, kind, team: 'red', source: 'other', entityType: '1.3.225.1.0.0.0', marking: 'F101',
        instruments: { latitudeDeg, longitudeDeg: -7, altitudeFt: 0, headingDeg: 10, speedKt: 18 },
    });
    add('fragata', 'surfaceVessel', 36.9);
    assert.match(picture(fleet), /Contacts of other programs \(1 of 1\):\n.*"name":"fragata","kind":"ship","team":"red"/);
    await run('form_up', { leader: 'fragata', followers: ['viper1'] });
    await run('chase', { aircraft: ['viper1'], target: 'fragata' });
    await run('mock_fight', { aircraft: ['viper1'], rivals: ['fragata', 'viper2'] });
    await run('evade', { aircraft: ['herky'], rivals: ['fragata'] });
    await run('orbit', { aircraft: ['herky'], relative_to: 'fragata', bearing_deg: 0, distance_km: 0 });
    assert.deepEqual(fleet.orders.map(o => o.slice(0, 3)).map(([n, m, x]) => [n, m, typeof x === 'number' ? Math.round(x) : x]), [
        ['viper1', 'joinFormation', 'fragata'], ['viper1', 'chase', 'fragata'], ['viper1', 'mockFight', ['fragata', 'viper2']],
        ['herky', 'evade', ['fragata']], ['herky', 'orbit', 37],
    ]);
    await assert.rejects(run('level_off', { aircraft: ['fragata'] }), /no aircraft fragata/);
    await assert.rejects(run('form_up', { leader: 'viper1', followers: ['fragata'] }), /no aircraft fragata/);
    await assert.rejects(run('chase', { aircraft: ['viper1'], target: 'nobody' }), /no aircraft or contact nobody/);
    for (let i = 0; i < 150; ++i) add(`far${i}`, 'groundVehicle', 40 + i / 10);
    assert.match(picture(fleet), /\(100 of 151\):\n.*fragata/, 'the closest come first');
    assert.doesNotMatch(picture(fleet), /far149/);
});

test('the tool descriptions are complete', () => {
    for (const { name, description, input_schema: schema } of TOOLS) {
        assert.ok(description.length > 30, name);
        for (const key of schema.required) assert.ok(schema.properties[key], `${name}.${key}`);
    }
    assert.equal(wrong({ type: 'array', items: { type: 'string' }, minItems: 1 }, []), 'input is empty');
});

test('points on the globe', () => {
    const huelva = { lat: 37.26, lon: -6.95 }, there = pointFrom(huelva, 60, 50000);
    assert.ok(Math.abs(distanceBetween(huelva, there) - 50000) < 1);
    assert.ok(Math.abs(bearingTo(huelva, there) - 60) < 0.01);
});
