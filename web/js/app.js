// The page: lists, instruments, orders and the conversation with the commander.
import { CameraPanel } from './cameras.js';
import { Fleet } from './fleet.js';
import { World } from './world.js';
import { LAYERS, layers, setLayer } from './chart.js';
import { kindOf, troublesOf } from './catalog.js';
import { EFFECTS, Effects } from './effects.js';
import { Flying } from './flying.js';
import { choice, setChoice } from './ground.js';
import { gamepad, setTaste, taste } from './hand.js';
import { Happenings } from './happenings.js';
import { Menu } from './menu.js';
import { parts } from './orders.js';
import { flyPicture, picture } from './picture.js';
import { drawHorizon } from './horizon.js';
import { Radio } from './radio.js';
import * as display from '../scenarios/display.js';
import * as huelva from '../scenarios/huelva.js';

const SCENARIOS = { huelva, display };

const $ = id => document.getElementById(id);
const fleet = new Fleet(new URLSearchParams(location.search).get('sen') ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`, { page: new URL('.', location.href), rateHz: 30 });
const world = new World($('view'), $('chart'), $('labels'), fleet);
const selected = world.selected;
const rows = new Map();

const app = {
    fleet, world, selected, happenings: new Happenings(fleet),
    names: () => [...selected],
    target: '',  // the contact that was picked last, proposed for orders that need somebody
    // Gives an order to every selected aircraft. `args` may be a function of the name and its place in the selection.
    // Returns what each of them answered: { name, accepted, message }.
    async order(method, args = [], names = [...selected]) {
        const replies = await Promise.all(names.map(async (name, i) => {
            try {
                const reply = await fleet.order(name, method, ...(typeof args === 'function' ? args(name, i) : args));
                tell(name, reply.accepted ? reply.message : `cannot: ${reply.message}`);
                return { name, ...reply };
            } catch (error) {
                tell(name, error.message);
                return { name, accepted: false, message: error.message };
            }
        }));
        return replies;
    },
    hint(text) {
        $('hint').textContent = text ?? '';
        $('hint').hidden = !text;
    },
    // A hint that goes away by itself.
    flash(text, seconds = 6) {
        app.hint(text);
        setTimeout(() => { if ($('hint').textContent === text) app.hint(); }, seconds * 1000);
    },
    // Lets the user mark points on the ground. `change` gets all points after each one.
    place(text, change) {
        const points = [];
        app.hint(text);
        document.body.classList.add('placing');
        world.onPlace = at => {
            points.push(at);
            world.mark(points);
            change(points);
        };
    },
    async pictureInTheSky(places, headingDeg) {
        app.hint(`${places.length} aircraft take off for the picture`);
        try {
            if (!world.earth) return app.hint('Add an aircraft first, so that there is a place to look at.');
            const names = await flyPicture(fleet, places, world.centre, headingDeg);
            select(names);
            world.frame(names, 89.9);
            setView('map', null);
            app.hint();
        } catch (error) {
            app.hint(error.message);
        }
    },
    stopPlacing() {
        world.onPlace = null;
        world.mark([]);
        app.hint();
        document.body.classList.remove('placing');
    },
};

// What the assistant can do too.
Object.assign(app, {
    select: names => select(names),
    setView: (view, name) => setView(view, name),
    playScenario: id => playScenario(SCENARIOS[id]),
    stopScenario: () => { const plays = Boolean(stopScenario); stopScenario?.(); return plays; },
    addAircraft: (model, count, team) => addAircraft({ model, count, team }),
});

app.flying = new Flying(app, $('hud'));
app.effects = new Effects(app, { canvas: $('effects'), feed: $('events'), lives: $('lives'), hologram: $('hologram') });
const menu = new Menu(app, $);

// ---- selection ----

function select(names, add = false) {
    if (!add) selected.clear();
    for (const name of names) if (add && names.length === 1 && selected.has(name)) selected.delete(name); else selected.add(name);
    app.stopPlacing();
    if (!selected.has(app.flying.name)) app.flying.leave(); // whoever picks another aircraft lets go of this one
    app.effects.mark(names.length && selected.size === 1 ? [...selected][0] : null);
    showSelection();
}
app.choose = names => select(names);
app.lookAt = name => {
    if (world.fromAbove && world.view === 'map') return setView('around', name);
    if (touring) setView('around', name);
    fly(name);
};

// The camera goes to somebody, and closer if it is far away.
function fly(name) {
    world.glide(1.8);
    world.follow(name, world.soft ? 700 : Infinity);
}

function showSelection() {
    for (const [name, row] of rows) row.setAttribute('aria-pressed', selected.has(name));
    const names = [...selected];
    $('hologram_open').hidden = names.length !== 1;
    $('nobody').hidden = names.length > 0;
    $('picked').hidden = names.length === 0;
    menu.refresh();
    if (!names.length) return;
    const first = fleet.aircraft.get(names[0]);
    $('who').textContent = names.length === 1 ? `${first.name}, ${first.model.name}` : `${names.length} aircraft`;
    $('who').title = names.join(', ');
    showInstruments();
}

// Somebody of another program cannot be commanded, only be the target of an order.
function pickContact(name) {
    app.target = name;
    for (const [other, row] of contactRows) row.setAttribute('aria-pressed', other === name);
    if (touring) setView('around', name);
    if (!world.fromAbove) fly(name);
    app.effects.mark(name);
    app.flash(selected.size ? `Right-click ${name} to send the chosen aircraft after it.` : `${name} belongs to another program. Choose aircraft of yours to send after it.`);
}

world.onPick = (name, add) => {
    if (app.flying.name) return name && app.flying.aim(name);
    if (name && !fleet.aircraft.has(name)) return pickContact(name);
    if (touring) setView('around', name);
    if (name) select([name], add);
    if (name && !add && !world.fromAbove) fly(name);
};

// ---- the menu ----

// Opens the menu for an aircraft, and for all that are chosen if it is one of them. A contact can only be what an order is about.
function openMenu(name, x, y) {
    if (app.flying.name) return;
    if (!name) return menu.close();
    if (touring) setView('around', name);
    if (fleet.aircraft.has(name)) {
        if (!selected.has(name)) select([name]);
        return menu.open(x, y);
    }
    app.target = name;
    for (const [other, row] of contactRows) row.setAttribute('aria-pressed', other === name);
    menu.open(x, y, name);
}
world.onMenu = openMenu;

// In the lists, also with the menu key of the keyboard.
function menuOf(row, name) {
    row.oncontextmenu = e => {
        e.preventDefault();
        openMenu(name, e.clientX || row.getBoundingClientRect().right, e.clientY || row.getBoundingClientRect().top);
    };
}

$('menu_open').onclick = () => {
    const { left, top } = $('panel').getBoundingClientRect();
    menu.open(left - 340, top);
};
$('menu_fly').onclick = () => { const [name] = selected; menu.close(); app.fly(name); };
$('menu_hologram').onclick = () => { const [name] = selected; menu.close(); app.effects.hologram(name); };
$('hologram_open').onclick = () => app.effects.hologram([...selected][0]);
$('menu_look').onclick = () => { const name = menu.contact ?? [...selected][0]; menu.close(); setView('around', name); };

$('remove').onclick = async () => {
    const names = [...selected];
    if (names.length > 1 && $('remove').dataset.sure !== String(names.length)) {
        $('remove').dataset.sure = names.length;
        $('remove').textContent = `Remove all ${names.length}?`;
        setTimeout(() => { $('remove').textContent = 'Remove'; delete $('remove').dataset.sure; }, 4000);
        return;
    }
    menu.close();
    for (const name of names) await fleet.remove(name);
};

const PICKS = { All: () => true, Blue: a => a.team === 'blue', Red: a => a.team === 'red' };
for (const [text, test] of Object.entries(PICKS)) {
    const button = document.createElement('button');
    button.textContent = text;
    button.onclick = () => select([...fleet.aircraft.values()].filter(test).map(a => a.name));
    $('picks').append(button);
}

function addRow(name) {
    const { team, model } = fleet.aircraft.get(name);
    const item = document.createElement('li'), row = document.createElement('button');
    row.dataset.team = team;
    row.innerHTML = '<b></b><span class="num"></span><small></small>';
    row.firstChild.textContent = name;
    row.title = model.name;
    row.onclick = e => select([name], e.ctrlKey || e.metaKey || e.shiftKey);
    row.ondblclick = () => setView('around', name);
    menuOf(row, name);
    item.append(row);
    item.dataset.key = `${{ blue: 0, red: 1 }[team] ?? 2}${name}`;
    const after = [...$('list').children].find(li => li.dataset.key > item.dataset.key);
    $('list').insertBefore(item, after ?? null);
    rows.set(name, row);
}

const contactRows = new Map();

function showContacts() {
    const there = new Map(fleet.others.map(c => [c.name, c]));
    for (const [name, row] of contactRows) {
        if (there.has(name) && row.dataset.team === there.get(name).team) continue;
        row.parentElement.remove();
        contactRows.delete(name);
        world.remove(name);
        if (fleet.aircraft.has(name)) world.add(name); // it turned out to be one that we command
        if (app.target === name && !there.has(name)) app.target = '';
    }
    if (!world.earth && there.size) begin(fleet.others[0]);
    for (const [name, contact] of there) {
        if (contactRows.has(name)) continue;
        const item = document.createElement('li'), row = document.createElement('button');
        row.dataset.team = contact.team;
        row.innerHTML = '<b></b><span class="num"></span><small></small>';
        row.firstChild.textContent = name;
        row.lastChild.textContent = [kindOf(contact), contact.source, contact.marking !== name && contact.marking].filter(Boolean).join(', ');
        row.title = `DIS type ${contact.entityType}`;
        row.setAttribute('aria-pressed', app.target === name);
        row.onclick = () => pickContact(name);
        row.ondblclick = () => setView('around', name);
        menuOf(row, name);
        item.append(row);
        $('others').append(item);
        contactRows.set(name, row);
        world.add(name);
    }
    $('contacts').hidden = !there.size;
    menu.refresh();
}

// ---- instruments ----

const mission = a => {
    const m = a.mission;
    if (!m) return '';
    const parts = [m.phase ? `${m.task}: ${m.phase}` : m.task];
    if (m.chasing && !m.phase.includes(m.chasing)) parts.push(`after ${m.chasing}`);
    if (m.leader) parts.push(`with ${m.leader}`);
    if (m.avoiding) parts.push(`avoiding ${m.avoiding}`);
    return parts.join(', ');
};

const NUMBERS = {
    Speed: i => `${i.speedKt.toFixed(0)} kt`,
    Mach: i => i.mach.toFixed(2),
    Altitude: i => `${i.altitudeFt.toFixed(0)} ft`,
    Climb: i => `${(Math.round(i.verticalFpm / 50) * 50).toFixed(0)} ft/min`,
    Heading: i => `${i.headingDeg.toFixed(0).padStart(3, '0')}°`,
    Load: i => `${i.loadG.toFixed(1)} g`,
    Alpha: i => `${i.angleOfAttackDeg.toFixed(1)}°`,
    Fuel: i => `${i.fuelPercent.toFixed(0)} %`,
};
for (const text of Object.keys(NUMBERS)) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = text;
    $('numbers').append(dt, dd);
}

const moving = parts($('parts'));

function showInstruments() {
    for (const [name, row] of rows) {
        const a = fleet.aircraft.get(name);
        write(row.children[1], `${a.instruments.speedKt.toFixed(0)} kt  ${(a.instruments.altitudeFt / 1000).toFixed(1)}k ft`);
        write(row.children[2], [...troublesOf(a), mission(a)].join(', '));
        row.classList.toggle('broken', Boolean(a.troubles?.length));
    }
    for (const [name, row] of contactRows) {
        const i = fleet.contacts.get(name)?.instruments;
        if (i) write(row.children[1], `${i.speedKt.toFixed(0)} kt  ${(i.altitudeFt / 1000).toFixed(1)}k ft`);
    }
    const a = fleet.aircraft.get([...selected][0]);
    if (!a) return;
    const values = Object.values(NUMBERS);
    [...$('numbers').querySelectorAll('dd')].forEach((dd, i) => write(dd, values[i](a.instruments)));
    write($('task'), selected.size === 1 ? mission(a) : `Orders go to all of them. Instruments: ${a.name}.`);
    showTroubles(selected.size === 1 ? troublesOf(a) : []);
    drawHorizon($('horizon'), a.instruments);
    if ($('moving').open) moving.refresh(a);
}

function showTroubles(list) {
    const box = $('troubles'), key = list.join();
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.hidden = !list.length;
    box.replaceChildren(...list.map(text => Object.assign(document.createElement('li'), { textContent: text })));
}

function write(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

// ---- view ----

function setView(view, name = [...selected][0]) {
    touring = view === 'tour';
    world.glide(1.6);
    if (touring) tour();
    else world.look(view, name);
    for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === (touring ? 'tour' : world.view));
}

// The tour goes round the aircraft by itself and shows where the most is going on.
let touring = false, visits = 0, visited = null;
function tour() {
    if (!touring) return;
    const thrill = a => Math.abs(a.instruments.loadG) + Math.abs(a.instruments.rollDeg) / 60 + (/tail/.test(a.mission?.phase) ? 6 : 0) - (a.name === visited ? 8 : 0) + Math.random();
    const best = [...fleet.aircraft.values()].sort((a, b) => thrill(b) - thrill(a))[0];
    if (best) {
        visited = best.name;
        world.glide(2.4);
        world.look(++visits % 2 ? 'behind' : 'around', visited);
        if (visits % 2 === 0) world.seen = { turn: 360 * Math.random(), tilt: 5 + 30 * Math.random(), away: best.model.category === 'transport' ? 500 : 260 };
        select([visited]);
    }
}
setInterval(tour, 9000);
for (const b of $('views').children) b.onclick = () => setView(b.dataset.view);

// ---- dialogs ----

for (const button of document.querySelectorAll('[data-open]')) {
    button.onclick = () => {
        const dialog = $(button.dataset.open);
        if (dialog.id === 'weather') for (const [key, value] of Object.entries(fleet.weather)) dialog.querySelector(`[name=${key}]`).value = value;
        if (dialog.id === 'spawn') aboutModel();
        if (dialog.id === 'ground') prepareGround();
        if (dialog.id === 'fly') prepareFlight();
        if (dialog.id === 'effects_choice') showEffects();
        if (dialog.id === 'scenario') $('play_stop').disabled = !stopScenario;
        dialog.returnValue = '';
        dialog.showModal();
    };
}

picture(app, $('picture'));
$('more').onclick = e => { if (e.target.closest('button')) $('more').hidePopover(); };

const spawnForm = $('spawn').querySelector('form').elements;

function aboutModel() {
    const model = fleet.models.find(m => m.id === spawnForm.model.value) ?? fleet.models[0];
    if (!model) return;
    $('about').textContent = `${model.category}, ${Math.round(model.minSpeedKt)} to ${Math.round(model.maxSpeedKt)} kt, up to ${Math.round(model.ceilingFt).toLocaleString('en')} ft and ${model.maxLoadG} g${model.aerobatic ? ', aerobatic' : ''}`;
    spawnForm.altitude.value = model.cruiseAltitudeFt;
    let n = 1;
    while (fleet.aircraft.has(`${model.id}_${n}`)) ++n;
    spawnForm.name.value = `${model.id}_${n}`;
}
spawnForm.model.onchange = aboutModel;

$('spawn').onclose = () => {
    if ($('spawn').returnValue !== 'ok') return;
    addAircraft({ model: spawnForm.model.value, name: spawnForm.name.value, count: Number(spawnForm.count.value), team: spawnForm.team.value, heading: Number(spawnForm.heading.value), altitude: Number(spawnForm.altitude.value) });
};

// Puts aircraft in the middle of the view and picks them. Without a name they get the next free ones of their model. Resolves to their names.
async function addAircraft({ model, name, count = 1, team = 'neutral', heading = 90, altitude = fleet.models.find(m => m.id === model).cruiseAltitudeFt }) {
    const at = world.centre, names = [], numbered = !name || count > 1, stem = (name ?? model).replace(/_\d+$/, '');
    let number = Number(name?.match(/_(\d+)$/)?.[1] ?? 1);
    for (let i = 0; i < count; ++i, ++number) {
        while (!name && fleet.aircraft.has(`${stem}_${number}`)) ++number;
        const its = numbered ? `${stem}_${number}` : name;
        // Several of them start side by side.
        const metres = i * 250, angle = ((heading + 90) * Math.PI) / 180;
        const reply = await fleet.spawn({
            name: its, model, team, headingDeg: heading, altitudeFt: altitude,
            latitudeDeg: at.lat + (Math.cos(angle) * metres) / 111320,
            longitudeDeg: at.lon + (Math.sin(angle) * metres) / (111320 * Math.cos((at.lat * Math.PI) / 180)),
        });
        if (reply.accepted) names.push(its);
        else tell('Fleet', reply.message);
    }
    await fleet.until(() => names.every(n => fleet.aircraft.has(n)), 5).catch(() => {});
    const there = names.filter(n => fleet.aircraft.has(n));
    select(there);
    return there;
}

$('weather').onclose = async () => {
    if ($('weather').returnValue !== 'ok') return;
    const f = $('weather').querySelector('form').elements;
    const reply = await fleet.setWeather({ windFromDeg: Number(f.windFromDeg.value), windKt: Number(f.windKt.value), turbulence: Number(f.turbulence.value) });
    tell('Weather', reply.message);
};

// ---- the ground ----

const groundForm = $('ground').querySelector('form').elements;
const GROUNDS = {
    relief: 'Heights from files on this computer, and from the internet for what they lack. Without either, land and sea without relief.',
    tiles: 'Any 3D Tiles, such as those that Iris shows. They need an address: a web server on this computer, which lets other pages read its files (CORS).',
    online: 'Satellite pictures and heights of the whole earth. The token is free with an account at ion.cesium.com. Without internet, your own tiles are shown if you have given their address.',
};

function aboutGround() {
    const source = groundForm.source.value;
    groundForm.tiles.closest('label').hidden = source === 'relief';
    groundForm.token.closest('label').hidden = source !== 'online';
    groundForm.tiles.required = source === 'tiles';
    groundForm.token.required = source === 'online';
    $('ground_about').textContent = GROUNDS[source];
    aboutFiles();
}
// Which heights are on this computer, or where to get some.
const HEIGHTS = 'https://github.com/Sanmopre/sen-jsbsim/releases/tag/heights-1';
function aboutFiles() {
    const { files, folder } = world.stored, about = $('ground_files');
    about.hidden = groundForm.source.value !== 'relief';
    const link = Object.assign(document.createElement('a'), { href: HEIGHTS, target: '_blank', rel: 'noopener', textContent: 'Spain and Portugal in full detail, with the rest of the world coarsely' });
    if (files.length) about.replaceChildren(`On this computer: ${files.map(name => name.replace(/\.pmtiles$/, '')).join(', ')}.`);
    else about.replaceChildren('On this computer: none. Download ', link, `, and put the file into the folder “${folder || 'heights'}” of the fleet.`);
}
groundForm.source.onchange = aboutGround;

// What the chart shows, at once.
$('layers').append(...Object.entries(LAYERS).map(([key, text]) => {
    const label = document.createElement('label'), box = Object.assign(document.createElement('input'), { type: 'checkbox', name: `layer_${key}`, checked: layers[key] });
    box.onchange = () => setLayer(key, box.checked);
    label.append(text, ' ', box);
    return label;
}));

// ---- effects ----

for (const key of ['on', ...Object.keys(EFFECTS)]) {
    const label = document.createElement('label'), box = Object.assign(document.createElement('input'), { type: 'checkbox', name: `effect_${key}` });
    box.onchange = () => { app.effects.set({ [key]: box.checked }); showEffects(); };
    label.append(EFFECTS[key] ?? 'Effects', ' ', box);
    $(key === 'on' ? 'effects_on' : 'effects_list').append(label);
}
function showEffects() {
    for (const box of $('effects_choice').querySelectorAll('input')) box.checked = app.effects.has(box.name.slice(7));
    $('effects_list').inert = !app.effects.on;
}

function prepareGround() {
    for (const key of ['source', 'tiles', 'token']) groundForm[key].value = choice[key];
    aboutGround();
}

async function showGround() {
    const problem = await world.ground.use(choice);
    if (problem) tell('Ground', problem);
}
world.stored.onChange = () => {
    world.ground.renew();
    if (world.ground.source !== 'online') showGround();
    aboutFiles();
};
$('ground').onclose = () => {
    if ($('ground').returnValue !== 'ok') return;
    setChoice({ source: groundForm.source.value, tiles: groundForm.tiles.value.trim(), token: groundForm.token.value.trim() });
    showGround();
};
$('credit').append(world.credits);

$('blast').onclick = () => app.place('Click on the ground to set off an explosion there. It harms nobody.', async ([at]) => {
    app.stopPlacing();
    const reply = await fleet.detonate(at.lat, at.lon, world.heightAt(at) / 0.3048);
    if (!reply.accepted) tell('Explosion', reply.message);
});

// What lies under the mouse.
let mouse = null;
$('view').addEventListener('pointermove', e => { mouse = e.pointerType === 'touch' ? null : [e.clientX, e.clientY]; });
$('view').addEventListener('pointerleave', () => { mouse = null; });
setInterval(() => {
    const at = mouse && !app.paused && world.chart.read(...mouse), { feet } = world.chart;
    write($('read_place'), at ? at.place : '');
    write($('read_height'), at ? at.height : '');
    write($('read_from'), at ? at.from : '');
    write($('read_lines'), feet ? `Lines every ${feet} ft` : '');
    write($('read_clock'), `${new Date().toISOString().slice(11, 19)} Z`);
}, 250);

// ---- cameras for Iris ----

const cameras = new CameraPanel(app, $('camera_box'));
function showCameras(on) {
    app.stopPlacing();
    cameras.shown = on;
    $('panel').hidden = on;
    $('cameras_open').setAttribute('aria-pressed', on);
}
$('cameras_open').onclick = () => showCameras(!cameras.shown);
$('cameras_close').onclick = () => showCameras(false);

// ---- scenario ----

let stopScenario = null;
$('play_which').replaceChildren(...Object.entries(SCENARIOS).map(([id, s]) => new Option(s.title, id)));
$('play_which').onchange = () => { $('play_about').textContent = SCENARIOS[$('play_which').value].about; };
$('play_which').onchange();

$('scenario').onclose = async () => {
    const choice = $('scenario').returnValue;
    if (choice === 'cancel' || !choice) return;
    app.flying.leave();
    stopScenario?.();
    if (choice === 'stop') return;
    await playScenario(SCENARIOS[$('play_which').value]);
};

async function playScenario(scenario, options) {
    let stopped = false, timer;
    const stop = stopScenario = () => { stopped = true; clearTimeout(timer); app.hint(); if (stopScenario === stop) stopScenario = null; };
    // After a stop the promise never settles, so the scenario just ends there.
    const pause = seconds => new Promise(resolve => { if (!stopped) timer = setTimeout(resolve, seconds * 1000); });
    let first = true;
    const teams = () => {
        if (touring || app.flying.name || stopped) return;
        const names = [...fleet.aircraft.values()].filter(a => a.team !== 'neutral').map(a => a.name);
        if (!first) world.glide(2.5);
        world.frame(names, 35);
        if (first && names.length) app.effects.dive();
        first = first && !names.length;
    };
    const say = text => {
        if (stopped) return;
        app.hint(text);
        tell('Scenario', text);
        setTimeout(teams, 500); // look at both sides, unless the tour is on
    };
    try {
        const refused = await scenario.play(fleet, say, pause, options);
        for (const text of refused) console.log('refused', text);
        setTimeout(stop, 8000);
    } catch (error) {
        stop();
        tell('Scenario', error.message);
    }
}

// ---- flying ----

const flyForm = $('fly').querySelector('form').elements;

// Gives the stick of an aircraft that is there to the person.
app.fly = name => {
    if (!fleet.aircraft.has(name) || name === app.flying.name) return;
    if (touring) setView('around', null);
    select([name]);
    app.flying.enter(name);
};

function prepareFlight() {
    flyForm.invert.checked = taste.invert;
    listFlights([...selected][0]);
    aboutPad();
}

// Everybody who is there now, while the dialog is open.
function listFlights(chosen = flyForm.name.value) {
    const all = [...fleet.aircraft.values()];
    if (all.map(a => a.name).join() !== [...flyForm.name.options].map(o => o.value).join())
        flyForm.name.replaceChildren(...all.map(a => new Option(`${a.name}, ${a.model.name}`, a.name)));
    if (fleet.aircraft.has(chosen)) flyForm.name.value = chosen;
    flyForm.go.disabled = !all.length;
    write($('fly_about'), all.length ? 'You take it over where it is, whatever it is doing.' : 'There is no aircraft. Add one, or play a scenario.');
}

// Browsers only tell about a gamepad after a button of it was pressed.
function aboutPad() {
    const pad = gamepad(), joystick = pad && pad.mapping !== 'standard';
    write($('fly_pad'), pad ? `Connected: ${pad.id}${joystick ? '. Trigger: bullets, button 2: missile, 3: flares, 4: next rival, 5: speed brakes, 6: look at the rival.' : ''}` : 'No gamepad yet. Plug it in and press a button on it.');
    $('fly_axes').hidden = !joystick;
    if (joystick && flyForm.rudderAxis.options.length !== pad.axes.length - 1) {
        for (const key of ['rudderAxis', 'throttleAxis']) {
            flyForm[key].replaceChildren(new Option('None', -1), ...pad.axes.slice(2).map((_, i) => new Option('', i + 2)));
            flyForm[key].value = taste[key] < pad.axes.length ? taste[key] : -1;
        }
    }
    // With its position now, so that one finds out by moving it which is which.
    if (joystick) for (const key of ['rudderAxis', 'throttleAxis']) for (const o of flyForm[key].options) if (o.value > 0) write(o, `Axis ${o.value}: ${pad.axes[o.value].toFixed(1)}`);
}
setInterval(() => { if ($('fly').open) listFlights(), aboutPad(); }, 200);
flyForm.invert.onchange = () => setTaste({ invert: flyForm.invert.checked });
for (const key of ['rudderAxis', 'throttleAxis']) flyForm[key].onchange = () => setTaste({ [key]: Number(flyForm[key].value) });

$('fly').onclose = () => { if ($('fly').returnValue === 'ok') app.fly(flyForm.name.value); };

app.flying.onLeave = (name, gone) => {
    if (!gone) return setView('behind', name);
    if (fleet.recorder.state === 'playing') return;
    app.flash(`${name} is gone. Take over another one whenever you like.`, 8);
};
$('give_back').onclick = () => app.flying.leave();

// ---- recordings ----

const clockText = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function showRecorder() {
    const { state, seconds, length } = fleet.recorder, recording = state === 'recording', playing = state === 'playing';
    write($('record'), recording ? `Stop ${clockText(seconds)}` : 'Record');
    write($('replay'), playing ? `Stop ${clockText(Math.min(seconds, length))} / ${clockText(length)}` : 'Play recording');
}

async function useRecorder(what) {
    try {
        const reply = await what();
        if (!reply.accepted) tell('Recording', reply.message);
        return reply;
    } catch (error) {
        tell('Recording', error.message);
        return { accepted: false, message: error.message };
    }
}

$('record').onclick = () => useRecorder(() => (fleet.recorder.state === 'recording' ? fleet.stopRecorder() : fleet.record()));

const pathInput = $('recording').querySelector('[name=path]');
$('replay').onclick = () => {
    if (fleet.recorder.state === 'playing') return useRecorder(() => fleet.stopRecorder());
    $('recordings').replaceChildren(...fleet.recorder.recordings.map(path => new Option(path)));
    pathInput.value ||= fleet.recorder.path || fleet.recorder.recordings[0] || '';
    $('replay_problem').textContent = '';
    $('recording').showModal();
    pathInput.select();
};
$('replay_cancel').onclick = () => $('recording').close();
// The dialog stays open until the recording plays, so that a wrong path can be put right.
$('recording').querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const reply = await useRecorder(() => fleet.play(pathInput.value));
    $('replay_problem').textContent = reply.accepted ? '' : reply.message;
    if (reply.accepted) $('recording').close();
};

function recorderChanged() {
    const { state, path } = fleet.recorder, playing = state === 'playing';
    $('record').setAttribute('aria-pressed', state === 'recording');
    // What runs can be stopped at the top; otherwise both are in the menu.
    $(state === 'recording' ? 'busy' : 'more').append($('record'));
    $(playing ? 'busy' : 'more').append($('replay'));
    $('record').disabled = playing;
    $('replay').setAttribute('aria-pressed', playing);
    $('replay').disabled = state === 'recording';
    if (state === 'recording') pathInput.value = path;
    // Nobody in a recording can be given orders.
    $('choices').inert = $('orders').inert = $('menu_fly').disabled = $('remove').disabled = $('blast').disabled = playing;
    for (const button of document.querySelectorAll('[data-open]')) button.disabled = playing;
    if (playing) {
        stopScenario?.();
        app.stopPlacing();
        app.hint(`Playing ${path.split(/[\\/]/).at(-1)}`);
        // Without aircraft of ours in it, the view goes to whoever else is.
        fleet.until(() => fleet.aircraft.size || fleet.others.length || fleet.recorder.state !== 'playing').then(() => {
            if (fleet.recorder.state !== 'playing' || fleet.aircraft.size) return;
            begin(fleet.others[0]);
            setTimeout(() => world.frame(fleet.others.map(c => c.name)), 300);
        }, () => {});
    } else if (recorderChanged.playing) app.hint();
    recorderChanged.playing = playing;
    showRecorder();
}
fleet.addEventListener('recorder', recorderChanged);

// ---- news and commander ----

function tell(name, text) {
    const item = document.createElement('li'), time = document.createElement('time'), who = document.createElement('b');
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    who.textContent = `${name} `;
    item.dataset.team = fleet.aircraft.get(name)?.team ?? 'neutral';
    item.append(time, who, text);
    append($('news'), item, 200);
    heard('news');
}

// The news and the radio share one place. A dot tells that there is something new in the other one.
function showFeed(which) {
    for (const button of $('feeds').children) {
        const on = button.dataset.feed === which;
        button.setAttribute('aria-pressed', on);
        if (on) button.classList.remove('new');
        $(button.dataset.feed).hidden = !on;
    }
    $(which).scrollTop = $(which).scrollHeight;
}
for (const button of $('feeds').children) button.onclick = () => showFeed(button.dataset.feed);

function heard(which) {
    if ($(which).hidden) $('feeds').querySelector(`[data-feed=${which}]`).classList.add('new');
}

function append(list, item, most) {
    const end = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    list.append(item);
    while (list.children.length > most) list.firstChild.remove();
    if (end) list.scrollTop = list.scrollHeight;
}

const NOTES = / \((?:picked on the page|your name): [^()]*\)$/; // that the commander gets with an order

function showTalk() {
    write($('commander'), fleet.online ? fleet.commander : 'short orders only');
    const lines = fleet.conversation, key = JSON.stringify(lines);
    if (key === showTalk.last) return;
    const yours = lines.filter(l => l.from === 'you').length;
    if (showTalk.last && yours > showTalk.yours) showFeed('talk'); // somebody gives an order
    else if (lines.length) heard('talk');
    Object.assign(showTalk, { last: key, yours });
    radio.follow(lines);
    const open = new Set(lines.map(l => l.order));
    for (const l of lines) if (l.finished) open.delete(l.order);
    $('talk').replaceChildren(...lines.map((line, i) => {
        const item = document.createElement('li');
        item.className = ['you', 'commander'].includes(line.from) ? line.from : 'pilot';
        if (item.className === 'pilot') {
            const who = document.createElement('b');
            who.textContent = `${line.from} `;
            item.append(who);
        }
        item.append(line.from === 'you' ? line.text.replace(NOTES, '') : line.text);
        if (open.has(line.order) && !lines.slice(i + 1).some(l => l.order === line.order)) item.classList.add('busy');
        return item;
    }));
    $('talk').scrollTop = $('talk').scrollHeight;
}

const radio = new Radio(app, $, tell);

$('speak').onsubmit = async e => {
    e.preventDefault();
    const input = $('speak').elements.text, text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (!await radio.send([text])) input.value = text;
};

// ---- the life of the page ----

// Moves the scene to where somebody is.
function begin({ instruments: { latitudeDeg, longitudeDeg } }) {
    world.begin(latitudeDeg, longitudeDeg);
    for (const contact of contactRows.keys()) { world.remove(contact); world.add(contact); }
}

fleet.addEventListener('added', ({ detail: name }) => {
    if (fleet.aircraft.size === 1) {
        begin(fleet.aircraft.get(name));
        // The others follow at once; wait for them before pointing the camera.
        setTimeout(() => { if (!stopScenario && !app.flying.name) { world.frame([...fleet.aircraft.keys()]); setView(world.view, null); app.effects.dive(); } }, 300);
    }
    if (contactRows.has(name)) showContacts();
    else world.add(name);
    addRow(name);
    showSelection();
});
for (const event of ['contactAdded', 'contactRemoved', 'contactChanged']) fleet.addEventListener(event, showContacts);
fleet.addEventListener('removed', ({ detail: name }) => {
    world.remove(name);
    rows.get(name)?.parentElement.remove();
    rows.delete(name);
    selected.delete(name);
    showSelection();
});
fleet.addEventListener('news', ({ detail: { name, text } }) => tell(name, text));
fleet.addEventListener('detonated', ({ detail: [lat, lon, altitudeFt, size, text] }) => {
    world.explode({ lat, lon, alt: altitudeFt * 0.3048, size });
    if (text) tell('Explosion', text);
});
fleet.addEventListener('control', () => {
    if (spawnForm.model.options.length !== fleet.models.length) {
        spawnForm.model.replaceChildren(...fleet.models.map(m => new Option(m.name, m.id)));
    }
    showTalk();
});
fleet.addEventListener('disconnected', () => {
    $('link').className = 'lost';
    $('link').textContent = 'No connection. Trying again';
    // A fresh page is the simplest way to a clean state.
    const again = () => fetch(location.href, { cache: 'no-store' }).then(r => (r.ok ? location.reload() : setTimeout(again, 2000)), () => setTimeout(again, 2000));
    setTimeout(again, 1500);
});

setInterval(() => {
    if (!fleet.connected) return;
    showInstruments();
    showRecorder();
    const { windKt, windFromDeg } = fleet.weather;
    write($('link'), `${fleet.aircraft.size} aircraft, wind ${windKt ? `${Math.round(windFromDeg)}° ${Math.round(windKt)} kt` : 'calm'}${fleet.terrain.connected ? ', ground from Iris' : ''}`);
}, 100);

world.chart.load(new URL('../data/places.json', import.meta.url), new URL('../data/navigation.json.gz', import.meta.url))
    .catch(error => tell('Chart', `airports and beacons are missing: ${error.message}`));
if (choice.source !== 'relief') showGround();
(function frame(now) {
    if (!app.paused) world.draw(now);
    document.body.classList.toggle('plain', world.plain);
    // Without a graphics card a picture takes so long that the next one is due at once. The messages and the stick need their turn too.
    if (world.rest) setTimeout(() => requestAnimationFrame(frame), world.rest);
    else requestAnimationFrame(frame);
})(0);

globalThis.fleetPage = { ...app, app, menu, cameras, radio, select, setView, playScenario: (options, which = 'huelva') => playScenario(SCENARIOS[which], options) };
fleet.connect().then(() => {
    fleet.watchCameras().catch(error => tell('Cameras', `there is no cameraManager: ${error.message}`));
}).catch(error => {
    $('link').className = 'lost';
    $('link').textContent = error.message;
    setTimeout(() => location.reload(), 3000);
});
