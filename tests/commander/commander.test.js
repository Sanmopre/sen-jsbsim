// Tests the commander without the simulation and without a language model: both are played by stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Commander } from '../../commander/commander.js';
import { openService, readSettings } from '../../commander/services.js';
import { AnthropicService } from '../../commander/services/anthropic.js';
import { TOOLS, carryOut, picture, tidy, wrong } from '../../commander/tools.js';
import { DISPLAYS, FORMATIONS, TEAM_TACTICS, places } from '../../web/js/catalog.js';
import { dots, formationOf } from '../../web/js/picture.js';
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
    calls = []; // by radio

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
        if (method === 'flyFigures' && name === 'herky') return { accepted: false, message: 'this model is not made for aerobatics' };
        return { accepted: true, message: `doing ${method}` };
    }
    async spawn(start) {
        this.spawned = start;
        this.#put(start.name, this.models.find(m => m.id === start.model), start.latitudeDeg, start.longitudeDeg);
        return { accepted: true, message: `${start.name} is flying` };
    }
    async until(test) { assert.ok(test()); }
    async radio(order, from, text) { this.calls.push([order, from, text]); }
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
    new Commander(fleet, new AnthropicService({}, client));
    fleet.give(7, 'vipers west at 25000, herky over Huelva');
    await fleet.answersTo(1);
    assert.deepEqual(fleet.answers, [[7, 'Vipers go west, herky circles over Huelva.', true]]);
    assert.deepEqual(fleet.orders, [
        ['viper1', 'flyHeading', 270, 'shortest'], ['viper2', 'flyHeading', 270, 'shortest'],
        ['viper1', 'setAltitude', 25000], ['viper2', 'setAltitude', 25000],
        ['herky', 'orbit', 37.26, -6.95, 8, true],
    ]);
    // The pilots confirm by radio, the first one for all.
    assert.deepEqual(fleet.calls, [[7, 'viper1', 'doing flyHeading, doing setAltitude, and 1 with me'], [7, 'herky', 'doing orbit']]);
    const [first, second] = client.requests;
    assert.match(first.messages[0].content, /viper1.*\n[^]*Order: vipers west/);
    assert.match(first.system, /f16: F-16C/);
    // Both results go back in one message, each to its own call.
    assert.deepEqual(second.messages[2].content.map(r => [r.type, r.tool_use_id]), second.messages[1].content.map(c => ['tool_result', c.id]));
});

test('the conversation only grows, so that it can be cached', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(uses(['level_off', { aircraft: ['viper1'] }]), says('Done.'), says('Nothing to do.'));
    new Commander(fleet, new AnthropicService({}, client));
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
        uses(['fly', { aircraft: ['viper9'], heading_deg: 10 }], ['fly', { aircraft: ['viper1'], heading_deg: 400 }], ['fly_figure', { aircraft: ['herky'], figures: ['loop'] }], ['land', {}]),
        says('herky cannot do that.'));
    new Commander(fleet, new AnthropicService({}, client));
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
    new Commander(fleet, new AnthropicService({}, client));
    for (let i = 1; i <= 4; ++i) fleet.give(i, 'hello');
    await fleet.answersTo(4);
    assert.match(fleet.answers[0][1], /sign in/);
    assert.match(fleet.answers[1][1], /limit/);
    assert.match(fleet.answers[2][1], /declined/);
    assert.equal(fleet.answers[3][1], 'Here again.');
    assert.equal(client.requests[3].messages.length, 1);
});

