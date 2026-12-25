// The 3D models of the web page: that each one has the parts that its aircraft moves, and that they move the right way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Quaternion, Vector3 } from '../../web/vendor/three.js';
import { piecesFrom } from '../../web/js/model.js';
import { SHAPES } from '../../web/js/shapes.js';

const root = new URL('../../', import.meta.url), folder = new URL('web/models/tacview/', root);
const textOf = shape => gunzipSync(readFileSync(new URL(`${encodeURIComponent(shape.file)}.gz`, folder))).toString();
const pieces = Object.fromEntries(Object.entries(SHAPES).map(([id, shape]) => [id, piecesFrom(textOf(shape), shape)]));
const aircraft = readdirSync(new URL('models/', root)).filter(f => f.endsWith('.xml')).map(f => f.slice(0, -4));

// The corners of a piece in the axes of the aircraft, with the part at an angle.
function cornersOf({ geometry, pivot, axis, turn }, angle = 0) {
    const { array } = geometry.attributes.position, by = axis ? new Quaternion().setFromAxisAngle(axis, turn * angle) : new Quaternion();
    return Array.from({ length: array.length / 3 }, (_, i) => new Vector3(...array.subarray(3 * i, 3 * i + 3)).applyQuaternion(by).add(pivot));
}
const mover = (id, name) => pieces[id].filter(p => p.move?.includes(name));
// How far the edge that is furthest back goes when the part turns.
function edge(piece, angle) {
    const before = cornersOf(piece), after = cornersOf(piece, angle), last = before.reduce((best, p, i) => (p.z > before[best].z ? i : best), 0);
    return after[last].sub(before[last]);
}

test('every aircraft has a model with all the parts that it publishes', () => {
    for (const id of aircraft) {
        const shape = SHAPES[id];
        assert.ok(shape, id);
        for (const [, part] of readFileSync(new URL(`models/${id}.xml`, root), 'utf8').matchAll(/<part type="(\w+)"/g)) {
            if (/^propeller/.test(part)) assert.ok(shape.props, `${id}: ${part}`);
            else if (/^landingGear/.test(part)) assert.ok(shape.gear, `${id}: ${part}`);
            else if (part === 'tailHook') assert.ok(shape.hook, id);
            else if (part === 'speedBrake' && !shape.jets) continue; // on the wings of the others, and not shown
            else assert.ok(mover(id, part).length, `${id} does not move its ${part}`);
        }
    }
});

test('they are as large as the shapes say', () => {
    for (const [id, { scale, nose, tail, span }] of Object.entries(SHAPES)) {
        const all = pieces[id].flatMap(p => cornersOf(p)), size = axis => { const v = all.map(p => p[axis]); return [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]; };
        const [front, back] = size('z'), [left, right] = size('x');
        assert.ok(Math.abs(front - nose * scale) < 0.02 * (back - front) || id === 'helicopter', `${id}: nose ${front}`);
        assert.ok(Math.abs(back - tail * scale) < 0.02 * (back - front), `${id}: tail ${back}`);
        assert.ok(Math.abs(right - left - span * scale) < 0.03 * (right - left), `${id}: span ${right - left}`);
    }
});

test('cutting loses nothing of a model', () => {
    const area = list => list.reduce((sum, { geometry }) => {
        const { array } = geometry.attributes.position, at = i => new Vector3(...array.subarray(3 * i, 3 * i + 3));
        for (let i = 0; i < array.length / 3; i += 3) sum += at(i + 1).sub(at(i)).cross(at(i + 2).sub(at(i))).length() / 2;
        return sum;
    }, 0);
    for (const id of aircraft) {
        const { file, scale, props } = SHAPES[id], whole = area(piecesFrom(textOf({ file }), { scale, props }));
        assert.ok(Math.abs(area(pieces[id]) / whole - 1) < 1e-3, id);
    }
});

test('positive angles move flaps down and rudders to the left', () => {
    for (const id of aircraft) {
        for (const { move } of pieces[id].filter(p => p.move)) {
            for (const name of move) for (const piece of mover(id, name)) {
                const { x, y } = edge(piece, 0.3);
                if (name === 'rudder') assert.ok(x < -0.05, `${id} ${name} ${x}`);
                else if (/Aileron|Flap$|Stabilator/.test(name)) assert.ok(y < -0.02, `${id} ${name} ${y}`);
            }
        }
        // The line of the hinge touches the part: it does not come off when it moves.
        for (const piece of pieces[id].filter(p => p.move)) {
            const away = cornersOf(piece).map(p => p.sub(piece.pivot).cross(piece.axis).length()), near = Math.min(...away);
            assert.ok(near < 0.06 * SHAPES[id].span * SHAPES[id].scale, `${id} ${piece.move}: ${near} m from its hinge`);
        }
    }
    // The front edge of the F-16 droops.
    for (const piece of mover('f16', 'leftLeadingEdgeFlapSlat')) {
        const before = cornersOf(piece), first = before.reduce((best, p, i) => (p.z < before[best].z ? i : best), 0);
        assert.ok(cornersOf(piece, 0.3)[first].y < before[first].y);
    }
});

test('every model is in the credits, with its license', () => {
    const credits = readFileSync(new URL('README.md', folder), 'utf8'), used = new Set(Object.values(SHAPES).map(s => s.file));
    for (const file of used) assert.ok(credits.includes(`\`${file}\``), file);
    assert.deepEqual(readdirSync(folder).filter(f => f.endsWith('.gz')).sort(), [...used].map(f => `${f}.gz`).sort());
    assert.match(readFileSync(new URL('LICENSE.txt', folder), 'utf8'), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
});
