// The chart over the ground, as in a command centre: the grid of the earth, height lines, the highest points, airports with their runways,
// radio beacons, towns, and range rings round the chosen aircraft. The lines on the ground are drawn by Cesium, the rest on a canvas.
import { Vector3 } from '../vendor/three.js';
import { Cesium } from './cesium.js';
import { bearingTo, distanceBetween } from './fleet.js';

const RAD = Math.PI / 180, FOOT = 0.3048, MILE = 1852;

export const LAYERS = { grid: 'Grid', heights: 'Height lines', peaks: 'Highest points', airports: 'Airports', beacons: 'Radio beacons', towns: 'Towns', rings: 'Range rings' };
const KEPT = 'fleet.layers';
export const layers = Object.fromEntries(Object.keys(LAYERS).map(key => [key, true]));
try { Object.assign(layers, JSON.parse(localStorage.getItem(KEPT))); } catch { /* nothing kept */ }
export function setLayer(key, on) {
    layers[key] = on;
    try { localStorage.setItem(KEPT, JSON.stringify(layers)); } catch { /* then only until the page closes */ }
}

const INK = { airport: '#7fd6e4', beacon: '#9db2ff', peak: '#a9b8c0', town: '#c3ced4', grid: '#7b99a6', ring: '#ffc55c' };
const FONT = 'Manrope, system-ui, sans-serif';
const VERY = 40; // at most so many names of each kind, so that a slow computer keeps up
// Up to which distance of the view, km, airports are shown, by their size.
const REACH = { 1: 90, 2: 400, 3: 2200 };

// The first of these steps that is at least this large, or the last.
const stepOf = (steps, least) => steps.find(s => s >= least) ?? steps.at(-1);
const DEGREES = [1 / 60, 1 / 30, 1 / 12, 1 / 6, 0.25, 0.5, 1, 2, 5, 10, 20];
const MESH = [0.0025, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10]; // degrees
const FEET = [100, 200, 500, 1000, 2000, 5000];
const MILES = [1, 2, 5, 10, 20, 50, 100, 200, 500];

