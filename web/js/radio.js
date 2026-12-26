// The radio: orders and questions go out, written or spoken. The pilots answer aloud, and so does the assistant, the voice of the room.
import { AMOUNTS, Assistant, USUAL_NAME } from './assistant.js';
import { Core } from './core.js';
import { carryOut, understand } from './phrases.js';
import { Hearing } from './hearing.js';
import { inWords } from './saying.js';
import { Ears, Mouth, aloud } from './voice.js';

const LANGUAGES = { 'en-US': 'English (US)', 'en-GB': 'English (UK)', 'es-ES': 'Español', 'fr-FR': 'Français', 'de-DE': 'Deutsch', 'it-IT': 'Italiano', 'pt-PT': 'Português' };
const REMEMBER = 5 * 60000; // ms in which a pilot who was called also reports by voice what happens
const PATIENCE = 2500;      // ms after which the assistant says that it is thinking
const KEY = 'fleet.radio';

const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };

export class Radio {
    settings = { voices: true, language: 'en-US', local: false, crackle: true, assistant: true, assistantName: USUAL_NAME, person: 'boss', tells: 'all', ...stored() };
    mouth = new Mouth();
    #known = null;          // the lines of the conversation that were here already
    #called = new Map();    // when each aircraft was last called
    #hint = 0;
    #open = new Map();      // the orders of this page that the commander has: their number, and the timer for "one moment"
    #speaker = null;        // who is heard now
    #captionTimer = 0;

    // $: finds an element by its id. tell(who, text): for the news.
    constructor(app, $, tell) {
        Object.assign(this, { app, $, tell });
        this.assistant = new Assistant(app, { settings: this.settings, save: () => { this.#save(); this.#fill(); }, say: (text, alarm) => this.#tellRoom(text, alarm) });
        this.core = new Core($('core'));
        this.core.level = () => this.mouth.level;
        this.mouth.onSpeak = (from, text) => this.#speaks(from, text);
        app.fleet.addEventListener('pageAsked', ({ detail: [order, request] }) => this.#asked(order, request));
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
        if (this.settings.assistant) this.mouth.wake();
    }

    // Gives an order or asks something. `texts` are ways to understand it, the likeliest first. Answers whether it went out.
    async send(texts) {
        const { fleet } = this.app, picked = this.app.names();
        try {
            for (const text of texts) {
                const { called, rest } = this.assistant.addressed(text);
                // Said to the assistant, its own business comes first. Otherwise that of the pilots.
                if (called ? await this.#room(text, rest) || await this.#pilots(text, rest, picked, true) : await this.#pilots(text, rest, picked) || await this.#room(text, rest)) return true;
            }
            if (!fleet.online) {
                await fleet.answer(await fleet.noteOrder(texts[0]), this.assistant.lost(), true);
                return true;
            }
            // The commander does not see the page, so it is told who is picked, and what people here call each other.
            const { person } = this.settings, notes = [picked.length && picked.length <= 8 && `picked on the page: ${picked.join(', ')}`, `your name: ${this.assistant.name}`, person && `call the person: ${person}`];
            const number = await fleet.giveOrder(`${texts[0]} (${notes.filter(Boolean).join('; ')})`);
            this.#open.set(number, setTimeout(() => this.#sayRoom(this.assistant.wait), PATIENCE));
            this.#state();
            return true;
        } catch (error) {
            this.tell('Radio', error.message);
            return false;
        }
    }

    // What the assistant can do by itself.
    async #room(text, rest) {
        const answer = await this.assistant.answer(rest), { fleet } = this.app;
        if (answer) await fleet.answer(await fleet.noteOrder(text), answer, true);
        return Boolean(answer);
    }

    async #pilots(text, rest, picked, called = false) {
        const { fleet } = this.app, order = understand(rest, fleet, picked);
        if (!order) return false;
        const number = await fleet.noteOrder(text);
        for (const name of order.names) this.#called.set(name, Date.now());
        const lines = await carryOut(order, fleet);
        if (!lines.length) lines.push({ from: order.names[0], text: 'already there' });
        this.assistant.about = order.names;
        if (called) await fleet.answer(number, this.assistant.passed(lines, this.settings.voices), false);
        for (const [i, { from, text }] of lines.entries()) await fleet.radio(number, from, text, i === lines.length - 1);
        return true;
    }

    // The commander wants something of the page, for an order that was given here.
    async #asked(order, request) {
        if (!this.#open.has(order)) return;
        const answer = await this.assistant.answer(request).catch(error => error.message);
        await this.app.fleet.answerPage(order, answer ?? 'not understood').catch(() => {});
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
            else if (this.#open.has(line.order)) {
                clearTimeout(this.#open.get(line.order));
                if (line.finished) this.#open.delete(line.order);
                this.#state();
            }
            this.#say(line.from, line.text, true);
        }
    }

    #say(from, text, important = false) {
        if (from === 'commander') return this.#sayRoom(text);
        if (important) this.#show(`${from}: ${text}`);
        if (this.settings.voices) this.mouth.say(from, aloud(`${from}, ${text}`), { important }); // the pilots speak English
    }

    // ---- the assistant ----

    // It answers. A commander may do so in the language of the order.
    #sayRoom(text) {
        const { language } = this.settings, english = language.startsWith('en') || !this.app.fleet.online;
        this.#speak(text, english ? 'en' : language, true);
    }

    // Something happened, and it tells.
    #tellRoom(text, alarm) { this.#speak(text, 'en', alarm, alarm); }

    #speak(text, language, important, alarm = false) {
        this.#caption(text, alarm);
        if (!this.settings.assistant) return;
        // One sentence at a time, so that the first one is heard early.
        for (const part of text.match(/(?:[^.!?\n]|[.!?](?=\S))+[.!?]*/g) ?? []) {
            if (/[\p{L}\p{N}]/u.test(part)) this.mouth.say('assistant', language.startsWith('en') ? inWords(part.trim()) : part.trim(), { language, important, alarm, assistant: true, shown: text });
        }
    }

