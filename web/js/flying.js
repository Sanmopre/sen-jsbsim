// A person flies one of the aircraft: takes the stick, sees it from behind, and counts who is behind whom if it is in a mock fight.
import { Vector3 } from '../vendor/three.js';
import { Hands } from './hand.js';
import { Hud } from './hud.js';

const EVERY = 50;       // ms between two positions of the stick. The pilot takes over after a second without
const LATE = 300;       // ms after which the next position goes out, even if the answers to the last ones are missing
const QUICK = 80;       // ms that the page draws behind while somebody flies, instead of 130. News come every 50
const SEEN = 40000;     // m
const ROUND = 15;       // s behind the others that win a round
const RAD = Math.PI / 180;

// Whether a is on the tail of b: near, with the nose towards it, and seeing it from behind.
export function onTail(a, b) {
    const way = b.at.clone().sub(a.at), away = way.length();
    if (away > 1500 || away < 1) return false;
    way.divideScalar(away);
    const nose = ({ turn }) => new Vector3(0, 0, -1).applyQuaternion(turn);
    return nose(a).dot(way) > Math.cos(30 * RAD) && nose(b).dot(way) > Math.cos(60 * RAD);
}

const fights = aircraft => aircraft?.mission?.task === 'mock fight';

export class Flying {
    name = null;     // the aircraft that somebody flies here, or null
    onLeave = () => {}; // (name, whether the aircraft is gone)
    #hud;
    #hands;
    #timer;
    #target = null;
    #rivals = new Map(); // in a mock fight: [name, whether it fights too]. The pilot goes on with it afterwards
    #fought = false; // whether the aircraft was in a fight already
    #score = null;
    #having = true;  // whether the pilot has let go of the stick
    #lines = [];     // { text, until }
    #last = 0;

