// Short orders by radio, which are understood without a language model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answersOf, carryOut, understand, wordsOf } from '../../web/js/phrases.js';
import { aloud } from '../../web/js/voice.js';

const aircraft = (name, team, headingDeg = 90) => ({
    name, team, model: { maxLoadG: 9 }, mission: { task: 'heading 090', phase: '' },
    instruments: { headingDeg, altitudeFt: 20010, speedKt: 350, fuelPercent: 61, latitudeDeg: 47, longitudeDeg: 11 },
});
const orders = [];
const fleet = {
    aircraft: new Map([['viper1', 'blue'], ['viper2', 'blue'], ['mustang', 'neutral'], ['herky', 'neutral'], ['toro1', 'red'], ['f16_3', 'red']].map(([n, t]) => [n, aircraft(n, t)])),
    others: [{ name: 'fragata', team: 'red' }],
    async order(name, method, ...args) {
        orders.push([name, method, ...args]);
        return name === 'herky' ? { accepted: false, message: 'this aircraft is not built for that' } : { accepted: true, message: `doing ${method}` };
    },
};

// What the first of those who are called gets.
function meaning(text, picked) {
    const order = understand(text, fleet, picked);
    return order && [order.names.join(' '), ...order.steps.map(s => (s.ask ? s.ask : [s[0], ...(typeof s[1] === 'function' ? s[1](fleet.aircraft.get(order.names[0])) : s[1])]))];
}

test('numbers, as people say them', () => {
    for (const [said, meant] of [
        ['two seven zero', '270'], ['zero niner zero', '90'], ['2 7 0', '270'], ['twenty five thousand', '25000'], ['25 thousand', '25000'], ['25,000', '25000'],
        ['twenty seven zero', '270'], ['thirty five zero', '350'], ['five thousand five zero zero', '5500'], ['one two thousand five hundred', '12500'], ['three hundred and fifty', '350'], ['one hundred twenty', '120'], ['viper one', 'viper 1'],
        ['heading two seven zero and climb', 'heading 270 and climb'],
    ]) assert.equal(wordsOf(said).join(' '), meant);
});

test('short orders are understood at once', () => {
    for (const [text, ...expected] of [
        ['Viper 1, turn left heading 270 and climb to 25,000 feet.', 'viper1', ['flyHeading', 270, 'left'], ['setAltitude', 25000]],
        ['viper one turn left heading two seven zero', 'viper1', ['flyHeading', 270, 'left']],
        ['viper1 turn left 270 degrees', 'viper1', ['flyHeading', 270, 'left']],
        ['viper1 turn right 30 degrees', 'viper1', ['flyHeading', 120, 'right']],
        ['Viper won, go north', 'viper1', ['flyHeading', 0, 'shortest']],
        ['Vipers, break right!', 'viper1 viper2', ['hardTurn', 180, 'right', 9]],
        ['blue team, climb to angels 30', 'viper1 viper2', ['setAltitude', 30000]],
        ['viper1 climb by 2000 feet', 'viper1', ['setAltitude', 22000]],
        ['viper1, speed 300 knots, and turn north', 'viper1', ['flyHeading', 0, 'shortest'], ['setSpeed', 300]],
        ['herkey, descend to flight level one five zero', 'herky', ['setAltitude', 15000]],
        ['Mustang, do a barrel roll to the left', 'mustang', ['flyFigure', 'barrelRoll', 'left']],
        ['viper1 four point roll', 'viper1', ['flyFigure', 'fourPointRoll', 'right']],
        ['viper1 fly a zoom climb', 'viper1', ['flyExercise', 'zoomClimb']],
        ['f16 3, follow mustang', 'f16_3', ['chase', 'mustang', 300]],
        ['viper1 and viper2, form up on mustang', 'viper1 viper2', ['joinFormation', 'mustang', 60, 60, 0]],
        ['viper1, attack the red team', 'viper1', ['mockFight', ['f16_3', 'toro1', 'fragata']]],
        ['viper1 fox two on toro one', 'viper1', ['fireMissile', 'toro1']],
        ['viper1 high yo-yo on toro 1', 'viper1', ['useTactic', 'highYoYo', 'toro1']],
        ['viper1 intercept the fragata', 'viper1', ['useTactic', 'intercept', 'fragata']],
        ['viper1 drop ten flares', 'viper1', ['dropFlares', 10]],
        ['viper1 smoke on', 'viper1', ['setSmoke', 'white']],
        ['viper1 orbit left', 'viper1', ['orbit', 47, 11, 8, false]],
        ["viper1 what's your fuel?", 'viper1', 'fuel'],
        ['viper1, radio check', 'viper1', 'check'],
    ]) assert.deepEqual(meaning(text), expected, text);
    // Without a name it goes to those who are picked.
    assert.deepEqual(meaning('climb to 10000', ['viper2', 'gone']), ['viper2', ['setAltitude', 10000]]);
});

test('what is not understood to the last word goes to the commander', () => {
    for (const text of [
        '', 'viper1', 'climb to 10000', 'who is the fastest?', 'viper1 climb to 10000 and then circle over Huelva', 'viper1 circle over Huelva', "viper1 don't turn left heading 200",
        'viper1 loop and then a barrel roll', 'viper1 turn 400', 'viper1 chase nobody', 'viper1 chase viper1', 'viper9 turn left', 'fragata turn left', 'viper1 climb to 10000 climb to 20000',
        '<b>climb</b>', 'viper1 if you are low on fuel level off', 'a'.repeat(5000),
    ]) assert.equal(understand(text, fleet), null, text);
});

test('the pilots answer', async () => {
    assert.deepEqual(await carryOut(understand('everybody drop flares', fleet), fleet),
        [{ from: 'f16_3', text: 'doing dropFlares, and 4 with me' }, { from: 'herky', text: 'unable, this aircraft is not built for that' }]);
    assert.deepEqual(await carryOut(understand('viper1 say status', fleet), fleet), [{ from: 'viper1', text: 'heading 090, 20000 ft, 350 kt, fuel 61 percent' }]);
    orders.length = 0;
    assert.deepEqual(await carryOut(understand('vipers, join on viper1', fleet), fleet), [{ from: 'viper2', text: 'doing joinFormation' }]);
    assert.deepEqual(orders, [['viper2', 'joinFormation', 'viper1', 60, 60, 0]], 'the leader does not join itself');
    const many = answersOf(Array.from({ length: 9 }, (_, i) => ({ name: `a${i}`, accepted: false, message: 'too low' })));
    assert.equal(many.length, 3);
    assert.match(many[2].text, /6 more are unable/);
});

test('text is said as on the radio', () => {
    assert.equal(aloud('viper1, heading 270, climbing to 12500 ft'), 'viper one, heading two seven zero, climbing to one two thousand five hundred feet');
    assert.equal(aloud('f16_3, turning left to 090 at 9.0 g'), 'f 16 three, turning left to zero niner zero at 9 G');
    assert.equal(aloud('speed 350 kt'), 'speed three five zero knots');
});
