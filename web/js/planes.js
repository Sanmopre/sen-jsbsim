// Simple shapes of the aircraft models, with the moving parts where the real ones have them.
// Metres; x to the right wing, y up, z to the tail. The origin is near the centre of gravity.
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3 } from '../vendor/three.js';

// wing, tail and fin: [z of the leading edge at the root, chord there, z at the tip, chord there, half span (height of the fin), y at the root, rise of the tip]
const SHAPES = {
    f16:  { length: 15, radius: 0.75, nose: 4.5, wing: [-1.6, 5, 2.2, 1.2, 4.9, 0, 0], tail: [4.6, 2.6, 6.4, 1, 2.8, -0.1, -0.4], fin: [3, 3.4, 5.9, 1.3, 3, 0.6], canopy: [-4, 0.75], jets: [[0, 0, 0.55]], paint: 0x9aa5ae },
    f15:  { length: 19.4, radius: 0.95, wide: 1.9, nose: 5.5, wing: [-2.4, 7, 2.8, 1.8, 6.5, 0.4, -0.1], tail: [5, 3.6, 7.6, 1.4, 4.3, 0, 0], fin: [3.8, 3.6, 6.6, 1.3, 3.2, 0.7], fins: 1.7, canopy: [-5.4, 0.95], jets: [[-0.75, 0, 0.55], [0.75, 0, 0.55]], paint: 0x8d9aa6 },
    t38:  { length: 14, radius: 0.6, nose: 4.5, wing: [-0.4, 3.4, 2, 0.8, 3.8, -0.3, 0], tail: [4.6, 1.9, 5.7, 0.7, 2.1, -0.3, 0], fin: [3.2, 2.8, 5.4, 1, 2.2, 0.5], canopy: [-3.2, 0.62], jets: [[-0.35, 0, 0.3], [0.35, 0, 0.3]], paint: 0xe8ebee },
    a4:   { length: 12.2, radius: 0.75, nose: 3, wing: [-2.2, 4.7, 1.9, 1, 4.2, -0.5, 0.2], tail: [4, 1.7, 5, 0.7, 1.7, 0.7, 0], fin: [2.4, 3.2, 5, 1.2, 2.6, 0.6], canopy: [-2.9, 0.75], jets: [[0, 0, 0.4]], paint: 0xc9d2d8 },
    p51d: { length: 9.8, radius: 0.55, nose: 1.4, wing: [-1.2, 2.6, -0.5, 1.2, 5.6, -0.4, 0.5], tail: [3.9, 1.3, 4.3, 0.7, 2, 0.2, 0], fin: [3.6, 1.6, 4.4, 0.8, 1.5, 0.4], canopy: [-0.1, 0.55], props: [[0, 0, -4.4, 1.7, 4]], paint: 0xc8ccd0 },
    c172: { length: 8.2, radius: 0.6, nose: 1, wing: [-1, 1.6, -0.8, 1.1, 5.5, 0.9, 0.15], tail: [4, 1.1, 4.2, 0.7, 1.7, 0.1, 0], fin: [3.3, 1.6, 4.4, 0.7, 1.4, 0.3], props: [[0, 0, -2.9, 0.95, 2]], paint: 0xf1efe8 },
    sgs233: { length: 7.8, radius: 0.5, nose: 1.6, wing: [-0.9, 1.5, -0.6, 0.9, 7.75, 0.6, 0.35], tail: [3.2, 0.9, 3.4, 0.6, 1.5, 0, 0], fin: [2.7, 1.3, 3.5, 0.7, 1.1, 0.2], canopy: [-1.7, 0.5], paint: 0xf4d35e },
    c310: { length: 9, radius: 0.65, nose: 2, wing: [-0.9, 1.9, -0.6, 1.1, 5.6, -0.3, 0.5], tail: [4.2, 1.3, 4.4, 0.8, 2.6, 0.2, 0], fin: [3.6, 1.8, 4.7, 0.8, 1.6, 0.4], pods: [[1.8, 0, -0.9, 0.42, 3]], props: [[1.8, 0, -2.5, 1, 3]], paint: 0xf1efe8 },
    c130: { length: 29.8, radius: 2.15, nose: 3.5, wing: [-2.6, 4.9, -1.9, 2.5, 20.2, 1.9, 0.6], tail: [10.6, 3.9, 11.9, 1.8, 8, 1, 0], fin: [8.6, 5.4, 11.8, 2.2, 7.2, 1.6], pods: [[4.9, 1.6, -3.2, 0.65, 4.4], [10.2, 1.8, -3, 0.65, 4.4]], props: [[4.9, 1.6, -5.6, 2.05, 4], [10.2, 1.8, -5.4, 2.05, 4]], paint: 0x8f9a94 },
    b737: { length: 39.5, radius: 1.95, nose: 4, wing: [-4.4, 7.6, 4.8, 1.6, 17.2, -1, 1.5], tail: [14.2, 3.9, 17, 1.4, 7, 0.7, 0.6], fin: [11.6, 5.6, 16.6, 1.8, 6.6, 1.5], pods: [[4.9, -2, -3.4, 1.05, 4.4]], paint: 0xf3f5f7 },
    a320: { length: 37.6, radius: 2, nose: 3.6, wing: [-3.9, 7.4, 4.8, 1.6, 17, -1, 1.4], tail: [13.6, 3.9, 16.2, 1.4, 6.2, 0.7, 0.6], fin: [11, 5.6, 15.8, 1.9, 6.2, 1.5], pods: [[5.7, -2.1, -3, 1.15, 4.6]], paint: 0xf3f5f7 },
};

