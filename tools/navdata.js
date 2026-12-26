// Makes web/data/navigation.json.gz from the open data of OurAirports: airports with their runways and frequencies, and radio beacons.
//   node tools/navdata.js           downloads the newest
//   node tools/navdata.js <folder>  takes the four .csv files that are there
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const FROM = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main';
const SIZES = { large_airport: 3, medium_airport: 2, small_airport: 1 };
const TALK = { TWR: 'TWR', GND: 'GND', APP: 'APP', ATIS: 'ATIS', 'A/D': 'APP', AFIS: 'AFIS', INFO: 'INFO', CTAF: 'CTAF' };

async function read(name) {
    const file = `${name}.csv`;
    if (process.argv[2]) return rows(readFileSync(join(process.argv[2], file), 'utf8'));
    const answer = await fetch(`${FROM}/${file}`);
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    return rows(await answer.text());
}

// The lines of a CSV file as objects.
function rows(text) {
    const all = [[]];
    for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
        all.at(-1).push(quoted?.replaceAll('""', '"') ?? plain);
        if (end !== ',') all.push([]);
    }
    const [head, ...rest] = all.filter(line => line.length > 1);
    return rest.map(line => Object.fromEntries(head.map((key, i) => [key, line[i]])));
}

const number = (text, digits = 0) => (text === '' || !Number.isFinite(Number(text)) ? null : Number(Number(text).toFixed(digits)));
const place = (lat, lon) => (lat === '' || lon === '' ? [] : [number(lat, 4), number(lon, 4)]);
const by = (list, key) => Map.groupBy(list, one => one[key]);

const [airports, runways, talks, beacons] = await Promise.all(['airports', 'runways', 'airport-frequencies', 'navaids'].map(read));
const runwaysOf = by(runways.filter(r => r.closed !== '1' && Number(r.length_ft) > 0 && !/^H/.test(r.le_ident)), 'airport_ident');
const talksOf = by(talks.filter(t => TALK[t.type]), 'airport_ident');

const data = {
    // [code, name, latitude, longitude, height in ft, 1 to 3 for its size, runways, frequencies]
    // Of the small ones only those with a code of ICAO: the rest are meadows and private strips.
    airports: airports.filter(a => SIZES[a.type] && (SIZES[a.type] > 1 || /^[A-Z]{4}$/.test(a.icao_code))).map(a => [
        a.icao_code || a.gps_code || a.ident, a.name, ...place(a.latitude_deg, a.longitude_deg), number(a.elevation_ft), SIZES[a.type],
        // [name, length in ft, width in ft, latitude and longitude of the one end, and of the other]. The ends only of the larger airports
        (runwaysOf.get(a.ident) ?? []).map(r => {
            const one = place(r.le_latitude_deg, r.le_longitude_deg), other = place(r.he_latitude_deg, r.he_longitude_deg);
            return [[r.le_ident, r.he_ident].filter(Boolean).join('/'), number(r.length_ft), number(r.width_ft), ...(SIZES[a.type] > 1 && one.length && other.length ? [...one, ...other] : [])];
        }),
        // [who, MHz], one of each
        [...by(talksOf.get(a.ident) ?? [], 'type').values()].map(([t]) => [TALK[t.type], number(t.frequency_mhz, 3)]),
    ]),
    // [code, name, type, kHz, latitude, longitude, height in ft]
    beacons: beacons.map(b => [b.ident, b.name, b.type, number(b.frequency_khz), ...place(b.latitude_deg, b.longitude_deg), number(b.elevation_ft)]),
};
const packed = gzipSync(JSON.stringify(data), { level: 9 });
writeFileSync(new URL('../web/data/navigation.json.gz', import.meta.url), packed);
console.log(`${data.airports.length} airports, ${data.beacons.length} beacons, ${Math.round(packed.length / 1024)} KB`);
