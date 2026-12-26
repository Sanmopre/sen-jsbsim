// Speaks on this computer, without the internet: sherpa-onnx with the voices of Kokoro 82M, which are in the folder speech/voice.
// Linux often has no voices of its own, and those of Windows depend on its language.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { OfflineTts, GenerationConfig } = createRequire(import.meta.url)('sherpa-onnx-node');
const folder = process.argv[2];

const voice = new OfflineTts({
    model: {
        kokoro: { model: join(folder, 'model.int8.onnx'), voices: join(folder, 'voices.bin'), tokens: join(folder, 'tokens.txt'), lexicon: join(folder, 'lexicon-gb-en.txt') },
        numThreads: 2, provider: 'cpu',
    },
    maxNumSentences: 1,
});

// How words are said, a line for each: "viper v ˈ I p ə". Searched as text, as a map of 190,000 words would take much more memory.
const lexicon = `\n${readFileSync(join(folder, 'lexicon-gb-en.txt'), 'utf8')}`;
const OWN = { talos: 'tˈAlɒs', jarvis: 'ʤˈɑːvɪs', lince: 'lˈɪnθA', huelva: 'wˈɛlvə', herky: 'hˈɜːki', cernicalo: 'θɜːnˈiːkəlQ', gavilan: 'ɡˈavɪlˌan', aguila: 'ˈaɡɪlə', halcon: 'alkˈɒn', solista: 'sɒlˈiːstə', iberica: 'ɪbˈɛɹɪkə' };

// Names that are in no dictionary, by simple rules: the longest letters first.
const SOUNDS = [
    ['tion', 'ʃən'], ['sch', 'ʃ'], ['igh', 'I'], ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['ck', 'k'], ['qu', 'kw'], ['ng', 'ŋ'], ['ee', 'iː'], ['ea', 'iː'], ['oo', 'uː'],
    ['ou', 'W'], ['ow', 'W'], ['ai', 'A'], ['ay', 'A'], ['oy', 'Y'], ['oi', 'Y'], ['au', 'ɔː'], ['ar', 'ɑː'], ['er', 'ə'], ['or', 'ɔː'], ['ce', 's'], ['ci', 'sɪ'], ['ll', 'l'], ['ss', 's'], ['tt', 't'], ['rr', 'ɹ'], ['nn', 'n'], ['pp', 'p'], ['mm', 'm'],
    ...Object.entries({ a: 'a', b: 'b', c: 'k', d: 'd', e: 'ɛ', f: 'f', g: 'ɡ', h: 'h', i: 'ɪ', j: 'ʤ', k: 'k', l: 'l', m: 'm', n: 'n', o: 'ɒ', p: 'p', q: 'k', r: 'ɹ', s: 's', t: 't', u: 'ʌ', v: 'v', w: 'w', x: 'ks', y: 'i', z: 'z' }),
];
const VOWEL = /[aɛɪɒʌiuɑɔəAIWYQ]/;

function guess(word) {
    let sound = '';
    for (let at = 0; at < word.length;) {
        const [letters, said] = SOUNDS.find(([l]) => word.startsWith(l, at)) ?? [' ', ''];
        sound += letters === 'a' && at === word.length - 1 ? 'ə' : letters === 'o' && at === word.length - 1 ? 'Q' : said;
        at += letters.length;
    }
    const first = sound.search(VOWEL);
    return first < 0 ? [...word].map(l => soundOf(l)).join(' ') : `${sound.slice(0, first)}ˈ${sound.slice(first)}`;
}

function soundOf(word) {
    if (OWN[word]) return OWN[word];
    const at = lexicon.indexOf(`\n${word} `);
    if (at >= 0) return lexicon.slice(at + word.length + 2, lexicon.indexOf('\n', at + 1)).trim().replaceAll(' ', '');
    const [, stem, end] = /^(.{2,})('s|s')$/.exec(word) ?? [];
    return stem ? `${soundOf(stem)}${end === "'s" && /[szʃʒʧʤ]$/.test(soundOf(stem)) ? 'ɪz' : 'z'}` : guess(word.replaceAll("'", ''));
}

export const soundsOf = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('’', "'")
    .replace(/[a-z']+/g, word => soundOf(word.replace(/^'+/, ''))).replace(/[^\S ]|[0-9_*#`"()[\]{}<>/\\]/g, ' ').replace(/ +/g, ' ').trim();

process.parentPort?.on('message', ({ data: { id, text, speaker, speed } }) => {
    try {
        const codes = [...soundsOf(text)].map(c => c.codePointAt(0));
        const { samples, sampleRate } = voice.generate({ text: '', enableExternalBuffer: false, generationConfig: new GenerationConfig({ sid: speaker, speed, phonemeCodepoints: [codes] }) });
        process.parentPort.postMessage({ id, samples, rate: sampleRate });
    } catch (error) {
        process.parentPort.postMessage({ id, error: error.message });
    }
});