const TEAM = { blue: 0x3f8fe8, red: 0xe5533f, neutral: 0xe0b64a };

export function buildPlane(id, team) {
    const s = SHAPES[id] ?? SHAPES.f16;
    const plane = new Group(), moving = {};
    const paint = new MeshLambertMaterial({ color: s.paint, side: DoubleSide });
    const accent = new MeshLambertMaterial({ color: TEAM[team], side: DoubleSide });
    const dark = new MeshLambertMaterial({ color: 0x2a3238, side: DoubleSide });
    const add = (geometry, material, x = 0, y = 0, z = 0, to = plane) => {
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, y, z);
        to.add(mesh);
        return mesh;
    };
    const lying = geometry => geometry.rotateX(-Math.PI / 2); // from along y to along -z

    // Fuselage: nose, body, tail cone.
    const front = -s.length * 0.47, wide = s.wide ?? 1, tail = s.jets ? 1.5 : s.length * 0.3;
    const body = s.length - s.nose - tail;
    add(lying(new ConeGeometry(s.radius, s.nose, 16)), paint, 0, 0, front + s.nose / 2).scale.x = wide;
    add(lying(new CylinderGeometry(s.radius, s.radius, body, 16)), paint, 0, 0, front + s.nose + body / 2).scale.x = wide;
    add(lying(new CylinderGeometry(s.radius, s.jets ? s.radius * 0.8 : s.radius * 0.25, tail, 16)), paint, 0, 0, front + s.nose + body + tail / 2).scale.x = wide;
    const glass = add(new SphereGeometry(1, 14, 10), dark);
    if (s.canopy) glass.position.set(0, s.radius * 0.7, s.canopy[0]), glass.scale.set(s.canopy[1] * 0.7, s.canopy[1] * 0.75, s.canopy[1] * 2.1);
    else glass.position.set(0, s.radius * 0.45, front + s.nose * 0.75), glass.scale.set(s.radius * 0.7, s.radius * 0.45, s.nose * 0.3);

    const at = ([z0, c0, z1, c1, half, y, rise], f, side) => ({ x: side * half * f, y: y + rise * f, z: z0 + (z1 - z0) * f, chord: c0 + (c1 - c0) * f });
    // A panel between the fractions f0 and f1 of the span, and c0 and c1 of the chord.
    const corners = (w, side, f0, f1, c0, c1) => [[f0, c0], [f1, c0], [f1, c1], [f0, c1]].map(([f, c]) => { const p = at(w, f, side); return new Vector3(p.x, p.y, p.z + p.chord * c); });
    // A flap, hinged at its front edge. A positive angle moves its back edge down.
    const hinged = (name, points, material, thick) => {
        const [a, b, c, d] = points[0].x <= points[1].x ? points : [points[1], points[0], points[3], points[2]];
        const along = b.clone().sub(a).normalize(), back = d.clone().sub(a).addScaledVector(along, -d.clone().sub(a).dot(along)).normalize();
        const hinge = new Group(), frame = new Group();
        frame.matrixAutoUpdate = false;
        frame.matrix.makeBasis(along, back.clone().cross(along), back).setPosition(a);
        const inverse = frame.matrix.clone().invert();
        add(slab([a, b, c, d].map(p => p.clone().applyMatrix4(inverse)), thick), material, 0, 0, 0, hinge);
        frame.add(hinge);
        plane.add(frame);
        if (name) (moving[name] ??= []).push(value => { hinge.rotation.x = value; });
    };

    const thick = s.radius * 0.16;
    for (const [side, word] of [[-1, 'left'], [1, 'right']]) {
        const slats = id === 'f16' ? 0.14 : 0;
        add(slab(corners(s.wing, side, 0, 1, slats, 0.75), thick), paint);
        if (slats) hinged(`${word}LeadingEdgeFlapSlat`, corners(s.wing, side, 0.15, 1, slats, 0), accent, thick);
        hinged(`${word}Flap`, corners(s.wing, side, 0.1, 0.55, 0.75, 1), paint, thick * 0.7);
        hinged(`${word}Aileron`, corners(s.wing, side, 0.55, 0.96, 0.75, 1), accent, thick * 0.7);
        const stabilator = word === 'left' ? 'leftStabilatorStabilatorNumber1' : 'rightStabilatorStabilatorNumber2';
        if (s.jets) {
            // The whole tailplane moves, about a line across its middle.
            const p = corners(s.tail, side, 0.12, 1, 0, 1), pivot = new Group(), z = s.tail[0] + s.tail[1] * 0.6;
            pivot.position.set(0, s.tail[5], z);
            add(slab(p.map(q => q.clone().sub(pivot.position)), thick * 0.8), paint, 0, 0, 0, pivot);
            plane.add(pivot);
            (moving[stabilator] ??= []).push(value => { pivot.rotation.x = value; });
        } else {
            add(slab(corners(s.tail, side, 0, 1, 0, 0.65), thick * 0.8), paint);
            hinged(stabilator, corners(s.tail, side, 0.05, 1, 0.65, 1), accent, thick * 0.6);
        }
        for (const [x, y, z, r, l] of s.pods ?? []) add(lying(new CylinderGeometry(r, r * 0.7, l, 14)), paint, side * x, y, z);
        const gear = add(new CylinderGeometry(thick * 0.6, thick * 0.6, s.radius * 1.5, 6), dark, side * s.radius * 1.3, -s.radius * 1.3, 0.6);
        add(new CylinderGeometry(s.radius * 0.4, s.radius * 0.4, thick * 1.5, 12).rotateZ(Math.PI / 2), dark, 0, -s.radius * 0.8, 0, gear);
        fold(moving, side < 0 ? 'landingGearLeftMain' : 'landingGearRightMain', gear);
    }
    const leg = add(new CylinderGeometry(thick * 0.5, thick * 0.5, s.radius * 1.5, 6), dark, 0, -s.radius * 1.3, front + s.nose + 0.4);
    add(new CylinderGeometry(s.radius * 0.32, s.radius * 0.32, thick * 1.5, 12).rotateZ(Math.PI / 2), dark, 0, -s.radius * 0.8, 0, leg);
    fold(moving, 'landingGearNose', leg);

    // Fins stand up; their rudder moves its back edge to the left for a positive angle.
    for (const x of s.fins ? [-s.fins, s.fins] : [0]) {
        const [z0, c0, z1, c1, high, y] = s.fin;
        const edge = (f, c) => new Vector3(x, y + high * f, z0 + (z1 - z0) * f + (c0 + (c1 - c0) * f) * c);
        add(slab([edge(0, 0), edge(1, 0), edge(1, 0.72), edge(0, 0.72)], thick), accent);
        const a = edge(0.05, 0.72), b = edge(0.95, 0.72), hinge = new Group();
        hinge.position.copy(a);
        const axis = a.clone().sub(b).normalize();
        add(slab([a, b, edge(0.95, 1), edge(0.05, 1)].map(p => p.clone().sub(a)), thick * 0.7), paint, 0, 0, 0, hinge);
        plane.add(hinge);
        (moving.rudder ??= []).push(value => hinge.quaternion.setFromAxisAngle(axis, value));
    }

    const flames = (s.jets ?? []).map(([x, y, r]) => {
        add(lying(new CylinderGeometry(r * 1.05, r * 0.85, 1, 14, 1, true)), dark, x, y, s.length * 0.53);
        const flame = add(lying(new ConeGeometry(r * 0.75, r * 8, 12)).rotateY(Math.PI), new MeshBasicMaterial({ color: 0xffb25a, transparent: true, opacity: 0.75 }), x, y, s.length * 0.53 + r * 4.4);
        flame.visible = false;
        return flame;
    });

    // Spinning propellers: blades to be seen when slow, a disc when fast.
    const spinning = (s.props ?? []).flatMap(([x, y, z, r, blades]) => (x ? [[-x, y, z, r, blades], [x, y, z, r, blades]] : [[x, y, z, r, blades]]));
    const order = spinning.sort((a, b) => a[0] - b[0]).map(([x, y, z, r, blades]) => {
        const prop = new Group();
        prop.position.set(x, y, z);
        for (let i = 0; i < blades; ++i) {
            const blade = add(slab([[0, 0], [r * 0.12, r * 0.4], [r * 0.08, r], [-r * 0.08, r]].map(([a, b]) => new Vector3(a, b, 0)), 0.04), dark, 0, 0, 0, prop);
            blade.rotation.z = (2 * Math.PI * i) / blades;
        }
        add(new CylinderGeometry(r, r, 0.02, 24).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0x9fb0ba, transparent: true, opacity: 0.22, depthWrite: false }), 0, 0, 0, prop);
        add(lying(new ConeGeometry(r * 0.14, r * 0.3, 10)), accent, 0, 0, -r * 0.1, prop);
        plane.add(prop);
        return prop;
    });

    if (['f16', 'f15', 't38', 'a4'].includes(id)) {
        const p = [[-0.45, 1.5], [0.45, 1.5], [0.45, 3.2], [-0.45, 3.2]].map(([x, z]) => new Vector3(x * s.radius, s.radius * 0.95, z));
        hinged(null, p, paint, thick * 0.5);
        const hinge = plane.children.at(-1).children[0];
        (moving.speedBrake ??= []).push(value => { hinge.rotation.x = -value; });
    }
    if (id === 'f16') {
        const hook = new Group();
        hook.position.set(0, -s.radius * 0.8, s.length * 0.33);
        add(lying(new CylinderGeometry(0.05, 0.05, 2, 6)), dark, 0, 0, 1, hook);
        plane.add(hook);
        moving.tailHook = [value => { hook.rotation.x = value * 0.6; }];
    }

    return {
        group: plane,
        length: s.length,
        span: s.wing[4] * 2,
        glass, // to be taken off when somebody looks out from inside
        seat: new Vector3(0, s.radius + 0.45, s.canopy?.[0] ?? front + s.nose * 0.9), // the eyes of the pilot
        wideCabin: !s.canopy,
        // parts: list of { part, metric, value } as the aircraft publishes it
        update(parts, afterburner, seconds) {
            for (const { part, metric, value } of parts) {
                if (metric === 'rotationRate') {
                    const prop = order[Number(part.at(-1)) - 1];
                    if (prop) prop.rotation.z -= value * seconds;
                } else for (const move of moving[part] ?? []) move(value);
            }
            for (const flame of flames) {
                flame.visible = afterburner;
                flame.scale.z = 0.85 + 0.3 * Math.random();
            }
        },
        dispose() {
            plane.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
        },
    };
}

