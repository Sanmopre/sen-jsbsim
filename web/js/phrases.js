// Understands short orders as they are said on the radio, such as "viper one, turn left heading two seven zero", at once and
// without a language model. Whatever it does not understand to the last word is left to the commander.
import { EXERCISES, FIGURES, SMOKES, TACTICS, places } from './catalog.js';

const DIGITS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, tree: 3, four: 4, fower: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, ait: 8, nine: 9, niner: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SOUNDS_LIKE = { won: '1', to: '2', too: '2', for: '4', ate: '8' };
const COMPASS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };

// Numbers in words become digits: "two seven zero" 270, "twenty five thousand" 25000, "one two thousand five hundred" 12500.
export function withDigits(words) {
    const out = [];
    for (let i = 0; i < words.length;) {
        let digits = '', group = 0, total = 0, any = false, last = '';
        for (; i < words.length; ++i) {
            const w = words[i];
            if (w in DIGITS) {
                if (last === 'tens') group += DIGITS[w];
                else if (last === 'scale') { if (/^[0o]/.test(w)) break; group += DIGITS[w]; }
                else if (last === 'unit') { if (group > 99) break; group = group * 10 + Number(DIGITS[w]); } // "twenty seven zero" is 270
                else { digits += DIGITS[w]; group = Number(digits); }
                last = last === 'tens' || last === 'scale' || last === 'unit' ? 'unit' : 'digit';
            } else if (w in TEENS || w in TENS) {
                if (last && last !== 'scale') break;
                group += TEENS[w] ?? TENS[w];
                last = w in TENS ? 'tens' : 'unit';
            } else if (/^\d+$/.test(w)) {
                // "2 7 0" is one number; "25 000" as well.
                if (last === 'digit' && w.length === 1 && digits.length < 3) { digits += w; group = Number(digits); }
                else if (last === '' || last === 'scale') { group += Number(w); digits = w; last = w.length === 1 ? 'digit' : 'unit'; }
                else break;
            } else if (any || last) {
                if (w === 'hundred' && last !== 'scale') group *= 100;
                else if (w === 'thousand') { total += group * 1000; group = 0; }
                else if (w === 'and' && last === 'scale' && (words[i + 1] in DIGITS || words[i + 1] in TENS || words[i + 1] in TEENS)) continue;
                else break;
                digits = '';
                last = 'scale';
            } else break;
            any = true;
        }
        if (any) out.push(String(total + group));
        else out.push(words[i++]);
    }
    return out;
}

export const wordsOf = text => withDigits(rawWords(text));

export function rawWords(text) {
    return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '')
        .replace(/(\d)[,.](?=\d{3}\b)/g, '$1').replace(/°/g, ' degrees ').replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, '$1$2 ')
        .replace(/\b(north|south)[ -](east|west)\b/g, '$1$2').split(/[^a-z0-9]+/).filter(Boolean);
}

const spaced = id => id.replace(/([A-Z])/g, ' $1').toLowerCase();
// How a name of the catalogue is said: both its id and what people see.
const said = catalog => Object.entries(catalog).flatMap(([id, name]) => [...new Set([wordsOf(spaced(id)).join(' '), wordsOf(name).join(' ')])].map(words => [words, id]))
    .sort(([a], [b]) => b.length - a.length);
const FIGURE_WORDS = said(FIGURES), EXERCISE_WORDS = said(EXERCISES), TACTIC_WORDS = said(TACTICS);

// How far two words are apart, in letters.
function apart(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; ++i) {
        const next = [i];
        for (let k = 1; k <= b.length; ++k) next[k] = Math.min(next[k - 1] + 1, row[k] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
        row = next;
    }
    return row.at(-1);
}

