// What makes the page look like the operations room of a film. Every effect shows something that is really there: where the camera flies,
// what an aircraft does, what has just happened, what is broken. One switch turns all of it off.
import { kindOf, troublesOf } from './catalog.js';
import { placeText } from './chart.js';
import { Hologram } from './hologram.js';
import { Lives } from './lives.js';
import { Paths } from './paths.js';
import { Sounds } from './sounds.js';

export const EFFECTS = {
    dive: 'Flight down from space', lock: 'Target lock', windows: 'Live cameras', feed: 'Events on the map', sounds: 'Sounds',
    terrain: 'Hologram of the land', sweep: 'Radar sweep', paths: 'Predicted paths',
};
const KEPT = 'fleet.effects';

const INKS = { alarm: '#ff6b5c', notice: '#ffc55c', info: '#7fe3f0' };
const CYAN = '#7fe3f0', RED = '#ff6b5c', FONT = 'Manrope, system-ui, sans-serif', RAD = Math.PI / 180;
// How an event reads at one glance. The sentence with who and whom comes below it.
const HEADS = {
    arrived: 'Arrived', contact: 'New contact', contactLost: 'Contact lost', missile: 'Missile away', impact: 'Impact', explosion: 'Explosion',
    guns: 'Guns', failure: 'Malfunction', repaired: 'Back in order', tail: 'On the tail', lowFuel: 'Low on fuel', noFuel: 'Out of fuel', recording: 'Recording',
};
const headOf = ({ kind, level, other }) => (kind === 'lost' ? (level === 'alarm' ? 'Aircraft lost' : 'Has left') : kind === 'impact' && !other ? 'Missed' : HEADS[kind] ?? kind);
const LASTS = 9000, MOST = 5;   // ms that an event stays on the screen, and how many at once
const SAME = 6000;              // ms in which the same thing again only counts up
const PULSE = 4200;             // ms that its place on the map pulses
const DIVE = 6.5, LOCKING = 0.4; // s
const ROUND = 5, FLASH = 1600;  // s of a turn of the radar, and ms that a contact shines after it
const TYPING = 14;              // ms for a letter

const lagged = x => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

export class Effects {
    #app;
    #pen;
    #feed;
    #card;
    #taste = { on: true, ...Object.fromEntries(Object.keys(EFFECTS).map(key => [key, true])) };
    #still = matchMedia('(prefers-reduced-motion: reduce)');
    #sounds = new Sounds();
    #paths;
    #lives;
    #hologram;
    #events = [];       // on the screen: { what, element, end, count, key }
    #pulses = [];       // { at, ink, begin }
    #lock = null;       // { name, begin, typed }
    #seen = new Map();  // name to when the beam of the radar passed it
    #beam = { turn: 0, strong: 0 };
    #land = { glow: 0, rise: 0 };
    #targets = new Map(); // name of a missile to whom it goes for
    #first = new Map(); // name of a missile to when it was first seen
    #fired = [];        // missiles that were announced and not yet seen: { other, time }
    #last = 0;