    // Shows what it says above its sign, at least as long as it is heard.
    #caption(text, alarm = false) {
        const { $ } = this;
        $('says').textContent = text;
        $('talos').classList.toggle('alarm', alarm);
        $('talos').classList.add('open');
        clearTimeout(this.#captionTimer);
        const close = () => { if (this.#speaker === 'assistant') this.#captionTimer = setTimeout(close, 1000); else $('talos').classList.remove('open'); };
        this.#captionTimer = setTimeout(close, 3500 + text.length * 55);
    }

    #speaks(from, text) {
        this.#speaker = from;
        if (from === 'assistant' && this.$('says').textContent !== text) this.#caption(text);
        this.#state();
    }

    #state() {
        this.core.state = this.ears.listening ? 'listening' : this.#speaker === 'assistant' ? 'speaking' : this.#open.size ? 'thinking' : 'idle';
        this.$('talos').dataset.state = this.core.state;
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
        this.ears.start({ language: this.settings.language, local: this.settings.local, names: [this.assistant.name, ...[...this.app.fleet.aircraft.keys(), ...(this.app.fleet.others ?? []).map(o => o.name)].slice(0, 50).map(aloud)] });
        this.#state();
    }

    #listening(on) {
        this.$('talk_key').setAttribute('aria-pressed', on);
        this.$('talk_key').textContent = on ? 'Listening' : 'Hold to talk';
        this.mouth.hold(on);
        this.#state();
    }

    #buttons() {
        const button = this.$('talk_key');
        if (!Ears.able) {
            button.disabled = true;
            button.title = 'This browser cannot understand speech. Chrome and Edge can.';
        } else {
            button.onpointerdown = event => { if (event.button) return; button.setPointerCapture(event.pointerId); this.talk(true); };
            button.onlostpointercapture = () => this.talk(false);
            const sign = this.$('core');
            sign.onpointerdown = event => { if (event.button) return; sign.setPointerCapture(event.pointerId); this.talk(true); };
            sign.onlostpointercapture = () => this.talk(false);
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
        // The voices of the pilots, and that of the assistant
        for (const [id, key] of [['voices', 'voices'], ['assistant_voice', 'assistant']]) {
            const it = this.$(id), show = () => it.setAttribute('aria-pressed', this.settings[key]);
            it.onclick = () => {
                this.settings[key] = !this.settings[key];
                if (!this.settings[key]) this.mouth.stop();
                this.#save();
                show();
            };
            show();
        }
    }

    // Shows the settings that the assistant changes when it is asked to.
    #fill() {
        const { tells, person, assistantName } = this.$('radio_settings').querySelector('form').elements;
        tells.value = this.settings.tells;
        person.value = this.settings.person;
        assistantName.value = this.assistant.name;
    }

    // ---- settings ----

    #dialog() {
        const { language, local, crackle, tells, person, assistantName } = this.$('radio_settings').querySelector('form').elements;
        language.replaceChildren(...Object.entries(LANGUAGES).map(([id, name]) => new Option(name, id)));
        language.value = this.settings.language in LANGUAGES ? this.settings.language : 'en-US';
        this.settings.language = language.value;
        crackle.checked = this.settings.crackle;
        tells.replaceChildren(...Object.entries(AMOUNTS).map(([id, name]) => new Option(name, id)));
        this.#fill();
        tells.onchange = () => { this.settings.tells = tells.value; this.#save(); };
        person.onchange = () => { this.settings.person = person.value.trim(); this.#save(); };
        assistantName.onchange = () => { this.settings.assistantName = assistantName.value.trim(); this.#save(); this.#fill(); };
        language.onchange = () => { this.settings.language = language.value; this.#save(); this.#local(); };
        crackle.onchange = () => { this.settings.crackle = crackle.checked; this.#save(); };
        local.onchange = () => { this.settings.local = local.checked; this.#save(); this.#local(true); };
        const voices = () => {
            this.$('voice_note').textContent = Mouth.voices.length || Mouth.own ? '' : 'This browser has no voices, so all answers are only in writing.';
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