// What a pilot sees of the aircraft from the seat: the frame of the canopy, the top of the panel and the sides. The eyes are the origin.
export function buildCabin(wide) {
    const group = new Group(), dark = new MeshLambertMaterial({ color: 0x1d242a, side: DoubleSide }), grey = new MeshLambertMaterial({ color: 0x39434b, side: DoubleSide });
    const add = (geometry, material, x, y, z) => {
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, y, z);
        group.add(mesh);
        return mesh;
    };
    const rod = (from, to, thick) => {
        const a = new Vector3(...from), b = new Vector3(...to), mesh = add(new CylinderGeometry(thick, thick, a.distanceTo(b), 8), grey, 0, 0, 0);
        mesh.position.copy(a).add(b).divideScalar(2);
        mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    };
    const w = wide ? 0.95 : 0.5;
    // The hood over the instruments, rounded towards the pilot, and the sills.
    add(new CylinderGeometry(w * 0.95, w * 0.95, 0.05, 32, 1, false, Math.PI / 2, Math.PI).scale(1, 1, wide ? 0.4 : 0.6), dark, 0, -0.36, -0.62);
    add(slab([[-w, -0.36], [w, -0.36], [w, -1.2], [-w, -1.2]].map(([x, y]) => new Vector3(x, y, 0)), 0.02), dark, 0, 0, -0.62);
    for (const side of [-1, 1]) {
        add(slab([[-0.06, -0.62], [0.06, -0.62], [0.06, 0.9], [-0.06, 0.9]].map(([x, z]) => new Vector3(x, 0, z)), 0.1), dark, side * w, -0.36, 0);
        if (wide) rod([side * 0.05, -0.33, -1.15], [side * 0.05, 0.6, -0.95], 0.018);
    }
    // The bow of the canopy.
    const bow = Array.from({ length: 41 }, (_, i) => { const a = (Math.PI * i) / 40; return [Math.cos(a) * w * 1.08, -0.36 + Math.sin(a) * 0.95, -0.7 + Math.sin(a) * 0.3]; });
    for (let i = 1; i < bow.length; ++i) rod(bow[i - 1], bow[i], 0.012);
    // The glass of the head-up display.
    if (!wide) {
        for (const side of [-1, 1]) rod([side * 0.11, -0.34, -0.75], [side * 0.11, -0.12, -0.72], 0.005);
        add(slab([[-0.11, -0.33, -0.75], [0.11, -0.33, -0.75], [0.11, -0.12, -0.72], [-0.11, -0.12, -0.72]].map(p => new Vector3(...p)), 0.002), new MeshBasicMaterial({ color: 0x9fe8c0, transparent: true, opacity: 0.07, depthWrite: false }), 0, 0, 0);
    }
    return { group, dispose() { group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); } };
}

