// An aircraft in parts, for the hologram: its 3D model cut into nose, body, wings and tail, with the engines, tanks and landing gear, which the model
// does not show, drawn as simple shapes. Metres, as in planes.js: x to the right wing, y up, z to the tail.
import { Vector3 } from '../vendor/three.js';
import { cut, over, piecesOf, under } from './model.js';
import { SHAPES } from './shapes.js';

const FLAT = Math.cos((24 * Math.PI) / 180); // faces that meet at less than this have no line between them
const ready = new Map();

// Each part: { key, lines, faces, home, away, pivot, axis, turn, move, anchor }.
//   key: nose, body, tail, fin, wingLeft, wingRight, stabLeft, stabRight, engine1 .., fuel, gear, or the name of a moving part. fill: of the tanks.
//   lines: ends of its edges, x y z each. faces: triangles, with x y z and the normal of each corner. Both from its pivot.
//   away: how far it goes when the aircraft comes apart. anchor: where its label points to, from its pivot.
export function explodedOf(id) {
    const key = SHAPES[id] ? id : 'f16';
    if (!ready.has(key)) {
        const making = piecesOf(key).then(pieces => takeApart(pieces, SHAPES[key]));
        making.catch(() => ready.delete(key));
        ready.set(key, making);
    }
    return ready.get(key);
}

