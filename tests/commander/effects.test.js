// What the effects of the page are worked out from: where aircraft will be, and models that come apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { distanceBetween, pointFrom } from '../../web/js/fleet.js';
import { takeApart } from '../../web/js/exploded.js';
import { piecesFrom } from '../../web/js/model.js';
import { predict } from '../../web/js/paths.js';
import { SHAPES } from '../../web/js/shapes.js';

const here = { lat: 37.2, lon: -6.9, alt: 3000, heading: 90 }, level = { speedKt: 300, groundSpeedKt: 300, verticalFpm: 0 };

test('straight on it is where its speed takes it', () => {
    const end = predict(here, level, 0, null).at(-1), there = pointFrom(here, 90, 300 * 0.5144 * 45);
    assert.ok(distanceBetween(end, there) < 5);
    assert.equal(end.alt, 3000);
});

test('it turns until it has its heading, and climbs until it has its height', () => {
    const way = predict(here, { ...level, verticalFpm: 3000 }, 3, { targetHeadingDeg: 150, targetAltitudeFt: 10500, route: [] });
    assert.ok(Math.abs(way.at(-1).heading - 150) < 0.01);
    assert.ok(Math.abs(way.at(-1).alt - 10500 * 0.3048) < 0.01);
    assert.ok(way.every(p => p.alt <= 10500 * 0.3048 + 0.01));
    // To a point of its route, also over north.
    const north = predict({ ...here, heading: 340 }, level, 4, { targetHeadingDeg: -1, targetAltitudeFt: 0, nextWaypoint: 0, route: [{ latitudeDeg: 38.2, longitudeDeg: -6.9 }] }).at(-1);
    assert.ok(Math.abs(north.heading - 360) < 0.5, `${north.heading}`);
});

test('without an aim it goes on turning, but not for ever, and never below the sea', () => {
    const way = predict({ ...here, alt: 100 }, { ...level, verticalFpm: -6000 }, -20, null);
    assert.ok(Math.abs(way.at(-1).heading - (90 - 270)) < 0.01);
    assert.equal(way.at(-1).alt, 0);
});

const AIRCRAFT = Object.keys(SHAPES).filter(id => SHAPES[id].parts);
test('every aircraft comes apart into the parts that it has', () => {
    assert.equal(AIRCRAFT.length, 11);
    for (const id of AIRCRAFT) {
        const shape = SHAPES[id], pieces = piecesFrom(gunzipSync(readFileSync(new URL(`../../web/models/tacview/${shape.file}.gz`, import.meta.url))).toString(), shape);
        const { parts, length } = takeApart(pieces, shape), keys = parts.map(p => p.key);
        for (const key of ['nose', 'body', 'tail', 'fin', 'wingLeft', 'wingRight', 'rudder', 'leftAileron', 'rightAileron']) assert.ok(keys.includes(key), `${id} has no ${key}: ${keys}`);
        const engines = { f16: 1, f15: 2, t38: 2, a4: 1, p51d: 1, c172: 1, sgs233: 0, c310: 2, c130: 4, b737: 2, a320: 2 }[id];
        assert.equal(keys.filter(k => k.startsWith('engine')).length, engines, id);
        assert.equal(keys.includes('fuel'), engines > 0, id);
        for (const { key, lines, faces, away, pivot, anchor } of parts) {
            assert.ok(key === 'fill' || lines.length, `${id}: nothing to see of ${key}`);
            for (const list of [lines, faces, [...away.toArray(), ...pivot.toArray(), ...anchor.toArray()]]) assert.ok(list.every(Number.isFinite), `${id}: ${key}`);
            assert.ok(away.length() < length, `${id}: ${key}`);
        }
        // A hologram of more lines than this would be slow and hard to read.
        const lines = parts.reduce((sum, p) => sum + p.lines.length / 6, 0);
        assert.ok(lines > 200 && lines < 60000, `${id}: ${lines} lines`);
        console.log(id, Math.round(lines));
    }
});
