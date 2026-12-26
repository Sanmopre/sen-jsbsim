// The ground under the aircraft, from one of three places: 3D Tiles from an address of one's own, the maps of Cesium on the internet,
// or relief from open elevation tiles: from files on this computer, or else from the internet. Without either it is plain land and sea.
import { Cesium } from './cesium.js';

const { Cartographic, Cesium3DTileset, Credit, CustomHeightmapTerrainProvider, Event, ImageryLayer, Ion, IonImageryProvider, WebMercatorTilingScheme, createWorldImageryAsync, createWorldTerrainAsync } = Cesium;
const ELEVATION = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const CREDIT = 'Relief: Mapzen Terrain Tiles on AWS (SRTM, EU-DEM, GMTED, ETOPO1 and others). Land and borders: Natural Earth. Airports and beacons: OurAirports, not for navigation.';
const PIXELS = 256, GRID = 65, DEEPEST = 13, KEEP = 150, AT_ONCE = 24;
const BELOW = -500; // m, where the plain map lies under tiles, so that it only shows where they end
const AROUND = 2 * Math.PI * 6378137;

const mercator = lat => 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);

// Where the ground comes from: source is relief, tiles or online; tiles the address of a tileset.json; token one of Cesium ion. Kept by the browser.
const KEPT = 'fleet.map';
export const choice = { source: 'relief', tiles: '', token: '' };
try { Object.assign(choice, JSON.parse(localStorage.getItem(KEPT))); } catch { /* nothing kept */ }
export function setChoice(values) {
    Object.assign(choice, values);
    try { localStorage.setItem(KEPT, JSON.stringify(choice)); } catch { /* then only until the page closes */ }
}

export class Ground {
    source = '';
    #scene;
    #stored;
    #relief;
    #tileset = null;
    #turn = 0; // which use() is the last one

    // stored: the heights on this computer, StoredHeights
    constructor(scene, stored) {
        this.#scene = scene;
        this.#stored = stored;
        this.#relief = new Relief(stored);
        this.#showRelief(false);
        this.source = 'relief';
    }

    // Shows what the choice says. If that cannot be had, it takes the next best, and the answer says why.
    async use({ source, tiles, token }) {
        const turn = ++this.#turn, problems = [];
        const order = source === 'online' ? ['online', ...(tiles ? ['tiles'] : [])] : source === 'tiles' ? ['tiles'] : [];
        for (const one of order) {
            try {
                const show = one === 'online' ? await this.#online(token) : await this.#tiles(tiles);
                if (turn !== this.#turn) return '';
                this.#clear();
                show();
                this.source = one;
                return problems.join(' ');
            } catch (error) {
                problems.push(one === 'online' ? `The maps of Cesium cannot be had: ${reason(error)}.`
                    : `${tiles} cannot be read: ${reason(error)}. Is its server running, and does it let other pages read it (CORS)?`);
            }
        }
        if (turn !== this.#turn) return '';
        this.#clear();
        this.#showRelief(false);
        this.source = 'relief';
        return problems.join(' ');
    }

    // Forgets the relief that is loaded, because there are other files now. To be followed by use().
    renew() {
        this.#relief = new Relief(this.#stored);
    }

    // Metres above the sea, as far as what is loaded tells.
    height(lat, lon) {
        return Math.max(0, this.#scene.getHeight(Cartographic.fromDegrees(lon, lat, 0, place)) ?? 0);
    }

    get settled() {
        return this.#scene.globe.tilesLoaded && (this.#tileset?.tilesLoaded ?? true);
    }

    // The highest points around a place, m: one for each square of a size that fits a view from so far away. Only the relief knows them.
    peaks(centre, reach, away) {
        return this.source === 'relief' ? this.#relief.peaks(centre, reach, away) : [];
    }

    #clear() {
        if (this.#tileset) this.#scene.primitives.remove(this.#tileset); // which destroys it
        this.#tileset = null;
        this.#scene.imageryLayers.removeAll();
    }

    #showRelief(below) {
        this.#scene.imageryLayers.add(new ImageryLayer(this.#relief));
        this.#scene.terrainProvider = new CustomHeightmapTerrainProvider({
            width: GRID, height: GRID, tilingScheme: this.#relief.tilingScheme,
            callback: below ? () => new Float32Array(GRID * GRID).fill(BELOW) : (x, y, z) => this.#relief.heights(x, y, z),
        });
    }

