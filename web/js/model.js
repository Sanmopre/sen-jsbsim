// Reads a 3D model of Tacview and cuts it into the parts that move and those that have a colour of their own, as shapes.js says.
import { BufferAttribute, BufferGeometry, Vector3 } from '../vendor/three.js';
import { SHAPES } from './shapes.js';

const FOLDER = new URL('../models/tacview/', import.meta.url);
const CREASE = Math.cos((40 * Math.PI) / 180); // faces that meet at less than this look like one round surface
const models = new Map();

// The pieces of a model: [{ geometry, look, move, pivot, axis, turn }]. Read once and shared by all who show it.
export function piecesOf(id) {
    if (!models.has(id)) {
        const reading = read(SHAPES[id]);
        reading.catch(() => models.delete(id)); // the next one tries again
        models.set(id, reading);
    }
    return models.get(id);
}

async function read(shape) {
    // Packed, because sen's web server keeps every file in memory and takes over 100 bytes for each byte of it.
    const answer = await fetch(new URL(`${encodeURIComponent(shape.file)}.gz`, FOLDER));
    if (!answer.ok) throw new Error(`${shape.file}: ${answer.status}`);
    const text = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).text();
    return piecesFrom(text, shape);
}

export const piecesFrom = (text, shape) => cutUp(smooth(parse(text)), shape);

// Triangles of a Wavefront file: { group, corners: 3 x { p: [x, y, z], id } }. Corners at the same place have the same id.
function parse(text) {
    const places = new Map(), corners = [], triangles = [];
    let group = '';
    for (const line of text.split('\n')) {
        const [word, ...rest] = line.trim().split(/\s+/);
        if (word === 'v') {
            const key = rest.slice(0, 3).join();
            if (!places.has(key)) places.set(key, places.size);
            corners.push({ p: rest.slice(0, 3).map(Number), id: places.get(key) });
        } else if (word === 'o' || word === 'g') group = rest[0] ?? '';
        else if (word === 'f') {
            const face = rest.map(r => parseInt(r)).map(i => corners[i < 0 ? corners.length + i : i - 1]);
            for (let i = 2; i < face.length; ++i) triangles.push({ group, corners: [face[0], face[i - 1], face[i]] });
        }
    }
    return triangles;
}

// Gives every corner a normal `n`, the same for faces that meet at a flat angle.
function smooth(triangles) {
    const around = new Map(), good = [];
    for (const triangle of triangles) {
        const [a, b, c] = triangle.corners.map(({ p }) => p);
        const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], size = Math.hypot(...n);
        if (!(size > 1e-12)) continue;
        const face = { n: n.map(v => v / size), size };
        good.push({ ...triangle, face });
        for (const { id } of triangle.corners) {
            if (!around.has(id)) around.set(id, []);
            around.get(id).push(face);
        }
    }
    return good.map(({ group, corners, face: { n } }) => ({
        group,
        points: corners.map(({ p, id }) => {
            const sum = [0, 0, 0];
            for (const other of around.get(id)) {
                const same = n[0] * other.n[0] + n[1] * other.n[1] + n[2] * other.n[2];
                // Some files do not keep to one side for the front of a face.
                if (Math.abs(same) > CREASE) for (let i = 0; i < 3; ++i) sum[i] += other.n[i] * other.size * Math.sign(same);
            }
            return [...p, ...sum];
        }),
    }));
}

// A plane keeps what is at x a + y b + z c >= d.
const over = (axis, value) => [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, value];
const under = (axis, value) => over(axis, value).map(v => -v);
const between = (axis, [low, high]) => [over(axis, low), under(axis, high)];

// What lies behind the line from [u0, z0] to [u1, z1], where u is x or y, and not more than `deep` behind it.
function behind(axis, [u0, u1], [z0, z1], deep) {
    const slope = (z1 - z0) / (u1 - u0), plane = (sign, z) => { const p = [0, 0, sign, sign * (z - slope * u0)]; p[axis] = -sign * slope; return p; };
    return [plane(1, z0), plane(-1, z0 + deep)];
}

// The inside of an outline that bulges everywhere, given as [z, y].
function inside(outline) {
    const middle = [0, 1].map(i => outline.reduce((sum, p) => sum + p[i], 0) / outline.length);
    return outline.map(([z, y], i) => {
        const [z1, y1] = outline[(i + 1) % outline.length], p = [0, z1 - z, y - y1, 0];
        p[3] = p[1] * y + p[2] * z;
        return p[1] * middle[1] + p[2] * middle[0] >= p[3] ? p : p.map(v => -v);
    });
}

// Cuts every face at the planes: [what lies inside of all of them, the rest].
function cut(faces, planes) {
    const rest = [];
    for (const [a, b, c, d] of planes) {
        const kept = [];
        for (const face of faces) {
            const { points } = face, away = points.map(p => a * p[0] + b * p[1] + c * p[2] - d);
            if (away.every(v => v >= -1e-5)) { kept.push(face); continue; }
            if (away.every(v => v <= 1e-5)) { rest.push(face); continue; }
            const on = [], off = [];
            points.forEach((p, i) => {
                const j = (i + 1) % points.length;
                (away[i] >= 0 ? on : off).push(p);
                if (away[i] >= 0 === away[j] >= 0) return;
                const f = away[i] / (away[i] - away[j]), q = p.map((v, k) => v + (points[j][k] - v) * f);
                on.push(q);
                off.push(q);
            });
            kept.push({ ...face, points: on });
            rest.push({ ...face, points: off });
        }
        faces = kept;
    }
    return [faces, rest];
}

