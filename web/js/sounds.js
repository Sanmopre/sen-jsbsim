// Short sounds for what happens, made here and not from files. They are quiet, and only play once somebody has used the page: browsers want it so.

// Each: [Hz at the beginning, Hz at the end, s after the first one, s long, loudness, shape].
const SOUNDS = {
    alarm: [[880, 880, 0, 0.09, 0.5, 'square'], [660, 660, 0.12, 0.09, 0.5, 'square'], [880, 880, 0.24, 0.09, 0.5, 'square'], [660, 660, 0.36, 0.14, 0.5, 'square']],
    notice: [[1180, 1180, 0, 0.06, 0.6, 'sine'], [1570, 1570, 0.08, 0.12, 0.6, 'sine']],
    info: [[2100, 2100, 0, 0.035, 0.35, 'sine']],
    lock: [[1400, 1400, 0, 0.03, 0.5, 'triangle'], [1400, 1400, 0.07, 0.03, 0.5, 'triangle'], [2100, 2100, 0.14, 0.16, 0.5, 'triangle']],
    dive: [[70, 420, 0, 2.6, 0.7, 'sine'], [140, 1260, 0.3, 2.3, 0.12, 'triangle']],
    hologram: [[220, 880, 0, 0.5, 0.45, 'sine'], [440, 1760, 0.1, 0.45, 0.2, 'sine']],
    apart: [[520, 260, 0, 0.18, 0.4, 'triangle'], [780, 390, 0.06, 0.2, 0.3, 'triangle']],
};
const LOUD = 0.09, APART = 350; // ms between two sounds, so that a fight does not become noise

export class Sounds {
    #audio = null;
    #last = -Infinity;

    // Answers whether it is to be heard.
    play(name) {
        const now = performance.now();
        if (!globalThis.AudioContext || !(navigator.userActivation?.hasBeenActive ?? true) || now - this.#last < APART) return false;
        this.#last = now;
        try {
            const audio = (this.#audio ??= new AudioContext()), begin = audio.currentTime + 0.01;
            audio.resume();
            for (const [from, to, after, long, loud, type] of SOUNDS[name]) {
                const tone = new OscillatorNode(audio, { type, frequency: from }), level = new GainNode(audio, { gain: 0 }), at = begin + after;
                tone.frequency.setValueAtTime(from, at);
                tone.frequency.exponentialRampToValueAtTime(to, at + long);
                level.gain.setValueAtTime(0, at);
                level.gain.linearRampToValueAtTime(LOUD * loud, at + Math.min(0.012, long / 3));
                level.gain.setValueAtTime(LOUD * loud, at + long * 0.6);
                level.gain.linearRampToValueAtTime(0, at + long);
                tone.connect(level).connect(audio.destination);
                tone.start(at);
                tone.stop(at + long + 0.02);
            }
            return true;
        } catch { return false; } // no loudspeaker
    }
}
