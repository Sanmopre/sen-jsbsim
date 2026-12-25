// Everything that an aircraft can be told to do, for the menu. Each order has a `title`, and show(app, box) that fills `box` with
// what else it needs and may return { renew() } for when somebody comes or goes.
import { EXERCISES, FAILURES, FIGURES, FORMATIONS, SEARCHES, SMOKES, TACTICS, places } from './catalog.js';
import { RIVALS, fill, form, number, options, otherSide, others, pointPicker, side as sideOf } from './forms.js';
import { display, team } from './team_orders.js';

const SIDES = { shortest: 'Shortest way', left: 'Left', right: 'Right' };
const GENTLE = ['lazyEight', 'chandelle'];

const first = app => app.fleet.aircraft.get(app.names()[0]);
const each = (entries, make) => Object.fromEntries(Object.entries(entries).map(([id, text]) => [id, make(id, text)]));
// An order that needs nothing else, only a button.
const plain = (title, text, method, args, note = '') => ({
    title, show: (app, box) => { form(box, `${note && `<p class="note">${note}</p>`}<button>${text}</button>`, () => app.order(method, args)); },
});

// The combo boxes of the menu: { its name: { a heading in it, or '': { id: order } } }. An order may also have `off`, why these
// aircraft cannot do it, and `whom`, when it is about somebody else.
export function orders(app) {
    const aircraft = app.names().map(n => app.fleet.aircraft.get(n)).filter(Boolean);
    const able = aircraft.some(a => a.model.aerobatic), light = aircraft.length > 0 && aircraft.every(a => ['light', 'glider'].includes(a.model.category));
    return {
        Fly: {
            '': {
                heading: { title: 'Turn', show: heading }, altitude: { title: 'Climb or descend', show: altitude }, speed: { title: 'Speed', show: speed },
                level: plain('Level off', 'Level off and drop the task', 'levelOff'),
            },
            Effects: { flares: { title: 'Flares', show: flares }, bullets: { title: 'Bullets', show: bullets } },
            ...(light && { Glider: {
                tow: plain('Tow a glider', 'Tow a glider', 'towGlider', [], 'The glider comes once the aircraft flies slowly and straight.'),
                release: plain('Let go of the rope', 'Let go of the rope', 'releaseRope'),
            } }),
        },
        'Go to': { '': {
            route: { title: 'Route', show: route }, circle: { title: 'Circle a point', show: circle }, hold: { title: 'Holding pattern', show: holding },
            search: { title: 'Search an area', show: search }, arrive: { title: 'Be there on time', show: appointment }, line: { title: 'Line in the sky', show: drawnLine },
        } },
        Aerobatics: {
            '': {
                ...each(FIGURES, (id, title) => ({ title, off: able || GENTLE.includes(id) ? '' : 'not with this model', show: (app, box) => figure(app, box, id) })),
                several: { title: 'Several in a row', off: able ? '' : 'not with this model', show: figures },
            },
            'What test pilots do': each(EXERCISES, (id, title) => plain(title, 'Fly it', 'flyExercise', [id])),
        },
        Formation: { '': each(FORMATIONS, id => ({ title: id, whom: true, show: (app, box) => formation(app, box, id) })) },
        'Chase, fight': {
            '': {
                chase: { title: 'Chase', whom: true, show: chase }, mockFight: { title: 'Mock fight', whom: true, show: (app, box) => fight(app, box, 'mockFight') },
                evade: { title: 'Shake them off', whom: true, show: (app, box) => fight(app, box, 'evade') }, missile: { title: 'Missile', whom: true, show: missile },
            },
            'One tactic': each(TACTICS, (id, title) => ({ title, whom: true, show: (app, box) => tactic(app, box, id) })),
        },
        Team: { '': team(app) },
        Failures: { '': {
            ...each(FAILURES, (id, { name }) => ({ title: name, off: aircraft.some(a => canFail(a, id)) ? '' : 'not with this model', show: (app, box) => failure(app, box, id) })),
            chance: plain('Something at random', 'Break something', 'fail', name => anyFailure(app.fleet.aircraft.get(name)), 'Each aircraft gets a failure of its own.'),
            repair: plain('Repair', 'Repair everything', 'repair', [], 'Everything works again, and the fuel that leaked out is back.'),
        } },
        Display: { '': display(app), Smoke: each(SMOKES, (id, title) => ({ ...plain(id === 'off' ? title : `${title} smoke`, id === 'off' ? 'Stop the smoke' : 'Let it out', 'setSmoke', [id]) })) },
    };
}

