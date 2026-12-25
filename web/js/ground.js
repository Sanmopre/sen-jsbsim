// The ground under the aircraft, from one of three places: 3D Tiles from an address of one's own, the maps of Cesium on the internet,
// or relief from open elevation tiles, which is plain land and sea when there is no internet.
import { Cesium } from './cesium.js';

const { Cartographic, Cesium3DTileset, Credit, CustomHeightmapTerrainProvider, Event, ImageryLayer, Ion, IonImageryProvider, WebMercatorTilingScheme, createWorldImageryAsync, createWorldTerrainAsync } = Cesium;
const ELEVATION = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const CREDIT = 'Relief: Mapzen Terrain Tiles on AWS (SRTM, EU-DEM, GMTED, ETOPO1 and others). Land: Natural Earth.';
const PIXELS = 256, GRID = 65, DEEPEST = 12, KEEP = 150, AT_ONCE = 24;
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
    #relief = new Relief();
    #tileset = null;
    #turn = 0; // which use() is the last one

    constructor(scene) {
        this.#scene = scene;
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

    // Metres above the sea, as far as what is loaded tells.
    height(lat, lon) {
        return Math.max(0, this.#scene.getHeight(Cartographic.fromDegrees(lon, lat, 0, place)) ?? 0);
    }

    get settled() {
        return this.#scene.globe.tilesLoaded && (this.#tileset?.tilesLoaded ?? true);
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
            this.#scene.imageryLayers.add(new ImageryLayer(imagery));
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
            const grid = new Float32Array(GRID * GRID);
            if (!heights) return grid;
            const left = (x * part) % 1, top = (y * part) % 1, at = (i, start) => Math.max(0, Math.min(PIXELS - 1, (start + (i / (GRID - 1)) * part) * PIXELS - 0.5));
            for (let j = 0, k = 0; j < GRID; ++j) {
                const v = at(j, top), row = Math.min(PIXELS - 2, Math.floor(v)), fv = v - row;
                for (let i = 0; i < GRID; ++i, ++k) {
                    const u = at(i, left), column = Math.min(PIXELS - 2, Math.floor(u)), fu = u - column, n = row * PIXELS + column;
                    const north = heights[n] * (1 - fu) + heights[n + 1] * fu, south = heights[n + PIXELS] * (1 - fu) + heights[n + PIXELS + 1] * fu;
                    grid[k] = Math.max(0, north * (1 - fv) + south * fv);
                }
            }
            return grid;
        });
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
        const picture = this.#offline ? null : await fetchPicture(`${ELEVATION}/${z}/${x}/${y}.png`);
        if (!picture) {
            // Nothing at all came through: do not wait for the rest either.
            if (!this.#any) this.#offline = true;
            await paintMap(pen, z, x, y);
            return { canvas };
        }
        this.#any = true;
        pen.drawImage(picture, 0, 0);
        const image = pen.getImageData(0, 0, PIXELS, PIXELS);
        // Metres of a pixel where it is.
        const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
        const heights = paintRelief(image, (AROUND * Math.cos(lat)) / 2 ** z / PIXELS);
        pen.putImageData(image, 0, 0);
        return { canvas, heights };
    }
}

async function fetchPicture(url) {
    try {
        const answer = await fetch(url, { signal: AbortSignal.timeout(8000) });
        return answer.ok ? await createImageBitmap(await answer.blob(), { colorSpaceConversion: 'none' }) : null;
    } catch {
        return null;
    }
}

// Colour by height, metres: lowland, hills, mountains, snow.
const TINTS = [[0, 122, 138, 92], [120, 116, 136, 86], [700, 112, 130, 82], [1500, 122, 124, 92], [2100, 138, 130, 116], [2700, 190, 190, 190], [3300, 240, 243, 246]];

