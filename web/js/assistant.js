// The voice of the room: takes what the person says to it, does it or passes it on, and tells what happens. It is calm, brief and polite.
// It answers in English, like the pilots. What takes more than the rules of requests.js is for the commander, which then speaks in its name.
import { requests } from './requests.js';

export const USUAL_NAME = 'Talos';
// It answers to both, and to what speech recognition makes of them: "Taylor's", "Telos", "Javas".
const ALSO = String.raw`t[ae]ll?[oeiu]s|tay?lor?['’]?s?|taylers?|tailors?|thalos|jarvis|jar?v[aei]s|jervis|java['’]s`;
const SETTLE = 1200;     // ms in which things that happen together are told together
const YES = /^(?:yes|yes please|yeah|yep|sure|of course|do it|go ahead|go on|affirmative|confirm|confirmed|i am sure|certainly)$/;
const NO = /^(?:no|no thanks|nope|cancel|never mind|forget it|do not|negative|stop)$/;

// What is told by itself, and how many seconds have to pass before the same kind is told again. alarms: also with "only trouble".
const TELLS = { lost: 0, failure: 0, noFuel: 0, lowFuel: 10, missile: 25, impact: 25, tail: 30, contact: 12, contactLost: 12, repaired: 5, explosion: 10 };
export const AMOUNTS = { all: 'What matters', alarms: 'Only trouble', none: 'Nothing' };

const pick = list => list[Math.floor(Math.random() * list.length)];

export class Assistant {
    about = [];      // whom the last request was about, for "it" and "them"
    memory = [];     // what happened, the latest last
    last = '';       // what it said last
    #understand;
    #asked = null;   // what it waits for a yes to
    #told = new Map();
    #waiting = [];
    #timer = null;

    // settings: { assistantName, person, tells }, kept by save(). say(text, important) speaks.
    constructor(app, { settings, save, say }) {
        Object.assign(this, { app, settings, save, say });
        this.#understand = requests(app, this);
        app.happenings.addEventListener('happened', ({ detail }) => this.#hears(detail));
    }

    get name() { return this.settings.assistantName || USUAL_NAME; }

    // ", boss", for the end of a sentence
    get person() { return this.settings.person ? `, ${this.settings.person}` : ''; }

    quiet(on) {
        this.settings.tells = on ? 'none' : 'all';
        this.save();
    }

    callThem(words) {
        this.settings.person = words.replace(/\b[a-z]/g, l => l.toUpperCase());
        this.save();
    }

    // Asks before it does something that cannot be undone.
    ask(question, act) {
        this.#asked = { act, until: Date.now() + 30000 };
        return question;
    }

    // Whether the text is said to the assistant, and what is left without its name.
    addressed(text) {
        const own = this.name.replace(/[^\p{L}\p{N} ]/gu, '').trim(), names = own ? `${own}|${ALSO}` : ALSO;
        const first = new RegExp(`^\\s*(?:(?:hey|hi|hello|ok|okay|yo|good morning|good evening|thanks|thank you)[ ,]+)?(?:${names})(?![\\p{L}\\p{N}])[\\s,.!:;-]*`, 'iu').exec(text);
        if (first) {
            const rest = text.slice(first[0].length).trim(), greeting = /^\s*(hello|hi|good morning|good evening|thanks|thank you)\b/i.exec(text)?.[1];
            return { called: true, rest: rest || greeting || 'are you there' };
        }
        const last = new RegExp(`[\\s,]+(?:${names})[\\s.!?]*$`, 'iu').exec(text);
        return last ? { called: true, rest: text.slice(0, last.index).trim() } : { called: false, rest: text };
    }

    // Does what is asked, and resolves to the answer. null: it takes more to understand it.
    async answer(text) {
        const asked = this.#asked, words = text.toLowerCase().replace(/[^a-z ]/g, '').trim();
        this.#asked = null;
        if (asked && Date.now() < asked.until) {
            if (YES.test(words)) return this.#finish(await asked.act());
            if (NO.test(words)) return this.#finish('As you were');
        }
        const answer = await this.#understand(text);
        return answer && this.#finish(answer);
    }

    #finish(text) { return this.last = /[.!?]$/.test(text) ? text : `${text}.`; }

    // How it passes on an order to the pilots. replies: what they say, { from, text } each.
    passed(replies, aloud) {
        const refused = replies.filter(r => /^unable, /.test(r.text)), some = refused.length < replies.length;
        const yes = pick([`Right away${this.person}`, `Of course${this.person}`, 'Consider it done', `As you wish${this.person}`]);
        const no = pick([`I am afraid not${this.person}`, `That will not do${this.person}`]);
        // Without the voices of the pilots, it says what they answer.
        return this.#finish(aloud ? (some ? yes : no) : `${some ? yes : no}. ${replies.slice(0, 2).map(r => `${r.from}: ${r.text.replace(/^unable, /, '')}`).join('. ')}`);
    }

    get wait() { return pick(['One moment', 'Let me see', `Working on it${this.person}`]); }

    lost() {
        return this.#finish('That one is beyond me without a language model. Ask "what can you do", or start the commander for the rest');
    }

    // ---- what happens ----

    #hears(what) {
        this.memory.push(what);
        if (this.memory.length > 100) this.memory.shift();
        const { kind, level } = what, { tells = 'all' } = this.settings;
        if (!(kind in TELLS) || tells === 'none' || (tells === 'alarms' && level !== 'alarm') || (kind === 'lost' && level !== 'alarm')) return;
        // What comes at whoever flies here is always told.
        const mine = this.#self && [what.other, what.name].includes(this.#self);
        if (!mine && Date.now() - (this.#told.get(kind) ?? -Infinity) < TELLS[kind] * 1000) return;
        this.#told.set(kind, Date.now());
        this.#waiting.push(what);
        this.#timer ??= setTimeout(() => { this.#timer = null; this.#tell(); }, SETTLE);
    }

    // The aircraft that the person flies
    get #self() { return this.app.flying?.name ?? null; }

    #tell() {
        const all = this.#waiting.splice(0), few = all.sort((a, b) => (b.level === 'alarm') - (a.level === 'alarm')).slice(0, 3);
        const texts = few.map(h => this.#sentence(h));
        if (all.length > few.length) texts.push(`And ${all.length - few.length} more`);
        this.last = `${texts.join('. ')}.`;
        this.say(this.last, few[0].level === 'alarm');
    }

    #sentence({ kind, level, name, other, text }) {
        const me = this.#self;
        if (me && other === me && kind === 'missile') return 'Missile inbound. It is meant for you';
        if (me && other === me && kind === 'tail') return `${name} is right behind you`;
        if (me && name === me && kind === 'tail') return `You have ${other}. Stay with it`;
        if (me && name === me && kind === 'lowFuel') return 'You are low on fuel';
        if (kind === 'failure') return `${pick(['Attention', 'We have a problem'])}. ${text.replace(/: (.)/, (_, l) => `, ${l.toLowerCase()}`)}`;
        if (kind === 'lowFuel') return `${name} is getting low on fuel`;
        if (kind === 'explosion') return 'I see an explosion';
        return level === 'alarm' && kind === 'lost' ? `We have lost ${other ? 'two' : 'one'}. ${text}` : text;
    }
}