export function takeApart(pieces, shape) {
    const { scale: k, nose, tail, span } = shape, [front, back, wide] = [nose * k, tail * k, span * k], long = back - front;
    const surface = name => (shape.parts ?? []).find(p => p.move.includes(name));
    const flap = surface('Flap') ?? surface('Aileron'), stab = surface('Stabilator');
    const half = flap ? Math.min(flap.x[0] * k, wide * 0.09) : wide * 0.09; // of the body, between the wings
    const behind = stab ? (stab.about ? stab.about * k - 0.1 * long : Math.min(...stab.z) * k - 0.09 * long) : back - 0.25 * long;
    const top = shape.rudder ? shape.rudder.y[0] * k : Infinity;
    let first = Infinity, last = -Infinity; // how far it reaches once it is apart
    const parts = [], away = (x, y, z) => new Vector3(x, y, z).multiplyScalar(long);
    const add = (key, faces, off, extra = {}) => {
        if (!faces.length) return;
        parts.push({ key, ...drawn(faces, long), away: off, pivot: new Vector3(), move: [], anchor: middle(faces), ...extra });
        const at = off.z + (extra.pivot?.z ?? 0);
        for (const { points } of faces) for (const [, , z] of points) [first, last] = [Math.min(first, z + at), Math.max(last, z + at)];
    };

    const still = pieces.filter(p => !p.move && !p.disc).flatMap(facesOf);
    let [rear, rest] = cut(still, [over(2, behind)]);
    let [fin, stern] = cut(rear, [over(1, top)]);
    const [left, others] = cut(stern, [under(0, -half * 0.75)]), [right, end] = cut(others, [over(0, half * 0.75)]);
    const [wingLeft, inner] = cut(rest, [under(0, -half)]), [wingRight, trunk] = cut(inner, [over(0, half)]);
    const [tip, body] = cut(trunk, [under(2, front + 0.24 * long)]);
    const OFF = {
        nose: away(0, 0, -0.24), body: away(0, 0, 0), tail: away(0, 0, 0.2), fin: away(0, 0.2, 0.24), wingLeft: away(-0.2, 0, 0.02), wingRight: away(0.2, 0, 0.02),
        stabLeft: away(-0.14, 0, 0.26), stabRight: away(0.14, 0, 0.26),
    };
    for (const [key, faces] of Object.entries({ nose: tip, body, tail: end, fin, wingLeft, wingRight, stabLeft: left, stabRight: right })) add(key, faces, OFF[key]);

    // What moves goes farther than what it hangs on.
    for (const piece of pieces) {
        if (!piece.move) continue;
        const { move: [name], pivot, axis, turn } = piece, side = /^left|1$/.test(name) ? 'Left' : 'Right';
        const [on, more] = /Stabilator/.test(name) ? [`stab${side}`, away(side === 'Left' ? -0.06 : 0.06, 0, 0.04)] : name === 'rudder' ? ['fin', away(0, 0, 0.1)]
            : name === 'speedBrake' ? ['body', away(0, 0.12, 0.1)] : /LeadingEdge/.test(name) ? [`wing${side}`, away(0, 0, -0.1)] : [`wing${side}`, away(0, 0, /Aileron/.test(name) ? 0.09 : 0.13)];
        const off = piece.move.some(m => /LeadingEdge/.test(m)) ? away(0, 0, -0.1).add(OFF[`wing${side}`]) : OFF[on].clone().add(more);
        add(name, facesOf(piece, false), off, { pivot, axis, turn, move: piece.move });
    }

    const pairs = list => (list ?? []).flatMap(([x, ...more]) => (x ? [[-x, ...more], [x, ...more]] : [[x, ...more]])).map(p => p.map(v => v * k)).sort((a, b) => a[0] - b[0]);
    pairs(shape.jets ?? shape.engines ?? shape.props).forEach(([x, y, z, r], i) => {
        const jet = Boolean(shape.jets), prop = !jet && !shape.engines;
        const size = prop ? 0.32 * r : r * 0.92, deep = jet ? Math.min(0.3 * long, r * 8) : prop ? 1.1 * r : 2.6 * r, from = jet ? z - deep : z;
        const mid = new Vector3(x, y, from + deep / 2);
        add(`engine${i + 1}`, tube(size, deep), jet ? away(x ? Math.sign(x) * 0.05 : 0, 0, 0.62) : prop ? away(0, 0, x ? -0.2 : -0.42) : away(0, -0.16, -0.16), { pivot: mid, engine: i + 1, spin: true });
    });
    const middleOf = (front + 0.24 * long + behind) / 2, tank = [half * 0.8, half * 0.42, long * 0.11];
    if (shape.jets || shape.engines || shape.props) {
        const at = { pivot: new Vector3(0, 0, middleOf), away: away(0, 0.24, -0.02) };
        add('fuel', box(...tank), at.away, at);
        add('fill', box(tank[0] * 0.94, tank[1] * 0.94, tank[2] * 0.97), at.away, { ...at, high: tank[1] * 0.94, lines: new Float32Array() });
    }
    if (shape.gear) {
        const legs = [...pairs([shape.gear.main]), ...pairs([shape.gear.nose])];
        add('gear', legs.flatMap(([x, y, z, down, wheel]) => [
            ...shifted(tube(wheel * 0.16, down, 6, 'y'), x, y - down / 2, z), ...shifted(tube(wheel, wheel * 0.5, 14, 'x'), x, y - down + wheel, z),
        ]), away(0, -0.17, 0), { anchor: new Vector3(legs[0][0], legs[0][1], legs[0][2]) });
    }
    return { parts, length: long, span: wide, middle: (front + back) / 2, apart: { length: last - first, middle: (first + last) / 2 } };
}

// The triangles of a piece of model.js, as polygons that cut() takes.
function facesOf({ geometry, pivot }, placed = true) {
    const { array } = geometry.attributes.position, by = placed ? pivot.toArray() : [0, 0, 0], faces = [];
    for (let i = 0; i < array.length; i += 9) faces.push({ points: [0, 3, 6].map(c => [0, 1, 2].map(a => array[i + c + a] + by[a])) });
    return faces;
}

function middle(faces) {
    const low = [Infinity, Infinity, Infinity], high = low.map(v => -v);
    for (const { points } of faces) for (const p of points) for (let a = 0; a < 3; ++a) { low[a] = Math.min(low[a], p[a]); high[a] = Math.max(high[a], p[a]); }
    return new Vector3(...low.map((v, a) => (v + high[a]) / 2));
}