// Lines of equal height and the grid of the earth. The places come from the picture itself, so the lines are sharp from any distance.
const LINES = `
uniform float feet;
uniform float spacing;
uniform float heights;
uniform float grid;
uniform vec4 turn;  // cosine and sine of the longitude in the middle of the view, and of the latitude
uniform vec2 begin; // how far the middle is from a line of the grid, degrees
uniform vec3 middle; // of the view, turned the same way, m
uniform float reveal; // how far from the middle the chart has been drawn, m
uniform float glow; // 0 to 1: how much the land is a hologram
uniform float rise; // up to which height it has risen, m
uniform float mesh; // between two lines of the hologram, degrees
uniform vec2 meshBegin;
uniform vec4 sweep; // the beam of the radar: its middle from the middle of the view, m east and north, where it points, radians, and how far it reaches, m
uniform float beam; // how strong it is
float line(float value, float every, float wide) {
    float each = max(fwidth(value), 1e-9), away = abs(fract(value / every + 0.5) - 0.5) * every / each;
    // Lines that would run into each other fade.
    return (1.0 - smoothstep(wide - 0.5, wide + 0.5, away)) * (1.0 - smoothstep(0.12, 0.3, each / every));
}
// Lays a colour over what is there already. Both know how much they cover.
vec4 over(vec4 under, vec3 colour, float cover) {
    float all = cover + under.a * (1.0 - cover);
    return vec4(mix(under.rgb * under.a, colour, cover) / max(all, 1e-5), all);
}
czm_material czm_getMaterial(czm_materialInput at) {
    czm_material m = czm_getDefaultMaterial(at);
    float high = at.height / 0.3048;
    float thin = line(high, feet, 0.55) * 0.24, thick = line(high, feet * 5.0, 0.8) * 0.52;
    vec3 p = (czm_inverseView * vec4(-at.positionToEyeEC, 1.0)).xyz;
    // Graphics cards are poor at large angles, so these are counted from the middle of the view.
    vec2 side = vec2(dot(p.xy, turn.xy), dot(p.xy, vec2(-turn.y, turn.x))), up = vec2(length(p.xy), p.z / 0.99330562);
    vec2 off = degrees(vec2(atan(side.y, side.x), atan(up.y * turn.z - up.x * turn.w, dot(up, turn.zw)))), place = off + begin;
    // Cesium hides the gaps between its tiles behind walls that go down from their edges. They have no lines.
    vec3 n = normalize(vec3(p.xy, up.y));
    float wall = step(max(6.0, feet * 0.02), abs(dot(p, n) - 6378137.0 * sqrt(1.0 - 0.00669438 * n.z * n.z) - at.height));
    float contour = heights * step(3.0, at.height) * (1.0 - wall) * max(thin, thick);
    float lines = grid * 0.4 * max(line(place.x, spacing, 0.55), line(place.y, spacing, 0.55));
    vec4 ink = vec4(0.0);
    float land = step(3.0, at.height) * (1.0 - wall);
    if (glow > 0.0) {
        // The hologram: dark land under a net of light, brighter the higher it is. It rises from the sea.
        float tall = clamp(at.height / 3000.0, 0.0, 1.0), there = land * step(at.height, rise);
        vec2 knot = off * vec2(0.8, 1.0) + meshBegin;
        float net = max(line(knot.x, mesh, 0.6), line(knot.y, mesh, 0.6)), edge = land * exp(-abs(at.height - rise) / 60.0) * step(rise, 6000.0);
        ink = over(ink, vec3(0.012, 0.035, 0.05), 0.62 * glow);
        ink = over(ink, mix(vec3(0.05, 0.42, 0.55), vec3(0.62, 0.96, 1.0), sqrt(tall)), glow * net * mix(0.05, 0.17 + 0.5 * tall, there));
        contour *= mix(1.0, 1.7 * there, glow);
        ink = over(ink, vec3(0.75, 1.0, 1.0), glow * 0.8 * edge);
    }
    ink = over(ink, mix(vec3(0.42, 0.66, 0.70), vec3(0.45, 0.92, 1.0), glow), min(1.0, contour));
    ink = over(ink, vec3(0.40, 0.56, 0.63), lines);
    if (beam > 0.0) {
        vec2 to = off * vec2(111320.0 * turn.z, 111320.0) - sweep.xy;
        float far = length(to), behind = mod(sweep.z - atan(to.x, to.y), 6.2831853), inside = 1.0 - smoothstep(0.985, 1.0, far / sweep.w);
        ink = over(ink, vec3(0.45, 0.95, 0.90), beam * inside * (0.26 * pow(max(0.0, 1.0 - behind / 1.1), 2.0) + 0.35 * (1.0 - smoothstep(0.0, 0.012, behind))));
    }
    if (reveal < 3e7) {
        float far = length(vec3(side, p.z) - middle), front = (far - reveal) / reveal;
        ink = over(ink, vec3(0.012, 0.024, 0.032), 0.6 * smoothstep(0.0, 0.25, front));
        ink = over(ink, vec3(0.55, 0.95, 1.0), 0.75 * exp(-pow(front / 0.018, 2.0)));
    }
    m.diffuse = ink.rgb;
    m.alpha = ink.a;
    return m;
}`;

export const degreesText = (value, [plus, minus], digits = 1) => {
    const size = Math.abs(value) + 0.5 / 60 / 10 ** digits, whole = Math.floor(size), minutes = Math.floor((size - whole) * 60 * 10 ** digits) / 10 ** digits;
    return `${String(whole).padStart(plus === 'N' ? 2 : 3, '0')}°${minutes.toFixed(digits).padStart(digits ? digits + 3 : 2, '0')}′${value < 0 ? minus : plus}`;
};
export const placeText = ({ lat, lon }) => `${degreesText(lat, 'NS')} ${degreesText(lon, 'EW')}`;
const feetText = ft => `${Math.round(ft).toLocaleString('en')} ft`;
const waveText = kHz => (kHz >= 100000 ? (kHz / 1000).toFixed(2) : String(kHz));

export class Chart {
    #world;
    #pen;
    #airports = [];
    #beacons = [];
    #towns = [];
    #near = { asked: -Infinity, airports: [], beacons: [], towns: [], peaks: [] };
    #taken = [];  // where in the window something is written already: [left, top, right, bottom]
    #marks = [];  // what can be clicked: { x, y, what }
    #chosen = null;
    #middle = null; // of the view, while the chart is still being drawn from there
    #card = document.createElement('div');
    // What effects.js wants to see: how far from the middle the chart is drawn, m; how much the land is a hologram, 0 to 1, and up to
    // which height, m; and the beam of a radar { lat, lon, turn (radians), reach (m), strong }, or null.
    show = { reveal: Infinity, glow: 0, rise: 0, sweep: null };