// Finds a name at the start of the words: { names, length } or nothing. `all` also takes teams, groups and everybody.
export function called(words, everybody, all) {
    const list = everybody.map(a => ({ name: a.name, team: a.team, said: wordsOf(a.name.replaceAll('_', ' ')) })).sort((a, b) => b.said.length - a.said.length);
    // "viper won" and "viper to" are what speech recognition makes of one and two.
    for (let n = Math.min(words.length, 6); n > 0; --n) {
        const heard = withDigits(words.slice(0, n).map((w, i) => (i ? SOUNDS_LIKE[w] ?? w : w))).join(' ');
        const exact = list.find(a => a.said.join(' ') === heard);
        if (exact) return { names: [exact.name], length: n };
    }
    if (all) {
        const skip = words[0] === 'the' ? 1 : 0;
        const group = names => (names.length ? names : null);
        const team = /^(blue|red|neutral)$/.exec(words[skip])?.[1];
        if (team && /^(team|side|flight)s?$/.test(words[skip + 1])) {
            const names = group(list.filter(a => a.team === team).map(a => a.name));
            return names && { names, length: skip + 2 };
        }
        const every = /^(everybody|everyone)$/.test(words[0]) ? 1 : words[0] === 'all' && /^(aircraft|stations|planes)$/.test(words[1]) ? 2 : 0;
        if (every) return { names: group(list.map(a => a.name)) ?? [], length: every };
        // "vipers" and "viper flight": all those whose names begin like that.
        const flight = words[1] === 'flight' ? words[0] : /s$/.test(words[0] ?? '') ? words[0].slice(0, -1) : null;
        const names = flight && group(list.filter(a => a.said[0] === flight && a.said.length > 1).map(a => a.name));
        if (names) return { names, length: words[1] === 'flight' ? 2 : 1 };
    }
    // Speech recognition does not know these names, so one that is nearly right counts, if only one is.
    const close = list.map(a => {
        const [letters, digits] = [a.said.filter(w => !/\d/.test(w)).join(''), a.said.filter(w => /\d/.test(w)).join()];
        let best = null;
        for (let n = 1; n <= a.said.length + 1 && n <= words.length; ++n) {
            const heard = withDigits(words.slice(0, n));
            if (heard.filter(w => /\d/.test(w)).join() !== digits || letters.length < 5) continue;
            const d = apart(heard.filter(w => !/\d/.test(w)).join(''), letters);
            if (d <= (letters.length > 7 ? 2 : 1) && (!best || d < best.d)) best = { d, name: a.name, length: n };
        }
        return best;
    }).filter(Boolean).sort((a, b) => a.d - b.d);
    if (close.length && close[0].d < (close[1]?.d ?? Infinity)) return { names: [close[0].name], length: close[0].length };
}

const turned = (a, by) => (((Math.round(a.instruments.headingDeg) + by) % 360) + 360) % 360;
const POLITE = /^(please|now|immediately|over|out|roger|the|a|an|your|and|for|me)$/;