    async #tiles(url) {
        const tileset = await Cesium3DTileset.fromUrl(url, { enableCollision: true, environmentMapOptions: { enabled: false } });
        return () => {
            this.#showRelief(true);
            this.#tileset = this.#scene.primitives.add(tileset);
        };
    }

    async #online(token) {
        if (!token) throw new Error('they need a token');
        Ion.defaultAccessToken = token;
        IonImageryProvider._endpointCache = {}; // it would remember a refusal, also after the token or the internet is right
        const [terrain, imagery] = await Promise.all([createWorldTerrainAsync({ requestVertexNormals: true, requestWaterMask: true }), createWorldImageryAsync()]);
        return () => {
            // Dark and without colours, so that it stays a chart.
            this.#scene.imageryLayers.add(new ImageryLayer(imagery, { saturation: 0, brightness: 0.42, contrast: 1.15 }));
            this.#scene.terrainProvider = terrain;
        };
    }
}

const place = new Cartographic();
const reason = error => (error.statusCode === 401 ? 'the token is not valid' : error.statusCode ? `the answer was ${error.statusCode}` : error.message || 'there is no answer');

// Pictures for Cesium, and the heights that they are made from.
class Relief {
    tilingScheme = new WebMercatorTilingScheme();
    rectangle = this.tilingScheme.rectangle;
    tileWidth = PIXELS;
    tileHeight = PIXELS;
    minimumLevel = 0;
    maximumLevel = DEEPEST;
    hasAlphaChannel = false;
    errorEvent = new Event();
    credit = new Credit(CREDIT, true);
    #tiles = new Map(); // the promises of { canvas, heights }, the last one used at the end
    #loading = 0;
    #any = false;
    #offline = false;
    #peaks = new Map(); // the highest point known in a tile, by its key: { h, u, v }, with u and v in Web Mercator from 0 to 1

    #stored;

    constructor(stored) {
        this.#stored = stored;
    }

    getTileCredits() { return undefined; }
    pickFeatures() { return undefined; }

    // Nothing means: not now, ask again.
    requestImage(x, y, z) {
        return this.#tile(z, x, y)?.then(({ canvas }) => canvas);
    }

