// The ground: real relief from open elevation tiles, or plain land and sea when there is no internet.
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial } from '../vendor/three.js';

const ELEVATION = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const CREDIT = 'Relief: Mapzen Terrain Tiles on AWS (SRTM, EU-DEM, GMTED, ETOPO1 and others). Land: Natural Earth.';
const AROUND = 2 * Math.PI * 6378137, PIXELS = 256, GRID = 64, DEEPEST = 12, KEEP = 260;

// Metres on a flat plane that touches the earth at the origin, as Web Mercator has it: x east, z south, y up.
export class Plane {
    constructor(lat, lon) {
        this.scale = Math.cos((lat * Math.PI) / 180) * AROUND;
        this.u = (lon + 180) / 360;
        this.v = mercator(lat);
    }
    x(lon) { return ((lon + 180) / 360 - this.u) * this.scale; }
    z(lat) { return (mercator(lat) - this.v) * this.scale; }
    lon(x) { return (x / this.scale + this.u) * 360 - 180; }
    lat(z) { return (Math.atan(Math.sinh(Math.PI * (1 - 2 * (z / this.scale + this.v)))) * 180) / Math.PI; }
}

function mercator(lat) {
    return 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
}

export class Ground {
    group = new Group();
    credit = CREDIT;
    #tiles = new Map();
    #loading = 0;
    #age = 0;
    #offline = false;

    constructor(plane) {
        this.plane = plane;
    }

    // Shows the tiles that suit a camera at `eye` which looks at `centre`.
    update(eye, centre) {
        ++this.#age;
        for (const tile of this.#tiles.values()) if (tile.mesh) tile.mesh.visible = false;
        const { plane } = this;
        const far = Math.max(eye.distanceTo(centre) * 3, 150000);
        const z = Math.min(9, Math.max(2, Math.floor(Math.log2(plane.scale / far))));
        const n = 2 ** z;
        const x = Math.floor((centre.x / plane.scale + plane.u) * n), y = Math.floor((centre.z / plane.scale + plane.v) * n);
        for (let i = -2; i <= 2; ++i) for (let j = -2; j <= 2; ++j) if (y + j >= 0 && y + j < n) this.#show(z, x + i, y + j, eye);
        if (this.#tiles.size > KEEP) this.#forget();
    }

    // Metres above the sea, as far as the loaded tiles tell.
    height(x, z) {
        const u = x / this.plane.scale + this.plane.u, v = z / this.plane.scale + this.plane.v;
        for (let k = DEEPEST; k >= 2; --k) {
            const n = 2 ** k, tile = this.#tiles.get(`${k}/${Math.floor(u * n)}/${Math.floor(v * n)}`);
            if (!tile?.heights) continue;
            const i = Math.floor(((u * n) % 1) * PIXELS), j = Math.floor(((v * n) % 1) * PIXELS);
            return Math.max(0, tile.heights[j * PIXELS + i]);
        }
        return 0;
    }

    dispose() {
        for (const { mesh } of this.#tiles.values()) if (mesh) this.#free(mesh);
        this.#tiles.clear();
    }

    get settled() {
        return this.#loading === 0;
    }

    #show(z, x, y, eye) {
        const tile = this.#tile(z, x, y);
        const size = this.plane.scale / 2 ** z;
        const cx = (x + 0.5) * size - this.plane.u * this.plane.scale, cz = (y + 0.5) * size - this.plane.v * this.plane.scale;
        const away = Math.hypot(Math.max(0, Math.abs(eye.x - cx) - size / 2), Math.max(0, Math.abs(eye.z - cz) - size / 2), eye.y);
        if (z < DEEPEST && !tile.plain && away < size * 1.1) {
            const four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => [z + 1, 2 * x + i, 2 * y + j]);
            // Ask for all of them before looking at any, so that they load together.
            if (four.map(t => this.#tile(...t).mesh).every(Boolean)) {
                for (const t of four) this.#show(...t, eye);
                return;
            }
        }
        if (tile.mesh) tile.mesh.visible = true;
    }

    #tile(z, x, y) {
        const key = `${z}/${x}/${y}`;
        let tile = this.#tiles.get(key);
        if (!tile) {
            if (this.#loading >= 24) return {};
            this.#tiles.set(key, (tile = {}));
            ++this.#loading;
            this.#load(tile, z, x, y).catch(error => console.warn('ground', key, error)).finally(() => --this.#loading);
        }
        tile.used = this.#age;
        return tile;
    }

    async #load(tile, z, x, y) {
        const n = 2 ** z, column = ((x % n) + n) % n;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = PIXELS;
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        const picture = this.#offline ? null : await fetchPicture(`${ELEVATION}/${z}/${column}/${y}.png`);
        const size = this.plane.scale / n;
        if (picture) {
            pen.drawImage(picture, 0, 0);
            const image = pen.getImageData(0, 0, PIXELS, PIXELS);
            tile.heights = paintRelief(image, size / PIXELS);
            pen.putImageData(image, 0, 0);
        } else {
            // Nothing at all came through: do not wait for the rest either.
            if (![...this.#tiles.values()].some(t => t.heights)) this.#offline = true;
            await paintMap(pen, z, column, y);
        }
        const texture = new CanvasTexture(canvas);
        texture.anisotropy = 8;
        texture.colorSpace = 'srgb';
        const mesh = new Mesh(shape(tile.heights, size), new MeshBasicMaterial({ map: texture, side: DoubleSide }));
        mesh.position.set((x / n - this.plane.u) * this.plane.scale, 0, (y / n - this.plane.v) * this.plane.scale);
        mesh.visible = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);
        tile.mesh = mesh;
    }

    #forget() {
        const old = [...this.#tiles].filter(([, t]) => t.mesh && t.used < this.#age - 5).sort((a, b) => a[1].used - b[1].used);
        for (const [key, { mesh }] of old.slice(0, this.#tiles.size - KEEP)) {
            this.#free(mesh);
            this.#tiles.delete(key);
        }
    }

    #free(mesh) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.map.dispose();
        mesh.material.dispose();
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

// A grid of heights, with a skirt all round that hides the seams between tiles of different detail.
function shape(heights, size) {
    const n = heights ? GRID : 1, row = n + 3;
    const position = new Float32Array(row * row * 3), uv = new Float32Array(row * row * 2), index = [];
    for (let j = 0, k = 0; j < row; ++j) {
        for (let i = 0; i < row; ++i, ++k) {
            const a = Math.min(n, Math.max(0, i - 1)), b = Math.min(n, Math.max(0, j - 1));
            const skirt = a !== i - 1 || b !== j - 1;
            const px = Math.min(PIXELS - 1, (a * PIXELS) / n), py = Math.min(PIXELS - 1, (b * PIXELS) / n);
            const y = heights ? Math.max(0, heights[py * PIXELS + px]) : 0;
            position.set([(a / n) * size, skirt ? y - size * 0.03 : y, (b / n) * size], 3 * k);
            uv.set([a / n, 1 - b / n], 2 * k);
            if (i < row - 1 && j < row - 1) index.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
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
