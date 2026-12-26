// What speech recognition made of orders by radio, mended. The texts are what the recognizer of the window (app/ears.js) heard in artificial voices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceIn } from '../../web/js/hearing.js';
import { mend } from '../../web/js/mending.js';
import { understand } from '../../web/js/phrases.js';

const aircraft = (name, team) => ({ name, team, model: { maxLoadG: 9 }, mission: { task: '', phase: '' }, instruments: { headingDeg: 90, altitudeFt: 20010, speedKt: 350, latitudeDeg: 47, longitudeDeg: 11 } });
const fleet = { aircraft: new Map([['viper1', 'blue'], ['viper2', 'blue'], ['mustang', 'neutral'], ['herky', 'neutral'], ['airbus', 'neutral'], ['toro1', 'red']].map(([n, t]) => [n, aircraft(n, t)])), others: [] };
const names = ['viper one', 'viper two', 'mustang', 'herky', 'airbus', 'toro one'];

function meaning(texts) {
    for (const text of texts) {
        const order = understand(text, fleet, []);
        if (order) return [order.names, order.steps.map(s => s.ask ?? [s[0], typeof s[1] === 'function' ? s[1](fleet.aircraft.get(order.names[0]), 0) : s[1]])];
    }
    return null;
}

test('orders that were heard a little wrong', () => {
    for (const [heard, said] of [
        ['Piper two climbed to twenty five thousand feet.', 'viper two climb to twenty five thousand feet'],
        ['Viper two climbed at twenty five thousand feet.', 'viper two climb to twenty five thousand feet'],
        ['Fiber two break right.', 'viper two break right'],
        ['Mustangue to a barrel roll to the left.', 'mustang do a barrel roll to the left'],
        ['Herkey, Discent to Flight Level one five zero.', 'herky descend to flight level one five zero'],
        ["Viper won't attack the Red Team.", 'viper one attack the red team'],
        ['Herkey, save fuel.', 'herky say fuel'],
        ['Vapor One Dropped Six Flares.', 'viper one drop six flares'],
        ['Viper two Shake Off Tour One.', 'viper two shake off toro one'],
        ['Airbus Turnleft, twenty degrees.', 'airbus turn left twenty degrees'],
        ['Viper I turn left heading two seven zero.', 'viper one turn left heading two seven zero'],
    ]) assert.deepEqual(meaning([heard, ...mend(heard, names)]), meaning([said]), heard);
});

test('what was heard well stays as it is', () => {
    for (const text of ['viper one turn left heading two seven zero', 'mustang fly a loop', 'everybody level off']) assert.equal(mend(text, names)[0], text);
});

test('what is no short order does not become one', () => {
    for (const text of ['Viper one, fly over Huelva and take pictures of the harbour.', 'Mustang, tell me about the weather.', 'Herky, land at the nearest airport.',
        'Blue team, climb and then circle over Innsbruck.', 'Thank you very much.', '']) assert.equal(meaning([text, ...mend(text, names)]), null, text);
});

test('of a recording, only the voice is listened to, as loud as always', () => {
    const quiet = 0.02, sound = Float32Array.from({ length: 16000 * 4 }, (_, i) => (i >= 16000 && i < 32000 ? quiet : 0.0005) * Math.sin(i / 5));
    const voice = voiceIn(sound);
    assert.ok(Math.abs(voice.length / 16000 - 1.4) < 0.05, `${voice.length / 16000} s`);
    assert.ok(Math.abs(Math.max(...voice) - 0.9) < 0.01);
});
