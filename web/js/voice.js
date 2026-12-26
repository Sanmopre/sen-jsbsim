// Ears and a mouth for the page, both from the browser: speech recognition, and voices with the sounds of a radio around them.
// The program with its own window has no speech recognition in its browser engine, and brings its own.
import { Hearing } from './hearing.js';

const inProgram = Boolean(globalThis.fleetApp);
import { inWords } from './saying.js';

const Recognition = inProgram ? Hearing : globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;

const WHY = {
    'not-allowed': inProgram ? 'Fleet may not use the microphone. Allow it in the settings of your computer.' : 'The browser may not use the microphone. Allow it next to the address of the page.',
    'service-not-allowed': 'The browser does not allow speech recognition here.',
    'audio-capture': 'There is no microphone.',
    network: 'The browser does not reach its service for speech. Try "Understand speech on this computer" in the settings of the radio.',
    'language-not-supported': 'This language is not understood here when spoken. You can write it.',
    'no-speech': 'Nothing was heard.',
};
const PATIENCE = Recognition?.patience ?? 4000; // ms for the last words, after the button is let go

export class Ears {
    #now = null;

    // heard(texts): what was said, the likeliest first. partly(text): what it sounds like so far. trouble(text)
    constructor({ heard, partly, trouble }) {
        Object.assign(this, { heard, partly, trouble });
    }

    static get able() { return Boolean(Recognition); }

    // Whether the program understands speech by itself, on this computer
    static get own() { return inProgram; }

