// Packs heights into one file, which the fleet then shows without internet:
//   npm ci --prefix tools/heights
//   node tools/heights/pack.js spain-portugal                                  one of areas.json, into the folder heights
//   node tools/heights/pack.js alps --area 5.5,43.5,16.5,48.5 [--world 6] [--detail 12]      west, south, east, north
// The heights come from the Terrain Tiles on AWS, which have these pictures (terrarium): metres = red * 256 + green + blue / 256 - 32768.
// Land is rounded to 1/8 m and the sea to 10 m, both finer than the heights are known, which makes the file less than half as big.
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { idOf, Writer } from './pmtiles.js';

const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium', TRIES = 6;
const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals: [name] } = parseArgs({
    allowPositionals: true,
    options: { area: { type: 'string' }, world: { type: 'string', default: '6' }, detail: { type: 'string', default: '12' }, to: { type: 'string', default: join(here, '..', '..', 'heights') } },
});
if (!name || !/^[\w-]+$/.test(name)) throw new Error('give the name of the file, without its ending');

function wanted() {
    if (!values.area) {
        const file = JSON.parse(readFileSync(join(here, 'areas.json'), 'utf8')).files[name];
        if (!file) throw new Error(`${name} is not in areas.json, so give its --area`);
        return file;
    }
    const [west, south, east, north] = values.area.split(',').map(Number);
    const file = { title: name, worldTo: Number(values.world), detailTo: Number(values.detail), areas: [{ west, south, east, north }] };
    if (!(west < east && south < north && west >= -180 && east <= 180 && south >= -85 && north <= 85)) throw new Error('--area is west,south,east,north in degrees');
    if (![file.worldTo, file.detailTo].every(level => Number.isInteger(level) && level >= 0 && level <= 12)) throw new Error('--world and --detail are levels from 0 to 12');
    return file;
}

function squares({ worldTo, detailTo, areas }) {
    const all = new Map(), add = (z, x, y) => all.set(idOf(z, x, y), [z, x, y]);
    for (let z = 0; z <= worldTo; ++z) for (let x = 0; x < 2 ** z; ++x) for (let y = 0; y < 2 ** z; ++y) add(z, x, y);
    for (let z = worldTo + 1; z <= detailTo; ++z) {
        const n = 2 ** z, column = lon => Math.min(n - 1, Math.floor(((lon + 180) / 360) * n));
        const row = lat => Math.min(n - 1, Math.floor((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * n));
        for (const { west, south, east, north } of areas)
            for (let x = column(west); x <= column(east); ++x) for (let y = row(north); y <= row(south); ++y) add(z, x, y);
    }
    return [...all].sort(([a], [b]) => a - b).map(([, square]) => square);
}

async function get(square) {
    const url = `${SOURCE}/${square.join('/')}.png`;
    for (let i = 1; ; ++i) {
        try {
            const answer = await fetch(url, { signal: AbortSignal.timeout(30000) });
            if (!answer.ok) throw new Error(`the answer was ${answer.status}`);
            return Buffer.from(await answer.arrayBuffer());
        } catch (error) {
            if (i === TRIES) throw new Error(`${url}: ${error.message}`);
            await new Promise(resolve => setTimeout(resolve, 500 * 2 ** i));
        }
    }
}

async function pack(picture) {
    const { data, info } = await sharp(picture).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3 || info.width !== 256 || info.height !== 256) throw new Error('that is not a square of heights');
    for (let i = 0; i < data.length; i += 3) {
        const height = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
        // What is land stays land, and what is sea stays sea.
        const value = ((height > 0 ? Math.max(1, Math.round(height * 8)) / 8 : Math.round(height / 10) * 10) + 32768) * 256;
        data[i] = value >> 16;
        data[i + 1] = (value >> 8) & 255;
        data[i + 2] = value & 255;
    }
    return sharp(data, { raw: info }).webp({ lossless: true, quality: 60, effort: 4 }).toBuffer();
}

const file = wanted(), list = squares(file), path = join(values.to, `${name}.pmtiles`);
mkdirSync(values.to, { recursive: true });
console.log(`${path}: ${list.length} squares`);
sharp.concurrency(1); // each picture on one core, and as many pictures as there are cores
const writer = new Writer(`${path}.part`), ahead = [], AT_ONCE = Math.max(32, cpus().length * 8);
let next = 0, told = Date.now();
for (let done = 0; done < list.length; ++done) {
    while (next < list.length && ahead.length < AT_ONCE) {
        const one = get(list[next++]).then(pack);
        one.catch(() => {}); // it is reported when its turn comes
        ahead.push(one);
    }
    writer.add(...list[done], await ahead.shift());
    if (Date.now() - told > 15000) {
        told = Date.now();
        console.log(`${Math.floor((100 * done) / list.length)} %`);
    }
}

const { bytes } = await writer.finish('webp', { west: -180, south: -85.05, east: 180, north: 85.05 }, {
    name: file.title, type: 'baselayer', encoding: 'terrarium', attribution: readFileSync(join(here, 'credits.txt'), 'utf8').trim(),
    description: `The whole world to level ${file.worldTo}, and to level ${file.detailTo}: ${file.areas.map(a => a.name ?? [a.west, a.south, a.east, a.north].join(',')).join('; ')}`,
});
renameSync(`${path}.part`, path);
console.log(`${path}: ${(bytes / 1e6).toFixed(0)} MB`);