// Turns the encoded heights of an elevation tile into a shaded picture, in place, and returns the heights.
function paintRelief({ data }, metres) {
    const h = new Float32Array(PIXELS * PIXELS);
    for (let i = 0; i < h.length; ++i) h[i] = data[4 * i] * 256 + data[4 * i + 1] + data[4 * i + 2] / 256 - 32768;
    const strength = Math.min(2.2, 1 + metres / 400);
    for (let y = 0, i = 0; y < PIXELS; ++y) {
        for (let x = 0; x < PIXELS; ++x, ++i) {
            let r, g, b;
            if (h[i] <= 0) {
                const deep = Math.min(1, -h[i] / 3000) ** 0.5;
                r = 58 - 34 * deep; g = 100 - 46 * deep; b = 124 - 42 * deep;
            } else {
                let k = 0;
                while (k < TINTS.length - 2 && h[i] > TINTS[k + 1][0]) ++k;
                const a = TINTS[k], c = TINTS[k + 1], f = Math.min(1, (h[i] - a[0]) / (c[0] - a[0]));
                // Light from the north-west, 45 degrees up.
                const w = x ? -1 : 0, e = x < PIXELS - 1 ? 1 : 0, u = y ? -PIXELS : 0, d = y < PIXELS - 1 ? PIXELS : 0;
                const sx = ((h[i + e] - h[i + w]) / ((e - w) * metres)) * strength, sy = ((h[i + d] - h[i + u]) / (((d - u) / PIXELS) * metres)) * strength;
                const light = Math.max(0.25, (sx * 0.5 + sy * 0.5 + 0.7071) / Math.sqrt(sx * sx + sy * sy + 1) / 0.7071);
                const shade = 0.35 + 0.65 * Math.min(1.5, light);
                r = (a[1] + (c[1] - a[1]) * f) * shade; g = (a[2] + (c[2] - a[2]) * f) * shade; b = (a[3] + (c[3] - a[3]) * f) * shade;
            }
            data[4 * i] = r; data[4 * i + 1] = g; data[4 * i + 2] = b; data[4 * i + 3] = 255;
        }
    }
    return h;
}

// ---- without internet: land, sea and borders from a file ----

let countries;

async function paintMap(pen, z, x, y) {
    countries ??= fetch(new URL('../data/countries-50m.json', import.meta.url)).then(r => r.json()).then(outlines);
    const n = 2 ** z;
    pen.fillStyle = '#34586b';
    pen.fillRect(0, 0, PIXELS, PIXELS);
    pen.fillStyle = '#76865c';
    pen.strokeStyle = '#d8d2b0';
    pen.lineWidth = 1;
    for (const { rings, box } of await countries) {
        if (box[0] * n > x + 1 || box[2] * n < x || box[1] * n > y + 1 || box[3] * n < y) continue;
        pen.beginPath();
        for (const ring of rings) {
            ring.forEach(([u, v], i) => pen[i ? 'lineTo' : 'moveTo']((u * n - x) * PIXELS, (v * n - y) * PIXELS));
            pen.closePath();
        }
        pen.fill('evenodd');
        pen.stroke();
    }
}

// The polygons of a TopoJSON file, in Web Mercator from 0 to 1.
function outlines(topology) {
    const { scale: [sx, sy], translate: [tx, ty] } = topology.transform;
    const arcs = topology.arcs.map(arc => {
        let x = 0, y = 0;
        return arc.map(([dx, dy]) => [((x += dx) * sx + tx + 180) / 360, mercator(Math.max(-85, Math.min(85, (y += dy) * sy + ty)))]);
    });
    const ringOf = list => list.flatMap(i => (i < 0 ? arcs[~i].toReversed() : arcs[i]));
    return topology.objects.countries.geometries
        .flatMap(g => (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []))
        .map(polygon => {
            const rings = polygon.map(ringOf), us = rings[0].map(p => p[0]), vs = rings[0].map(p => p[1]);
            return { rings, box: [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] };
        });
}