    get listening() { return Boolean(this.#now); }

    // names: words that are likely to come. local: on this computer, without a service on the internet.
    start({ language, local, names }) {
        this.#now?.drop();
        const ears = new Recognition();
        ears.lang = language;
        ears.continuous = ears.interimResults = true;
        ears.maxAlternatives = 5;
        if (inProgram) ears.names = names;
        if (local) {
            ears.processLocally = true;
            if (globalThis.SpeechRecognitionPhrase && 'phrases' in ears) ears.phrases = names.map(name => new globalThis.SpeechRecognitionPhrase(name, 5));
        }
        let results = [], problem = null, timer;
        const end = () => {
            if (this.#now !== now) return;
            this.#now = null;
            clearTimeout(timer);
            const best = results.map(r => r[0].transcript).join(' ').trim();
            if (!best) return this.trouble(WHY[problem] ?? (problem ? `Speech recognition: ${problem}` : WHY['no-speech']));
            // Other ways to hear it, when it came in one piece.
            const others = results.length === 1 ? [...results[0]].slice(1).map(a => a.transcript.trim()) : [];
            this.heard([best, ...others]);
        };
        const now = this.#now = {
            drop: () => { this.#now = null; clearTimeout(timer); ears.abort(); },
            stop: () => { ears.stop(); timer = setTimeout(() => { end(); ears.abort(); }, PATIENCE); },
        };
        ears.onresult = event => {
            results = [...event.results];
            if (this.#now === now) this.partly(results.map(r => r[0].transcript).join(' ').trim());
        };
        ears.onerror = event => { problem = event.error; };
        ears.onend = end;
        try {
            ears.start();
        } catch (error) {
            problem = error.message;
            end();
        }
    }

    stop() { this.#now?.stop(); }

    // Whether speech in this language can be understood on this computer: unavailable, downloadable, downloading or available
    static async local(language) {
        try { return await Recognition.available({ langs: [language], processLocally: true }); } catch { return 'unavailable'; }
    }

    static async install(language) {
        try { return await Recognition.install({ langs: [language], processLocally: true }); } catch { return false; }
    }
}

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const oneByOne = number => [...String(number)].map(d => DIGITS[d] ?? d).join(' ');

// How a height is said: 12500 is "one two thousand five hundred".
function height(feet) {
    const n = Math.round(feet / 100) * 100, thousands = Math.floor(n / 1000), hundreds = (n % 1000) / 100;
    return [thousands && `${oneByOne(thousands)} thousand`, hundreds && `${DIGITS[hundreds]} hundred`].filter(Boolean).join(' ') || 'zero';
}

// Text as it is said on the radio: digits one by one, units in full, and names that can be pronounced.
export function aloud(text) {
    return text
        .replace(/(-?[\d.]+) ft\/min\b/g, (_, n) => `${Math.round(n)} feet a minute`)
        .replace(/\b(\d+),(\d{3})\b/g, '$1$2')
        .replace(/\b(\d+) ft\b/g, (_, n) => `${height(Number(n))} feet`)
        .replace(/\b(\d+) kt\b/g, (_, n) => `${oneByOne(n)} knots`)
        .replace(/\b(heading|inbound|turning (?:left|right) to) (\d{3})\b/g, (_, word, n) => `${word} ${oneByOne(n)}`)
        .replace(/\b(\d+)(?:\.0)? g\b/g, '$1 G')
        .replace(/\b(\d+) km\b/g, '$1 kilometres').replace(/\b(\d+) m\b/g, '$1 metres').replace(/\b(\d+) s\b/g, '$1 seconds')
        .replace(/([A-Za-z])_?(\d{1,2})(?:_(\d+))?\b/g, (_, letter, n, more) => (more ? `${letter} ${n} ${oneByOne(more)}` : `${letter} ${oneByOne(n)}`))
        .replaceAll('_', ' ');
}

const hash = text => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
// The voices that come with the program with its own window (app/mouth.js), by their numbers in Kokoro: a calm British one for the assistant,
// and American and British ones for the pilots, who only get them on a computer without voices of its own.
const OWN_ASSISTANT = 26, OWN_PILOTS = [11, 12, 13, 14, 15, 16, 18, 2, 3, 6, 9, 24, 25, 27, 21];
const BRITISH = /\b(?:george|ryan|daniel|thomas|oliver|arthur|uk english male|alfie|elliot|ethan|noah)\b/i; // men among the voices of the systems
const MOST_WAITING = 6; // calls that wait; more than that would be old news when their turn comes

export class Mouth {
    crackle = true;
    #waiting = [];
    #speaking = false;
    #quiet = false;
    #audio = null;
    #ahead = null;    // the next sentence, which is made while the last one is heard
    #sound = null;    // { source, level } of what is heard now
    #stopped = () => {};
    onSpeak = () => {}; // (who, text), and (null) when it is over

    static get voices() { return globalThis.speechSynthesis?.getVoices() ?? []; }

    // Whether the program around the page has voices.
    static get own() { return Boolean(globalThis.fleetApp?.speak); }

    // Gets the voices of the program ready, before there is something to say.
    wake() { globalThis.fleetApp?.wakeMouth?.(); }

    // from: who speaks. Each has always the same voice. important: goes before the others and may push them out of the queue, but is never pushed out itself.
    // alarm: is said even if the person talks in between.
    // assistant: the voice of the room, without the sounds of a radio. shown: the text as it is written.
    say(from, text, { language = 'en', important = false, alarm = false, assistant = false, shown = text } = {}) {
        if ((!globalThis.speechSynthesis && !Mouth.own) || !text) return;
        const it = { from, text, language, important, alarm, assistant, shown }, first = important ? this.#waiting.findIndex(w => !w.important) : -1;
        this.#waiting.splice(first < 0 ? this.#waiting.length : first, 0, it);
        while (this.#waiting.length > MOST_WAITING) {
            const least = this.#waiting.findIndex(w => !w.important);
            this.#waiting.splice(Math.max(0, least), 1);
        }
        this.#next();
    }

    // Silent while the person talks, so that the microphone does not hear the pilots. What the assistant was still going to say is old by then,
    // unless it is an alarm.
    hold(on) {
        if (on) this.#waiting = this.#waiting.filter(w => w.alarm || !w.assistant);
        this.#quiet = on;
        if (on && this.#speaking) this.#hush();
        if (!on) this.#next();
    }

    stop() {
        this.#waiting = [];
        this.#hush();
    }

    // How loud it is now, 0 to 1. null: nobody can tell, as with the voices of the system.
    get level() {
        if (!this.#sound) return null;
        const { meter, samples } = this.#sound;
        meter.getFloatTimeDomainData(samples);
        return Math.min(1, Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length) * 7);
    }

    #hush() {
        globalThis.speechSynthesis?.cancel();
        this.#stopped();
    }

    async #next() {
        if (this.#speaking || this.#quiet || !this.#waiting.length) return;
        this.#speaking = true;
        const it = this.#waiting.shift(), voice = this.#voiceFor(it);
        const made = voice.own === undefined ? null : await this.#make(it, voice.own);
        const following = this.#waiting[0], next = following && this.#voiceFor(following);
        if (next?.own !== undefined) this.#make(following, next.own);
        if (!this.#quiet) {
            this.onSpeak(it.from, it.shown);
            const noise = it.assistant ? null : this.#open();
            await (made ? this.#play(made, it.assistant) : this.#speak(it, voice));
            noise?.();
            this.onSpeak(null);
        }
        await new Promise(resolve => setTimeout(resolve, it.assistant ? 120 : 250));
        this.#speaking = false;
        this.#next();
    }

    // Which voice somebody has: { voice, pitch, rate } of the system, or { own } of the program around the page.
    #voiceFor({ from, language, assistant }) {
        const h = hash(from), short = language.slice(0, 2), of = v => v.lang.replace('_', '-').toLowerCase();
        const voices = Mouth.voices.filter(v => of(v).startsWith(short)), near = voices.filter(v => v.localService); // these answer faster, and send nothing anywhere
        const choice = near.length ? near : voices;
        if (assistant) {
            if (Mouth.own && short === 'en') return { own: OWN_ASSISTANT };
            const british = voices.filter(v => of(v).startsWith('en-gb'));
            return { voice: short === 'en' ? british.find(v => BRITISH.test(v.name)) ?? british[0] ?? choice[0] : choice[0], pitch: 0.9, rate: 1.05 };
        }
        if (Mouth.own && short === 'en' && !choice.length) return { own: OWN_PILOTS[h % OWN_PILOTS.length] };
        return { voice: choice[h % choice.length], pitch: 0.75 + ((h >>> 4) % 8) / 14, rate: 1.1 + ((h >>> 8) % 5) / 25 };
    }

    // The sound of a text, from the program around the page: { samples, rate }, or nothing if that does not work.
    #make(it, own) {
        if (this.#ahead?.it !== it) this.#ahead = { it, sound: fleetApp.speak(inWords(it.text), own, it.assistant ? 1.05 : 1.2).then(made => (made.error ? null : made), () => null) };
        return this.#ahead.sound;
    }

    #speak({ text, language }, { voice, pitch, rate }) {
        if (!globalThis.speechSynthesis) return null;
        const words = Object.assign(new SpeechSynthesisUtterance(text), { lang: voice?.lang ?? language, pitch, rate });
        if (voice) words.voice = voice;
        return new Promise(resolve => {
            words.onend = words.onerror = this.#stopped = resolve;
            setTimeout(resolve, 5000 + text.length * 150); // some browsers forget to say that they are done
            speechSynthesis.speak(words);
        });
    }

    #play({ samples, rate }, assistant) {
        const audio = (this.#audio ??= new AudioContext()), buffer = audio.createBuffer(1, samples.length, rate);
        audio.resume();
        buffer.copyToChannel(samples, 0);
        const source = new AudioBufferSourceNode(audio, { buffer }), meter = new AnalyserNode(audio, { fftSize: 1024 }), out = new GainNode(audio, { gain: 0.95 });
        out.connect(meter).connect(audio.destination);
        if (assistant) {
            // It speaks from the walls of the room: a little air, and two soft echoes.
            const air = new BiquadFilterNode(audio, { type: 'highshelf', frequency: 3500, gain: 3 });
            source.connect(air).connect(out);
            for (const [delayTime, gain] of [[0.019, 0.22], [0.047, 0.12]]) air.connect(new DelayNode(audio, { delayTime })).connect(new GainNode(audio, { gain })).connect(out);
        } else source.connect(new BiquadFilterNode(audio, { type: 'bandpass', frequency: 1500, Q: 0.7 })).connect(out);
        this.#sound = { meter, samples: new Float32Array(1024) };
        return new Promise(resolve => {
            const end = () => { this.#sound = null; resolve(); };
            source.onended = end;
            this.#stopped = () => { source.stop(); end(); };
            source.start();
        });
    }

    // The click and hiss of an open channel. Answers what closes it again.
    #open() {
        if (!this.crackle || !globalThis.AudioContext) return null;
        try {
            const audio = (this.#audio ??= new AudioContext());
            audio.resume();
            const second = audio.createBuffer(1, audio.sampleRate, audio.sampleRate), samples = second.getChannelData(0);
            for (let i = 0; i < samples.length; ++i) samples[i] = Math.random() * 2 - 1;
            const hiss = new AudioBufferSourceNode(audio, { buffer: second, loop: true });
            const band = new BiquadFilterNode(audio, { type: 'bandpass', frequency: 1800, Q: 0.8 }), level = new GainNode(audio, { gain: 0 });
            hiss.connect(band).connect(level).connect(audio.destination);
            const click = at => { level.gain.setValueAtTime(0.12, at); level.gain.exponentialRampToValueAtTime(0.012, at + 0.06); };
            click(audio.currentTime);
            hiss.start();
            return () => {
                const now = audio.currentTime;
                click(now);
                level.gain.setValueAtTime(0.07, now + 0.07);
                level.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
                hiss.stop(now + 0.22);
            };
        } catch { return null; }
    }
}