// Every rule takes the words from the start of what is left and gives [how many it used, what to do], or nothing. What to do is a list of
// [method, arguments], where arguments may be a function of the aircraft and its place among those who are called, or { ask } for a question.
const RULES = [
    // ---- where to ----
    words => match(words, /^(?:hard|break|hard turn) (left|right)(?: (?:to )?(?:heading )?(\d{1,3}))?\b/, (side, to) =>
        to === undefined || Number(to) <= 360 ? [['hardTurn', a => [to === undefined ? turned(a, side === 'left' ? -90 : 90) : Number(to), side, a.model.maxLoadG]]] : null),
    words => match(words, /^(?:turn |come |go )?(left|right)(?: by)? (\d{1,3}) degrees\b/, (side, by) => (Number(by) <= 180 ? [['flyHeading', a => [turned(a, side === 'left' ? -by : Number(by)), side]]] : null)),
    words => match(words, /^(?:turn |come |fly |steer |go )?(?:(left|right) )?(?:to )?(?:heading )?(?:to )?(north|northeast|east|southeast|south|southwest|west|northwest)\b/, (side, to) => [['flyHeading', [COMPASS[to], side ?? 'shortest']]]),
    words => match(words, /^(?:(?:turn |come |fly |steer |go )?(left|right) (?:to )?(?:(?:heading|course) )?(?:to )?|(?:turn |come |fly |steer |go )?(?:to )?(?:heading|course) (?:to )?|(?:turn|steer) (?:to )?)(\d{1,3})(?: degrees)?\b/, (side, to) => (Number(to) <= 360 ? [['flyHeading', [Number(to), side ?? 'shortest']]] : null)),
    words => match(words, /^(?:turn|come) (around|left|right)\b/, side => [['flyHeading', a => (side === 'around' ? [turned(a, 180), 'shortest'] : [turned(a, side === 'left' ? -90 : 90), side])]]),
    words => match(words, /^(?:climb|descend|go up|go down|dive)(?: and maintain)?(?: to)? (?:flight level|fl) (\d{2,3})\b/, level => [['setAltitude', [level * 100]]]),
    words => match(words, /^(?:(?:climb|descend|go up|go down|dive)(?: and maintain)?(?: to)? )?(?:angels|cherubs) (\d{1,2})\b/, angels => (/cherubs/.test(words.join(' ')) ? null : [['setAltitude', [angels * 1000]]])),
    words => match(words, /^(climb|descend|go up|go down|dive) (?:by |another )(\d{2,5})(?: feet| ft)?\b/, (way, by) => [['setAltitude', a => [Math.round(a.instruments.altitudeFt / 100) * 100 + (/climb|up/.test(way) ? 1 : -1) * by]]]),
    words => match(words, /^(?:(?:climb|descend|go up|go down|dive)(?: and maintain)?(?: to)?|altitude|maintain altitude) (\d{3,5})(?: feet| ft)?\b/, feet => [['setAltitude', [Number(feet)]]]),
    words => match(words, /^(?:(?:set |maintain )?speed|(?:speed up|slow down|accelerate|decelerate|slow)(?: to)?|maintain)(?: to)? (\d{2,3})(?: knots| kt| kts)?\b/, knots => [['setSpeed', [Number(knots)]]]),
    words => match(words, /^(?:orbit|circle|hold)(?: here| position| your position| where you are)?(?: (left|right))?\b(?! (?:over|at|around|above|near|[a-z]+))/, side => [['orbit', a => [a.instruments.latitudeDeg, a.instruments.longitudeDeg, 8, side !== 'left']]]),
    words => match(words, /^(?:level off|level out|straight and level|knock it off|resume|stop that)\b/, () => [['levelOff', []]]),
    // ---- with others ----
    (words, who) => target(words, /^(?:join up on|join up with|join on|join|form up on|form on|form up with|follow in formation)\b/, who, (name, names) => {
        const list = new Map(places(name, names.filter(n => n !== name), 'Vic', 60).map(([n, ...rest]) => [n, rest]));
        return [['joinFormation', a => list.get(a.name)]];
    }, { member: true }),
    (words, who) => target(words, /^(?:chase|follow|get behind|go after)\b/, who, name => [['chase', [name, 300]]]),
    (words, who) => target(words, /^(?:evade|shake off|get away from|lose)\b/, who, (name, names, rivals) => [['evade', [rivals]]], { several: true }),
    (words, who) => target(words, /^(?:attack|engage|fight|dogfight|mock fight with|mock fight)\b/, who, (name, names, rivals) => [['mockFight', [rivals]]], { several: true }),
    (words, who) => target(words, /^(?:fire (?:a )?missile at|missile at|fox two(?: on| at)?|fox 2(?: on| at)?|shoot at|fire at)\b/, who, name => [['fireMissile', [name]]]),
    (words, who) => {
        const [id, length] = named(words, TACTIC_WORDS);
        return id && target(words.slice(length), /^(?:on|against|with|at)?\b/, who, name => [['useTactic', [id, name]]], { before: length });
    },
    // ---- figures and effects ----
    words => match(words, /^(?:drop |release |pop )?(?:(\d{1,2}) )?flares?\b/, count => [['dropFlares', [Number(count ?? 6)]]]),
    words => match(words, /^(?:guns|fire (?:the |your )?(?:guns|bullets)|open fire)\b/, () => [['fireBullets', [20]]]),
    words => match(words, new RegExp(`^(?:smoke (on|${Object.keys(SMOKES).join('|')})|(${Object.keys(SMOKES).filter(c => c !== 'off').join('|')}) smoke(?: on)?)\\b`), (a, b) => [['setSmoke', [a === 'on' ? 'white' : a ?? b]]]),
    words => {
        const start = /^(do|fly|perform|give|show)$/.test(words[0]) ? 1 + (words.slice(1).findIndex(w => !POLITE.test(w))) : 0;
        if (start < 0 || (start === 0 && /^(do|fly|perform|give|show)$/.test(words[0]))) return null;
        const rest = words.slice(start), [figure, length] = named(rest, FIGURE_WORDS);
        if (figure) {
            const side = /^(?:to the |to )?(left|right)\b/.exec(rest.slice(length).join(' '));
            return [start + length + (side ? side[0].split(' ').length : 0), [['flyFigure', [figure, side?.[1] ?? 'right']]]];
        }
        const [exercise, long] = named(rest, EXERCISE_WORDS);
        return exercise ? [start + long, [['flyExercise', [exercise]]]] : null;
    },
    // ---- questions ----
    words => match(words, /^radio check\b|^(?:do you read(?: me)?|how do you read)\b/, () => [{ ask: 'check' }]),
    words => match(words, /^(?:whats|what is|say|report|how is|hows|check) (?:your |the )?(status|position|fuel|altitude|speed|heading|state)\b|^(status|fuel state|fuel)\b/, (a, b) => [{ ask: (a ?? b).replace(/^fuel state|state$/, m => (m === 'state' ? 'status' : 'fuel')) }]),
    words => match(words, /^(?:what are you doing|where are you)\b/, () => [{ ask: 'status' }]),
];