const canFail = ({ model }, id) => model.failures?.includes(id);

// One of those that it does not have yet.
function anyFailure({ model, troubles = [] }) {
    const left = (model.failures ?? []).filter(id => FAILURES[id].engine || !troubles.some(t => t.failure === id));
    return [left[Math.floor(Math.random() * left.length)] ?? 'engineFailure', 0];
}

function failure(app, box, id) {
    const { note, engine } = FAILURES[id], able = () => app.names().filter(n => canFail(app.fleet.aircraft.get(n), id));
    const most = engine ? Math.max(...able().map(n => app.fleet.aircraft.get(n).model.engines)) : 1;
    const engines = { 0: 'The first that runs', ...Object.fromEntries(Array.from({ length: most }, (_, i) => [i + 1, `Engine ${i + 1}`])) };
    form(box, `<p class="note">${note}</p>
        <div class="row">${most > 1 ? `<label>Which <select name="engine">${options(engines)}</select></label>` : ''}<button>Break it</button></div>`,
    e => app.order('fail', [id, Number(e.engine?.value ?? 0)], able()));
}

function heading(app, box) {
    const { mission, instruments } = first(app);
    form(box, `
        <div class="row"><label>Heading, ° <input name="heading" type="number" min="0" max="360" required></label>
            <label>Turn <select name="side">${options(SIDES)}</select></label></div>
        <div class="row"><button>Turn</button><button value="hard" title="As tight as the aircraft can">Hard turn</button></div>`,
    (e, button) => (button?.value === 'hard'
        ? app.order('hardTurn', name => [number(e.heading), e.side.value, app.fleet.aircraft.get(name).model.maxLoadG])
        : app.order('flyHeading', [number(e.heading), e.side.value])))
        .elements.heading.value = Math.round(mission?.targetHeadingDeg >= 0 ? mission.targetHeadingDeg : instruments.headingDeg);
}

function altitude(app, box) {
    form(box, `
        <label>Altitude, ft <input name="v" type="number" step="100" min="500" required></label>
        <div class="row"><button>Climb or descend</button><button value="best" title="At full power and the best speed for it">Best climb</button></div>`,
    (e, button) => app.order(button?.value === 'best' ? 'climbBest' : 'setAltitude', [number(e.v)]))
        .elements.v.value = Math.round((first(app).mission?.targetAltitudeFt ?? first(app).instruments.altitudeFt) / 100) * 100;
}

function speed(app, box) {
    form(box, '<div class="row"><label>Speed, kt <input name="v" type="number" min="50" required></label><button>Set speed</button></div>', e => app.order('setSpeed', [number(e.v)]))
        .elements.v.value = Math.round((first(app).mission?.targetSpeedKt ?? first(app).instruments.speedKt) / 10) * 10;
}

function flares(app, box) {
    form(box, '<div class="row"><label>How many <input name="v" type="number" min="1" max="20" value="6" required></label><button>Drop flares</button></div>', e => app.order('dropFlares', [number(e.v)]));
}

function bullets(app, box) {
    form(box, '<div class="row"><label>How many <input name="v" type="number" min="1" max="50" value="20" required></label><button>Fire bullets</button></div>', e => app.order('fireBullets', [number(e.v)]));
}

function route(app, box) {
    let points = [];
    const f = form(box, `
        <p class="note">Mark points on the ground, in any view.</p>
        <div class="row"><button type="button" class="mark">Mark points</button><button type="button" class="clear quiet">Clear</button></div>
        <div class="row"><label>Altitude, ft <input name="altitude" type="number" step="500" placeholder="keep"></label>
            <label>Speed, kt <input name="speed" type="number" step="10" placeholder="keep"></label></div>
        <div class="row"><label class="check"><input name="repeat" type="checkbox"> Repeat</label><button class="go" disabled>Fly the route</button></div>`,
    e => {
        const list = points.map(p => ({ latitudeDeg: p.lat, longitudeDeg: p.lon, altitudeFt: number(e.altitude), speedKt: number(e.speed) }));
        return app.order('flyRoute', [list, e.repeat.checked]);
    });
    const show = list => {
        points = list;
        f.querySelector('.go').disabled = !points.length;
    };
    const clear = () => { app.stopPlacing(); show([]); };
    f.querySelector('.mark').onclick = () => app.place('Click on the ground to mark points, then fly the route.', show);
    f.querySelector('.clear').onclick = clear;
}

