// Written text as a person would read it out: "viper1 is at 20,350 ft" is "viper one is at twenty thousand three hundred and fifty feet".
// The pilots talk differently, see aloud() in voice.js.
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export function numberInWords(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 && ONES[n % 10]].filter(Boolean).join(' ');
    const [size, name] = n < 1000 ? [100, 'hundred'] : n < 1e6 ? [1000, 'thousand'] : [1e6, 'million'], rest = n % size;
    return `${numberInWords(Math.floor(n / size))} ${name}${rest ? `${rest < 100 ? ' and' : ''} ${numberInWords(rest)}` : ''}`;
}

const oneByOne = digits => [...digits].map(d => ONES[d]).join(' ');
const UNITS = [[/ft\/min\b/g, 'feet a minute'], [/ft\b/g, 'feet'], [/kt\b/g, 'knots'], [/km\b/g, 'kilometres'], [/kg\b/g, 'kilos'], [/m\b/g, 'metres'], [/s\b/g, 'seconds'], [/°/g, 'degrees'], [/%/g, 'percent']];

export function inWords(text) {
    let said = text.replace(/(\d)[,\u202f](?=\d{3}\b)/g, '$1').replace(/[*_`#]+(?=\w)|(?<=\w)[*`#]+/g, m => (m === '_' ? ' ' : ''))
        .replace(/\b(\d\d):(\d\d)\b/g, (_, h, m) => `${numberInWords(Number(h))} ${m === '00' ? 'hundred' : m[0] === '0' ? `oh ${ONES[m[1]]}` : numberInWords(Number(m))}`)
        .replace(/\b(heading|course|runway) (\d{2,3})\b/gi, (_, word, n) => `${word} ${oneByOne(n)}`);
    for (const [unit, word] of UNITS) said = said.replace(new RegExp(`(\\d) ?${unit.source}`, 'g'), `$1 ${word}`);
    return said
        .replace(/\b1 (feet|knots|kilometres|metres|seconds|degrees)\b/g, (_, w) => `1 ${{ feet: 'foot' }[w] ?? w.slice(0, -1)}`)
        .replace(/([A-Za-z])[-_]?(?=\d)/g, '$1 ').replace(/(\d)(?=[A-Za-z])/g, '$1 ') // viper1, F-16C
        .replace(/-(?=\d)/g, 'minus ')
        .replace(/(\d+)\.(\d+)/g, (_, a, b) => `${numberInWords(Number(a))} point ${oneByOne(b)}`)
        .replace(/\d+/g, n => (n.length > 9 ? oneByOne(n) : numberInWords(Number(n))))
        .replace(/ +/g, ' ').trim();
}
