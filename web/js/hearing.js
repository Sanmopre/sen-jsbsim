// Speech recognition of the program with its own window, for the page: the same calls as SpeechRecognition of a browser, as far as voice.js
// needs them. The page records, and the program around it (app/ears.js) turns the sound into text.
import { mend } from './mending.js';

const RATE = 16000, LONGEST = 30 * RATE; // samples; the model does not take more than 40 s
const TAIL = 200;          // ms that are still recorded after the button is let go, as people let go early
const SOFTEST = 0.002;     // below this there was no voice, and the model would make something up
const HISS = 0.001;
const KEEP_OPEN = 60000;   // ms that the microphone stays open after an order, as opening it swallows the first word of the next one

let microphone = null, closing;

async function open() {
    clearTimeout(closing);
    return microphone ??= (async () => {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        const audio = new AudioContext({ sampleRate: RATE });
        await audio.audioWorklet.addModule(new URL('./capture.js', import.meta.url));
        const capture = new AudioWorkletNode(audio, 'capture', { numberOfOutputs: 0 });
        audio.createMediaStreamSource(stream).connect(capture);
        stream.getTracks()[0].onended = () => close(); // unplugged
        return { stream, audio, port: capture.port };
    })().catch(error => { microphone = null; throw error; });
}

function close() {
    const it = microphone;
    microphone = null;
    it?.then(({ stream, audio }) => { stream.getTracks().forEach(t => t.stop()); audio.close(); }, () => {});
}

const PROBLEMS = { NotAllowedError: 'not-allowed', NotFoundError: 'audio-capture', NotReadableError: 'audio-capture' };

// Only the voice, without the silence around it, over a hiss that nobody hears.
export function voiceOf(samples) {
    const piece = RATE / 50, loud = [];
    for (let at = 0; at < samples.length; at += piece) {
        const part = samples.subarray(at, at + piece);
        loud.push(Math.sqrt(part.reduce((sum, s) => sum + s * s, 0) / part.length));
    }
    const least = 0.05 * loud.reduce((a, b) => Math.max(a, b), 0), voice = l => l > least;
    const from = Math.max(0, loud.findIndex(voice) - 10) * piece, to = (loud.findLastIndex(voice) + 11) * piece; // 0.2 s around it, for soft letters
    return samples.slice(from, to).map(s => s + HISS * (2 * Math.random() - 1));
}

// The model now and then writes "two hundred and seventy seven" for "two seven zero", but not of the voice alone. Listening to that at once would
// be worse: it then mishears the first word more often.
const DOUBTFUL = /\bhundred and\b/i;
export async function understood(samples, language) {
    const first = await fleetApp.understand(samples, language);
    if (!DOUBTFUL.test(first.text)) return first;
    const second = await fleetApp.understand(voiceOf(samples), language);
    return second.text && !DOUBTFUL.test(second.text) ? second : first;
}

export class Hearing {
    static patience = 20000; // ms: the model is loaded when the first order comes
    static able = language => fleetApp.languages.includes(language.slice(0, 2));

    names = []; // that are likely to be said
    #sound = [];
    #length = 0;
    #opened;
    #dropped = false;

    start() {
        fleetApp.wakeEars();
        this.#opened = Hearing.able(this.lang) ? open() : Promise.reject(Object.assign(new Error(), { name: 'language' }));
        this.#opened.then(({ port }) => {
            port.onmessage = ({ data }) => {
                if (this.#length > LONGEST) return;
                this.#sound.push(data);
                this.#length += data.length;
            };
        }, error => {
            if (this.#dropped) return;
            this.onerror({ error: error.name === 'language' ? 'language-not-supported' : PROBLEMS[error.name] ?? error.message });
            this.onend();
        });
    }

    async stop() {
        const it = await this.#opened.catch(() => null);
        if (!it || this.#dropped) return;
        await new Promise(resolve => setTimeout(resolve, TAIL));
        this.#release(it);
        const samples = new Float32Array(this.#length);
        let at = 0, energy = 0;
        for (const piece of this.#sound) { samples.set(piece, at); at += piece.length; }
        for (const s of samples) energy += s * s;
        if (samples.length > RATE * 0.4 && Math.sqrt(energy / samples.length) > SOFTEST) {
            const { text, error } = await understood(samples, this.lang.slice(0, 2));
            if (this.#dropped) return;
            if (error) this.onerror({ error });
            else if (text) this.onresult({ results: [[...new Set([text, ...(this.lang.startsWith('en') ? mend(text, this.names) : [])])].map(transcript => ({ transcript }))] });
        }
        if (!this.#dropped) this.onend();
    }

    abort() {
        this.#dropped = true;
        this.#opened?.then(it => this.#release(it), () => {});
    }

    #release({ port }) {
        port.onmessage = null;
        clearTimeout(closing);
        closing = setTimeout(close, KEEP_OPEN);
    }
}
