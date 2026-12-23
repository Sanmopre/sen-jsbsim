// The panels with the orders for the selected aircraft. Each one fills `box` and may return { refresh(aircraft) }.

export const panels = { Fly: fly, Route: route, Formation: formation, Aerobatics: aerobatics, Chase: chase, Parts: parts };

export const FIGURES = {
    loop: 'Loop', immelmann: 'Immelmann', splitS: 'Split S', barrelRoll: 'Barrel roll',
    aileronRoll: 'Aileron roll', halfCubanEight: 'Half Cuban eight', wingover: 'Wingover',
};

// Offsets in a formation for the i-th follower: metres [right, behind, above].
export const FORMATIONS = {
    'Vic': (i, d) => [(i % 2 ? -1 : 1) * d * (Math.floor(i / 2) + 1), d * (Math.floor(i / 2) + 1), 0],
    'Echelon right': (i, d) => [d * (i + 1), d * (i + 1), 0],
    'Echelon left': (i, d) => [-d * (i + 1), d * (i + 1), 0],
    'Line abreast': (i, d) => [(i % 2 ? -1 : 1) * d * (Math.floor(i / 2) + 1), 0, 0],
    'Trail': (i, d) => [0, d * 1.5 * (i + 1), -d * 0.1 * (i + 1)],
    'Diamond': (i, d) => [[-d, d, 0], [d, d, 0], [0, 2 * d, 0]][i] ?? [(i % 2 ? -1 : 1) * d * Math.floor(i / 2 + 0.5), d * (i - 0.5), 0],
};

const SIDES = { shortest: 'Shortest way', left: 'Left', right: 'Right' };

// A form from HTML of our own; what comes from the simulation is only ever added as text.
function form(box, html, submit) {
    const element = document.createElement('form');
    element.innerHTML = html;
    element.onsubmit = e => {
        e.preventDefault();
        submit(element.elements, e.submitter);
    };
    box.append(element);
    return element;
}

const options = entries => Object.entries(entries).map(([value, text]) => `<option value="${value}">${text}</option>`).join('');
const number = (input, or = 0) => (input.value === '' ? or : Number(input.value));

function others(app) {
    return [...app.fleet.aircraft.values()].filter(a => !app.selected.has(a.name)).concat(app.fleet.others);
}

const KINDS = {
    aircraft: 'aircraft', groundVehicle: 'ground vehicle', amphibiousVehicle: 'amphibious vehicle', surfaceVessel: 'ship',
    submersibleVessel: 'submarine', spacecraft: 'spacecraft', multiDomainPlatform: 'platform', other: 'platform',
};
export const kindOf = contact => KINDS[contact.kind];

// Keeps the choice if it is still there; otherwise takes the contact that was picked last.
function fill(select, aircraft, app) {
    const wanted = select.value || app.target;
    select.replaceChildren(...aircraft.map(a => new Option(a.kind ? `${a.name} (${a.team}, ${kindOf(a)} of ${a.source})` : `${a.name} (${a.team})`, a.name)));
    if (aircraft.some(a => a.name === wanted)) select.value = wanted;
}

function fly(app, box) {
    const first = app.fleet.aircraft.get(app.names()[0]);
    const f = form(box, `
        <div class="row"><label>Heading, ° <input name="heading" type="number" min="0" max="360" required></label>
            <label>Turn <select name="side">${options(SIDES)}</select></label><button>Turn</button></div>
        <div class="row"><button type="button" class="hard">Hard turn</button><span class="note">as tight as the aircraft can</span></div>`,
    e => app.order('flyHeading', [number(e.heading), e.side.value]));
    f.elements.heading.value = Math.round(first.mission.targetHeadingDeg >= 0 ? first.mission.targetHeadingDeg : first.instruments.headingDeg);
    f.querySelector('.hard').onclick = () => app.order('hardTurn', name => [number(f.elements.heading), f.elements.side.value, app.fleet.aircraft.get(name).model.maxLoadG]);
    form(box, '<div class="row"><label>Altitude, ft <input name="v" type="number" step="500" min="500" required></label><button>Climb or descend</button></div>', e => app.order('setAltitude', [number(e.v)]))
        .elements.v.value = Math.round(first.mission.targetAltitudeFt / 100) * 100;
    form(box, '<div class="row"><label>Speed, kt <input name="v" type="number" step="10" min="50" required></label><button>Set speed</button></div>', e => app.order('setSpeed', [number(e.v)]))
        .elements.v.value = Math.round(first.mission.targetSpeedKt);
    form(box, '<div class="row"><label>Flares <input name="v" type="number" min="1" max="20" value="6" required></label><button>Drop flares</button></div>', e => app.order('dropFlares', [number(e.v)]));
    form(box, '<div class="row"><label>Bullets <input name="v" type="number" min="1" max="50" value="20" required></label><button>Fire bullets</button></div>', e => app.order('fireBullets', [number(e.v)]));
    form(box, '<button>Level off and drop the task</button>', () => app.order('levelOff'));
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
}

