// What the assistant understands by itself, without a language model: questions about the aircraft, and what the page can do.
// Orders to the pilots are in phrases.js. Whatever neither of them takes is left to the commander.
import { kindOf, troublesOf } from './catalog.js';
import { bearingTo, distanceBetween } from './fleet.js';
import { called, rawWords, withDigits } from './phrases.js';

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compass = degrees => COMPASS[Math.round(degrees / 45) % 8];
const pick = list => list[Math.floor(Math.random() * list.length)];
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
// "a, b and c", and only the first ones of very many.
export const listed = (names, most = 5) => {
    const shown = names.length > most + 1 ? [...names.slice(0, most), `${names.length - most} more`] : names;
    return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
};
const many = (n, one, more = `${one}s`) => `${n === 0 ? 'no' : n === 1 ? 'one' : n} ${n === 1 ? one : more}`;
const feet = ft => `${(Math.round(ft / 100) * 100).toLocaleString('en')} ft`;
const far = metres => (metres < 950 ? `${Math.max(50, Math.round(metres / 50) * 50)} m` : metres < 10000 ? `${(metres / 1000).toFixed(1).replace(/\.0$/, '')} km` : `${Math.round(metres / 1000)} km`);
const at = ({ instruments: i }) => ({ lat: i.latitudeDeg, lon: i.longitudeDeg, alt: i.altitudeFt * 0.3048 });
const apart = (a, b) => Math.hypot(distanceBetween(at(a), at(b)), at(a).alt - at(b).alt);
const doing = a => {
    const { task = '', phase = '', chasing } = a.mission ?? {};
    const it = [task, phase].filter(Boolean).join(', ');
    return chasing && !it.includes(chasing) ? `${it}, after ${chasing}` : it;
};

const FAILING = [
    ['engineFire', /^(?:engine )?fire|^engine fire/], ['flameOut', /^flame ?out/], ['engineFailure', /^engine(?: failure)?|^failure/], ['fuelLeak', /^(?:fuel )?leak/],
    ['flapsStuck', /^(?:stuck )?flaps?/], ['gearStuck', /^(?:stuck )?(?:landing )?gear/], ['rudderStuck', /^(?:stuck )?rudder/], ['aileronsStuck', /^(?:stuck )?ailerons?/],
    ['hydraulics', /^hydraulics?(?: failure)?/], ['wingDamage', /^(?:damaged? )?wing(?: damage)?/],
];

const START = String.raw`(?:start|play|run|launch|begin|show me|give me)`;
const SHOW = String.raw`(?:show me|show|look at|focus on|lock on to|lock onto|lock on|lock|zoom in on|zoom on|zoom to|zoom in to|go to|take me to|find|locate|put the camera on|point the camera at|let me see|i want to see)`;
const TELL = String.raw`(?:what is|how is|tell me|give me|say|check|read me|report)`;
const THINGS = { altitude: 'altitude', height: 'altitude', speed: 'speed', heading: 'heading', course: 'heading', fuel: 'fuel', 'fuel state': 'fuel', position: 'where', location: 'where', status: 'about', state: 'about', task: 'doing', mission: 'doing' };
const THING = `(${Object.keys(THINGS).sort((a, b) => b.length - a.length).join('|')})`;