    // elements: { canvas, feed, lives, hologram }
    constructor(app, { canvas, feed, lives, hologram }) {
        this.#app = app;
        this.canvas = canvas;
        this.#pen = canvas.getContext('2d');
        this.#feed = feed;
        try { Object.assign(this.#taste, JSON.parse(localStorage.getItem(KEPT))); } catch { /* nothing kept */ }
        const { world, happenings } = app;
        this.#card = Object.assign(document.createElement('div'), { className: 'target', hidden: true });
        world.labels.append(this.#card);
        this.#paths = new Paths(world);
        this.#lives = new Lives(app, lives);
        this.#hologram = new Hologram(app, hologram);
        happenings.addEventListener('happened', ({ detail }) => this.#happened(detail));
        world.onScene = eye => this.#scene(eye);
        world.onSnap = snap => this.#lives.draw(this.#shows('windows') && this.#quiet && this.#roomy && world.diving === null, snap);
        const before = world.onDrawn;
        world.onDrawn = (w, h) => { before(w, h); this.#draw(w, h); };
    }

    // ---- for whoever wants something ----

    get on() { return this.#taste.on; }

    has(key) { return this.#taste[key]; }

    // The one switch, { on }, or single effects by their names in EFFECTS. The browser remembers it.
    set(values) {
        for (const [key, on] of Object.entries(values)) if (key in this.#taste) this.#taste[key] = Boolean(on);
        if (values.windows) this.#lives.open();
        try { localStorage.setItem(KEPT, JSON.stringify(this.#taste)); } catch { /* then only until the page closes */ }
        if (!this.on) this.hologram(null);
    }

    sound(name) {
        if (this.#taste.on && this.#taste.sounds) this.#sounds.play(name);
    }

    // Chooses an aircraft or contact and flies there. Answers whether it is there.
    lock(name) {
        const { fleet, world } = this.#app;
        if (!fleet.find(name)) return false;
        if (fleet.aircraft.has(name)) this.#app.choose([name]);
        this.#app.lookAt(name);
        this.mark(name);
        world.glide(1.8);
        return true;
    }

    unlock() { this.mark(null); }

    // Brackets and a card for somebody, without moving the camera.
    mark(name) {
        if (name === (this.#lock?.name ?? null)) return;
        this.#lock = name && this.#app.fleet.find(name) ? { name, begin: performance.now(), rows: [] } : null;
        this.#card.replaceChildren();
        if (this.#lock && this.#shows('lock')) this.sound('lock');
    }

    // The glowing model of an aircraft that comes apart, or null to close it. Without the effects, it is there too when somebody asks for it.
    hologram(name) {
        if (!name) return this.#hologram.shown ? this.#hologram.close() : undefined;
        if (!this.#app.fleet.aircraft.has(name) || name === this.#hologram.shown) return;
        this.sound('hologram');
        return this.#hologram.open(name);
    }

    apart(on) { this.#hologram.apart(Boolean(on)); }

    // From the whole earth down to the aircraft.
    dive() {
        if (!this.#moves || !this.#taste.dive || this.#app.flying.name) return false;
        this.#app.world.soft = true; // also before the first picture
        this.#app.world.dive(DIVE);
        this.sound('dive');
        return true;
    }

    // Puts somebody into a live window.
    watch(name) {
        if (!this.#app.fleet.find(name)) return false;
        this.set({ windows: true });
        this.#lives.watch(name);
        return true;
    }

    // What there is to see now, for the tests.
    get state() {
        return { lock: this.#lock?.name ?? null, events: this.#events.map(e => headOf(e.what)), pulses: this.#pulses.length, windows: this.#lives.names, hologram: this.#hologram.shown, targets: [...this.#targets.values()], glow: this.#land.glow, beam: this.#beam.strong };
    }

    // ---- what is wanted and possible ----

    #shows(key) { return this.#taste.on && this.#taste[key]; }

    // Nothing over the view while somebody flies or looks through a camera.
    get #quiet() { return !this.#app.flying.name && !this.#app.world.through && this.#app.world.earth; }

    // Whether things may move by themselves: not on a slow computer, nor for people who do not want that.
    get #moves() { return this.on && !this.#app.world.plain && !this.#still.matches; }

    get #roomy() { return innerWidth >= 1240 && innerHeight >= 700 && !this.#app.world.onPlace; }

    // ---- before and after each picture ----

    #scene(eye) {
        const { world } = this.#app, { chart } = world, now = performance.now(), seconds = Math.min(0.25, (now - this.#last) / 1000);
        this.#last = now;
        world.soft = this.#moves;
        world.marked = this.#lock && this.#shows('lock') && this.#quiet ? this.#lock.name : null;
        const to = (from, goal, each) => from + Math.max(-each * seconds, Math.min(each * seconds, goal - from));
        // The land rises as light when one looks at it from the side.
        const up = this.#moves && this.#shows('terrain') && this.#quiet && !world.fromAbove && world.tilt < 72 && world.away > 300 ? 1 : 0, land = this.#land;
        land.glow = to(land.glow, up, 1.1);
        if (!land.glow) land.rise = 0;
        else if (up) land.rise = Math.min(9000, land.rise + (120 + land.rise * 1.1) * seconds);
        this.#radar(seconds, to);
        const k = world.diving;
        // The chart grows out of the middle while the camera falls.
        const reveal = k === null ? Infinity : k < 0.12 ? 1 : world.away * 0.03 * Math.exp(6 * (k - 0.12) / 0.8);
        Object.assign(chart.show, { reveal, glow: lagged(land.glow), rise: land.rise, sweep: this.#beam.strong ? this.#beam : null });
        if (this.#shows('paths') && this.#quiet) this.#paths.draw(eye);
        else this.#paths.clear();
    }

    // The beam goes round whoever is chosen, or the middle of the view.
    #radar(seconds, to) {
        const { world, fleet, selected } = this.#app, beam = this.#beam, i = fleet.aircraft.get([...selected][0])?.instruments;
        const on = this.#moves && this.#shows('sweep') && this.#quiet && world.diving === null && world.away > 4000 && world.away < 2e6 && fleet.aircraft.size;
        beam.strong = to(beam.strong, on ? 1 : 0, 1.5);
        if (!beam.strong) return;
        const middle = i ? { lat: i.latitudeDeg, lon: i.longitudeDeg } : world.centre, was = beam.turn;
        Object.assign(beam, middle, { reach: world.away * 0.42, turn: (was + (2 * Math.PI * seconds) / ROUND) % (2 * Math.PI) });
        const now = performance.now(), wide = Math.cos(middle.lat * RAD);
        for (const { name, instruments: o } of [...fleet.aircraft.values(), ...fleet.others]) {
            if (!o) continue;
            const x = (o.longitudeDeg - middle.lon) * wide * 111320, y = (o.latitudeDeg - middle.lat) * 111320, away = Math.hypot(x, y);
            if (away > beam.reach || away < 1) continue;
            const from = (beam.turn - Math.atan2(x, y) + 4 * Math.PI) % (2 * Math.PI), step = (beam.turn - was + 2 * Math.PI) % (2 * Math.PI);
            if (from < step) this.#seen.set(name, now);
        }
    }

    #draw(w, h) {
        const pen = this.#pen, { canvas } = this, sharp = Math.min(2, devicePixelRatio), now = performance.now();
        if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) Object.assign(canvas, { width: Math.round(w * sharp), height: Math.round(h * sharp) });
        pen.setTransform(sharp, 0, 0, sharp, 0, 0);
        pen.clearRect(0, 0, w, h);
        this.#age(now);
        // Without a picture there was no turn for the windows, which only the view can give.
        if (!this.#shows('windows') || !this.#quiet || this.#app.world.plain) this.#lives.draw(false);
        this.#hologram.draw(now);
        this.#card.hidden = true;
        this.#feed.hidden = !this.#shows('feed') || !this.#quiet;
        if (!this.#quiet) return;
        const diving = this.#app.world.diving;
        if (this.on && this.#beam.strong) this.#blips(now);
        if (this.#shows('feed')) this.#pulse(now, w, h);
        if (this.#shows('paths')) this.#countdowns(now);
        if (this.#shows('lock') && diving === null) this.#locked(now, w, h);
        if (diving !== null) this.#falling(diving, w, h);
        pen.globalAlpha = 1;
    }

    // ---- the flight down ----

    #falling(k, w, h) {
        const pen = this.#pen, { world } = this.#app, [x, y] = [w / 2, h / 2], strong = Math.min(1, k * 12, (1 - k) * 8), size = 120 + 90 * (1 - k);
        // The edge of the earth against the dark.
        if (world.away > 1.5e6 && k < 0.5) {
            const far = 6.371e6 + world.away, edge = (Math.tan(Math.asin(6.371e6 / far)) / Math.tan(22.5 * RAD)) * (h / 2), shine = pen.createRadialGradient(x, y, edge * 0.9, x, y, edge * 1.1);
            for (const [at, some] of [[0, 0], [0.47, 0.3], [0.5, 0.55], [0.6, 0.16], [1, 0]]) shine.addColorStop(at, `rgb(110 215 255 / ${some})`);
            pen.globalAlpha = strong;
            pen.fillStyle = shine;
            pen.fillRect(0, 0, w, h);
        }
        pen.globalAlpha = 0.85 * strong;
        pen.strokeStyle = pen.fillStyle = CYAN;
        pen.lineWidth = 1.2;
        this.#corners(x, y, size, 26);
        pen.globalAlpha = 0.5 * strong;
        pen.beginPath();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            pen.moveTo(x + dx * 12, y + dy * 12);
            pen.lineTo(x + dx * 46, y + dy * 46);
        }
        pen.stroke();
        pen.beginPath();
        pen.setLineDash([2, 9]);
        pen.arc(x, y, size * 0.72, 4 * k, 4 * k + 2 * Math.PI);
        pen.stroke();
        pen.setLineDash([]);
        pen.globalAlpha = strong;
        pen.textAlign = 'center';
        pen.textBaseline = 'alphabetic';
        pen.font = `600 14px ${FONT}`;
        const text = placeText(world.centre), shown = Math.round(text.length * Math.min(1, k * 5)), km = world.away / 1000;
        pen.fillText(text.slice(0, shown), x, y + size + 28);
        pen.font = `500 12px ${FONT}`;
        pen.fillText(`${km >= 10 ? Math.round(km).toLocaleString('en') : km.toFixed(1)} km up`, x, y + size + 46);
        pen.textAlign = 'left';
    }

    #corners(x, y, size, long, high = size) {
        const pen = this.#pen;
        pen.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            pen.moveTo(x + sx * (size - long), y + sy * high);
            pen.lineTo(x + sx * size, y + sy * high);
            pen.lineTo(x + sx * size, y + sy * (high - long));
        }
        pen.stroke();
    }

    // ---- the target lock ----

    #locked(now, w, h) {
        const { world, fleet } = this.#app, lock = this.#lock, who = lock && fleet.find(lock.name);
        if (!who) { this.#lock = null; return; }
        const at = world.screenOf(lock.name);
        if (!at) return;
        const pen = this.#pen, age = this.#moves ? (now - lock.begin) / 1000 : 9, k = lagged(age / LOCKING), ink = CYAN;
        const size = Math.max(24, Math.min(at.size * 1.05 + 8, h * 0.34)), wide = size * (1 + 2.6 * (1 - k));
        pen.save();
        pen.translate(at.x, at.y);
        pen.rotate((1 - k) * 0.9);
        pen.strokeStyle = ink;
        pen.globalAlpha = 0.25 + 0.7 * k;
        pen.lineWidth = 1.8;
        pen.shadowColor = ink;
        pen.shadowBlur = 8;
        this.#corners(0, 0, wide, Math.max(9, wide * 0.28));
        pen.restore();
        if (age < LOCKING + 0.5 && age > LOCKING * 0.7) {
            pen.globalAlpha = 0.6 * (1 - (age - LOCKING * 0.7) / (0.5 + LOCKING * 0.3));
            pen.strokeStyle = ink;
            pen.lineWidth = 1.5;
            this.#corners(at.x, at.y, size * (1 + (age - LOCKING * 0.7) * 1.6), size * 0.28);
        }
        // The line to the card, on the side where there is room for it.
        this.#fill(lock, who, now, age);
        const { offsetWidth: cw = 220, offsetHeight: ch = 120 } = this.#sized(), free = this.#free(w, h);
        const gap = world.view === 'flat' ? 120 : Math.max(46, size * 0.35), side = at.x + size + gap + cw < free.right || at.x < (free.left + free.right) / 2 ? 1 : -1;
        if (free.right - free.left < 1.6 * cw) return;
        // Close up, the card covers a part of the brackets.
        const left = Math.max(free.left, Math.min(free.right - cw, side > 0 ? at.x + size + gap : at.x - size - gap - cw)), top = Math.max(free.top, Math.min(free.bottom - ch, at.y - size - ch * 0.5));
        const drawn = lagged((age - LOCKING) / 0.3), to = [side > 0 ? left : left + cw, top + 21], from = [side > 0 ? Math.min(at.x + size, to[0]) : Math.max(at.x - size, to[0]), at.y - size];
        if (drawn <= 0) return;
        pen.globalAlpha = 0.85;
        pen.strokeStyle = ink;
        pen.lineWidth = 1.2;
        pen.beginPath();
        pen.moveTo(...from);
        pen.lineTo(from[0] + (to[0] - from[0]) * drawn, from[1] + (to[1] - from[1]) * drawn);
        pen.stroke();
        this.#card.hidden = drawn < 1;
        this.#card.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }

    // The size of the card, also while it is not to be seen.
    #sized() {
        if (this.#card.offsetWidth) this._size = { offsetWidth: this.#card.offsetWidth, offsetHeight: this.#card.offsetHeight };
        return this._size ?? {};
    }

    // Between the panels.
    #free(w, h) {
        const box = id => { const e = document.getElementById(id); return e.offsetParent === null && !e.offsetWidth ? null : e.getBoundingClientRect(); };
        const left = box('roster'), right = box('panel') ?? box('cameras');
        return { left: (left?.right ?? 0) + 10, right: (right?.left ?? w) - 10, top: 84, bottom: h - 190 };
    }

    // What the card says, typed in letter by letter.
    #fill(lock, who, now, age) {
        if (!lock.rows.length || now - lock.read > 200) {
            const { instruments: i, model, mission } = who;
            lock.read = now;
            lock.rows = [
                ['', who.name], ['', model?.name ?? [kindOf(who), who.source].filter(Boolean).join(', ')],
                ['Altitude', `${Math.round(i.altitudeFt).toLocaleString('en')} ft`],
                ['Speed', `${Math.round(i.speedKt)} kt${i.mach === undefined ? '' : `   M ${i.mach.toFixed(2)}`}`],
                ['Heading', `${String(Math.round(i.headingDeg) % 360).padStart(3, '0')}°`],
                ...(model ? [['Fuel', model.engines ? `${Math.round(i.fuelPercent)} %` : 'None'], ['Task', [mission?.task, mission?.phase].filter(Boolean).join(': ') || 'None']] : []),
                ...troublesOf(who.model ? who : { model: {} }).map(text => ['Trouble', text]),
            ];
        }
        const letters = Math.max(0, ((age - LOCKING - 0.3) * 1000) / TYPING);
        let left = letters;
        const texts = lock.rows.map(([key, value]) => {
            const shown = [key, value].map(text => { const part = text.slice(0, Math.max(0, Math.floor(left))); left -= text.length; return part; });
            return shown;
        });
        const card = this.#card;
        while (card.children.length > texts.length) card.lastChild.remove();
        texts.forEach(([key, value], n) => {
            let row = card.children[n];
            if (!row) {
                row = document.createElement('div');
                row.append(document.createElement('span'), document.createElement('span'));
                card.append(row);
            }
            row.classList.toggle('wrong', lock.rows[n][0] === 'Trouble');
            for (const [e, text] of [[row.firstChild, key], [row.lastChild, value]]) if (e.textContent !== text) e.textContent = text;
        });
        card.dataset.team = who.team;
        card.classList.toggle('typing', left < 0);
    }

    // ---- the radar ----

    #blips(now) {
        const pen = this.#pen, { world, fleet } = this.#app;
        for (const [name, time] of this.#seen) {
            const k = (now - time) / FLASH, at = world.screenOf(name);
            if (k >= 1 || !fleet.find(name)) { this.#seen.delete(name); continue; }
            if (!at) continue;
            const shine = pen.createRadialGradient(at.x, at.y, 0, at.x, at.y, 26);
            shine.addColorStop(0, 'rgb(150 255 235 / .75)');
            shine.addColorStop(1, 'rgb(150 255 235 / 0)');
            pen.globalAlpha = this.#beam.strong * (1 - k) ** 1.5;
            pen.fillStyle = shine;
            pen.beginPath();
            pen.arc(at.x, at.y, 26, 0, 7);
            pen.fill();
        }
    }

    // ---- what happens ----

    #happened(what) {
        const { kind, level, name, other, at } = what, now = performance.now();
        if (kind === 'missile') this.#fired.push({ other, time: now });
        if (name) this.#lives.happened(other && kind !== 'tail' ? other : name);
        if (!this.#shows('feed')) return;
        if (at && kind !== 'arrived') this.#pulses.push({ at, ink: INKS[level], begin: now });
        if (this.#pulses.length > 24) this.#pulses.shift();
        const key = `${headOf(what)}|${kind === 'arrived' ? '' : name}`, same = this.#events.find(e => e.key === key && now - e.time < SAME);
        if (same) {
            Object.assign(same, { count: same.count + 1, time: now, end: now + LASTS });
            same.element.firstChild.textContent = `${headOf(what)}  ×${same.count}`;
            if (kind === 'arrived') same.element.lastChild.textContent = '';
            return;
        }
        const element = document.createElement('li');
        element.dataset.level = level;
        for (const [tag, text] of [['b', headOf(what)], ['span', what.text]]) element.append(Object.assign(document.createElement(tag), { textContent: text }));
        this.#feed.append(element);
        this.#events.push({ what, element, key, count: 1, time: now, end: now + LASTS });
        while (this.#events.length > MOST) this.#events.shift().element.remove();
        this.sound(level);
    }

    #age(now) {
        this.#events = this.#events.filter(({ element, end }) => {
            if (now > end + 600) element.remove();
            else element.classList.toggle('over', now > end);
            return now <= end + 600;
        });
        this.#pulses = this.#pulses.filter(p => now - p.begin < PULSE);
        this.#fired = this.#fired.filter(f => now - f.time < 3000);
    }

    // Rings that go out from where it happened. If that is out of sight, an arrow at the edge.
    #pulse(now, w, h) {
        const pen = this.#pen, { world } = this.#app, free = this.#free(w, h);
        for (const { at, ink, begin } of this.#pulses) {
            const p = world.project(world.earth.at(at.lat, at.lon, at.alt)), age = now - begin;
            pen.strokeStyle = pen.fillStyle = ink;
            if (p.front && p.x > 0 && p.x < w && p.y > 0 && p.y < h) {
                pen.lineWidth = 2;
                for (const after of this.#moves ? [0, 450, 900, 1900, 2350] : [0]) {
                    const k = this.#moves ? (age - after) / 1500 : 0.3;
                    if (k <= 0 || k >= 1) continue;
                    pen.globalAlpha = (1 - k) ** 1.4;
                    pen.beginPath();
                    pen.arc(p.x, p.y, 6 + 74 * lagged(k), 0, 7);
                    pen.stroke();
                }
                continue;
            }
            const [mx, my] = [w / 2, h / 2], turn = Math.atan2(p.front ? p.y - my : my - p.y, p.front ? p.x - mx : mx - p.x);
            const reach = Math.min(Math.abs((free.right - free.left) / 2 / Math.cos(turn)), Math.abs((h / 2 - 140) / Math.sin(turn)));
            pen.globalAlpha = (1 - age / PULSE) * (0.6 + 0.4 * Math.sin(now / 110));
            pen.save();
            pen.translate((free.left + free.right) / 2 + Math.cos(turn) * (reach - 16), my + Math.sin(turn) * (reach - 16));
            pen.rotate(turn);
            pen.beginPath();
            pen.moveTo(12, 0);
            pen.lineTo(-5, 9);
            pen.lineTo(0, 0);
            pen.lineTo(-5, -9);
            pen.fill();
            pen.restore();
        }
    }

    // A line from each missile to whom it was fired at, and how long it still takes at this speed.
    #countdowns(now) {
        const { world, fleet } = this.#app, pen = this.#pen, there = world.missiles, here = world.earth;
        for (const known of [this.#targets, this.#first]) for (const name of known.keys()) if (!there.some(([n]) => n === name)) known.delete(name);
        for (const [name, at] of there) {
            if (!this.#first.has(name)) this.#first.set(name, now);
            // One that has been flying for a while is not the one that was just announced.
            if (!this.#targets.has(name) && this.#fired.length && now - this.#first.get(name) < 3000) this.#targets.set(name, this.#fired.shift().other);
            const target = this.#targets.get(name), to = target && world.where(target), i = target && fleet.find(target)?.instruments;
            if (!to || !i) continue;
            const [north, east, down] = fleet.shots.get(name).velocity, way = to.at.clone().sub(at), far = way.length();
            way.divideScalar(far).applyQuaternion(here.upright(here.place(at)).invert());
            const track = (i.trackDeg ?? i.headingDeg) * RAD, speed = (i.groundSpeedKt ?? i.speedKt) * 0.5144;
            const closing = (east - Math.sin(track) * speed) * way.x + (-down - i.verticalFpm * 0.00508) * way.y - (north - Math.cos(track) * speed) * way.z;
            const [a, b] = [world.project(at), world.project(to.at)];
            if (!a.front || !b.front) continue;
            pen.globalAlpha = 0.9;
            pen.strokeStyle = pen.fillStyle = RED;
            pen.lineWidth = 1.4;
            pen.setLineDash([7, 6]);
            pen.lineDashOffset = this.#moves ? -now / 25 : 0;
            pen.beginPath();
            pen.moveTo(a.x, a.y);
            pen.lineTo(b.x, b.y);
            pen.stroke();
            pen.setLineDash([]);
            this.#corners(b.x, b.y, 17 + 3 * Math.sin(now / 90), 7);
            if (closing < 20) continue;
            pen.textAlign = 'center';
            pen.textBaseline = 'alphabetic';
            pen.shadowColor = '#000';
            pen.shadowBlur = 5;
            pen.font = `700 15px ${FONT}`;
            pen.fillText(`${(far / closing).toFixed(1)} s`, b.x, b.y + 38);
            pen.font = `600 11px ${FONT}`;
            pen.fillText('to impact', b.x, b.y + 52);
            pen.shadowBlur = 0;
            pen.textAlign = 'left';
        }
    }
}