function circle(app, box) {
    const f = form(box, `
        <div class="row"><button type="button" class="mark">Mark the point</button><label>Radius, km <input name="radius" type="number" min="1" max="100" value="8"></label></div>
        <div class="row"><label>Way round <select name="way"><option value="1">Clockwise</option><option value="">Anticlockwise</option></select></label><button class="go" disabled>Circle there</button></div>`,
    e => {
        const { lat, lon } = middle.at;
        return app.order('orbit', [lat, lon, number(e.radius, 8), Boolean(e.way.value)]);
    });
    const middle = pointPicker(app, f.querySelector('.mark'), 'Click on the point to circle.', () => { f.querySelector('.go').disabled = !middle.at; });
}

function holding(app, box) {
    const f = form(box, `<div class="row"><button type="button" class="mark">Mark the point</button><label>Inbound, ° <input name="inbound" type="number" min="0" max="360" value="0"></label>
            <label>Legs, km <input name="leg" type="number" min="1" max="200" value="8"></label></div>
        <div class="row"><label>Turns <select name="side"><option value="right">Right</option><option value="left">Left</option></select></label><button class="go" disabled>Hold there</button></div>`,
    e => {
        const { lat, lon } = fix.at;
        return app.order('holdOver', [lat, lon, number(e.inbound), number(e.leg, 8), e.side.value]);
    });
    const fix = pointPicker(app, f.querySelector('.mark'), 'Click on the point to hold over.', () => { f.querySelector('.go').disabled = !fix.at; });
}

function search(app, box) {
    const f = form(box, `<div class="row"><button type="button" class="mark">Mark the middle</button><label>Pattern <select name="pattern">${options(SEARCHES)}</select></label></div>
        <div class="row"><label>Width, km <input name="size" type="number" min="2" max="300" value="20"></label>
            <label>Between lines, km <input name="spacing" type="number" min="0.2" step="0.1" value="4"></label>
            <label>First line, ° <input name="heading" type="number" min="0" max="360" value="0"></label></div>
        <button class="go" disabled>Search</button>`,
    e => {
        const { lat, lon } = middle.at;
        return app.order('searchArea', [e.pattern.value, lat, lon, number(e.heading), number(e.size, 20), number(e.spacing, 4)]);
    });
    const middle = pointPicker(app, f.querySelector('.mark'), 'Click on the middle of the area.', () => { f.querySelector('.go').disabled = !middle.at; });
}

function appointment(app, box) {
    const f = form(box, `<div class="row"><button type="button" class="mark">Mark the point</button><label>In, s <input name="seconds" type="number" min="10" max="7200" value="300"></label><button class="go" disabled>Arrive then</button></div>`,
    e => {
        const { lat, lon } = point.at;
        return app.order('arriveAt', [lat, lon, number(e.seconds, 300)]);
    });
    const point = pointPicker(app, f.querySelector('.mark'), 'Click on the point to be over.', () => { f.querySelector('.go').disabled = !point.at; });
}