function cutUp(faces, shape) {
    const pieces = [], { scale } = shape;
    // The discs of rotors. Those of propellers are left out: planes.js has blades that turn.
    const discs = faces.filter(f => f.group.startsWith('Transparent'));
    faces = faces.filter(f => !f.group.startsWith('Transparent'));
    const take = (groups, planes) => {
        const mine = groups ? faces.filter(f => groups.includes(f.group)) : faces, others = groups ? faces.filter(f => !groups.includes(f.group)) : [];
        const [part, rest] = cut(mine, planes);
        faces = [...others, ...rest];
        return part;
    };
    const add = (part, look, motion = {}) => {
        if (!part.length) return;
        const pivot = motion.pivot ?? [0, 0, 0];
        const corners = part.flatMap(({ points }) => points.slice(2).flatMap((p, i) => [points[0], points[i + 1], p]));
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners.flatMap(p => [0, 1, 2].map(i => (p[i] - pivot[i]) * scale))), 3));
        geometry.setAttribute('normal', new BufferAttribute(new Float32Array(corners.flatMap(p => { const size = Math.hypot(p[3], p[4], p[5]) || 1; return [p[3] / size, p[4] / size, p[5] / size]; })), 3));
        pieces.push({ geometry, look, ...motion, pivot: new Vector3(...pivot).multiplyScalar(scale) });
    };
    // The mean of a coordinate of a part near a place.
    const mean = (part, i, near) => {
        const all = part.flatMap(f => f.points), some = all.filter(near), list = some.length ? some : all;
        return list.reduce((sum, p) => sum + p[i], 0) / list.length;
    };
    // Turns a flap or the like about its hinge. A positive angle moves its back edge down.
    const hinged = (part, { x: [x0, x1], z, about, turn }, move, look) => {
        if (!part.length) return;
        const height = (x, line) => mean(part, 1, p => Math.abs(p[0] - x) < 0.25 * Math.abs(x1 - x0) && Math.abs(p[2] - line) < 0.15);
        const a = [x0, about ? mean(part, 1, p => Math.abs(p[0] - x0) < 0.2) : height(x0, z[0]), about ?? z[0]], b = [x1, about ? a[1] : height(x1, z[1]), about ?? z[1]];
        const [from, to] = x0 < x1 ? [a, b] : [b, a];
        add(part, look, { move, turn: turn ?? 1, pivot: from, axis: new Vector3(...to).sub(new Vector3(...from)).normalize() });
    };

    for (const p of shape.parts ?? []) {
        for (const [side, letter, word] of [[-1, 'L', 'left'], [1, 'R', 'right']]) {
            const x = p.x.map(v => v * side), wide = [Math.min(...x), Math.max(...x)];
            const part = p.group ? take([`${p.group}${letter}${p.number ?? '01'}`], []) : take(null, [...between(0, wide), ...between(1, p.y), ...behind(0, x, p.z, p.deep)]);
            const move = p.move.map(name => (name === 'Stabilator' ? `${word}StabilatorStabilatorNumber${side < 0 ? 1 : 2}` : name === 'speedBrake' ? name : word + name));
            // At the leading edge the part is in front of its hinge, so the same angle turns it the other way.
            hinged(part, { ...p, x, turn: p.up ? -1 : p.turn }, move, p.move[0] === 'speedBrake' || (p.about && !shape.props) ? 'paint' : 'accent');
        }
    }
    if (shape.brake) {
        const { group, x, y, z, deep } = shape.brake;
        hinged(group ? take([group], []) : take(null, [...between(0, x), ...between(1, y), ...behind(0, x, z, deep)]), shape.brake, ['speedBrake'], 'paint');
    }
    if (shape.brakes) {
        const { x, y, z, deep } = shape.brakes;
        for (const side of [-1, 1]) {
            const part = take(null, [...between(0, side < 0 ? [-x, -0.2] : [0.2, x]), ...between(1, y), ...between(2, [z, z + deep])]);
            if (!part.length) continue;
            const at = mean(part, 0, p => p[2] < z + 0.1);
            add(part, 'paint', { move: ['speedBrake'], turn: 0.8, pivot: [at, y[0], z], axis: new Vector3(0, side, 0) });
        }
    }
    if (shape.rudder) {
        const { group, groups = [group], y, z, deep } = shape.rudder;
        // A positive angle moves the back edge to the left.
        for (const g of groups) {
            const part = g ? take([g], []) : take(null, [...between(0, [-0.35, 0.35]), ...between(1, y), ...behind(1, y, z, deep)]);
            if (!part.length) continue;
            const middle = mean(part, 0, () => true);
            add(part, 'paint', { move: ['rudder'], turn: 1, pivot: [middle, y[0], z[0]], axis: new Vector3(0, y[0] - y[1], z[0] - z[1]).normalize() });
        }
    }
    if (typeof shape.glass?.[0] === 'string') add(take(shape.glass, []), 'glass');
    else if (shape.glass) add(take(null, [...between(0, [-(shape.glassWidth ?? 3), shape.glassWidth ?? 3]), ...inside(shape.glass)]), 'glass');
    if (shape.dark) add(take(shape.dark, []), 'dark');
    if (shape.fin) {
        const { y, z, from } = shape.fin;
        for (const side of from ? [over(0, from), under(0, -from)] : [null]) add(take(null, [over(1, y), over(2, z), ...(side ? [side] : [])]), 'accent');
    }
    if (!shape.props) add(discs, 'disc');
    add(faces, 'paint');
    return pieces;
}