// The shape that comes closest to the category of a DIS type for the air: fighters, bombers, transports, trainers, civil ones.
const LIKE = { 1: 'f16', 2: 'a4', 3: 'b737', 4: 'c130', 5: 'c130', 40: 't38', 84: 'c172', 85: 'c172', 86: 'a320', 87: 'a320' };

// A platform of another program: { kind, team, entityType }.
export function buildContact({ kind, team, entityType }) {
    if (!['groundVehicle', 'amphibiousVehicle', 'surfaceVessel', 'submersibleVessel'].includes(kind))
        return buildPlane(LIKE[entityType.split('.')[3]] ?? 'f16', team);
    const group = new Group(), paint = new MeshLambertMaterial({ color: 0x8b9488 }), accent = new MeshLambertMaterial({ color: TEAM[team] });
    const box = (material, w, h, l, y, z = 0) => {
        const mesh = new Mesh(new CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).scale(w, h, l), material);
        mesh.position.set(0, y, z);
        group.add(mesh);
    };
    const vehicle = kind === 'groundVehicle' || kind === 'amphibiousVehicle';
    if (vehicle) {
        box(paint, 3.2, 1.5, 7, 0.9);
        box(accent, 2.2, 0.9, 3, 2.1);
    } else {
        const hull = new Mesh(new CylinderGeometry(6.5, 5, 90, 4, 1).rotateY(Math.PI / 4).rotateX(-Math.PI / 2), paint);
        hull.scale.y = 0.7;
        const bow = new Mesh(new ConeGeometry(6.5, 25, 4).rotateY(Math.PI / 4).rotateX(-Math.PI / 2), paint);
        bow.scale.y = 0.7;
        bow.position.z = -57.5;
        group.add(hull, bow);
        if (kind === 'surfaceVessel') {
            box(accent, 7, 8, 20, 7, -8);
            box(paint, 2, 9, 2, 14, -4);
        } else box(accent, 3, 5, 9, 5, -8);
    }
    return {
        group, length: vehicle ? 7 : 115, span: vehicle ? 3 : 13,
        update() {},
        dispose() {
            group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
        },
    };
}

function fold(moving, name, leg) {
    leg.visible = false;
    moving[name] = [value => { leg.visible = value > 0.02; leg.scale.y = Math.max(0.05, value); }];
}

// A plate with these four corners and some thickness.
function slab([a, b, c, d], thickness) {
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize().multiplyScalar(thickness / 2);
    const p = [a, b, c, d].flatMap(v => [v.clone().add(n), v.clone().sub(n)]);
    const quad = (i, j, k, l) => [i, j, k, i, k, l];
    const faces = [quad(0, 2, 4, 6), quad(7, 5, 3, 1), quad(0, 1, 3, 2), quad(2, 3, 5, 4), quad(4, 5, 7, 6), quad(6, 7, 1, 0)].flat();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(faces.flatMap(i => p[i].toArray())), 3));
    geometry.computeVertexNormals();
    return geometry;
}
