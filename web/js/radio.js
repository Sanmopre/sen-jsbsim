// The radio: orders go out, written or spoken, and the pilots answer aloud.
import { carryOut, understand } from './phrases.js';
import { Hearing } from './hearing.js';
import { Ears, Mouth, aloud } from './voice.js';

const LANGUAGES = { 'en-US': 'English (US)', 'en-GB': 'English (UK)', 'es-ES': 'Español', 'fr-FR': 'Français', 'de-DE': 'Deutsch', 'it-IT': 'Italiano', 'pt-PT': 'Português' };
const REMEMBER = 5 * 60000; // ms in which a pilot who was called also reports by voice what happens
const KEY = 'fleet.radio';

const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };

export class Radio {
    settings = { voices: true, language: 'en-US', local: false, crackle: true, ...stored() };
    mouth = new Mouth();
    #known = null;          // the lines of the conversation that were here already
    #called = new Map();    // when each aircraft was last called
    #hint = 0;

    // $: finds an element by its id. tell(who, text): for the news.
    constructor(app, $, tell) {
        Object.assign(this, { app, $, tell });
        this.ears = new Ears({
            heard: texts => { this.#listening(false); $('speak').elements.text.value = ''; this.send(texts); },
            partly: text => { $('speak').elements.text.value = text; this.#show(text); },
            trouble: text => { this.#listening(false); $('speak').elements.text.value = ''; app.hint(text); setTimeout(() => app.hint(), 5000); },
        });
        app.fleet.addEventListener('news', ({ detail: { name, text } }) => {
            if (Date.now() - (this.#called.get(name) ?? -Infinity) < REMEMBER) this.#say(name, text);
        });
        this.#buttons();
        this.#dialog();
    }

    // Gives an order. `texts` are ways to understand it, the likeliest first. Answers whether it went out.
    async send(texts) {
        const { fleet } = this.app, picked = this.app.names();
        try {
            for (const text of texts) {
                const order = understand(text, fleet, picked);
                if (!order) continue;
                const number = await fleet.noteOrder(text);
                for (const name of order.names) this.#called.set(name, Date.now());
                const lines = await carryOut(order, fleet);
                if (!lines.length) lines.push({ from: order.names[0], text: 'already there' });
                for (const [i, { from, text }] of lines.entries()) await fleet.radio(number, from, text, i === lines.length - 1);
                return true;
            }
            // The commander does not see the page, so it is told who is picked.
            await fleet.giveOrder(picked.length && picked.length <= 8 ? `${texts[0]} (picked on the page: ${picked.join(', ')})` : texts[0]);
            return true;
        } catch (error) {
            this.tell('Radio', error.message);
            return false;
        }
    }

    // Speaks what is new in the conversation.
    follow(lines) {
        const before = this.#known, key = l => `${l.order} ${l.from} ${l.text}`;
        this.#known = lines.map(key);
        if (!before || !this.app.fleet.connected) return; // what was said before the page came
        // The oldest lines go when there are very many.
        let gone = 0;
        while (gone < before.length && !before.slice(gone).every((k, i) => k === this.#known[i])) ++gone;
        for (const line of lines.slice(before.length - gone)) {
            if (line.from === 'you') continue;
            if (line.from !== 'commander') this.#called.set(line.from, Date.now());
            this.#say(line.from, line.text, true);
        }
    }

    #say(from, text, important = false) {
        const commander = from === 'commander';
        if (important) this.#show(commander ? text : `${from}: ${text}`);
        if (!this.settings.voices) return;
        // The pilots speak English; the commander answers in the language of the order.
        const language = commander ? this.settings.language : 'en';
        if (!commander) return this.mouth.say(from, aloud(`${from}, ${text}`), { language, important });
        for (const part of text.match(/[^.!?\n]+[.!?]*/g) ?? []) this.mouth.say(from, language.startsWith('en') ? aloud(part.trim()) : part.trim(), { language, important });
    }

    // While somebody flies the panels are hidden, so the words are shown over the view.
    #show(text) {
        if (!document.body.classList.contains('flying')) return;
        this.app.hint(text);
        clearTimeout(this.#hint);
        this.#hint = setTimeout(() => this.app.hint(), 6000);
    }

    #save() {
        try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* a private window */ }
        this.mouth.crackle = this.settings.crackle;
    }

    // ---- talking ----

    talk(on) {
        if (!on) return this.ears.stop();
        if (this.ears.listening || !this.app.fleet.connected) return;
        this.#listening(true);
        this.ears.start({ language: this.settings.language, local: this.settings.local, names: [...this.app.fleet.aircraft.keys(), ...(this.app.fleet.others ?? []).map(o => o.name)].slice(0, 50).map(aloud) });
    }

    #listening(on) {
        this.$('talk_key').setAttribute('aria-pressed', on);
        this.$('talk_key').textContent = on ? 'Listening' : 'Hold to talk';
        this.mouth.hold(on);
    }

    #buttons() {
        const button = this.$('talk_key'), voices = this.$('voices');
        if (!Ears.able) {
            button.disabled = true;
            button.title = 'This browser cannot understand speech. Chrome and Edge can.';
        } else {
            button.onpointerdown = event => { if (event.button) return; button.setPointerCapture(event.pointerId); this.talk(true); };
            button.onlostpointercapture = () => this.talk(false);
            let held = null; // the key that is down
            const typing = e => e.target.matches?.('input:not([type=checkbox]), select, textarea') || document.querySelector('dialog[open]');
            addEventListener('keydown', event => {
                const own = event.target === button && ['Space', 'Enter'].includes(event.code);
                if (!own && (event.code !== 'KeyT' || event.ctrlKey || event.altKey || event.metaKey || typing(event))) return;
                event.preventDefault();
                if (event.repeat || held) return;
                held = event.code;
                this.talk(true);
            });
            addEventListener('keyup', event => { if (event.code === held) { held = null; this.talk(false); } });
            addEventListener('blur', () => { if (held) { held = null; this.talk(false); } });
        }
        const show = () => voices.setAttribute('aria-pressed', this.settings.voices);
        voices.onclick = () => {
            this.settings.voices = !this.settings.voices;
            if (!this.settings.voices) this.mouth.stop();
            this.#save();
            show();
        };
        show();
    }

    // ---- settings ----

    #dialog() {
        const { language, local, crackle } = this.$('radio_settings').querySelector('form').elements;
        language.replaceChildren(...Object.entries(LANGUAGES).map(([id, name]) => new Option(name, id)));
        language.value = this.settings.language in LANGUAGES ? this.settings.language : 'en-US';
        this.settings.language = language.value;
        crackle.checked = this.settings.crackle;
        language.onchange = () => { this.settings.language = language.value; this.#save(); this.#local(); };
        crackle.onchange = () => { this.settings.crackle = crackle.checked; this.#save(); };
        local.onchange = () => { this.settings.local = local.checked; this.#save(); this.#local(true); };
        const voices = () => {
            this.$('voice_note').textContent = Mouth.voices.length ? '' : 'This browser has no voices, so the pilots only answer in writing.';
        };
        voices();
        globalThis.speechSynthesis?.addEventListener?.('voiceschanged', voices);
        this.#save();
        // Only asked when it matters: some browsers without a speech service, such as those for tests, crash on the question.
        document.querySelector('[data-open=radio_settings]').addEventListener('click', () => this.#local());
        if (this.settings.local) this.#local();
    }

    // Shows whether speech can be understood on this computer, and gets what it takes when `asked` to.
    async #local(asked = false) {
        const { local } = this.$('radio_settings').querySelector('form').elements, note = text => { this.$('local_note').textContent = text; };
        const { language } = this.settings, name = LANGUAGES[language];
        if (Ears.own) {
            local.checked = local.disabled = true;
            return note(Hearing.able(language) ? 'What you say stays on this computer.' : `${name} is not understood here when spoken. You can write it.`);
        }
        let state = Ears.able ? await Ears.local(language) : 'unavailable';
        if (this.settings.local && asked && ['downloadable', 'downloading'].includes(state)) {
            note(`The browser downloads ${name}.`);
            state = await Ears.install(language) ? 'available' : 'failed';
        }
        if (language !== this.settings.language) return; // changed meanwhile
        const can = !['unavailable', 'failed'].includes(state);
        if (!can || (state !== 'available' && this.settings.local && !asked)) this.settings.local = false;
        local.disabled = state === 'unavailable';
        local.checked = this.settings.local;
        this.#save();
        note(!Ears.able ? 'This browser cannot understand speech. Chrome and Edge can.'
            : state === 'unavailable' ? `This browser cannot do that for ${name}. What you say goes to the speech service of the browser.`
                : state === 'failed' ? `The download of ${name} did not work.`
                    : this.settings.local ? 'What you say stays on this computer.' : 'Without this, what you say goes to the speech service of the browser. The first time it takes a download.');
    }
}
