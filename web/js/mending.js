// Mends what speech recognition heard. It does not know call signs or the words of pilots: "Fiber two climbed at twenty five thousand feet" was
// "Viper two climb to twenty five thousand feet". This finds the words of the radio that sound most like it. The rules of phrases.js then
// take the first version in which every word makes sense, and that is what keeps a guess from becoming a wrong order.
import { EXERCISES, FIGURES, SMOKES, TACTICS } from './catalog.js';

const WORDS = `turn left right heading course degrees north south east west northeast northwest southeast southwest around break hard by to and on the a at with of
    climb descend dive go up down maintain altitude feet flight level angels speed knots slow accelerate orbit circle hold off out straight
    join form up follow chase evade shake attack engage fight dogfight mock fire missile fox shoot drop release six ten flares guns bullets open smoke do fly
    show me look at the who where what is has lowest highest fastest slowest most how many tell just happened start stop scenario record recording map tour hologram
    whole picture everyone damage repair select talos jarvis
    radio check say report what's your status position fuel state where are you doing team blue red neutral everybody all aircraft
    zero one two three four five six seven eight nine niner eleven twelve fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand`.split(/\s+/);
const PAIRS = ['level off', 'join on', 'smoke on', 'split s', 'yo-yo', 'say fuel', ...['turn', 'orbit', 'break'].flatMap(w => [`${w} left`, `${w} right`])];
const ENOUGH = 0.36;    // how different, for its length, a word may sound from what it is taken for
const TOGETHER = 4;     // so many heard words may have been one name
const PATHS = 40;       // so many versions are kept on the way

// Letters by how they sound: those of one group are easily taken for each other.
const GROUPS = ['aeiouy', 'pbfvw', 'td', 'kgq', 'szc', 'mn', 'lr'];
const KIND = new Map(GROUPS.flatMap((letters, i) => [...letters].map(l => [l, i])));
const isVowel = l => KIND.get(l) === 0;

const sound = text => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f').replace(/gh(?=t)/g, '').replace(/ck|c(?![eihy])/g, 'k').replace(/x/g, 'ks').replace(/^wr/, 'r').replace(/^kn/, 'n').replace(/(.)\1/g, '$1');

const swap = (a, b) => (a === b ? 0 : KIND.has(a) && KIND.get(a) === KIND.get(b) ? 0.35 : 1);
const lose = l => (isVowel(l) ? 0.45 : l === 'h' ? 0.4 : 0.9);

// How differently two words sound: 0 for the same, about 1 for nothing in common.
function apart(a, b) {
    let row = [0];
    for (const l of b) row.push(row.at(-1) + lose(l));
    for (const l of a) {
        const next = [row[0] + lose(l)];
        for (let k = 1; k <= b.length; ++k) next.push(Math.min(next[k - 1] + lose(b[k - 1]), row[k] + lose(l), row[k - 1] + swap(l, b[k - 1])));
        row = next;
    }
    return row.at(-1) / Math.max(a.length, b.length, 3);
}

const spoken = Object.values({ ...FIGURES, ...EXERCISES, ...TACTICS, ...SMOKES }).map(name => name.toLowerCase());
const COMMON = [...new Set([...WORDS, ...PAIRS, ...spoken])];
const known = said => ({ said, sound: sound(said) });
const LEXICON = COMMON.map(known);

// What the model makes of clear words again and again, and what cannot be meant: "one eight here" is 180.
const NUMBER = '(?:zero|one|two|three|four|five|six|seven|eight|niner?)';
const plain = text => text.replace(new RegExp(`\\b(${NUMBER})(?:'?s)? (?:here|ear|year|gear)\\b`, 'g'), '$1 zero').replace(/\bturn(?:ed)? white\b/g, 'turn right');

// Other ways to read `text`, the likeliest first. names: who is there, as they are said, such as "viper one".
export function mend(text, names = []) {
    const heard = plain(text.toLowerCase()).replace(/(\d)[,.](?=\d{3}\b)/g, '$1').split(/[^a-z0-9']+/).filter(Boolean);
    if (!heard.length || heard.length > 30) return [];
    const alone = names.map(n => /^(\S+) \S+$/.exec(n)?.[1]).filter(Boolean), flights = alone.map(n => `${n}s`);
    heard.forEach((word, i) => { if (word === 'i' && alone.some(n => apart(sound(heard[i - 1] ?? ''), sound(n.toLowerCase())) <= ENOUGH)) heard[i] = 'one'; }); // "viper I"
    const lexicon = [...LEXICON, ...[...new Set([...names, ...flights, ...names.flatMap(n => [`on ${n}`, `at ${n}`])])].map(n => known(n.toLowerCase()))];
    // What the words from `at` on could be: [how many of them, what, how far off].
    const readings = heard.map((_, at) => {
        const found = [];
        for (let n = 1; n <= TOGETHER && at + n <= heard.length; ++n) {
            const words = heard.slice(at, at + n);
            if (/^\d+$/.test(words[0])) { if (n === 1) found.push([1, words[0], 0]); if (n > 1) break; continue; }
            const heardSound = sound(words.join('')), close = [];
            for (const { said, sound: s } of lexicon) {
                if (Math.abs(s.length - heardSound.length) > 4) continue;
                const d = apart(heardSound, s);
                if (d <= ENOUGH) close.push([n, said, d * n]);
            }
            found.push(...close.sort((a, b) => a[2] - b[2]).slice(0, 5));
        }
        if (heard[at].length < 4) found.push([1, '', 0.5]); // a sound that was no word
        return found;
    });
    // The best ways through all the words.
    const ways = heard.map(() => []).concat([[]]);
    ways[0].push({ words: [], cost: 0 });
    heard.forEach((_, at) => {
        ways[at] = ways[at].sort((a, b) => a.cost - b.cost).slice(0, PATHS);
        for (const { words, cost } of ways[at]) for (const [n, said, more] of readings[at]) ways[at + n].push({ words: said ? [...words, said] : words, cost: cost + more });
    });
    const most = 0.25 * heard.length + 0.3;
    return [...new Set(ways.at(-1).filter(w => w.cost <= most).sort((a, b) => a.cost - b.cost).slice(0, PATHS).map(w => w.words.join(' ')))];
}
