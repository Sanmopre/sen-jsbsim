// Speech recognition of the program with its own window, for the page: the same calls as SpeechRecognition of a browser, as far as voice.js
// needs them. The page records, and the program around it (app/ears.js) turns the sound into text.
import { mend } from './mending.js';

const RATE = 16000, LONGEST = 30 * RATE; // samples; the model does not take more than 40 s
const TAIL = 200;          // ms that are still recorded after the button is let go, as people let go early
const SOFTEST = 0.002;     // below this there was no voice, and the model would make something up
const KEEP_OPEN = 60000;   // ms that the microphone stays open after an order, as opening it swallows the first word of the next one

const STEP = 0.02 * RATE, QUIET = 0.05, KEEP = 0.2 * RATE; // samples, share of the loudest step that is still voice, samples

// Without the silence before and after the voice: with it, the model now and then writes "two hundred and seventy seven" for "two seven zero".
export function voiceOf(samples) {
    const loud = [];
    for (let at = 0; at + STEP <= samples.length; at += STEP) loud.push(Math.sqrt(samples.subarray(at, at + STEP).reduce((sum, s) => sum + s * s, 0) / STEP));
    const least = QUIET * loud.reduce((a, b) => Math.max(a, b), 0), first = loud.findIndex(l => l > least), last = loud.findLastIndex(l => l > least);
    return first < 0 ? samples : samples.slice(Math.max(0, first * STEP - KEEP), (last + 1) * STEP + KEEP);
}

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
            const { text, error } = await fleetApp.understand(voiceOf(samples), this.lang.slice(0, 2));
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
