// The assistant, without the page and the simulation: what it understands by itself, what it answers, and what it tells.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Assistant } from '../../web/js/assistant.js';
import { Happenings } from '../../web/js/happenings.js';
import { mend } from '../../web/js/mending.js';
import { understand } from '../../web/js/phrases.js';
import { inWords } from '../../web/js/saying.js';
import { aloud } from '../../web/js/voice.js';

class StandInFleet extends EventTarget {
    weather = { windFromDeg: 270, windKt: 12, turbulence: 1 };
    recorder = { state: 'idle', path: '' };
    models = [{ id: 'f16', name: 'F-16C Fighting Falcon', engines: 1 }, { id: 'c130', name: 'C-130H Hercules', engines: 4 }];
    contacts = new Map([['fragata', { name: 'fragata', kind: 'surfaceVessel', team: 'red', instruments: { latitudeDeg: 47, longitudeDeg: 12, altitudeFt: 0, speedKt: 20, headingDeg: 0 } }]]);
    aircraft = new Map([['viper1', 0, 'blue', 47, 20000, 60], ['viper2', 0, 'blue', 47.1, 21000, 35], ['toro1', 0, 'red', 47.5, 9000, 80], ['herky', 1, 'neutral', 48, 16000, 50]].map(([name, model, team, latitudeDeg, altitudeFt, fuelPercent]) => [name, {
        name, team, model: this.models[model], troubles: [], mission: { task: 'heading 090', phase: '', chasing: '' },
        instruments: { latitudeDeg, longitudeDeg: 11, altitudeFt, fuelPercent, speedKt: 350, headingDeg: 90, verticalFpm: 0 },
    }]));
    get others() { return [...this.contacts.values()]; }
    find(name) { return this.aircraft.get(name) ?? this.contacts.get(name); }
    async setWeather(weather) { this.weather = weather; return { accepted: true, message: '' }; }
    async remove(name) { this.aircraft.delete(name); }
    async record() { return { accepted: true, message: '' }; }
    tell(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

let fleet, app, talos, did, said, settings;
beforeEach(() => {
    fleet = new StandInFleet();
    did = [];
    said = [];
    settings = { person: 'boss', tells: 'all' };
    const note = what => (...args) => { did.push([what, ...args]); };
    app = {
        fleet, happenings: new Happenings(fleet), flying: { name: null, leave: note('leave') }, names: () => [],
        world: { frame: note('frame'), chart: { nearest: () => ({ name: 'Innsbruck', lat: 47, lon: 11.2, metres: 15200 }) } },
        select: note('select'), setView: note('view'), playScenario: note('play'), stopScenario: () => true, fly: note('fly'),
        addAircraft: async (...args) => { did.push(['add', ...args]); return ['f16_1']; },
        async order(method, args, names) { did.push([method, args, names]); return names.map(name => ({ name, accepted: true, message: '' })); },
        effects: { on: true, lock: note('lock'), hologram: note('hologram'), dive: note('dive') },
    };
    clearInterval(app.happenings.timer);
    talos = new Assistant(app, { settings, save: note('save'), say: (text, alarm) => said.push([text, alarm]) });
});

test('it knows when it is called', () => {
    for (const [text, rest] of [
        ['Talos, status report', 'status report'], ['hey Jarvis show me viper1', 'show me viper1'], ['Show me viper1, Talos.', 'Show me viper1'], ['TALOS', 'are you there'],
        ['Good morning, Talos', 'good morning'], ['Tallos what is the wind', 'what is the wind'],
    ]) assert.deepEqual(talos.addressed(text), { called: true, rest: rest === 'good morning' ? 'Good morning' : rest });
    assert.equal(talos.addressed('viper1, status').called, false);
    settings.assistantName = 'Óscar';
    assert.deepEqual(talos.addressed('Óscar, status'), { called: true, rest: 'status' });
});

test('questions about the aircraft', async () => {
    for (const [text, expected] of [
        ['status report', /^Four aircraft|^4 aircraft in the air, 2 blue and one red|^4 aircraft/], ["what's going on?", /lowest fuel is 35 %, in viper2/],
        ['Who is lowest on fuel?', /^viper2, with 35 %\.$/], ['who is the highest', /^viper2, at 21,000 ft/], ['which aircraft is the lowest?', /^toro1/],
        ["what's viper one's altitude", /^viper1 is at 20,000 ft/], ['what is the altitude of viper two', /^viper2 is at 21,000 ft/], ['how much fuel does herky have left?', /^herky has 50 %/],
        ['where is viper 1?', /^viper1 is 15 km west of Innsbruck, at 20,000 ft/], ['how fast is toro one', /^toro1 is doing 350 kt/], ['what is viper two doing', /^viper2: heading 090/],
        ['tell me about viper one', /F-16C Fighting Falcon.*All systems are in order/], ['how far is viper one from viper two', /^viper1 is 1[12] km from viper2/], ['who is closest to viper one', /^viper2, 11 km away/],
        ['how many blue aircraft are there', /^2 blue aircraft: viper1 and viper2/], ['how many aircraft', /^4 aircraft/], ['any contacts?', /^One contact: fragata/], ['where is the fragata', /^fragata is /],
        ['how is the weather', /12 kt from the west, with light turbulence/], ['any damage?', /^No damage/], ['what time is it', /^It is \d\d:\d\d/], ['thank you', /boss|welcome/], ['who are you', /^I am Talos/], ['help', /status report/],
    ]) assert.match(String(await talos.answer(text)), expected, text);
});

test('the page does what it is told', async () => {
    for (const [text, ...expected] of [
        ['show me viper two', ['select', ['viper2']], ['lock', 'viper2']], ['could you please look at the fragata', ['lock', 'fragata']],
        ['show me the blue team', ['select', ['viper1', 'viper2']], ['frame', ['viper1', 'viper2']], ['view', 'around', null]], ['show me everybody', ['frame', ['viper1', 'viper2', 'toro1', 'herky']], ['view', 'around', null]],
        ['2D map please', ['view', 'flat']], ['go to the map', ['view', 'map']], ['take the tour', ['view', 'tour']], ['follow viper one', ['select', ['viper1']], ['view', 'behind', 'viper1']],
        ['start the Huelva scenario', ['leave'], ['play', 'huelva']], ['start the big fight over Huelva', ['leave'], ['play', 'huelva']], ['start the air show', ['leave'], ['play', 'display']],
        ['show me a hologram of herky', ['hologram', 'herky']], ['show me the whole earth', ['dive']], ['select the red team', ['select', ['toro1']]],
        ['engine fire on viper two', ['fail', ['engineFire', 0], ['viper2']]], ["cut viper one's engine", ['fail', ['engineFailure', 0], ['viper1']]], ['break the left wing of toro1'],
        ['repair viper two', ['repair', [], ['viper2']]], ['let me fly viper one', ['fly', 'viper1']], ['add two F-16s to the red team', ['add', 'f16', 2, 'red']], ['add a blue hercules', ['add', 'c130', 1, 'blue']],
    ]) {
        did = [];
        const answer = await talos.answer(text);
        assert.deepEqual(did, expected, `${text}: ${answer}`);
        assert.equal(Boolean(answer), expected.length > 0, text);
    }
    assert.match(await talos.answer('set the wind to 270 at 30 knots'), /30 kt from 270/);
    assert.deepEqual([fleet.weather.windFromDeg, fleet.weather.windKt], [270, 30]);
});

test('what speech recognition really made of it is understood', async () => {
    // Heard by Canary 180M from six artificial voices. As on the page: first as it was heard, then mended.
    for (const [heard, expected] of [
        ["Taylor's status report.", /aircraft in the air/], ['Telos status report.', /aircraft in the air/], ['Hey Taylor, show me Viper two.', /viper2/], 
        ['Hey, Taylor, show me viper too.', /viper2/], ['Hey Taylors, show me Viper two.', /viper2/], ['Javas what just happened in.', /^Nothing worth/], ['Jarvis, what just happened, Ed?', /^Nothing worth/],
        ['Taylor start the Welver scenario.', /Huelva/], ["Taylor's start the Welver scenario.", /Huelva/], ['Javis, who is the lowest on fuel.', /^viper2/], ["Taylor's.", /boss/],
    ]) {
        let answer = null;
        for (const text of [heard, ...mend(heard, ['Talos', ...[...fleet.aircraft.keys()].map(aloud)])]) {
            const { called, rest } = talos.addressed(text);
            if (called) answer ??= await talos.answer(rest);
        }
        assert.match(String(answer), expected, heard);
    }
    assert.equal(talos.addressed('tell viper one to climb').called, false);
});

test('without the effects it shows aircraft all the same', async () => {
    delete app.effects;
    await talos.answer('show me viper one');
    assert.deepEqual(did.at(-1), ['view', 'around', 'viper1']);
    assert.equal(await talos.answer('show me a hologram of herky'), null);
});

test('it asks before it takes several away', async () => {
    assert.match(await talos.answer('remove the blue team'), /viper1 and viper2\. Are you sure\?$/);
    assert.equal(await talos.answer('no'), 'As you were.');
    assert.equal(await talos.answer('yes'), null, 'nothing is left to confirm');
    assert.equal(fleet.aircraft.size, 4);
    await talos.answer('remove the blue team');
    await talos.answer('how many aircraft');
    assert.equal(await talos.answer('yes'), null, 'the question is forgotten after something else');
    await talos.answer('remove the blue team');
    assert.equal(await talos.answer('Yes, do it.'), null);
    await talos.answer('remove the blue team');
    assert.equal(await talos.answer('Yes.'), 'viper1 and viper2 are gone.');
    assert.equal(fleet.aircraft.size, 2);
});

test('"it" is whoever was meant last', async () => {
    await talos.answer('who is lowest on fuel');
    assert.match(await talos.answer('where is it'), /^viper2/);
    did = [];
    await talos.answer('show it');
    assert.deepEqual(did, [['select', ['viper2']], ['lock', 'viper2']]);
});

test('what it does not know is left to others', async () => {
    for (const text of ['what', 'viper one, turn left heading 270', 'why is the sky blue', 'show me the money', 'add a banana', 'what is the airspeed of an unladen swallow', 'circle over Innsbruck', 'start the engines', ''])
        assert.equal(await talos.answer(text), null, text);
    assert.deepEqual(did, []);
});

test('orders to the pilots can go through it', () => {
    const order = text => { const o = understand(text, fleet, []); return o && [o.names, o.steps.map(([method, args]) => [method, typeof args === 'function' ? args(fleet.aircraft.get(o.names[0])) : args])]; };
    assert.deepEqual(order('tell viper two to climb to 25,000 feet'), [['viper2'], [['setAltitude', [25000]]]]);
    assert.deepEqual(order('have the blue team turn north'), [['viper1', 'viper2'], [['flyHeading', [0, 'shortest']]]]);
    assert.equal(order('tell me a story'), null);
    assert.match(talos.passed([{ from: 'viper1', text: 'heading 270' }], true), /^(Right away|Of course|As you wish), boss\.$|^Consider it done\.$/);
    assert.match(talos.passed([{ from: 'herky', text: 'unable, too slow' }], false), /not.*boss\. herky: too slow\.$/);
});

test('it tells what matters, in one breath, and not too often', async () => {
    const later = ms => new Promise(resolve => setTimeout(resolve, ms));
    const fired = target => fleet.tell('fired', { from: 'viper1', target, missile: 'm', at: null });
    fired('toro1');
    fired('toro1');
    fleet.aircraft.get('herky').troubles = [{ failure: 'engineFire', engine: 2, burning: true }];
    fleet.tell('troubles', 'herky');
    fleet.tell('detonated', [47, 11, 0, 'large', 'viper1 and viper2 collided']);
    fleet.tell('news', { name: 'toro1', text: 'passed waypoint 3' });
    await later(1300);
    assert.equal(said.length, 1);
    const [[text, alarm]] = said;
    assert.ok(alarm);
    assert.match(text, /^(Attention|We have a problem)\. herky, engine 2 is on fire\. We have lost two\. viper1 and viper2 have collided\. viper1 has fired a missile at toro1\.$/);
    assert.match(await talos.answer('what happened?'), /collided/);
    // Whoever flies is told what comes at them, however often others were told.
    app.flying.name = 'viper1';
    fired('viper1');
    await later(1300);
    assert.match(said[1][0], /^Missile inbound/);
    await talos.answer('be quiet');
    assert.equal(settings.tells, 'none');
    fleet.tell('news', { name: 'toro1', text: 'low on fuel' });
    await later(1300);
    assert.equal(said.length, 2);
});

test('text is read out as a person would', () => {
    for (const [text, words] of [
        ['viper1 is at 20,350 ft', 'viper one is at twenty thousand three hundred and fifty feet'], ['on heading 090', 'on heading zero nine zero'], ['with 35 % fuel', 'with thirty five percent fuel'],
        ['f16_12, F-16C, is 3.2 km away', 'f sixteen twelve, F sixteen C, is three point two kilometres away'], ['It is 09:05', 'It is nine oh five'], ['1 s ago', 'one second ago'], ['4 aircraft', 'four aircraft'],
    ]) assert.equal(inWords(text), words);
});