    // The heights of a tile from north to south, edges included. Those deeper than the deepest are cut out of it.
    heights(x, y, z) {
        const up = Math.max(0, z - DEEPEST), part = 2 ** -up;
        return this.#tile(z - up, x >> up, y >> up)?.then(({ heights }) => {
            if (!heights) return new Float32Array(GRID * GRID);
            return cutOut(heights, GRID, (x * part) % 1, (y * part) % 1, i => (i / (GRID - 1)) * part).map(h => Math.max(0, h));
        });
    }

    peaks({ lat, lon }, reach, away) {
        const z = Math.max(1, Math.min(DEEPEST + 1, Math.round(Math.log2((AROUND * Math.cos((lat * Math.PI) / 180)) / away / 0.22)))), n = 2 ** z;
        const u = (lon + 180) / 360, v = mercator(lat), wide = Math.min(6 / n, reach / (AROUND * Math.cos((lat * Math.PI) / 180))), found = [];
        for (let y = Math.max(0, Math.floor((v - wide) * n)); y <= Math.min(n - 1, (v + wide) * n); ++y) {
            for (let x = Math.floor((u - wide) * n); x <= (u + wide) * n; ++x) {
                const p = this.#peaks.get(`${z}/${(x + n) % n}/${y}`);
                // At the edge of its square it is only the side of something higher.
                if (!p || p.h < 60 || [p.u, p.v].some(k => Math.abs((((k * n) % 1) - 0.5)) > 0.48)) continue;
                found.push({ kind: 'peak', lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * p.v))) * 180) / Math.PI, lon: p.u * 360 - 180, ft: p.h / 0.3048 });
            }
        }
        return found.sort((a, b) => b.ft - a.ft);
    }

    // Keeps the highest point of each quarter of a tile, also for the larger tiles around it.
    #findPeaks(heights, z, x, y) {
        const half = PIXELS / 2;
        for (let q = 0; q < 4; ++q) {
            const left = (q % 2) * half, top = (q >> 1) * half;
            let best = top * PIXELS + left;
            for (let j = top; j < top + half; ++j) for (let i = left; i < left + half; ++i) if (heights[j * PIXELS + i] > heights[best]) best = j * PIXELS + i;
            const peak = { h: heights[best], u: (x + ((best % PIXELS) + 0.5) / PIXELS) / 2 ** z, v: (y + (Math.floor(best / PIXELS) + 0.5) / PIXELS) / 2 ** z };
            for (let level = z + 1; level > 0; --level) {
                const key = `${level}/${Math.floor(peak.u * 2 ** level)}/${Math.floor(peak.v * 2 ** level)}`;
                if (this.#peaks.get(key)?.h >= peak.h) break;
                this.#peaks.set(key, peak);
            }
        }
    }

    #tile(z, x, y) {
        const key = `${z}/${x}/${y}`;
        let tile = this.#tiles.get(key);
        if (!tile) {
            if (this.#loading >= AT_ONCE) return undefined;
            ++this.#loading;
            tile = this.#load(z, x, y).finally(() => --this.#loading);
        }
        this.#tiles.delete(key);
        this.#tiles.set(key, tile);
        if (this.#tiles.size > KEEP) this.#tiles.delete(this.#tiles.keys().next().value);
        return tile;
    }

    async #load(z, x, y) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = PIXELS;
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        const exact = await this.#stored.square(z, x, y).then(readHeights) ?? await this.#fromInternet(z, x, y);
        const heights = exact ?? await this.#coarse(z, x, y);
        if (!heights) {
            await paintMap(pen, z, x, y);
            return { canvas };
        }
        fillPools(heights);
        const image = pen.createImageData(PIXELS, PIXELS);
        // Metres of a pixel where it is.
        const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
        paintRelief(image, heights, (AROUND * Math.cos(lat)) / 2 ** z / PIXELS);
        pen.putImageData(image, 0, 0);
        await drawBorders(pen, z, x, y);
        if (exact) this.#findPeaks(heights, z, x, y);
        return { canvas, heights };
    }

    async #fromInternet(z, x, y) {
        if (this.#offline) return null;
        const heights = await fetch(`${ELEVATION}/${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(8000) })
            .then(answer => (answer.ok ? answer.blob() : null)).then(readHeights).catch(() => null);
        if (heights) this.#any = true;
        // Nothing at all came through: do not wait for the rest either.
        else if (!this.#any) this.#offline = true;
        return heights;
    }

    // From the smallest square around it that is on this computer.
    async #coarse(z, x, y) {
        for (let up = 1; up <= z; ++up) {
            const heights = await this.#stored.square(z - up, x >> up, y >> up).then(readHeights), part = 2 ** -up;
            if (heights) return cutOut(heights, PIXELS, (x * part) % 1, (y * part) % 1, i => ((i + 0.5) / PIXELS) * part);
        }
        return null;
    }
}

// Metres above the sea from the picture of an elevation tile, or null if it is none.
async function readHeights(blob) {
    const picture = blob && await createImageBitmap(blob, { colorSpaceConversion: 'none' }).catch(() => null);
    if (!picture) return null;
    const pen = new OffscreenCanvas(PIXELS, PIXELS).getContext('2d', { willReadFrequently: true });
    pen.drawImage(picture, 0, 0);
    const { data } = pen.getImageData(0, 0, PIXELS, PIXELS), h = new Float32Array(PIXELS * PIXELS);
    for (let i = 0; i < h.length; ++i) h[i] = data[4 * i] * 256 + data[4 * i + 1] + data[4 * i + 2] / 256 - 32768;
    return h;
}

// A square of size * size heights out of a tile. left and top are its corner, along(i) how far its point i is from there, all as parts of the tile.
function cutOut(heights, size, left, top, along) {
    const grid = new Float32Array(size * size), at = (i, start) => Math.max(0, Math.min(PIXELS - 1, (start + along(i)) * PIXELS - 0.5));
    for (let j = 0, k = 0; j < size; ++j) {
        const v = at(j, top), row = Math.min(PIXELS - 2, Math.floor(v)), fv = v - row;
        for (let i = 0; i < size; ++i, ++k) {
            const u = at(i, left), column = Math.min(PIXELS - 2, Math.floor(u)), fu = u - column, n = row * PIXELS + column;
            const north = heights[n] * (1 - fu) + heights[n + 1] * fu, south = heights[n + PIXELS] * (1 - fu) + heights[n + PIXELS + 1] * fu;
            grid[k] = north * (1 - fv) + south * fv;
        }
    }
    return grid;
}

// The land as on the screens of a command centre: dark, a little lighter the higher it is. Lines and numbers tell the heights.
const LOW = [15, 24, 31], HIGH = [48, 63, 72], TOP = 3500, SEA = [7, 14, 21], COAST = [66, 112, 124];

// A shaded picture of the heights of a tile, whose pixels are so many metres apart.
function paintRelief({ data }, h, metres) {
    const strength = Math.min(2.2, 1 + metres / 400);
    for (let y = 0, i = 0; y < PIXELS; ++y) {
        for (let x = 0; x < PIXELS; ++x, ++i) {
            let [r, g, b] = SEA;
            if (h[i] > 0) {
                const f = Math.min(1, h[i] / TOP) ** 0.7;
                // Light from the north-west, 45 degrees up.
                const w = x ? -1 : 0, e = x < PIXELS - 1 ? 1 : 0, u = y ? -PIXELS : 0, d = y < PIXELS - 1 ? PIXELS : 0;
                const sx = ((h[i + e] - h[i + w]) / ((e - w) * metres)) * strength, sy = ((h[i + d] - h[i + u]) / (((d - u) / PIXELS) * metres)) * strength;
                const light = Math.max(0.25, (sx * 0.5 + sy * 0.5 + 0.7071) / Math.sqrt(sx * sx + sy * sy + 1) / 0.7071);
                const shade = 0.62 + 0.38 * Math.min(1.6, light), coast = h[i + w] <= 0 || h[i + e] <= 0 || h[i + u] <= 0 || h[i + d] <= 0;
                [r, g, b] = coast ? COAST : LOW.map((c, k) => (c + (HIGH[k] - c) * f) * shade);
            }
            data[4 * i] = r; data[4 * i + 1] = g; data[4 * i + 2] = b; data[4 * i + 3] = 255;
        }
    }
}

// Raises the many small holes that lie below the sea in flat land: they are marshes and errors, not coasts.
function fillPools(h) {
    const seen = new Uint8Array(h.length);
    for (let start = 0; start < h.length; ++start) {
        if (h[start] > 0 || seen[start]) continue;
        const pool = [start];
        let edge = false;
        seen[start] = 1;
        for (let k = 0; k < pool.length; ++k) {
            const i = pool[k], x = i % PIXELS;
            if (x === 0 || x === PIXELS - 1 || i < PIXELS || i >= h.length - PIXELS) edge = true;
            for (const [on, j] of [[x > 0, i - 1], [x < PIXELS - 1, i + 1], [i >= PIXELS, i - PIXELS], [i < h.length - PIXELS, i + PIXELS]])
                if (on && !seen[j] && h[j] <= 0) seen[j] = pool.push(j) && 1;
        }
        if (!edge && pool.length < 400) for (const i of pool) h[i] = 0.5;
    }
}

// ---- land, sea and borders from a file ----

let atlas;
const countries = () => (atlas ??= fetch(new URL('../data/countries-50m.json', import.meta.url)).then(r => r.json()).then(outlines));
const outside = (box, n, x, y) => box[0] * n > x + 1 || box[2] * n < x || box[1] * n > y + 1 || box[3] * n < y;

async function paintMap(pen, z, x, y) {
    const n = 2 ** z;
    pen.fillStyle = `rgb(${SEA})`;
    pen.fillRect(0, 0, PIXELS, PIXELS);
    pen.fillStyle = `rgb(${LOW})`;
    pen.strokeStyle = `rgb(${COAST})`;
    pen.lineWidth = 1;
    for (const { rings, box } of (await countries()).lands) {
        if (outside(box, n, x, y)) continue;
        pen.beginPath();
        for (const ring of rings) {
            ring.forEach(([u, v], i) => pen[i ? 'lineTo' : 'moveTo']((u * n - x) * PIXELS, (v * n - y) * PIXELS));
            pen.closePath();
        }
        pen.fill('evenodd');
        pen.stroke();
    }
}

// The borders between countries, on top of a relief.
async function drawBorders(pen, z, x, y) {
    const n = 2 ** z;
    pen.strokeStyle = 'rgb(196 170 112 / .6)';
    pen.lineWidth = 1.2;
    pen.setLineDash([7, 3, 1.5, 3]);
    for (const { line, box } of (await countries()).borders) {
        if (outside(box, n, x, y)) continue;
        pen.beginPath();
        line.forEach(([u, v], i) => pen[i ? 'lineTo' : 'moveTo']((u * n - x) * PIXELS, (v * n - y) * PIXELS));
        pen.stroke();
    }
}

const boxOf = line => {
    const us = line.map(p => p[0]), vs = line.map(p => p[1]);
    return [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
};

// The countries of a TopoJSON file and the borders that two of them share, in Web Mercator from 0 to 1.
function outlines(topology) {
    const { scale: [sx, sy], translate: [tx, ty] } = topology.transform;
    const arcs = topology.arcs.map(arc => {
        let x = 0, y = 0;
        return arc.map(([dx, dy]) => [((x += dx) * sx + tx + 180) / 360, mercator(Math.max(-85, Math.min(85, (y += dy) * sy + ty)))]);
    });
    const ringOf = list => list.flatMap(i => (i < 0 ? arcs[~i].toReversed() : arcs[i]));
    const polygons = topology.objects.countries.geometries.flatMap(g => (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []));
    const users = new Map();
    for (const i of polygons.flat(2)) users.set(i < 0 ? ~i : i, (users.get(i < 0 ? ~i : i) ?? 0) + 1);
    return {
        lands: polygons.map(polygon => { const rings = polygon.map(ringOf); return { rings, box: boxOf(rings[0]) }; }),
        borders: arcs.filter((_, i) => users.get(i) > 1).map(line => ({ line, box: boxOf(line) })),
    };
}