// A line in space: its way is drawn on the ground, and its heights in a picture of its side.
function drawnLine(app, box) {
    let points = [], heights = [];
    const now = Math.round(first(app).instruments.altitudeFt / 100) * 100;
    const f = form(box, `<p class="note">Mark its way on the ground, then drag the points below up and down.</p>
        <svg class="profile" viewBox="0 0 300 110" role="img" aria-label="Heights of the line"></svg>
        <div class="row"><button type="button" class="mark">Draw</button><button type="button" class="clear quiet">Clear</button><button class="go" disabled>Follow the line</button></div>`,
    () => app.order('flyLine', [points.map((p, i) => ({ latitudeDeg: p.lat, longitudeDeg: p.lon, altitudeFt: heights[i], speedKt: 0 }))]));
    const svg = f.querySelector('svg'), RANGE = 10000; // ft shown, around the height of the aircraft
    const low = Math.max(0, now - RANGE / 2);
    const x = i => 15 + (270 * i) / Math.max(1, points.length - 1), y = feet => 100 - (90 * (feet - low)) / RANGE;
    const show = () => {
        f.querySelector('.go').disabled = points.length < 2;
        const at = points.map((_, i) => `${x(i)},${y(heights[i])}`).join(' ');
        svg.innerHTML = `<polyline points="${at}"/>${points.map((_, i) => `<circle r="7" data-i="${i}" cx="${x(i)}" cy="${y(heights[i])}"/>`).join('')}
            <text x="2" y="10">${(low + RANGE).toLocaleString('en')} ft</text><text x="2" y="108">${low.toLocaleString('en')} ft</text>`;
    };
    const clear = () => { app.stopPlacing(); points = []; heights = []; show(); };
    svg.onpointerdown = e => {
        const i = e.target.dataset.i;
        if (i === undefined) return;
        svg.setPointerCapture(e.pointerId);
        svg.onpointermove = move => {
            const { top, height } = svg.getBoundingClientRect(), at = ((move.clientY - top) / height) * 110;
            heights[i] = Math.round(Math.max(low, Math.min(low + RANGE, low + ((100 - at) / 90) * RANGE)) / 100) * 100;
            show();
        };
        svg.onpointerup = svg.onpointercancel = () => { svg.onpointermove = null; };
    };
    f.querySelector('.mark').onclick = () => app.place('Click on the ground along the way of the line.', list => {
        points = list;
        while (heights.length < list.length) heights.push(heights.at(-1) ?? Math.max(now, 1000));
        show();
    });
    f.querySelector('.clear').onclick = clear;
    show();
}

const LEFT_RIGHT = '<label>Roll to <select name="side"><option value="left">Left</option><option value="right">Right</option></select></label>';

function figure(app, box, id) {
    form(box, `<div class="row">${LEFT_RIGHT}<button>Fly it</button></div>`, e => app.order('flyFigure', [id, e.side.value]));
}

function figures(app, box) {
    const sequence = [];
    const f = form(box, `
        <div class="row"><label>Figure <select name="next">${options(FIGURES)}</select></label><button type="button" class="add">Add</button></div>
        <p class="note sequence"></p>
        <div class="row">${LEFT_RIGHT}<button type="button" class="undo quiet">Undo</button><button class="go">Fly them</button></div>`,
    e => app.order('flyFigures', [sequence, e.side.value]));
    const show = () => {
        f.querySelector('.sequence').textContent = sequence.map(id => FIGURES[id]).join(', ') || 'Add up to 12 figures.';
        f.querySelector('.go').disabled = f.querySelector('.undo').disabled = !sequence.length;
        f.querySelector('.add').disabled = sequence.length >= 12;
    };
    f.querySelector('.add').onclick = () => { sequence.push(f.elements.next.value); show(); };
    f.querySelector('.undo').onclick = () => { sequence.pop(); show(); };
    show();
}

function formation(app, box, shape) {
    const names = app.names(), together = names.length > 1;
    const f = form(box, `
        <div class="row"><label>Leader <select name="leader"></select></label>
            <label>Spacing, m <input name="space" type="number" min="15" max="2000" value="60"></label></div>
        <div class="row"><label class="check"><input name="flights" type="checkbox"> In flights of four</label><button>Join up</button></div>
        <p class="note">${together ? 'The others take their places around the leader.' : 'Choose several aircraft to form up a whole group at once.'}</p>`,
    e => {
        const leader = e.leader.value, followers = app.names().filter(n => n !== leader);
        const list = new Map(places(leader, followers, shape, number(e.space, 60), e.flights.checked).map(([name, ...rest]) => [name, rest]));
        return app.order('joinFormation', name => list.get(name), followers);
    });
    const renew = () => {
        fill(f.elements.leader, together ? names.map(n => app.fleet.aircraft.get(n)).filter(Boolean).concat(app.fleet.others) : others(app), app);
        f.querySelector('button').disabled = !f.elements.leader.options.length;
    };
    renew();
    return { renew };
}