    constructor(canvas, world) {
        this.canvas = canvas;
        this.#world = world;
        this.#pen = canvas.getContext('2d');
        this.#card.className = 'fix';
        this.#card.hidden = true;
        world.labels.append(this.#card);
        this.lines = new Cesium.Material({ translucent: false, fabric: { type: 'ChartLines', uniforms: { feet: 1000, spacing: 1, heights: 1, grid: 1, turn: { x: 1, y: 0, z: 1, w: 0 }, begin: { x: 0, y: 0 }, middle: { x: 0, y: 0, z: 0 }, reveal: 1e8, glow: 0, rise: 0, mesh: 1, meshBegin: { x: 0, y: 0 }, sweep: { x: 0, y: 0, z: 0, w: 1 }, beam: 0 }, source: LINES } });
        world.cesium.globe.material = this.lines;
    }

    // Reads towns and the packed file of tools/navdata.js.
    async load(towns, navigation) {
        this.#towns = (await (await fetch(towns)).json()).map(([name, lat, lon]) => ({ kind: 'town', name, lat, lon }));
        const answer = await fetch(navigation);
        if (!answer.ok) throw new Error(`${answer.status}`);
        const { airports, beacons } = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).json();
        this.#airports = airports.map(([code, name, lat, lon, ft, size, runways, talk]) => ({
            kind: 'airport', code, name, lat, lon, ft, size, talk,
            runways: runways.map(([ends, long, wide, ...at]) => ({ ends, long, wide, at: at.length ? [{ lat: at[0], lon: at[1] }, { lat: at[2], lon: at[3] }] : null })).sort((a, b) => b.long - a.long),
        })).sort((a, b) => b.size - a.size || (b.runways[0]?.long ?? 0) - (a.runways[0]?.long ?? 0));
        this.#beacons = beacons.map(([code, name, type, kHz, lat, lon, ft]) => ({ kind: 'beacon', code, name, type, kHz, lat, lon, ft })).sort((a, b) => (a.type === 'NDB') - (b.type === 'NDB'));
        this.#near.asked = -Infinity;
    }

    // The town or large airport that is nearest to a point: { name, lat, lon, metres }, or nothing before they are loaded.
    nearest(at) {
        const near = [...this.#towns, ...this.#airports.filter(a => a.size >= 2)].map(p => ({ name: p.name, lat: p.lat, lon: p.lon, metres: distanceBetween(p, at) }));
        return near.length ? near.reduce((a, b) => (b.metres < a.metres ? b : a)) : null;
    }

    // ft between two height lines, or 0 while there are none.
    get feet() { return layers.heights ? this.lines.uniforms.feet : 0; }

    // Before Cesium draws the ground: as the view shows it, or for a small picture of a place, from so many m.
    prepare(small = null) {
        const { uniforms } = this.lines, from = small?.from ?? this.#from, { reveal, glow, rise, sweep } = this.show;
        uniforms.feet = stepOf(FEET, from / (this.#world.fromAbove && !small ? 90 : 45));
        uniforms.spacing = this.#step;
        const { lat, lon } = small?.centre ?? this.#world.centre;
        const flat = 0.00669438, n = 6378137 / Math.sqrt(1 - flat * Math.sin(lat * RAD) ** 2);
        Object.assign(uniforms.middle, { x: n * Math.cos(lat * RAD), y: 0, z: n * (1 - flat) * Math.sin(lat * RAD) });
        uniforms.reveal = small ? 1e8 : Math.min(1e8, reveal);
        uniforms.glow = small ? 0 : glow;
        uniforms.rise = rise;
        uniforms.mesh = stepOf(MESH, from / 111320 / 75);
        Object.assign(uniforms.meshBegin, { x: (lon * 0.8) % uniforms.mesh, y: lat % uniforms.mesh });
        uniforms.beam = sweep && !small ? sweep.strong : 0;
        if (sweep) Object.assign(uniforms.sweep, { x: (((sweep.lon - lon + 540) % 360) - 180) * 111320 * Math.cos(lat * RAD), y: (sweep.lat - lat) * 111320, z: sweep.turn, w: sweep.reach });
        Object.assign(uniforms.turn, { x: Math.cos(lon * RAD), y: Math.sin(lon * RAD), z: Math.cos(lat * RAD), w: Math.sin(lat * RAD) });
        Object.assign(uniforms.begin, { x: lon % uniforms.spacing, y: lat % uniforms.spacing });
        uniforms.heights = layers.heights ? 1 : 0;
        uniforms.grid = layers.grid && !small && from > 3000 ? 1 : 0; // closer up, the numbers of a graphics card are too coarse for it
    }

    // m from which the ground is seen. Close behind an aircraft its height counts.
    get #from() { const { fromAbove, away, eye } = this.#world; return fromAbove ? away : Math.max(away, 3 * eye.alt); }

    get #step() { return stepOf(DEGREES, this.#from / 111320 / 5); }

    draw(w, h) {
        const { canvas } = this, pen = this.#pen, sharp = Math.min(2, devicePixelRatio), world = this.#world;
        if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) Object.assign(canvas, { width: Math.round(w * sharp), height: Math.round(h * sharp) });
        pen.setTransform(sharp, 0, 0, sharp, 0, 0);
        pen.clearRect(0, 0, w, h);
        this.#marks = [];
        this.#card.hidden = true;
        if (world.through) return;
        Object.assign(this, { w, h });
        this.#taken = world.written;
        this.#middle = this.show.reveal < 1e8 ? world.earth.at(world.centre.lat, world.centre.lon, 0) : null;
        const now = performance.now();
        if (now - this.#near.asked > 400) this.#gather(now);
        pen.lineJoin = 'round';
        if (layers.rings) this.#rings();
        const { airports, beacons, towns, peaks } = this.#near;
        // No name may cover a sign that comes later.
        for (const { lat, lon, ground } of [...airports, ...beacons, ...towns]) {
            const p = this.#at(lat, lon, ground);
            if (p) this.#taken.push([p.x - 7, p.y - 7, p.x + 7, p.y + 7]);
        }
        for (const a of airports) this.#airport(a);
        for (const t of towns) this.#town(t);
        for (const b of beacons) this.#beacon(b);
        for (const p of peaks) this.#peak(p);
        if (layers.grid && this.#from > 3000) this.#degrees();
        this.#showCard();
    }

    // What is near enough to be shown. Not in each picture: there are thousands.
    #gather(now) {
        const world = this.#world, { away, centre } = world, reach = Math.max(25000, away * (world.fromAbove ? 1.3 : 2.2));
        const high = reach / 111320, wide = high / Math.max(0.05, Math.cos(centre.lat * RAD));
        const some = (list, test = () => true, most = 3 * VERY) => {
            const found = [];
            for (const p of list) {
                if (Math.abs(p.lat - centre.lat) > high || Math.abs(((p.lon - centre.lon + 540) % 360) - 180) > wide || !test(p)) continue;
                // Where its height is not known the ground tells, which may still be loading.
                if (p.ft != null) p.ground = p.ft * FOOT;
                else if (!(now - p.asked < 3000)) Object.assign(p, { asked: now, ground: world.ground.height(p.lat, p.lon) });
                if (found.push(p) >= most) break;
            }
            return found;
        };
        this.#near = {
            asked: now,
            airports: layers.airports ? some(this.#airports, a => away < REACH[a.size] * 1000) : [],
            beacons: layers.beacons && away < 700000 ? some(this.#beacons, b => b.type !== 'NDB' || away < 150000) : [],
            towns: layers.towns && away < 1.5e6 && away > 1500 ? some(this.#towns) : [],
            peaks: layers.peaks && away < 3e6 ? some(world.ground.peaks(centre, reach, away), () => true, VERY) : [],
        };
    }

    // Where a place is in the window, or nothing if it is out of sight. Far away it fades, in the views that look towards the horizon.
    #at(lat, lon, alt) {
        const world = this.#world, at = world.earth.at(lat, lon, alt, (this._v ??= new Vector3())), p = world.project(at);
        if (!p.front || p.x < -60 || p.y < -60 || p.x > this.w + 60 || p.y > this.h + 60) return null;
        if (this.#middle && at.distanceTo(this.#middle) > this.show.reveal) return null; // not drawn yet
        if (!world.fromAbove) {
            const far = at.distanceTo(world.cameraAt), most = Math.max(30000, world.away * 3);
            if (far > most) return null;
            p.fade = Math.min(1, 2.2 * (1 - far / most));
        } else p.fade = 1;
        return p;
    }

    // Writes beside a point where nothing is written yet, and tells whether there was room.
    #write(lines, p, ink, { gap = 9, middle = false, bold = false, size = 10.5 } = {}) {
        const pen = this.#pen;
        pen.font = `${bold ? 700 : 600} ${size}px ${FONT}`;
        const wide = Math.max(...lines.map(l => pen.measureText(l).width)), high = lines.length * (size + 2);
        for (const [x, y] of middle ? [[p.x - wide / 2, p.y - high / 2]] : [[p.x + gap, p.y - high / 2], [p.x - gap - wide, p.y - high / 2], [p.x - wide / 2, p.y + 9], [p.x - wide / 2, p.y - 9 - high]]) {
            const box = [x - 2, y - 1, x + wide + 2, y + high + 1];
            if (this.#taken.some(t => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) continue;
            this.#taken.push(box);
            pen.textBaseline = 'top';
            pen.strokeStyle = 'rgb(6 11 16 / .8)';
            pen.lineWidth = 3;
            lines.forEach((l, i) => {
                pen.fillStyle = ink;
                pen.strokeText(l, x, y + i * (size + 2));
                pen.fillText(l, x, y + i * (size + 2));
            });
            return true;
        }
        return false;
    }

    #mark(p, what) {
        this.#marks.push({ x: p.x, y: p.y, what });
    }

    #airport(a) {
        const p = this.#at(a.lat, a.lon, a.ground);
        if (!p) return;
        const pen = this.#pen, { away } = this.#world, [longest] = a.runways;
        pen.globalAlpha = p.fade;
        pen.strokeStyle = pen.fillStyle = INK.airport;
        // Close enough, the runways as they lie there.
        const strips = a.runways.filter(r => r.at).map(r => ({ ...r, ends_: r.at.map(e => this.#at(e.lat, e.lon, a.ground)) })).filter(r => r.ends_[0] && r.ends_[1]);
        const across = r => Math.hypot(r.ends_[0].x - r.ends_[1].x, r.ends_[0].y - r.ends_[1].y);
        const real = strips.length && Math.max(...strips.map(across)) > 16;
        const beside = real ? 8 + Math.max(...strips.flatMap(r => r.ends_.map(e => Math.abs(e.x - p.x)))) : 11;
        if (real) {
            for (const r of strips) {
                pen.lineWidth = Math.max(2, (across(r) * r.wide) / r.long);
                pen.beginPath();
                pen.moveTo(r.ends_[0].x, r.ends_[0].y);
                pen.lineTo(r.ends_[1].x, r.ends_[1].y);
                pen.stroke();
                if (across(r) > 70) r.ends.split('/').forEach((name, i) => {
                    const [from, to] = i ? r.ends_.toReversed() : r.ends_, f = 13 / across(r);
                    this.#write([name], { x: from.x + (from.x - to.x) * f, y: from.y + (from.y - to.y) * f }, INK.airport, { middle: true, bold: true });
                });
            }
        } else {
            const radius = 2 + a.size;
            pen.lineWidth = 1.4;
            pen.beginPath();
            pen.arc(p.x, p.y, radius, 0, 7);
            pen.stroke();
            if (longest?.at && a.size > 1) {
                const [one, other] = strips.find(r => r.ends === longest.ends)?.ends_ ?? [], long = one && Math.hypot(other.x - one.x, other.y - one.y);
                if (long > 0.5) {
                    const [dx, dy] = [((other.x - one.x) / long) * (radius + 4), ((other.y - one.y) / long) * (radius + 4)];
                    pen.beginPath();
                    pen.moveTo(p.x - dx, p.y - dy);
                    pen.lineTo(p.x + dx, p.y + dy);
                    pen.stroke();
                }
            }
        }
        this.#mark(p, a);
        const much = away < [0, 25000, 90000, 160000][a.size];
        const lines = much ? [`${a.code}  ${a.name.replace(/ (International )?Airport$/, '')}`, [a.ft != null && feetText(a.ft), longest && `RWY ${longest.ends} ${feetText(longest.long)}`].filter(Boolean).join('  ')] : [a.code];
        if (!this.#write(lines, p, INK.airport, { gap: beside, bold: a.size > 1 }) && much) this.#write([a.code], p, INK.airport, { gap: beside, bold: a.size > 1 });
        pen.globalAlpha = 1;
    }

    #beacon(b) {
        const p = this.#at(b.lat, b.lon, b.ground);
        if (!p) return;
        const pen = this.#pen, { away } = this.#world, ndb = b.type.startsWith('NDB');
        pen.globalAlpha = 0.9 * p.fade;
        pen.strokeStyle = pen.fillStyle = INK.beacon;
        pen.lineWidth = 1.2;
        pen.beginPath();
        if (ndb) {
            pen.setLineDash([1.2, 2.2]);
            pen.arc(p.x, p.y, 5.5, 0, 7);
        } else {
            for (let i = 0; i < 6; ++i) pen[i ? 'lineTo' : 'moveTo'](p.x + 6 * Math.cos(i * 60 * RAD), p.y + 6 * Math.sin(i * 60 * RAD));
            pen.closePath();
            if (/DME/.test(b.type)) pen.rect(p.x - 7.5, p.y - 7.5, 15, 15);
        }
        pen.stroke();
        pen.setLineDash([]);
        pen.beginPath();
        pen.arc(p.x, p.y, 1.5, 0, 7);
        pen.fill();
        if (/TAC/.test(b.type)) for (const i of [0, 2, 4]) {
            pen.beginPath();
            pen.arc(p.x + 6 * Math.cos((i * 60 + 30) * RAD), p.y + 6 * Math.sin((i * 60 + 30) * RAD), 2.2, 0, 7);
            pen.fill();
        }
        if (!ndb && away < 90000 && away > 4000) this.#rose(b);
        this.#mark(p, b);
        this.#write(away < 250000 ? [`${b.code}  ${waveText(b.kHz)}`] : [b.code], p, INK.beacon, { gap: 11 });
        pen.globalAlpha = 1;
    }

    // The degrees round a beacon, 5 nautical miles away, from true north.
    #rose({ lat, lon, ground }) {
        const pen = this.#pen;
        pen.globalAlpha *= 0.4;
        pen.lineWidth = 1;
        pen.beginPath();
        for (let i = 0; i < 36; ++i) {
            const [out, inner] = [5, i % 9 ? 4.75 : 4.3].map(miles => this.#at(...this.#off({ lat, lon }, i * 10, miles * MILE), ground));
            if (!out || !inner) continue;
            pen.moveTo(out.x, out.y);
            pen.lineTo(inner.x, inner.y);
        }
        pen.stroke();
        this.#round({ lat, lon }, 5 * MILE, ground);
        pen.globalAlpha /= 0.4;
    }

    #off({ lat, lon }, degrees, metres) {
        return [lat + (Math.cos(degrees * RAD) * metres) / 111320, lon + (Math.sin(degrees * RAD) * metres) / (111320 * Math.cos(lat * RAD))];
    }

    #round(centre, metres, alt) {
        const pen = this.#pen;
        let was = null;
        pen.beginPath();
        for (let i = 0; i <= 72; ++i) {
            const p = this.#at(...this.#off(centre, i * 5, metres), alt);
            if (p) pen[was ? 'lineTo' : 'moveTo'](p.x, p.y);
            was = p;
        }
        pen.stroke();
    }

    #town(t) {
        const p = this.#at(t.lat, t.lon, t.ground);
        if (!p) return;
        const pen = this.#pen;
        pen.globalAlpha = 0.75 * p.fade;
        if (this.#write([t.name.toUpperCase()], p, INK.town, { gap: 6, size: 10 })) {
            pen.fillStyle = INK.town;
            pen.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        }
        pen.globalAlpha = 1;
    }

    #peak(k) {
        const p = this.#at(k.lat, k.lon, k.ground);
        if (!p) return;
        const pen = this.#pen;
        pen.globalAlpha = 0.85 * p.fade;
        if (this.#write([String(Math.round(k.ft))], p, INK.peak, { gap: 7, size: 10 })) {
            pen.strokeStyle = INK.peak;
            pen.lineWidth = 1.2;
            pen.beginPath();
            pen.moveTo(p.x, p.y - 4);
            pen.lineTo(p.x + 4, p.y + 3);
            pen.lineTo(p.x - 4, p.y + 3);
            pen.closePath();
            pen.stroke();
        }
        pen.globalAlpha = 1;
    }

    // Round the first of the chosen aircraft, at its height.
    #rings() {
        const world = this.#world, i = world.fleet.aircraft.get([...world.selected][0])?.instruments;
        if (!i || world.away < 4000 || world.away > 2e6) return;
        const pen = this.#pen, centre = { lat: i.latitudeDeg, lon: i.longitudeDeg }, alt = i.altitudeFt * FOOT, step = stepOf(MILES, world.away / MILE / 9);
        for (let k = 1; k <= 3; ++k) {
            pen.strokeStyle = INK.ring;
            pen.lineWidth = 1;
            pen.globalAlpha = 0.42 - 0.08 * k;
            this.#round(centre, k * step * MILE, alt);
            const p = this.#at(...this.#off(centre, 0, k * step * MILE), alt);
            pen.globalAlpha = 0.85;
            if (p) this.#write([`${k * step} NM`], p, INK.ring, { middle: true });
        }
        pen.globalAlpha = 1;
    }

    // The degrees of the lines of the grid, written on the two lines that are nearest to the middle.
    #degrees() {
        const step = this.#step, { centre } = this.#world, [lat, lon] = [centre.lat, centre.lon].map(v => Math.round(v / step) * step);
        const digits = step * 60 < 1 ? 1 : 0;
        this.#pen.globalAlpha = 0.95;
        for (let k = -6; k <= 6; ++k) {
            // Between two crossings, where the line itself is free.
            const [up, right] = [lat + k * step, ((lon + k * step + 540) % 360) - 180];
            const one = Math.abs(up) < 85 && this.#at(up, lon + step / 2, 0), other = this.#at(lat + step / 2, right, 0);
            if (one) this.#write([degreesText(up, 'NS', digits)], one, INK.grid, { middle: true, size: 10 });
            if (other) this.#write([degreesText(right, 'EW', digits)], other, INK.grid, { middle: true, size: 10 });
        }
        this.#pen.globalAlpha = 1;
    }

    // Opens the card of the airport or beacon at this point of the window, or closes the one that is open.
    pick(x, y) {
        const near = this.#marks.map(m => [Math.hypot(m.x - x, m.y - y), m.what]).filter(([d]) => d < 14).sort((a, b) => a[0] - b[0])[0]?.[1];
        this.#chosen = near && near !== this.#chosen ? near : null;
        if (!this.#chosen) return;
        const { kind, code, name, ft, type, kHz, runways, talk } = near;
        const head = document.createElement('b'), lines = [placeText(near) + (ft == null ? '' : `, ${feetText(ft)}`)];
        head.textContent = `${code}  ${name}`;
        if (kind === 'beacon') lines.push(`${type} ${waveText(kHz)} ${kHz >= 100000 ? 'MHz' : 'kHz'}`);
        else {
            for (const r of runways) lines.push(`RWY ${r.ends}  ${r.long.toLocaleString('en')}${r.wide ? ` × ${r.wide}` : ''} ft`);
            for (const [who, MHz] of talk) lines.push(`${who}  ${MHz.toFixed(3)}`);
        }
        this.#card.replaceChildren(head, ...lines.map(text => Object.assign(document.createElement('div'), { textContent: text })));
    }

    #showCard() {
        const c = this.#chosen, p = c && this.#at(c.lat, c.lon, c.ground);
        this.#card.hidden = !p;
        if (p) this.#card.style.transform = `translate(${p.x + 14}px, ${p.y + 14}px)`;
    }

    // What there is to tell about a point of the window: its place, the height of the ground, and how it lies from the chosen aircraft.
    read(x, y) {
        const world = this.#world, at = world.earth && !world.through && world.groundAt(x, y);
        if (!at) return null;
        const name = [...world.selected][0], i = world.fleet.aircraft.get(name)?.instruments, from = i && { lat: i.latitudeDeg, lon: i.longitudeDeg };
        return {
            place: placeText(at), height: feetText(world.heightAt(at) / FOOT),
            from: from ? `${String(Math.round(bearingTo(from, at)) % 360).padStart(3, '0')}° ${(distanceBetween(from, at) / MILE).toFixed(1)} NM from ${name}` : '',
        };
    }
}