// The edges where a face ends or the surface has a bend, and the faces themselves.
function drawn(faces, long) {
    const edges = new Map(), places = new Map(), seen = new Set(), lines = [], corners = [], least = 0.004 * long;
    const idOf = p => { const key = p.map(v => Math.round(v * 500)).join(); if (!places.has(key)) places.set(key, places.size); return places.get(key); };
    for (const { points } of faces) {
        const n = normalOf(points);
        if (!n) continue;
        for (let i = 2; i < points.length; ++i) for (const p of [points[0], points[i - 1], points[i]]) corners.push(...p, ...n);
        const ids = points.map(idOf), face = [...ids].sort((x, y) => x - y).join();
        if (seen.has(face)) continue; // some files have a face for each side
        seen.add(face);
        points.forEach((p, i) => {
            const j = (i + 1) % points.length, [a, b] = [ids[i], ids[j]].sort((x, y) => x - y);
            if (a === b) return;
            const key = `${a},${b}`, edge = edges.get(key);
            if (edge) edge.normals.push(n);
            else edges.set(key, { ends: [p, points[j]], normals: [n] });
        });
    }
    for (const { ends: [p, q], normals: [n, ...more] } of edges.values()) {
        const bent = !more.length || more.some(m => Math.abs(m[0] * n[0] + m[1] * n[1] + m[2] * n[2]) < FLAT);
        if (bent && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > least) lines.push(...p, ...q);
    }
    return { lines: new Float32Array(lines), faces: new Float32Array(corners) };
}

// Of a polygon, also of one with corners that nearly fall together.
function normalOf(points) {
    const n = [0, 0, 0];
    points.forEach((p, i) => {
        const q = points[(i + 1) % points.length];
        n[0] += (p[1] - q[1]) * (p[2] + q[2]);
        n[1] += (p[2] - q[2]) * (p[0] + q[0]);
        n[2] += (p[0] - q[0]) * (p[1] + q[1]);
    });
    const size = Math.hypot(...n);
    return size > 1e-9 ? n.map(v => v / size) : null;
}

const shifted = (faces, x, y, z) => faces.map(({ points }) => ({ points: points.map(p => [p[0] + x, p[1] + y, p[2] + z]) }));

// A tube with rings around it, along an axis, with its middle at 0.
function tube(radius, long, sides = 16, along = 'z') {
    const rings = along === 'z' ? [[0, 0.9], [0.12, 1], [0.32, 0.86], [0.5, 0.74], [0.68, 0.9], [1, 0.72]] : [[0, 1], [1, 1]], faces = [];
    const at = ([f, r], i) => {
        const a = (2 * Math.PI * i) / sides, [u, v, w] = [Math.cos(a) * r * radius, Math.sin(a) * r * radius, (f - 0.5) * long];
        return along === 'z' ? [u, v, w] : along === 'x' ? [w, u, v] : [u, w, v];
    };
    for (let k = 1; k < rings.length; ++k) for (let i = 0; i < sides; ++i) faces.push({ points: [at(rings[k - 1], i), at(rings[k - 1], i + 1), at(rings[k], i + 1), at(rings[k], i)] });
    // Blades at the front, so that one sees it turn.
    if (along === 'z') for (let i = 0; i < sides; i += 2) faces.push({ points: [[0, 0, -long / 2], at(rings[0], i), at(rings[0], i + 0.7)] });
    return faces;
}

function box(x, y, z) {
    const p = (a, b, c) => [a * x, b * y, c * z], faces = [];
    for (const s of [-1, 1]) {
        faces.push({ points: [p(s, -1, -1), p(s, 1, -1), p(s, 1, 1), p(s, -1, 1)] }, { points: [p(-1, s, -1), p(1, s, -1), p(1, s, 1), p(-1, s, 1)] }, { points: [p(-1, -1, s), p(1, -1, s), p(1, 1, s), p(-1, 1, s)] });
    }
    return faces;
}