// A form with somebody to choose, `target`, that cannot be sent while there is nobody.
function about(app, box, label, html, submit) {
    const f = form(box, `<label>${label} <select name="target"></select></label>${html}`, submit);
    const renew = () => {
        fill(f.elements.target, others(app), app);
        for (const b of f.querySelectorAll('button')) b.disabled = !f.elements.target.options.length;
    };
    renew();
    return { renew };
}

const chase = (app, box) => about(app, box, 'Get behind', `
    <div class="row"><label>Distance, m <input name="distance" type="number" min="100" max="5000" value="300"></label><button>Chase</button></div>
    <p class="note">What is too slow to stay behind, such as a vehicle or a ship, gets circled over.</p>`,
e => app.order('chase', [e.target.value, number(e.distance, 300)]));

const missile = (app, box) => about(app, box, 'After', `
    <p class="note">It follows the target and explodes there. It is only for show and harms nobody.</p><button>Fire missile</button>`,
e => app.order('fireMissile', [e.target.value]));

const tactic = (app, box, id) => about(app, box, 'Against', '<button>Fly it</button>', e => app.order('useTactic', [id, e.target.value]));

function fight(app, box, method) {
    const f = form(box, `<label>Rivals <select name="rivals"></select></label>
        ${method === 'mockFight' ? '<p class="note">Each pilot tries to get behind a rival and stay there. It is a contest of flying only. Vehicles and ships get low passes.</p>' : ''}
        <button>${method === 'mockFight' ? 'Start the mock fight' : 'Shake them off'}</button>`,
    e => {
        const { value, selectedOptions: [chosen] } = e.rivals, list = chosen.dataset.one ? [value] : sideOf(app, value);
        if (list.length) return app.order(method, [list]);
        return [{ accepted: false, message: 'There is nobody else on that side.' }];
    });
    const { rivals } = f.elements;
    // Whole sides, and then everybody one by one.
    const renew = () => {
        const before = rivals.selectedOptions[0], one = before ? before.dataset.one : app.target, wanted = before?.value ?? (app.target || otherSide(app));
        rivals.innerHTML = RIVALS;
        for (const a of others(app)) {
            const option = new Option(`${a.name} (${a.team})`, a.name);
            option.dataset.one = 'yes';
            rivals.append(option);
        }
        const same = [...rivals.options].find(o => o.value === wanted && Boolean(o.dataset.one) === Boolean(one));
        if (same) same.selected = true;
        else rivals.value = otherSide(app);
    };
    renew();
    return { renew };
}

const FULL = { elevation: 0.6, azimuth: 0.6, position: 1 };

// Every moving part, as it is published. Returns { refresh(aircraft) }.
export function parts(box) {
    const list = document.createElement('div');
    list.className = 'parts';
    box.append(list);
    const words = name => name.replace(/StabilatorNumber\d/, '').replace(/([A-Z])/g, ' $1').replace(/Number(\d)/, '$1').replace(/(\d)/, ' $1').toLowerCase().replace('flap slat', 'flap');
    return {
        refresh({ parts }) {
            if (!parts) return;
            const key = parts.map(p => p.part).join();
            if (list.dataset.key !== key) {
                list.dataset.key = key;
                list.replaceChildren(...parts.flatMap(p => {
                    const name = document.createElement('span'), bar = document.createElement('i'), value = document.createElement('span');
                    name.textContent = words(p.part);
                    return [name, bar, value];
                }));
            }
            parts.forEach(({ metric, value }, i) => {
                const bar = list.children[3 * i + 1], text = list.children[3 * i + 2];
                if (metric === 'rotationRate') {
                    text.textContent = `${Math.round((value * 30) / Math.PI)} rpm`;
                    bar.style = `--from:0%;--size:${Math.min(100, value / 3)}%`;
                } else if (metric === 'position') {
                    text.textContent = `${Math.round(value * 100)} %`;
                    bar.style = `--from:0%;--size:${value * 100}%`;
                } else {
                    const f = Math.max(-1, Math.min(1, value / FULL[metric])) * 50;
                    text.textContent = `${((value * 180) / Math.PI).toFixed(1)}°`;
                    bar.style = `--from:${50 + Math.min(0, f)}%;--size:${Math.abs(f)}%`;
                }
            });
        },
    };
}