function match(words, pattern, act) {
    const text = words.join(' '), found = pattern.exec(text);
    if (!found) return null;
    const doing = act(...found.slice(1));
    return doing && [found[0].trim().split(' ').length, doing];
}

function named(words, list) {
    const text = `${words.join(' ')} `, found = list.find(([w]) => text.startsWith(`${w} `));
    return found ? [found[1], found[0].split(' ').length] : [null, 0];
}

// several: whether it can be a whole team. member: whether it can be one of those who are called. before: words used already.
function target(words, pattern, { names, everybody }, act, { several = false, member = false, before = 0 } = {}) {
    const found = pattern.exec(words.join(' '));
    if (!found) return null;
    let used = found[0] ? found[0].trim().split(' ').length : 0;
    if (words[used] === 'the' && !several) ++used;
    const whom = called(words.slice(used), everybody, several);
    const rivals = whom?.names.filter(n => !names.includes(n) || (member && names.length > 1)) ?? [];
    if (!rivals.length) return null;
    return [before + used + whom.length, act(rivals[0], names, rivals)];
}

// What an order means: { names, steps: [[method, arguments] or { ask }] }, or null if it takes more to understand it.
//   fleet: with aircraft (a map) and others (contacts)   picked: who is meant when nobody is called
export function understand(text, fleet, picked = []) {
    if (text.length > 200) return null;
    let words = rawWords(text); // numbers are only put together after the name, for "viper one, four point roll"
    const ours = [...fleet.aircraft.values()], everybody = [...ours, ...(fleet.others ?? [])];
    while (/^(hey|ok|okay|hello|and)$/.test(words[0])) words = words.slice(1);
    // "tell viper one to turn left"
    const passedOn = /^(tell|ask|order|have|let|get|send|make|command|instruct)$/.test(words[0]) && called(words.slice(1), ours, true);
    if (passedOn) words = words.slice(1);
    let who = called(words, ours, true), names = who?.names ?? [];
    words = words.slice(who?.length ?? 0);
    // "viper one and viper two, ..."
    while (who && words[0] === 'and' && (who = called(words.slice(1), ours, true))) {
        names = [...new Set([...names, ...who.names])];
        words = words.slice(1 + who.length);
    }
    if (passedOn) while (/^(to|on|into)$/.test(words[0])) words = words.slice(1);
    words = withDigits(words);
    if (!names.length) names = picked.filter(n => fleet.aircraft.has(n));
    if (!names.length || !words.length) return null;
    const steps = [];
    while (words.length) {
        if (POLITE.test(words[0]) && !(words[0] === 'a' && steps.length === 0 && words.length === 1)) { words = words.slice(1); continue; }
        const found = RULES.reduce((best, rule) => { const now = rule(words, { names, everybody }); return now && now[0] > (best?.[0] ?? 0) ? now : best; }, null);
        if (!found) return null;
        words = words.slice(found[0]);
        steps.push(...found[1]);
    }
    if (!steps.length) return null;
    // Two of the same kind would be one after the other, which takes somebody who waits for the first.
    const tasks = steps.filter(s => s.ask || !['setAltitude', 'setSpeed', 'setSmoke', 'dropFlares', 'fireBullets', 'fireMissile'].includes(s[0]));
    if (tasks.length > 1 || new Set(steps.map(s => s[0])).size !== steps.filter(s => !s.ask).length + (steps.some(s => s.ask) ? 1 : 0)) return null;
    // The task first: altitude and speed then belong to it.
    return { names, steps: [...tasks, ...steps.filter(s => !tasks.includes(s))] };
}

