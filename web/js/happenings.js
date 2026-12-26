// What happens in the simulation, as one stream for whoever tells about it: the feed, the sounds and the assistant.
// Sends 'happened' with { kind, level, name, other, text, at, time }:
//   kind    arrived, lost, contact, contactLost, missile, impact, explosion, guns, failure, repaired, tail, lowFuel, noFuel, recording
//   level   alarm (somebody is in trouble or gone), notice, or info
//   name    whom it is about, or ''. other: the target of a missile, the rival, or who else collided, or ''
//   text    a short sentence in English, to be read
//   at      where: { lat, lon, alt in metres }, or null
//   time    Date.now()
import { kindOf, troublesOf } from './catalog.js';

const SETTLE = 2500;  // ms after a new connection or recording in which those who come were there before
const CRASHES = 3000; // ms in which somebody's end and the news of the crash belong together

export class Happenings extends EventTarget {
    #quietUntil = Infinity;
    #broken = new Map();  // what is wrong with each aircraft: a text for each trouble
    #crashed = new Map(); // when each of them crashed
    #places = new Map();  // where each was last, as those who are gone cannot be asked

    constructor(fleet) {
        super();
        this.fleet = fleet;
        const on = (event, act) => fleet.addEventListener(event, ({ detail }) => act(detail));
        const settle = () => { this.#quietUntil = Date.now() + SETTLE; };
        on('connected', settle);
        on('recorder', state => {
            settle();
            const path = fleet.recorder.path.split(/[\\/]/).at(-1);
            this.#tell('recording', 'info', '', { recording: 'Recording', playing: `Playing ${path}` }[state] ?? 'The recorder has stopped');
        });
        on('added', name => {
            this.#broken.set(name, new Set(troublesOf(fleet.aircraft.get(name))));
            const { model, team } = fleet.aircraft.get(name);
            this.#comes('arrived', 'info', name, `${name} has arrived: ${model.name}${team === 'neutral' ? '' : `, ${team} team`}`);
        });
        on('removed', name => {
            this.#broken.delete(name);
            // The news of a crash can come just after this.
            setTimeout(() => {
                if (Date.now() - (this.#crashed.get(name) ?? -Infinity) > CRASHES && !fleet.aircraft.has(name)) this.#comes('lost', 'info', name, `${name} has left`);
            }, 500);
        });
        on('contactAdded', name => {
            if (fleet.aircraft.has(name)) return;
            const contact = fleet.contacts.get(name);
            this.#comes('contact', 'notice', name, `New contact: ${name}, ${kindOf(contact)}${contact.team === 'neutral' ? '' : `, ${contact.team} team`}`);
        });
        on('contactRemoved', name => { if (!fleet.aircraft.has(name)) this.#comes('contactLost', 'notice', name, `Contact lost: ${name}`); });
        on('fired', ({ from, target, missile, at }) => (missile
            ? this.#tell('missile', 'notice', from, `${from} has fired a missile${target && ` at ${target}`}`, target, at)
            : this.#tell('guns', 'info', from, `${from} fires its guns`, '', at)));
        on('detonated', ([lat, lon, altitudeFt, , text]) => this.#blast(text, { lat, lon, alt: altitudeFt * 0.3048 }));
        on('troubles', name => this.#troubles(name));
        on('news', ({ name, text }) => {
            const tail = /^on the tail of (\S+)$/.exec(text)?.[1];
            if (tail) this.#tell('tail', 'notice', name, `${name} is on the tail of ${tail}`, tail);
            else if (text === 'low on fuel') this.#tell('lowFuel', 'notice', name, `${name} is low on fuel`);
            else if (/^(out of fuel|no engine left), gliding$/.test(text)) this.#tell('noFuel', 'alarm', name, `${name} is ${text.startsWith('out') ? '' : 'left with '}${text}`);
        });
        this.timer = setInterval(() => { for (const { name } of [...fleet.aircraft.values(), ...fleet.contacts.values()]) this.where(name); }, 1000);
    }

    // Where somebody is, or was last: { lat, lon, alt } or null
    where(name) {
        const i = this.fleet.find(name)?.instruments;
        if (i) this.#places.set(name, { lat: i.latitudeDeg, lon: i.longitudeDeg, alt: i.altitudeFt * 0.3048 });
        return this.#places.get(name) ?? null;
    }

    #blast(text, at) {
        const missile = /^a missile from (\S+) reached (\S+)$/.exec(text), crash = /^(\S+)(?: hit the ground| and (\S+) collided)$/.exec(text);
        if (missile) {
            const [, from, hit] = missile, other = hit === 'nobody' ? '' : hit;
            this.#tell('impact', 'notice', from, other ? `The missile from ${from} has reached ${other}` : `The missile from ${from} has reached nobody`, other, at);
        } else if (crash) {
            const [, name, other = ''] = crash;
            for (const n of [name, other]) this.#crashed.set(n, Date.now());
            this.#tell('lost', 'alarm', name, other ? `${name} and ${other} have collided` : `${name} has hit the ground`, other, at);
        } else if (text) this.#tell('explosion', 'notice', '', 'Explosion', '', at);
    }

    #troubles(name) {
        const aircraft = this.fleet.aircraft.get(name), before = this.#broken.get(name) ?? new Set(), now = new Set(troublesOf(aircraft));
        this.#broken.set(name, now);
        // A fire that burnt out is no new trouble.
        const fresh = [...now].filter(t => !before.has(t) && !/burnt out$/.test(t));
        if (fresh.length) this.#tell('failure', 'alarm', name, `${name}: ${fresh.join(', ')}`);
        else if (before.size && !now.size) this.#tell('repaired', 'notice', name, `${name} is in order again`);
    }

    // Somebody comes or goes. At the start, everybody does.
    #comes(kind, level, name, text) {
        if (Date.now() > this.#quietUntil) this.#tell(kind, level, name, text);
    }

    #tell(kind, level, name, text, other = '', at = name ? this.where(name) : null) {
        this.dispatchEvent(new CustomEvent('happened', { detail: { kind, level, name, other, text, at, time: Date.now() } }));
    }
}