// A server like Ollama, LM Studio or llama.cpp, that gives these messages one after the other.
async function standInServer(t, ...messages) {
    const requests = [];
    const server = createServer((request, response) => {
        let body = '';
        request.on('data', d => { body += d; });
        request.on('end', () => {
            requests.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
            const next = messages.shift(), { status = 200, ...message } = next;
            response.statusCode = status;
            response.end(JSON.stringify(status === 200 ? { choices: [{ message, finish_reason: 'stop' }], usage: { prompt_tokens: message.tokens ?? 100 } } : message));
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    return { requests, url: `http://127.0.0.1:${server.address().port}/v1/` };
}
const asks = (...tools) => ({ role: 'assistant', content: '', tool_calls: tools.map(([name, input], i) => ({ id: `c${i}`, type: 'function', function: { name, arguments: typeof input === 'string' ? input : JSON.stringify(input) } })) });

test('a model on this computer commands as well', async t => {
    const { requests, url } = await standInServer(t,
        asks(['fly', { aircraft: 'viper1', heading_deg: '270', altitude_ft: null }], ['fly', '{"aircraft": ["viper1"'], ['drop_flares', { aircraft: ['viper2'] }]),
        { role: 'assistant', content: '<think>Is that all?</think>\nViper1 goes west.' }, { role: 'assistant', content: 'Nothing to do.' });
    const fleet = new StandInFleet();
    new Commander(fleet, await openService({ api: 'openai', url, model: 'small', key: 'secret' }));
    fleet.give(1, 'viper1 west');
    await fleet.answersTo(1);
    fleet.give(2, 'thanks');
    await fleet.answersTo(2);
    assert.deepEqual(fleet.orders, [['viper1', 'flyHeading', 270, 'shortest'], ['viper2', 'dropFlares', 6]]);
    assert.deepEqual(fleet.answers.map(a => a[1]), ['Viper1 goes west.', 'Nothing to do.']);
    const [first, second, third] = requests;
    assert.equal(first.url, '/v1/chat/completions');
    assert.equal(first.headers.authorization, 'Bearer secret');
    assert.equal(first.body.model, 'small');
    assert.ok(!('reasoning_effort' in first.body));
    assert.deepEqual(first.body.messages.map(m => m.role), ['system', 'user']);
    assert.deepEqual(first.body.tools.map(f => f.function.name), TOOLS.map(f => f.name));
    const results = second.body.messages.slice(-3);
    assert.deepEqual(results.map(m => [m.role, m.tool_call_id]), [['tool', 'c0'], ['tool', 'c1'], ['tool', 'c2']]);
    assert.match(results[1].content, /^Error: input must be of type object/);
    assert.equal(third.body.messages.length, 8, 'the conversation goes on');
});

test('a full memory begins a new conversation', async t => {
    const { requests, url } = await standInServer(t, { content: 'One.', tokens: 700 }, { content: 'Two.' });
    const fleet = new StandInFleet();
    new Commander(fleet, await openService({ api: 'openai', url, model: 'small', context: 1000 }));
    for (const i of [1, 2]) { fleet.give(i, 'hello'); await fleet.answersTo(i); }
    assert.equal(requests[1].body.messages.length, 2);
});

test('trouble with a model on this computer is explained', async t => {
    const { url } = await standInServer(t, { status: 404, error: { message: 'model "small" not found' } }, { status: 401, error: 'no' }, { content: 'Here again.' });
    const fleet = new StandInFleet();
    new Commander(fleet, await openService({ api: 'openai', url, model: 'small' }));
    for (let i = 1; i <= 3; ++i) fleet.give(i, 'hello');
    await fleet.answersTo(3);
    assert.match(fleet.answers[0][1], /small at .* says: model "small" not found/);
    assert.match(fleet.answers[1][1], /does not accept the key/);
    assert.equal(fleet.answers[2][1], 'Here again.');
    const other = new StandInFleet();
    new Commander(other, await openService({ api: 'openai', url: 'http://127.0.0.1:1/v1', model: 'small' }));
    other.give(1, 'hello');
    await other.answersTo(1);
    assert.match(other.answers[0][1], /cannot reach the model at http:\/\/127\.0\.0\.1:1\/v1/);
});

test('the settings say which model it is', async () => {
    const file = new URL('../../config/commander.json', import.meta.url);
    const usual = await readSettings(file, {}, { ANTHROPIC_API_KEY: 'k' });
    assert.deepEqual([usual.api, usual.model, usual.key], ['anthropic', 'claude-opus-5-6', 'k']);
    const local = await readSettings(file, { use: 'ollama', model: 'mine', url: undefined }, {});
    assert.deepEqual([local.api, local.url, local.model, local.key], ['openai', 'http://127.0.0.1:11434/v1', 'mine', undefined]);
    await assert.rejects(readSettings(file, { use: 'parrot' }), /parrot is not among .* claude, ollama/);
    await assert.rejects(openService({ api: 'morse' }), /"morse" is no api/);
});

test('what a small model writes a little wrong is put right', () => {
    const schema = TOOLS.find(t => t.name === 'fly_route').input_schema;
    assert.deepEqual(tidy(schema, { aircraft: '["viper1", "viper2"]', points: { latitude: '37', longitude: -7, speed_kt: null }, repeat: 'true' }),
        { aircraft: ['viper1', 'viper2'], points: [{ latitude: 37, longitude: -7 }], repeat: true });
    assert.equal(wrong(schema, tidy(schema, { aircraft: ['viper1'], points: [{ latitude: 'north' }] })), 'latitude must be of type number');
    assert.match(wrong(schema, tidy(schema, null)), /must be of type object/);
});

test('a new order cuts a wait short', async () => {
    const fleet = new StandInFleet();
    const client = standInClient(uses(['wait', { seconds: 60 }]), says('First done.'), says('Second done.'));
    new Commander(fleet, new AnthropicService({}, client));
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
    new Commander(fleet, new AnthropicService({}, client));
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
    assert.deepEqual(await last('break_something', { aircraft: ['viper1'], failure: 'engineFire', engine: 2 }), [['viper1', 'fail', 'engineFire', 2]]);
    assert.deepEqual(await last('break_something', { aircraft: ['viper1'], failure: 'fuelLeak' }), [['viper1', 'fail', 'fuelLeak', 0]]);
    assert.deepEqual(await last('repair', { aircraft: two }), [['viper1', 'repair'], ['viper2', 'repair']]);
    assert.deepEqual(await last('fire_missile', { aircraft: two, target: 'viper2' }), [['viper1', 'fireMissile', 'viper2']]);
    assert.deepEqual(await last('fire_bullets', { aircraft: two }), [['viper1', 'fireBullets', 20], ['viper2', 'fireBullets', 20]]);
    const [[, , route, repeat]] = await last('fly_route', { aircraft: ['viper1'], points: [{ latitude: 37, longitude: -7, altitude_ft: 9000 }, { relative_to: 'herky', bearing_deg: 90, distance_km: 10 }] });
    assert.equal(repeat, false);
    assert.deepEqual(route[0], { latitudeDeg: 37, longitudeDeg: -7, altitudeFt: 9000, speedKt: 0 });
    assert.ok(Math.abs(distanceBetween({ lat: 38, lon: -7 }, { lat: route[1].latitudeDeg, lon: route[1].longitudeDeg }) - 10000) < 1);
    // Aircraft over the same point get different altitudes.
    const orbit = await last('orbit', { aircraft: two, latitude: 37, longitude: -7 });
    assert.deepEqual(orbit.filter(o => o[1] === 'setAltitude').map(o => o[2]), [20000, 21000]);
    // Also when they are still on their way to another one.
    await run('best_climb', { aircraft: two, altitude_ft: 25000 });
    assert.deepEqual((await last('orbit', { aircraft: two, latitude: 37, longitude: -7 })).filter(o => o[1] === 'setAltitude').map(o => o[2]), [25000, 26000]);
    await run('add_aircraft', { name: 'new1', model: 'f16', latitude: 37, longitude: -7, team: 'red' });
    assert.equal(fleet.spawned.team, 'red');
    assert.match(picture(fleet), /new1/);
    assert.match(await run('wait', { seconds: 5 }), /^5 s\n.*Weather|^5 s/);
    await assert.rejects(run('orbit', { aircraft: two }), /latitude/);
});

test('figures, patterns, tactics and displays reach the aircraft', async () => {
    const fleet = new StandInFleet(), two = ['viper1', 'viper2'];
    const last = async (name, input) => { fleet.orders = []; await carryOut(fleet, name, input); return fleet.orders; };
    const here = { latitude: 37, longitude: -7 };
    assert.deepEqual(await last('fly_figure', { aircraft: ['viper1'], figures: ['loop', 'slowRoll'], side: 'left' }), [['viper1', 'flyFigures', ['loop', 'slowRoll'], 'left']]);
    await assert.rejects(last('fly_figure', { aircraft: ['viper1'], figures: Array(13).fill('loop') }), /more than 12/);
    assert.deepEqual(await last('fly_exercise', { aircraft: ['viper1'], exercise: 'glide' }), [['viper1', 'flyExercise', 'glide']]);
    assert.deepEqual(await last('best_climb', { aircraft: ['herky'], altitude_ft: 24000 }), [['herky', 'climbBest', 24000]]);
    assert.deepEqual((await last('hold', { aircraft: two, ...here, inbound_deg: 90 })).slice(1), [['viper2', 'holdOver', 37, -7, 90, 8, 'right'], ['viper1', 'setAltitude', 20000], ['viper2', 'setAltitude', 21000]]);
    assert.deepEqual(await last('search_area', { aircraft: ['herky'], ...here, pattern: 'sector', size_km: 30, spacing_km: 5 }), [['herky', 'searchArea', 'sector', 37, -7, 0, 30, 5]]);
    assert.deepEqual(await last('arrive_at', { aircraft: ['herky'], ...here, in_seconds: 600 }), [['herky', 'arriveAt', 37, -7, 600]]);
    const [[, method, line]] = await last('fly_line', { aircraft: ['viper1'], points: [{ ...here, altitude_ft: 5000 }, { latitude: 37.1, longitude: -7, altitude_ft: 9000 }] });
    assert.deepEqual([method, line.length, line[1].altitudeFt], ['flyLine', 2, 9000]);
    assert.deepEqual(await last('use_tactic', { aircraft: ['viper1'], tactic: 'identify', rival: 'herky' }), [['viper1', 'useTactic', 'identify', 'herky']]);
    assert.deepEqual(await last('smoke', { aircraft: ['viper1'], colour: 'red' }), [['viper1', 'setSmoke', 'red']]);
    const [[, , patrol], other] = await last('team_tactic', { aircraft: two, what: 'patrol', ...here, heading_deg: 45, size_km: 25 });
    assert.deepEqual(patrol, { tactic: 'patrol', members: two, rivals: [], charge: '', hasPoint: true, latitudeDeg: 37, longitudeDeg: -7, headingDeg: 45, sizeKm: 25, text: '' });
    assert.deepEqual(other[2], patrol, 'everybody gets the same words');
    assert.equal((await last('display', { aircraft: two, what: 'heart', ...here }))[0][2].tactic, 'heart');
    await assert.rejects(last('team_tactic', { aircraft: ['viper1'], what: 'bracket', rivals: ['herky'] }), /takes 2/);
    await assert.rejects(last('team_tactic', { aircraft: two, what: 'bracket' }), /needs rivals/);
    await assert.rejects(last('team_tactic', { aircraft: two, what: 'escort' }), /needs charge/);
    await assert.rejects(last('display', { aircraft: two, what: 'heart' }), /latitude/);
});

test('nobody shares a place in a formation', () => {
    for (const [name, offset] of Object.entries(FORMATIONS)) {
        const all = [[0, 0, 0], ...Array.from({ length: 15 }, (_, i) => offset(i, 60))];
        all.forEach((a, i) => all.forEach((b, k) => { if (k > i) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 45, `${name}: ${i} and ${k}`); }));
    }
    const names = Array.from({ length: 16 }, (_, i) => `a${i}`), list = places('a0', names.slice(1), 'Vic', 60, true);
    assert.deepEqual(list.map(p => p[1]), ['a0', 'a0', 'a0', 'a0', 'a4', 'a4', 'a4', 'a0', 'a8', 'a8', 'a8', 'a0', 'a12', 'a12', 'a12']);
    const at = { a0: [0, 0] };
    for (const [name, leader, right, behind] of list) at[name] = [at[leader][0] + right, at[leader][1] + behind];
    const all = Object.values(at);
    all.forEach((a, i) => all.forEach((b, k) => { if (k > i) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 45, `${i} and ${k}`); }));
});

test('a picture becomes a formation', () => {
    // A ring on a grid of 48.
    const pixels = Array.from({ length: 48 * 48 }, (_, i) => { const r = Math.hypot((i % 48) - 23.5, Math.floor(i / 48) - 23.5); return r > 15 && r < 21 ? 1 : 0; });
    const list = formationOf(dots(pixels, 30), 50);
    assert.equal(list.length, 30);
    assert.deepEqual(list[0], [0, 0]);
    let nearest = Infinity;
    list.forEach((a, i) => list.forEach((b, k) => { if (k > i) nearest = Math.min(nearest, Math.hypot(a[0] - b[0], a[1] - b[1])); }));
    assert.ok(Math.abs(nearest - 50) < 0.01);
    assert.equal(dots(Array(48 * 48).fill(0), 30).length, 0);
});

test('the catalogue has the same names as the bus', async () => {
    const { readFile } = await import('node:fs/promises');
    const stl = (await readFile(new URL('../../fleet/stl/fleet/types.stl', import.meta.url), 'utf8')).replaceAll('\r', '');
    const names = type => stl.match(new RegExp(`enum ${type} : u8\\n\\{([^}]*)\\}`))[1].split(',').map(n => n.trim()).sort();
    const catalog = await import('../../web/js/catalog.js');
    assert.deepEqual(names('Figure'), Object.keys(catalog.FIGURES).sort());
    assert.deepEqual(names('Exercise'), Object.keys(catalog.EXERCISES).sort());
    assert.deepEqual(names('SearchPattern'), Object.keys(catalog.SEARCHES).sort());
    assert.deepEqual(names('Tactic'), Object.keys(catalog.TACTICS).sort());
    assert.deepEqual(names('TeamTactic'), Object.keys({ ...TEAM_TACTICS, ...DISPLAYS }).sort());
    assert.deepEqual(names('Smoke'), Object.keys(catalog.SMOKES).sort());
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