    // app: { fleet, world }
    constructor(app, canvas) {
        this.app = app;
        this.canvas = canvas;
        this.#hud = new Hud(canvas, app.world);
        app.world.onDrawn = (w, h) => { if (this.name) this.#draw(w, h); };
        app.fleet.addEventListener('removed', ({ detail }) => { if (detail === this.name) this.#end(true); });
        app.fleet.addEventListener('disconnected', () => { if (this.name) this.#end(false); });
        app.fleet.addEventListener('news', ({ detail: { name, text } }) => { if (name === this.name && !/^nobody at the stick/.test(text)) this.say(text); });
        app.fleet.addEventListener('news', ({ detail: { name, text } }) => { if (this.name === name) this.say(text); });
        app.fleet.addEventListener('detonated', ({ detail: [, , , , text] }) => { if (this.name && text) this.say(text); });
    }

    enter(name) {
        const aircraft = this.app.fleet.aircraft.get(name);
        if (!aircraft) return;
        if (this.name) this.leave();
        this.name = name;
        this.#rivals = new Map();
        this.#score = null;
        this.#fought = fights(aircraft);
        if (this.#fought && aircraft.mission.chasing) this.#rivals.set(aircraft.mission.chasing, false);
        this.#meet();
        this.#target = null;
        this.#lines = [];
        this.#having = true;
        this.#last = performance.now();
        // Whoever starts at idle would only fall.
        this.#hands = new Hands(Math.max(0.5, aircraft.instruments.throttle), what => this.#act(what));
        this.app.fleet.lag = QUICK;
        document.activeElement?.blur();
        document.body.classList.add('flying');
        this.canvas.hidden = false;
        this.app.world.chase = { yaw: 0, pitch: 0, watch: null };
        this.app.world.look('behind', name);
        this.say('You have it. Escape gives it back');
        this.#timer = setInterval(() => this.#steer(), EVERY);
        this.#steer();
    }

    // Gives the aircraft back to its pilot, who goes on with the fight.
    leave() {
        if (!this.name) return;
        const { fleet } = this.app, name = this.name, goesOn = ([n, fought]) => fleet.find(n) && (!fought || fights(fleet.aircraft.get(n)));
        const rivals = [...this.#rivals].filter(goesOn).map(([n]) => n);
        this.#end(false);
        fleet.order(name, ...(rivals.length ? ['mockFight', rivals] : ['levelOff'])).catch(() => {});
    }

    say(text, seconds = 5) {
        this.#lines.push({ text, until: performance.now() + seconds * 1000 });
        if (this.#lines.length > 3) this.#lines.shift();
    }

    aim(name) {
        if (name !== this.name && this.app.fleet.find(name)) this.#target = name;
    }

    // The fight that it was in goes on, and whoever comes after it begins one.
    #meet() {
        const { aircraft } = this.app.fleet, me = aircraft.get(this.name);
        const fighting = [...aircraft.values()].filter(a => a !== me && fights(a)), against = a => me.team !== 'neutral' && a.team !== 'neutral' && a.team !== me.team;
        if (!this.#fought) this.#fought = fighting.some(a => a.mission.chasing === this.name);
        for (const a of fighting) if (a.mission.chasing === this.name || (this.#fought && against(a))) this.#rivals.set(a.name, true);
        if (this.#rivals.size) this.#score ??= { mine: 0, theirs: 0, won: 0, lost: 0 };
    }

    #end(gone) {
        const name = this.name;
        clearInterval(this.#timer);
        this.#hands.close();
        this.name = null;
        this.app.fleet.lag = 130;
        this.app.world.chase = null;
        document.body.classList.remove('flying');
        this.canvas.hidden = true;
        this.#hud.clear();
        this.onLeave(name, gone);
    }

    #act(what) {
        const { fleet } = this.app, name = this.name;
        const order = async (...order) => {
            try {
                const { accepted, message } = await fleet.order(name, ...order);
                if (!accepted && this.name === name) this.say(message);
            } catch { /* it has just gone */ }
        };
        if (what === 'leave') this.leave();
        else if (what === 'view') this.app.world.look('behind', name); // after the mouse has turned it
        else if (what === 'flares') order('dropFlares', 6);
        else if (what === 'missile') this.#target ? order('fireMissile', this.#target) : this.say('There is nobody to fire at');
        else if (what === 'next') {
            const names = this.#others().filter(o => this.#counts(o)).map(o => o.name);
            this.#target = names[(names.indexOf(this.#target) + 1) % names.length] ?? null;
        }
    }

    async #steer() {
        const { fleet } = this.app, hands = this.#hands, name = this.name;
        const now = performance.now();
        hands.read(Math.min(0.2, (now - this.#read) / 1000 || 0));
        this.#read = now;
        if (this.name !== name) return; // a button of the gamepad ended it
        this.#shoot(hands);
        // Do not wait for each answer, which would double the pause on a slow computer, but do not pile them up either.
        // The pilot takes over after a second without, so it goes on when the answers are late.
        if (this.#waiting >= 3 && now - this.#sent < LATE) return;
        this.#sent = now;
        ++this.#waiting;
        try {
            const reply = await fleet.order(name, 'takeStick', hands.roll, hands.pull, hands.rudder, hands.throttle, hands.holds('brakes'));
            // Near the ground the pilot keeps it for a while. Asking on gets it back as soon as it is safe.
            if (this.name === name) this.#having = reply.accepted;
        } catch { /* the aircraft or the connection is gone, and somebody tells */ }
        --this.#waiting;
    }
    #read = 0;
    #sent = 0;
    #waiting = 0; // answers that are still to come

    async #shoot(hands) {
        if (!hands.holds('bullets') || this.#firing) return;
        this.#firing = true;
        hands.shake(0.5, 200);
        try { await this.app.fleet.order(this.name, 'fireBullets', 3); } catch { /* gone */ }
        setTimeout(() => { this.#firing = false; }, 250);
    }
    #firing = false;

    // Everybody else in sight, the nearest first.
    #others() {
        const { fleet, world } = this.app, me = world.where(this.name);
        if (!me) return [];
        const list = [];
        for (const { name, team } of [...fleet.aircraft.values(), ...fleet.others]) {
            const place = name !== this.name && world.where(name);
            if (!place) continue;
            const away = place.at.distanceTo(me.at);
            if (away < SEEN) list.push({ name, team, away, at: place.at, turn: place.turn });
        }
        return list.sort((a, b) => a.away - b.away);
    }

    // Whether the next-rival button stops at this one: those in the fight if there is one, or else everybody of another team.
    #counts({ name, team }) {
        if (this.#rivals.size) return this.#rivals.has(name);
        const mine = this.app.fleet.aircraft.get(this.name)?.team;
        return mine === 'neutral' || (team !== 'neutral' && team !== mine);
    }

    #count(me, others, seconds) {
        const score = this.#score, rivals = others.filter(o => this.#rivals.has(o.name));
        const mine = rivals.find(o => onTail(me, o)), theirs = rivals.find(o => onTail(o, me));
        if (mine) score.mine += seconds;
        if (theirs) score.theirs += seconds;
        if (score.mine >= ROUND || score.theirs >= ROUND) {
            const won = score.mine >= score.theirs;
            ++score[won ? 'won' : 'lost'];
            score.mine = score.theirs = 0;
            this.say(won ? 'This round is yours' : 'This round is theirs', 8);
        }
        return theirs ? `${theirs.name} is behind you` : '';
    }

    #draw(w, h) {
        const { fleet, world } = this.app, me = fleet.aircraft.get(this.name), now = performance.now();
        if (!me) return;
        const seconds = Math.min(1, (now - this.#last) / 1000), i = me.instruments;
        this.#last = now;
        this.#meet();
        const others = this.#others();
        if (!others.some(o => o.name === this.#target)) this.#target = others.find(o => this.#counts(o))?.name ?? null;
        for (const o of others) o.target = o.name === this.#target;
        const { look } = this.#hands;
        world.chase = { yaw: (look?.x ?? 0) * 150, pitch: -(look?.y ?? 0) * 80, watch: this.#hands.holds('watch') ? this.#target : null };

        const place = world.where(this.name);
        let alarm = this.#score && place ? this.#count(place, others, seconds) : '';
        const height = Math.min(i.heightFt, i.altitudeFt - world.heightAt({ lat: i.latitudeDeg, lon: i.longitudeDeg }) / 0.3048);
        if (i.verticalFpm < 0 && height / (-i.verticalFpm / 60) < 8) alarm = 'Pull up';
        else if (i.speedKt < me.model.minSpeedKt) alarm = 'Too slow: nose down and more throttle';

        if (i.loadG > 6 && Math.random() < seconds * 4) this.#hands.shake(Math.min(0.6, (i.loadG - 5) / 8), 200);

        this.#lines = this.#lines.filter(l => l.until > now);
        const score = this.#score && { ...this.#score, mine: this.#score.mine / ROUND, theirs: this.#score.theirs / ROUND };
        this.#hud.draw(w, h, {
            me, hands: this.#hands, height, having: this.#having, others, score, alarm, lines: this.#lines.map(l => l.text),
        });
    }
}