// ---- answers ----

const whole = (n, unit) => `${Math.round(n)} ${unit}`;

export function report(aircraft, what) {
    const { instruments: i, mission: m } = aircraft;
    const heading = `heading ${String(Math.round(i.headingDeg) % 360).padStart(3, '0')}`, altitude = whole(Math.round(i.altitudeFt / 100) * 100, 'ft'), speed = whole(i.speedKt, 'kt');
    const fuel = `fuel ${whole(i.fuelPercent, 'percent')}`, task = [m?.task, m?.phase].filter(Boolean).join(', ');
    return { check: 'loud and clear', heading, altitude, speed, fuel, position: `${altitude}, ${heading}, ${speed}`, status: [task, altitude, speed, fuel].filter(Boolean).join(', ') }[what];
}

const MOST_REFUSALS = 3;

// What is said by radio about the replies to one order, { name, accepted, message } each: the first who can answers for all, and
// everybody who cannot says so. Gives { from, text } for each call.
export function answersOf(replies) {
    const can = new Map(), cannot = new Map();
    for (const { name, accepted, message } of replies) {
        const to = accepted ? can : cannot;
        to.set(name, [...(to.get(name) ?? []), message]);
    }
    const lines = [];
    const [first] = can;
    if (first) lines.push({ from: first[0], text: `${[...new Set(first[1])].join(', ')}${can.size > 1 ? `, and ${can.size - 1} with me` : ''}` });
    for (const [name, reasons] of [...cannot].slice(0, MOST_REFUSALS)) lines.push({ from: name, text: `unable, ${reasons[0]}` });
    if (cannot.size > MOST_REFUSALS) lines.at(-1).text += `. ${cannot.size - MOST_REFUSALS} more are unable`;
    return lines;
}

// Carries out what understand() found. Gives what is said by radio about it.
export async function carryOut({ names, steps }, fleet) {
    const replies = [], lines = [];
    for (const step of steps) {
        if (step.ask) {
            for (const name of names.slice(0, 4)) lines.push({ from: name, text: report(fleet.aircraft.get(name), step.ask) });
            continue;
        }
        const [method, args] = step;
        replies.push(...await Promise.all(names.map(async name => {
            const aircraft = fleet.aircraft.get(name);
            const given = aircraft && (typeof args === 'function' ? args(aircraft) : args);
            if (!given) return null; // the leader of a formation that it is told to join
            try {
                return { name, ...await fleet.order(name, method, ...given) };
            } catch (error) {
                return { name, accepted: false, message: error.message };
            }
        })));
    }
    return [...lines, ...answersOf(replies.filter(Boolean))];
}
