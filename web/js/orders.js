// The panels with the orders for the selected aircraft. Each one fills `box` and may return { refresh(aircraft) }.
import { EXERCISES, FIGURES, FORMATIONS, SEARCHES, TACTICS, places } from './catalog.js';
import { RIVALS, fill, form, number, options, otherSide, others, pointPicker, side as sideOf } from './forms.js';
import { display, team } from './team_orders.js';

export const panels = { Fly: fly, Route: route, Formation: formation, Aerobatics: aerobatics, Chase: chase, Team: team, Display: display, Parts: parts };

const SIDES = { shortest: 'Shortest way', left: 'Left', right: 'Right' };

function fly(app, box) {
    const first = app.fleet.aircraft.get(app.names()[0]);
    const f = form(box, `
        <div class="row"><label>Heading, ° <input name="heading" type="number" min="0" max="360" required></label>
            <label>Turn <select name="side">${options(SIDES)}</select></label><button>Turn</button></div>
        <div class="row"><button type="button" class="hard">Hard turn</button><span class="note">as tight as the aircraft can</span></div>`,
    e => app.order('flyHeading', [number(e.heading), e.side.value]));
    f.elements.heading.value = Math.round(first.mission.targetHeadingDeg >= 0 ? first.mission.targetHeadingDeg : first.instruments.headingDeg);
    f.querySelector('.hard').onclick = () => app.order('hardTurn', name => [number(f.elements.heading), f.elements.side.value, app.fleet.aircraft.get(name).model.maxLoadG]);
    form(box, '<div class="row"><label>Altitude, ft <input name="v" type="number" step="500" min="500" required></label><button>Climb or descend</button><button value="best" title="At full power and the best speed for it">Best climb</button></div>', (e, button) => app.order(button.value === 'best' ? 'climbBest' : 'setAltitude', [number(e.v)]))
        .elements.v.value = Math.round(first.mission.targetAltitudeFt / 100) * 100;
    form(box, '<div class="row"><label>Speed, kt <input name="v" type="number" step="10" min="50" required></label><button>Set speed</button></div>', e => app.order('setSpeed', [number(e.v)]))
        .elements.v.value = Math.round(first.mission.targetSpeedKt);
    form(box, '<div class="row"><label>Flares <input name="v" type="number" min="1" max="20" value="6" required></label><button>Drop flares</button></div>', e => app.order('dropFlares', [number(e.v)]));
    form(box, '<div class="row"><label>Bullets <input name="v" type="number" min="1" max="50" value="20" required></label><button>Fire bullets</button></div>', e => app.order('fireBullets', [number(e.v)]));
    const light = app.names().every(n => ['light', 'glider'].includes(app.fleet.aircraft.get(n).model.category));
    if (light) form(box, '<div class="row"><button value="towGlider">Tow a glider</button><button value="releaseRope">Let go of the rope</button></div><p class="note">The glider comes once the aircraft flies slowly and straight.</p>', (_, button) => app.order(button.value));
    form(box, '<button>Level off and drop the task</button>', () => app.order('levelOff'));
    if (app.names().length === 1) form(box, '<button>Fly it by hand</button><p class="note">From the cockpit, with a gamepad, a joystick or the keyboard. <b>Fly yourself</b> at the top has the keys, and fights to fly in.</p>', () => app.cockpit.enter(app.names()[0]));
}

function route(app, box) {
    let points = [];
    const f = form(box, `
        <p class="note">Mark points on the ground, in any view.</p>
        <div class="row"><button type="button" class="mark">Mark points</button><button type="button" class="clear quiet">Clear</button></div>
        <div class="row"><label>Altitude, ft <input name="altitude" type="number" step="500" placeholder="keep"></label>
            <label>Speed, kt <input name="speed" type="number" step="10" placeholder="keep"></label></div>
        <div class="row"><label class="check"><input name="repeat" type="checkbox"> Repeat</label><button class="go" disabled>Fly the route</button></div>`,
    async e => {
        const list = points.map(p => ({ latitudeDeg: p.lat, longitudeDeg: p.lon, altitudeFt: number(e.altitude), speedKt: number(e.speed) }));
        await app.order('flyRoute', [list, e.repeat.checked]);
        clear();
    });
    const show = list => {
        points = list;
        f.querySelector('.go').disabled = circle.querySelector('.go').disabled = !points.length;
    };
    const clear = () => { app.stopPlacing(); show([]); };
    f.querySelector('.mark').onclick = () => app.place('Click on the ground to mark points, then fly the route or circle the last point.', show);
    f.querySelector('.clear').onclick = clear;
    const circle = form(box, `
        <div class="row"><label>Radius, km <input name="radius" type="number" min="1" max="100" value="8"></label>
            <label>Way round <select name="way"><option value="1">Clockwise</option><option value="">Anticlockwise</option></select></label></div>
        <button class="go" disabled>Circle the last point</button>`,
    async e => {
        const { lat, lon } = points.at(-1);
        await app.order('orbit', [lat, lon, number(e.radius, 8), Boolean(e.way.value)]);
        clear();
    });
    holding(app, box);
    search(app, box);
    appointment(app, box);
    drawnLine(app, box);
}