function formation(app, box) {
    const names = app.names(), together = names.length > 1;
    const f = form(box, `
        <label>Leader <select name="leader"></select></label>
        <div class="row"><label>Shape <select name="shape">${options(Object.fromEntries(Object.keys(FORMATIONS).map(k => [k, k])))}</select></label>
            <label>Spacing, m <input name="space" type="number" min="15" max="2000" value="60"></label></div>
        <button>Join up</button>
        <p class="note">${together ? 'The other selected aircraft take their places around the leader.' : 'Pick several aircraft to form up a whole group at once.'} Over a leader that is too slow, such as a ship, they circle.</p>`,
    e => {
        const leader = e.leader.value, followers = app.names().filter(n => n !== leader);
        app.order('joinFormation', (_, i) => [leader, ...FORMATIONS[e.shape.value](i, number(e.space, 60))], followers);
    });
    const renew = () => {
        fill(f.elements.leader, together ? names.map(n => app.fleet.aircraft.get(n)).filter(Boolean).concat(app.fleet.others) : others(app), app);
        f.querySelector('button').disabled = !f.elements.leader.options.length;
    };
    renew();
    return { renew };
}

function aerobatics(app, box) {
    const able = app.names().some(n => app.fleet.aircraft.get(n).model.aerobatic);
    const f = form(box, `<label>Roll to <select name="side"><option value="left">Left</option><option value="right">Right</option></select></label>
        <div class="figures">${Object.entries(FIGURES).map(([id, text]) => `<button value="${id}">${text}</button>`).join('')}</div>`,
    (e, button) => app.order('flyFigure', [button.value, e.side.value]));
    if (!able) {
        for (const b of f.querySelectorAll('button')) b.disabled = true;
        f.insertAdjacentHTML('beforeend', '<p class="note">This model is not made for aerobatics.</p>');
    }
}

function chase(app, box) {
    const one = form(box, `
        <label>Get behind <select name="target"></select></label>
        <div class="row"><label>Distance, m <input name="distance" type="number" min="100" max="5000" value="300"></label><button>Chase</button></div>
        <p class="note">What is too slow to stay behind, such as a vehicle or a ship, gets circled over.</p>
        <button type="button" class="missile">Fire missile</button>
        <p class="note">It follows the aircraft above and explodes there. It is only for show and harms nobody.</p>`,
    e => app.order('chase', [e.target.value, number(e.distance, 300)]));
    one.querySelector('.missile').onclick = () => app.order('fireMissile', [one.elements.target.value]);
    const renew = () => {
        fill(one.elements.target, others(app), app);
        for (const b of one.querySelectorAll('button')) b.disabled = !one.elements.target.options.length;
    };
    renew();
    const rivals = side => side === 'one' ? [one.elements.target.value].filter(Boolean) : others(app).filter(a => side === 'all' || a.team === side).map(a => a.name);
    const many = form(box, `
        <label>Rivals <select name="side"><option value="red">Red team</option><option value="blue">Blue team</option><option value="all">All the others</option><option value="one">Only the one above</option></select></label>
        <div class="row"><button value="mockFight">Mock fight</button><button value="evade">Shake them off</button></div>
        <p class="note">In a mock fight each pilot tries to get behind a rival and stay there. It is a contest of flying only. Vehicles and ships get low passes.</p>`,
    (e, button) => {
        const list = rivals(e.side.value);
        if (list.length) app.order(button.value, [list]);
        else app.hint('There is nobody else on that side.');
    });
    const team = app.fleet.aircraft.get(app.names()[0]).team;
    many.elements.side.value = app.target ? 'one' : { blue: 'red', red: 'blue' }[team] ?? 'all';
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