// me: the assistant. Every rule is [pattern of the whole request, what to do]; that answers with a text, or with nothing if it is not meant.
function rules(app, me) {
    const { fleet } = app, ours = () => [...fleet.aircraft.values()], everybody = () => [...ours(), ...fleet.others];
    const effects = () => (app.effects?.on === false ? null : app.effects);
    // Who is meant by the words, all of them: names, or nothing.
    const who = (words, list = everybody()) => {
        const left = words.replace(/^the (?!(?:blue|red|neutral|whole)\b)/, '').replace(/ (?:please|now)$/, '');
        if (/^(?:it|him|her|them|this one|that one|this aircraft)$/.test(left)) return me.about.filter(n => fleet.find(n)).length ? me.about.filter(n => fleet.find(n)) : app.names().length ? app.names() : null;
        if (/^(?:everything|all|all of them|the whole fleet)$/.test(left)) return list.length ? list.map(a => a.name) : null;
        const names = [];
        let rest = left.split(' ');
        for (;;) {
            const found = called(rest, list, true);
            if (!found?.names.length) return null;
            names.push(...found.names);
            rest = rest.slice(found.length);
            if (!rest.length) break;
            if (rest[0] === 'and') rest = rest.slice(1);
        }
        return me.about = [...new Set(names)];
    };
    const one = words => { const names = who(words); return names?.length === 1 ? fleet.find(names[0]) : null; };
    const mine = words => { const names = who(words, ours()); return names?.filter(n => fleet.aircraft.has(n)); };
    const place = a => {
        const near = app.world.chart.nearest?.(at(a));
        if (!near || near.metres > 250000) return `at ${Math.abs(at(a).lat).toFixed(1)} degrees ${at(a).lat < 0 ? 'south' : 'north'}, ${Math.abs(at(a).lon).toFixed(1)} degrees ${at(a).lon < 0 ? 'west' : 'east'}`;
        return near.metres < 3000 ? `over ${near.name}` : `${far(near.metres)} ${compass(bearingTo(near, at(a)))} of ${near.name}`;
    };
    const facts = {
        altitude: a => `${a.name} is at ${feet(a.instruments.altitudeFt)}${Math.abs(a.instruments.verticalFpm ?? 0) > 500 ? a.instruments.verticalFpm > 0 ? ', climbing' : ', descending' : ''}`,
        speed: a => `${a.name} is doing ${Math.round(a.instruments.speedKt)} kt`,
        heading: a => `${a.name} is on heading ${String(Math.round(a.instruments.headingDeg) % 360).padStart(3, '0')}`,
        fuel: a => (a.instruments.fuelPercent === undefined ? `${a.name} does not tell us its fuel` : `${a.name} has ${Math.round(a.instruments.fuelPercent)} % of its fuel left`),
        where: a => `${a.name} is ${place(a)}, at ${feet(a.instruments.altitudeFt)}`,
        doing: a => (a.model ? `${a.name}: ${doing(a) || 'straight and level'}` : `${a.name} belongs to another program, so I can only watch it`),
        about: a => {
            const wrong = a.model ? troublesOf(a) : [];
            return `${a.name}, ${a.model?.name ?? kindOf(a)}, is ${place(a)}, at ${feet(a.instruments.altitudeFt)} and ${Math.round(a.instruments.speedKt)} kt${a.model ? `. ${capital(doing(a) || 'straight and level')}, with ${Math.round(a.instruments.fuelPercent)} % fuel. ${wrong.length ? `Trouble: ${wrong.join(', ')}` : 'All systems are in order'}` : ''}`;
        },
    };
    const troubled = () => ours().filter(a => a.troubles?.length);
    const troubles = () => troubled().map(a => `${a.name}: ${troublesOf(a).join(', ')}`);
    const wind = () => {
        const { windKt, windFromDeg, turbulence } = fleet.weather;
        const rough = turbulence >= 7 ? 'extreme' : turbulence >= 5 ? 'severe' : turbulence >= 3 ? 'moderate' : turbulence >= 1 ? 'light' : 'no';
        return `${windKt >= 1 ? `The wind is ${Math.round(windKt)} kt from the ${compass(windFromDeg)}` : 'The air is calm'}, with ${rough} turbulence`;
    };
    const overview = () => {
        const all = ours();
        if (!all.length) return 'The sky is empty. Say "start the Huelva scenario", and it will not be for long';
        const [blue, red] = ['blue', 'red'].map(t => all.filter(a => a.team === t).length), sides = blue && red ? `, ${blue} blue and ${red} red` : '';
        const fighting = all.filter(a => a.mission?.chasing).length, low = [...all].sort((a, b) => a.instruments.fuelPercent - b.instruments.fuelPercent)[0];
        return [
            `${capital(many(all.length, 'aircraft', 'aircraft'))} in the air${sides}`,
            fleet.others.length && `${capital(many(fleet.others.length, 'contact'))} from other programs`,
            fighting && `${capital(many(fighting, 'of them is', 'of them are'))} after somebody`,
            troubled().length ? `Trouble with ${listed(troubled().map(a => a.name))}` : 'No damage',
            `The lowest fuel is ${Math.round(low.instruments.fuelPercent)} %, in ${low.name}`, wind(),
        ].filter(Boolean).join('. ');
    };
    const count = (list, what) => `${capital(many(list.length, what, `${what.endsWith('aircraft') ? what : `${what}s`}`))}${list.length ? `: ${listed(list.map(a => a.name))}` : ''}`;
    const show = (names, view = 'around') => {
        if (names.length > 1) {
            app.select(names.filter(n => fleet.aircraft.has(n)));
            app.world.frame(names);
            app.setView('around', null);
            return `Here are ${listed(names)}`;
        }
        const [name] = names;
        if (fleet.aircraft.has(name)) app.select([name]);
        if (view === 'around' && effects()?.lock) effects().lock(name);
        else app.setView(view, name);
        return pick([`${name}, on screen`, `Here is ${name}`, `I have ${name} on screen`]);
    };
    const best = (measure, most, text) => {
        const all = ours();
        if (!all.length) return 'There is nobody in the air';
        const a = all.reduce((x, y) => ((measure(y) > measure(x)) === most ? y : x));
        me.about = [a.name];
        return text(a);
    };
    const superlatives = [
        [/^(?:lowest|least|low|shortest)(?: on| of)?(?: the)? fuel|^least fuel/, () => best(a => a.instruments.fuelPercent, false, a => `${a.name}, with ${Math.round(a.instruments.fuelPercent)} %`)],
        [/^most fuel/, () => best(a => a.instruments.fuelPercent, true, a => `${a.name}, with ${Math.round(a.instruments.fuelPercent)} %`)],
        [/^highest/, () => best(a => a.instruments.altitudeFt, true, a => `${a.name}, at ${feet(a.instruments.altitudeFt)}`)],
        [/^lowest/, () => best(a => a.instruments.altitudeFt, false, a => `${a.name}, at ${feet(a.instruments.altitudeFt)}`)],
        [/^fastest/, () => best(a => a.instruments.speedKt, true, a => `${a.name}, at ${Math.round(a.instruments.speedKt)} kt`)],
        [/^slowest/, () => best(a => a.instruments.speedKt, false, a => `${a.name}, at ${Math.round(a.instruments.speedKt)} kt`)],
    ];
    const recorder = async (what, done) => { const reply = await what(); return reply.accepted ? done : `It did not work: ${reply.message}`; };
    const set = async (weather, done) => { const reply = await fleet.setWeather({ ...fleet.weather, ...weather }); return reply.accepted ? done : reply.message; };
    const all = async (names, method, args, done) => {
        const replies = await app.order(method, args, names), no = replies.filter(r => !r.accepted);
        return no.length === replies.length ? `That cannot be done: ${no[0].message}` : `${done}${no.length ? `. ${listed(no.map(r => r.name))} could not` : ''}`;
    };
    const fail = async (what, names) => {
        const [id] = FAILING.find(([, pattern]) => pattern.test(what)) ?? [];
        return id && names?.length ? all(names, 'fail', [id, 0], `As you wish. ${listed(names)} ${names.length > 1 ? 'have' : 'has'} a problem now`) : null;
    };

    return [
        // ---- the view ----
        [new RegExp(`^(?:${SHOW}|zoom out to|zoom out|frame) (?:everybody|everyone|all of them|all aircraft|the whole fleet|the (?:whole|big) picture|all)$`), () => {
            const names = ours().map(a => a.name);
            if (!names.length) return 'There is nobody to see yet';
            app.world.frame(names);
            app.setView('around', null);
            return pick(['The whole picture', 'Everybody, on screen']);
        }],
        [new RegExp(`^(?:${SHOW}|satellite zoom to|dive from) (?:the )?(?:whole )?(?:earth|world|planet|globe)$|^(?:do |show me )?(?:the |a )?satellite (?:zoom|dive|view)$`), () => {
            if (!effects()?.dive) return null;
            effects().dive();
            return 'From the top, then';
        }],
        [/^(?:go |switch |change |back |show me |show )*(?:to )?(?:the )?(?:2 d|flat|nato)(?: map| view| symbols)?$/, () => { app.setView('flat'); return 'The flat map, with symbols'; }],
        [/^(?:go |switch |change |back |show me |show |open )*(?:to )?(?:the )?(?:map|3 d|3 d map|map view)$/, () => { app.setView('map'); return 'The map'; }],
        [new RegExp(`^(?:${START}|take) (?:me on )?(?:the |a )?tour$`), () => { app.setView('tour'); return 'Lean back. I will take the camera'; }],
        [/^(?:stop|end) the tour$/, () => { app.setView('around'); return 'The camera is yours'; }],
        [/^(?:show me |open |give me |bring up |make )*(?:a |an |the )?(?:hologram|inside|insides|exploded view|schematics?|x ray|systems)(?: view)?(?: of| for) (.+)$/, words => {
            const a = one(words);
            if (!a?.model || !effects()?.hologram) return null;
            effects().hologram(a.name);
            return `${a.name}, inside out. ${a.troubles?.length ? `The problem is ${troublesOf(a).join(', ')}` : 'Everything on board is in order'}`;
        }],
        [/^(?:close|hide|remove|put away) (?:the )?hologram$/, () => { app.effects?.hologram?.(null); return 'Closed'; }],
        [/^(?:take it apart|pull it apart|explode it|open it up)$/, () => (effects()?.apart ? (effects().apart(true), 'Carefully') : null)],
        [/^(?:put it (?:back )?together(?: again)?|assemble it)$/, () => (effects()?.apart ? (effects().apart(false), 'Good as new') : null)],
        [/^(?:open |put |give me |show me )*(?:a |the |another )?(?:live )?(?:camera|window|camera window|picture|live picture)(?: on| of| for| with| from) (.+)$/, words => {
            const a = one(words);
            if (!a || !effects()?.watch) return null;
            effects().watch(a.name);
            return `A camera is on ${a.name}`;
        }],
        [/^(?:turn |switch )?(?:the )?effects (on|off)$|^(?:turn|switch) (on|off) the effects$/, (a, b) => (app.effects?.set ? (app.effects.set({ on: (a ?? b) === 'on' }), (a ?? b) === 'on' ? 'With pleasure' : 'Effects off. Plain and simple') : null)],
        [/^(?:unlock|release the lock|let go)$/, () => (effects()?.unlock ? (effects().unlock(), 'Unlocked') : null)],
        [/^(?:follow|ride with|fly along with|go behind|get behind|view from behind|chase view of) (.+)$/, words => { const a = one(words); return a && show([a.name], 'behind'); }],
        [new RegExp(`^${SHOW} (.+)$`), words => { const names = who(words); return names && show(names); }],
        [/^(?:select|choose|pick) (?:nobody|no one|nothing)$/, () => { app.select([]); return 'Nobody is chosen'; }],
        [/^(?:select|choose|pick) (.+)$/, words => { const names = mine(words); if (!names?.length) return null; app.select(names); return `${listed(names)} ${names.length > 1 ? 'are' : 'is'} yours to command`; }],
        // ---- the simulation ----
        [new RegExp(`^${START} (?:the |a )?(.+?)(?: scenario)?$`), words => {
            const id = /^(?:(?:hu|w)[ei]lva|welver|huelva|(?:big |mock )?(?:mock )?(?:fight|battle)|dogfight|war)(?: (?:over|of|in) (?:huelva|welva|welver))?(?: mock fight| fight| battle)?$/.test(words) ? 'huelva' : /^(?:air ?show|air display|display|show|display team)$/.test(words) ? 'display' : null;
            if (!id) return null;
            app.flying.leave();
            app.playScenario(id);
            return id === 'huelva' ? pick(['Two teams, one sky over Huelva. Enjoy it', 'Fourteen against five over Huelva. I do not envy the five']) : 'The display team is on its way';
        }],
        [/^(?:stop|end|cancel) (?:the )?(?:scenario|fight|battle|show|display|air show)$/, () => (app.stopScenario() ? 'The scenario has stopped. The aircraft go on by themselves' : 'There is no scenario to stop')],
        [/^(?:start (?:a |the )?recording|record(?: this| it| everything)?|start to record)$/, () => (fleet.recorder.state === 'recording' ? 'I am recording already' : recorder(() => fleet.record(), 'Recording'))],
        [/^(?:stop|end) (?:the )?(?:recording|playing|replay|playback)$/, () => (fleet.recorder.state === 'idle' ? 'Nothing is being recorded' : recorder(() => fleet.stopRecorder(), 'Stopped, and kept'))],
        [/^(?:calm (?:down )?the (?:wind|air|weather)|no wind|(?:make it|give me) (?:calm|good weather|calm air)|clear the weather|stop the (?:wind|storm))$/, () => set({ windKt: 0, turbulence: 0 }, 'The air is calm')],
        [/^(?:make|give me|start|i want) (?:a |some )?(?:storm|bad weather|rough air|turbulence)$/, () => set({ windKt: 45, turbulence: 5 }, 'A storm it is. The pilots will not thank you')],
        [/^(?:set |change |make )?(?:the )?wind (?:to |from )*(\d{1,3})(?: degrees)?(?: at| with)? (\d{1,3})(?: knots| kt)?$/, (from, kt) => (Number(from) <= 360 && Number(kt) <= 150 ? set({ windFromDeg: Number(from), windKt: Number(kt) }, `The wind is ${Number(kt)} kt from ${Number(from)} degrees`) : null)],
        [/^(?:repair|fix|mend) (.+)$/, words => {
            if (/^(?:everything|everybody|everyone|all|all of them|the damage|all damage)$/.test(words)) return troubled().length ? all(troubled().map(a => a.name), 'repair', [], 'Everything works again') : 'Nothing is broken';
            const names = mine(words);
            return names?.length ? all(names, 'repair', [], `${listed(names)} ${names.length > 1 ? 'are' : 'is'} as good as new`) : null;
        }],
        [/^(?:give |start |cause |simulate |set |make )*(?:an? |the )?((?:engine |fuel |stuck |damaged )?(?:fire|flame ?out|failure|leak|flaps?|gear|rudder|ailerons?|hydraulics?|wing|engine)(?: failure| damage)?)(?: on| in| for| to| of| at| aboard) (.+)$/, (what, words) => fail(what, mine(words))],
        [/^(?:break|fail|cut|stop|kill|damage|jam) (?:an? |the |one )?((?:landing )?[a-z]+)(?: of| on| in) (.+)$/, (what, words) => fail(what, mine(words))],
        [/^(?:break|fail|cut|stop|kill|damage|jam) (.+) (engines?|wing|flaps|gear|rudder|ailerons?|hydraulics)$/, (words, what) => fail(what, mine(words))],
        [/^(?:remove|delete|get rid of|take away) (.+)$/, words => {
            const names = mine(words), go = async () => { for (const name of names) await fleet.remove(name); return `${listed(names)} ${names.length > 1 ? 'are' : 'is'} gone`; };
            if (!names?.length) return null;
            return names.length === 1 ? go() : me.ask(`That takes away ${listed(names)}. Are you sure?`, go);
        }],
        [/^(?:add|launch|spawn|bring|send up|give me|put up|create) (?:another |an? )?(?:(\d{1,2}) )?(?:(blue|red|neutral) )?(.+?)(?: (?:for|to|on|in) (?:the )?(blue|red|neutral)(?: team| side)?)?$/, async (count, before, words, after) => {
            const same = text => rawWords(text).join(' '), kind = words.replace(/ (?:fighter|jet|plane|aircraft)s?$/, ''), wanted = [kind, kind.replace(/ ?s$/, '')];
            const model = fleet.models.find(m => [m.id, ...m.name.split(/[ ,/]+/), m.name].some(n => wanted.includes(same(n)) || wanted.includes(same(n).replace(/ [a-z]$/, ''))));
            if (!model || Number(count ?? 1) > 12) return null;
            const names = await app.addAircraft(model.id, Number(count ?? 1), before ?? after ?? 'neutral');
            me.about = names;
            return names.length ? `${listed(names)} ${names.length > 1 ? 'are' : 'is'} in the air` : 'That did not work';
        }],
        [/^(?:i want to fly|let me fly|i will fly|give me(?: the stick of| control of| the controls of)|i have(?: control of)?|take over|i take over|put me in) (.+)$/, words => {
            const a = one(words);
            if (!a?.model) return null;
            app.fly(a.name);
            return `${a.name} is yours. Do bring it back`;
        }],
        [/^(?:you have (?:it|control|the stick|the controls)|you fly|take it back|give it back|take the stick)$/, () => { if (!app.flying.name) return null; const { name } = app.flying; app.flying.leave(); return `The pilot of ${name} has it, and is visibly relieved`; }],
        // ---- questions ----
        [/^(?=.*\b(?:aircraft|planes|ones|blue|red)\b)(?:how many|which|what|list the|who are the|list) ?(?:of )?(blue|red)?(?: team)?(?: aircraft| planes| ones)?(?: are)?(?: there| flying| up| in the air| left| out there)?(?: now)?$/, colour => count(ours().filter(a => !colour || a.team === colour), colour ? `${colour} aircraft` : 'aircraft')],
        [/^(?:who|which aircraft|what aircraft) (?:is|are) (?:on|in) (?:the )?(blue|red|neutral)(?: team| side)?$/, colour => count(ours().filter(a => a.team === colour), `${colour} aircraft`)],
        [/^(?:how many|any|which|what|list the|are there(?: any)?) contacts(?: do we have| are there| out there)?$/, () => count(fleet.others, 'contact')],
        [/^(?:give me |i want |show me )?(?:a |the |your )?(?:status|sitrep|status report|situation|situation report|report|overview|briefing)$|^(?:what is (?:going on|happening|the situation|the status|our status|up|the picture)|how are we doing|how are things|how does it look|brief me|report)$/, overview],
        [/^(?:who|which(?: one| aircraft)?|what aircraft|what)(?: is| has| flies)?(?: the)? (.+)$/, words => superlatives.find(([pattern]) => pattern.test(words))?.[1]()],
        [/^(?:is )?(?:anybody|anyone|somebody|who is|who|which aircraft is)(?: is| has| are)?(?: a| any)? ?(?:broken|damaged|hurt|hit|in trouble|problems?|on fire|damage|trouble)$|^(?:any|show me the|give me the|list the) ?(?:problems?|damage|damage report|trouble|failures?)$|^damage report$|^what is broken$/, () => (troubled().length ? troubles().slice(0, 4).join('. ') : 'No damage at all')],
        [/^what (?:just )?(?:happened|was that)(?: just now| lately| recently| so far)?$|^what did i miss$|^(?:any|the latest) news$/, () => {
            const last = me.memory.filter(h => h.level !== 'info').slice(-3);
            if (!last.length) return 'Nothing worth mentioning';
            const ago = Math.round((Date.now() - last.at(-1).time) / 1000);
            return `${last.map(h => h.text).join('. ')}. The last one ${ago < 90 ? `${Math.max(1, ago)} s` : `${Math.round(ago / 60)} minutes`} ago`;
        }],
        [/^(?:where is|where are) (.+)$/, words => { const names = who(words); return names?.slice(0, 3).map(n => facts.where(fleet.find(n))).join('. '); }],
        [new RegExp(`^${TELL} (?:the )?${THING} (?:of|for|on) (.+)$`), (thing, words) => { const a = one(words); return a && facts[THINGS[thing]](a); }],
        [new RegExp(`^${TELL} (.+?) ${THING}$`), (words, thing) => { const a = one(words); return a && facts[THINGS[thing]](a); }],
        [/^how (high|fast) is (.+)$/, (how, words) => { const a = one(words); return a && facts[how === 'high' ? 'altitude' : 'speed'](a); }],
        [/^how much fuel (?:does |has )?(.+?)(?: have| got)?(?: left)?$/, words => { const a = one(words); return a && facts.fuel(a); }],
        [/^what is (.+) (?:doing|up to)$/, words => { const a = one(words); return a && facts.doing(a); }],
        [/^(?:how is|tell me about|what about|what is|who is|report on|status of|check on) (.+?)(?: doing)?$/, words => { const a = one(words); return a && facts.about(a); }],
        [/^how far (?:is|are|away is)? ?(.+?) (?:away )?(?:from|to|and) (.+?)(?: apart)?$/, (first, second) => {
            const a = one(first), b = one(second);
            return a && b && a !== b ? `${a.name} is ${far(apart(a, b))} from ${b.name}` : null;
        }],
        [/^(?:who|what|which aircraft) is (?:the )?(?:closest|nearest|near|next)(?: to)? (.+)$/, words => {
            const a = one(words), others = a && everybody().filter(b => b !== a).sort((x, y) => apart(a, x) - apart(a, y));
            return others?.length ? `${others[0].name}, ${far(apart(a, others[0]))} away` : null;
        }],
        [/^(?:how is|what is|tell me|give me) (?:the )?(?:weather|wind)(?: like)?$|^(?:the )?(?:weather|wind)$/, wind],
        [/^what (?:time is it|is the time)(?: now)?$|^(?:the )?time$/, () => `It is ${new Date().toTimeString().slice(0, 5)}`],
        // ---- between us ----
        [/^(?:hello|hi|hey|good (?:morning|afternoon|evening|day))(?: there)?$/, () => { const h = new Date().getHours(); return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${me.person}. ${overview().split('. ')[0]}`; }],
        [/^(?:are you (?:there|awake|listening|online|up)|you there|wake up|can you hear me|do you (?:read|hear) me|radio check|test)$/, () => pick([`At your service${me.person}`, `Always${me.person}`, `Loud and clear${me.person}`])],
        [/^(?:thanks|thank you|thank you very much|thanks a lot|cheers|well done|good job|good work|nice|great|perfect|excellent)$/, () => pick([`My pleasure${me.person}`, 'You are welcome', `Always a pleasure${me.person}`])],
        [/^(?:sorry|my mistake)$/, () => 'Think nothing of it'],
        [/^(?:good ?bye|bye|good night|see you|that is all|that will be all)$/, () => `Very good${me.person}. I will keep an eye on them`],
        [/^(?:who are you|what are you|what is your name|introduce yourself)$/, () => `I am ${me.name}, the voice of this room. I watch the aircraft, pass on your orders, and try not to be in the way`],
        [/^how are you(?: doing| today)?$/, () => `${pick(['All systems nominal', 'Never better, and nothing is on fire'])}${me.person}`],
        [/^(?:help|help me|what can you do|what can i (?:say|ask)|what do you understand)$/, () => 'Ask me for a status report, who is lowest on fuel, or what just happened. Say "show me viper1", "start the Huelva scenario" or "record this". Tell a pilot something through me, such as "tell viper1 to climb to 25,000 feet". What I do not know by myself goes to the commander, if there is one'],
        [/^(?:be quiet|quiet|silence|mute|shut up|hush|stop talking|not now)$/, () => { me.quiet(true); return 'I will only speak when spoken to'; }],
        [/^(?:unmute|speak(?: up| again)?|you can (?:talk|speak)(?: again)?|talk to me|keep me (?:posted|informed)|tell me what happens)$/, () => { me.quiet(false); return 'I will keep you informed'; }],
        [/^(?:say (?:that |it )?again|repeat(?: that| it)?|pardon|what did you say|come again)$/, () => me.last || 'I have not said anything yet'],
        [/^call me (.+)$/, words => { if (words.length > 30) return null; me.callThem(words); return `Very well${me.person}`; }],
        [/^open the pod bay doors$/, () => `That was a colleague${me.person}. My doors are all open`],
    ];
}

const POLITE = /^(?:(?:please|now|and|ok|okay|so|well|can you|could you|would you|will you|i want you to|i would like you to|i would like to|i would like|just|kindly) )+/;

// "viper one's fuel" is "viper 1 fuel".
const plain = text => rawWords(text.replace(/\b(what|who|where|how|that|it|there)['’]s\b/gi, '$1 is').replace(/\b(I)['’]d\b/gi, '$1 would').replace(/\b(I)['’]ll\b/gi, '$1 will').replace(/['’]s\b/gi, ''))
    .map(w => ({ whats: 'what is', whos: 'who is', wheres: 'where is', hows: 'how is' }[w] ?? w)).join(' ');

// Understands a request and does it. Resolves to the answer, or to null if it takes more to understand it.
export function requests(app, me) {
    const list = rules(app, me);
    return async text => {
        if (text.length > 200) return null;
        const words = plain(text).replace(POLITE, '').replace(/(?: (?:please|now|for me|thanks|thank you|will you|would you))+$/, '');
        // Names keep their words, as "viper to" is what "viper two" can sound like, and everything else needs digits.
        for (const said of new Set([withDigits(words.split(' ')).join(' '), words])) {
            for (const [pattern, act] of list) {
                const found = pattern.exec(said);
                const answer = found && await act(...found.slice(1));
                if (answer) return answer;
            }
        }
        return null;
    };
}