function holding(app, box) {
    const f = form(box, `<h3>Holding pattern</h3>
        <div class="row"><button type="button" class="mark">Mark the point</button><label>Inbound, ° <input name="inbound" type="number" min="0" max="360" value="0"></label>
            <label>Legs, km <input name="leg" type="number" min="1" max="200" value="8"></label></div>
        <div class="row"><label>Turns <select name="side"><option value="right">Right</option><option value="left">Left</option></select></label><button class="go" disabled>Hold there</button></div>`,
    async e => {
        const { lat, lon } = fix.at;
        await app.order('holdOver', [lat, lon, number(e.inbound), number(e.leg, 8), e.side.value]);
        fix.clear();
    });
    const fix = pointPicker(app, f.querySelector('.mark'), 'Click on the point to hold over.', () => { f.querySelector('.go').disabled = !fix.at; });
}

function search(app, box) {
    const f = form(box, `<h3>Search an area</h3>
        <div class="row"><button type="button" class="mark">Mark the middle</button><label>Pattern <select name="pattern">${options(SEARCHES)}</select></label></div>
        <div class="row"><label>Width, km <input name="size" type="number" min="2" max="300" value="20"></label>
            <label>Between lines, km <input name="spacing" type="number" min="0.2" step="0.1" value="4"></label>
            <label>First line, ° <input name="heading" type="number" min="0" max="360" value="0"></label></div>
        <button class="go" disabled>Search</button>`,
    async e => {
        const { lat, lon } = middle.at;
        await app.order('searchArea', [e.pattern.value, lat, lon, number(e.heading), number(e.size, 20), number(e.spacing, 4)]);
        middle.clear();
    });
    const middle = pointPicker(app, f.querySelector('.mark'), 'Click on the middle of the area.', () => { f.querySelector('.go').disabled = !middle.at; });
}

function appointment(app, box) {
    const f = form(box, `<h3>Be there on time</h3>
        <div class="row"><button type="button" class="mark">Mark the point</button><label>In, s <input name="seconds" type="number" min="10" max="7200" value="300"></label><button class="go" disabled>Arrive then</button></div>`,
    async e => {
        const { lat, lon } = point.at;
        await app.order('arriveAt', [lat, lon, number(e.seconds, 300)]);
        point.clear();
    });
    const point = pointPicker(app, f.querySelector('.mark'), 'Click on the point to be over.', () => { f.querySelector('.go').disabled = !point.at; });
}

