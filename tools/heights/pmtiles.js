// Writes map squares into one file: PMTiles, version 3 (https://github.com/protomaps/PMTiles), with directories that are not compressed,
// as the fleet reads them (fleet/src/height_file.cpp).
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, openSync, closeSync, rmSync, writeSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const HEADER = 127, ROOT = 16384 - HEADER; // the most that the first directory may take
const KINDS = { png: 2, webp: 4 };

// The place of a square in the file: level by level, and in each along a Hilbert curve.
export function idOf(level, x, y) {
    let id = (4 ** level - 1) / 3;
    for (let s = 2 ** level / 2; s >= 1; s /= 2) {
        const right = x & s ? 1 : 0, down = y & s ? 1 : 0;
        id += s * s * ((3 * right) ^ down);
        x &= s - 1;
        y &= s - 1;
        if (!down) {
            if (right) [x, y] = [s - 1 - x, s - 1 - y];
            [x, y] = [y, x];
        }
    }
    return id;
}

function directory(entries) {
    const bytes = [];
    const add = value => {
        for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
        bytes.push(value);
    };
    add(entries.length);
    entries.forEach(({ id }, i) => add(id - (i ? entries[i - 1].id : 0)));
    for (const { run } of entries) add(run);
    for (const { length } of entries) add(length);
    entries.forEach(({ offset }, i) => add(i && offset === entries[i - 1].offset + entries[i - 1].length ? 0 : offset + 1));
    return Buffer.from(bytes);
}

// The first directory, and those that it refers to if there are too many entries for one.
function directories(entries) {
    const only = directory(entries);
    if (only.length <= ROOT) return { root: only, leaves: Buffer.alloc(0) };
    for (let size = 4096; ; size *= 2) {
        const leaves = [], roots = [];
        let offset = 0;
        for (let i = 0; i < entries.length; i += size) {
            const leaf = directory(entries.slice(i, i + size));
            roots.push({ id: entries[i].id, run: 0, length: leaf.length, offset });
            offset += leaf.length;
            leaves.push(leaf);
        }
        const root = directory(roots);
        if (root.length <= ROOT) return { root, leaves: Buffer.concat(leaves) };
    }
}

export class Writer {
    #path;
    #data;
    #entries = [];
    #seen = new Map(); // where a picture is already, by its hash
    #size = 0;
    #squares = 0;
    #levels = [Infinity, 0];

    constructor(path) {
        this.#path = path;
        this.#data = openSync(`${path}.data`, 'w');
    }

    // The squares have to come in the order of idOf.
    add(level, x, y, picture) {
        const id = idOf(level, x, y), last = this.#entries.at(-1), hash = createHash('sha256').update(picture).digest('base64');
        if (last && id < last.id + last.run) throw new Error(`${level}/${x}/${y} comes too late`);
        this.#levels = [Math.min(level, this.#levels[0]), Math.max(level, this.#levels[1])];
        ++this.#squares;
        let offset = this.#seen.get(hash);
        if (offset === undefined) {
            this.#seen.set(hash, offset = this.#size);
            for (let done = 0; done < picture.length;) done += writeSync(this.#data, picture, done);
            this.#size += picture.length;
        }
        if (last && last.offset === offset && id === last.id + last.run) ++last.run;
        else this.#entries.push({ id, run: 1, length: picture.length, offset });
    }

    // kind: png or webp; box: { west, south, east, north }; about: what to say of the file
    async finish(kind, { west, south, east, north }, about) {
        closeSync(this.#data);
        const { root, leaves } = directories(this.#entries), note = Buffer.from(JSON.stringify(about));
        const header = Buffer.alloc(HEADER);
        header.write('PMTiles');
        header[7] = 3;
        const notes = HEADER + root.length, after = notes + note.length, data = after + leaves.length;
        [HEADER, root.length, notes, note.length, after, leaves.length, data, this.#size, this.#squares, this.#entries.length, this.#seen.size]
            .forEach((value, i) => header.writeBigUInt64LE(BigInt(value), 8 + 8 * i));
        header.set([1, 1, 1, KINDS[kind], ...this.#levels], 96); // in order, nothing compressed again
        [west, south, east, north].forEach((degrees, i) => header.writeInt32LE(Math.round(degrees * 1e7), 102 + 4 * i));
        header[118] = this.#levels[0];
        [(west + east) / 2, (south + north) / 2].forEach((degrees, i) => header.writeInt32LE(Math.round(degrees * 1e7), 119 + 4 * i));
        const out = createWriteStream(this.#path);
        out.write(Buffer.concat([header, root, note, leaves]));
        await pipeline(createReadStream(`${this.#path}.data`), out);
        rmSync(`${this.#path}.data`);
        return { squares: this.#squares, bytes: data + this.#size };
    }
}
