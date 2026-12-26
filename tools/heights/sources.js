// Where heights come from. Each has get(level, x, y), which answers { bytes, left, top }: a picture and where in it the square of 256 * 256 begins,
// or nothing where there is only sea, and size if the square is so large in it; short, the credit for the map; and credits, all who have to be named.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PMTiles } from 'pmtiles';

const TRIES = 6;
const here = dirname(fileURLToPath(import.meta.url));

async function patiently(what, ask) {
    for (let i = 1; ; ++i) {
        try {
            return await ask(AbortSignal.timeout(60000));
        } catch (error) {
            if (i === TRIES) throw new Error(`${what}: ${error.message}`);
            await new Promise(resolve => setTimeout(resolve, 500 * 2 ** i));
        }
    }
}

const download = (url, headers = {}) => patiently(url, async signal => {
    const answer = await fetch(url, { headers, signal });
    if (!answer.ok) throw new Error(`the answer was ${answer.status}`);
    return Buffer.from(await answer.arrayBuffer());
});

// The Terrain Tiles on AWS: the whole world, about 30 m at best in most of it.
async function tilezen() {
    return {
        short: 'Mapzen Terrain Tiles on AWS (SRTM, EU-DEM, GMTED, ETOPO1 and others)',
        credits: readFileSync(join(here, '..', '..', 'web', 'data', 'relief-credits.txt'), 'utf8').trim(),
        get: async (...square) => ({ bytes: await download(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${square.join('/')}.png`), left: 0, top: 0 }),
    };
}

// Mapterhorn: the open national surveys of many countries, and Copernicus GLO-30 elsewhere. One file of hundreds of GB, of which only parts are read.
async function mapterhorn() {
    const place = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/mapterhorn/mapterhorn', url = `${place}/planet.pmtiles`;
    const archive = new PMTiles({
        getKey: () => url,
        getBytes: async (offset, length) => {
            const bytes = await download(url, { Range: `bytes=${offset}-${offset + length - 1}` });
            return { data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
        },
    });
    const all = JSON.parse(await download(`${place}/attribution.json`));
    // Its squares have 512 * 512 heights, so each is four of ours, one level deeper. Two or four of them are often asked for in a row.
    const recent = new Map();
    const large = (z, x, y) => {
        const key = `${z}/${x}/${y}`;
        if (!recent.has(key)) recent.set(key, archive.getZxy(z, x, y));
        if (recent.size > 200) recent.delete(recent.keys().next().value);
        return recent.get(key);
    };
    return {
        short: 'Mapterhorn (CC BY 4.0 scne.es; DGT and IGP, Portugal; IGN, France; © DLR and Airbus, Copernicus GLO-30; and others)',
        credits: `Heights: Mapterhorn (https://mapterhorn.com), rounded and packed again by sen-jsbsim. They are made from:\n${all.map(s => `${s.name}: ${s.producer}, ${s.license}, ${s.website}`).join('\n')}\nNot for navigation.`,
        get: async (z, x, y) => {
            if (z === 0) return { bytes: Buffer.from((await large(0, 0, 0)).data), left: 0, top: 0, size: 512 };
            const answer = await large(z - 1, x >> 1, y >> 1);
            return answer && { bytes: Buffer.from(answer.data), left: (x & 1) * 256, top: (y & 1) * 256 };
        },
    };
}

export const sources = { tilezen, mapterhorn };