// A line in space: its way is drawn on the ground, and its heights in a picture of its side.
function drawnLine(app, box) {
    let points = [], heights = [];
    const now = Math.round(app.fleet.aircraft.get(app.names()[0]).instruments.altitudeFt / 100) * 100;
    const f = form(box, `<h3>Draw a line in the sky</h3>
        <p class="note">Mark its way on the ground, then drag the points below up and down.</p>
        <svg class="profile" viewBox="0 0 300 110" role="img" aria-label="Heights of the line"></svg>
        <div class="row"><button type="button" class="mark">Draw</button><button type="button" class="clear quiet">Clear</button><button class="go" disabled>Follow the line</button></div>`,
    async () => {
        await app.order('flyLine', [points.map((p, i) => ({ latitudeDeg: p.lat, longitudeDeg: p.lon, altitudeFt: heights[i], speedKt: 0 }))]);
        clear();
    });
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

function formation(app, box) {
    const names = app.names(), together = names.length > 1;
    const f = form(box, `
        <label>Leader <select name="leader"></select></label>
        <div class="row"><label>Shape <select name="shape">${options(Object.fromEntries(Object.keys(FORMATIONS).map(k => [k, k])))}</select></label>
            <label>Spacing, m <input name="space" type="number" min="15" max="2000" value="60"></label></div>
        <label class="check"><input name="flights" type="checkbox"> In flights of four</label>
        <button>Join up</button>
        <p class="note">${together ? 'The other selected aircraft take their places around the leader.' : 'Pick several aircraft to form up a whole group at once.'} Those who are in formation already change places without crossing each other. The formation stays together when its leader flies a loop, barrel roll, wingover, lazy eight or chandelle. Over a leader that is too slow, such as a ship, they circle.</p>`,
    e => {
        const leader = e.leader.value, followers = app.names().filter(n => n !== leader);
        const list = new Map(places(leader, followers, e.shape.value, number(e.space, 60), e.flights.checked).map(([name, ...rest]) => [name, rest]));
        app.order('joinFormation', name => list.get(name), followers);
    });
    const renew = () => {
        fill(f.elements.leader, together ? names.map(n => app.fleet.aircraft.get(n)).filter(Boolean).concat(app.fleet.others) : others(app), app);
        f.querySelector('button').disabled = !f.elements.leader.options.length;
    };
    renew();
    return { renew };
}

const GENTLE = ['lazyEight', 'chandelle'];

function aerobatics(app, box) {
    const able = app.names().some(n => app.fleet.aircraft.get(n).model.aerobatic);
    const f = form(box, `<label>Roll to <select name="side"><option value="left">Left</option><option value="right">Right</option></select></label>
        <label class="check"><input name="several" type="checkbox"> Put several in a row</label>
        <div class="row sequence" hidden><span class="note"></span><button type="button" class="undo quiet">Undo</button><button value="sequence">Fly them</button></div>
        <div class="figures">${Object.entries(FIGURES).map(([id, text]) => `<button value="${id}">${text}</button>`).join('')}</div>`,
    (e, button) => {
        if (button.value === 'sequence') app.order('flyFigures', [sequence, e.side.value]);
        else if (e.several.checked) sequence.push(button.value), show();
        else app.order('flyFigure', [button.value, e.side.value]);
    });
    let sequence = [];
    const show = () => {
        f.querySelector('.sequence').hidden = !f.elements.several.checked;
        f.querySelector('.sequence .note').textContent = sequence.map(id => FIGURES[id]).join(', ') || 'Pick up to 12 figures below.';
        f.querySelector('[value=sequence]').disabled = !sequence.length;
    };
    f.elements.several.onchange = () => { sequence = []; show(); };
    f.querySelector('.undo').onclick = () => { sequence.pop(); show(); };
    show();
    form(box, `<h3>What test pilots do</h3><div class="figures">${Object.entries(EXERCISES).map(([id, text]) => `<button value="${id}">${text}</button>`).join('')}</div>`,
        (_, button) => app.order('flyExercise', [button.value]));
    if (!able) {
        for (const b of f.querySelectorAll('.figures button')) b.disabled = !GENTLE.includes(b.value);
        f.insertAdjacentHTML('beforeend', '<p class="note">This model is not made for aerobatics, only for the gentle ones.</p>');
    }
}

function chase(app, box) {
    const one = form(box, `
        <label>Get behind <select name="target"></select></label>
        <div class="row"><label>Distance, m <input name="distance" type="number" min="100" max="5000" value="300"></label><button>Chase</button></div>
        <p class="note">What is too slow to stay behind, such as a vehicle or a ship, gets circled over.</p>
        <div class="row"><label>Way to do it <select name="tactic">${options(TACTICS)}</select></label><button type="button" class="tactic">Use it</button></div>
        <button type="button" class="missile">Fire missile</button>
        <p class="note">It follows the aircraft above and explodes there. It is only for show and harms nobody.</p>`,
    e => app.order('chase', [e.target.value, number(e.distance, 300)]));
    one.querySelector('.missile').onclick = () => app.order('fireMissile', [one.elements.target.value]);
    one.querySelector('.tactic').onclick = () => app.order('useTactic', [one.elements.tactic.value, one.elements.target.value]);
    const renew = () => {
        fill(one.elements.target, others(app), app);
        for (const b of one.querySelectorAll('button')) b.disabled = !one.elements.target.options.length;
    };
    renew();
    const rivals = side => side === 'one' ? [one.elements.target.value].filter(Boolean) : sideOf(app, side);
    const many = form(box, `
        <label>Rivals <select name="side">${RIVALS}<option value="one">Only the one above</option></select></label>
        <div class="row"><button value="mockFight">Mock fight</button><button value="evade">Shake them off</button></div>
        <p class="note">In a mock fight each pilot tries to get behind a rival and stay there. It is a contest of flying only. Vehicles and ships get low passes.</p>`,
    (e, button) => {
        const list = rivals(e.side.value);
        if (list.length) app.order(button.value, [list]);
        else app.hint('There is nobody else on that side.');
    });
    many.elements.side.value = app.target ? 'one' : otherSide(app);
    return { renew };
}

const FULL = { elevation: 0.6, azimuth: 0.6, position: 1 };

function parts(app, box) {
    const list = document.createElement('div');
    list.className = 'parts';
    box.append(list);
    const words = name => name.replace(/StabilatorNumber\d/, '').replace(/([A-Z])/g, ' $1').replace(/Number(\d)/, '$1').replace(/(\d)/, ' $1').toLowerCase().replace('flap slat', 'flap');
    return {
        refresh({ parts }) {
            if (!parts) return;
            if (list.children.length !== parts.length * 3) {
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
