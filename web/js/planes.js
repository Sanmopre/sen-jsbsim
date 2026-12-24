// The aircraft as the page shows them: the 3D models of Tacview, with propellers, landing gear and flames added.
// Metres; x to the right wing, y up, z to the tail.
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3 } from '../vendor/three.js';
import { piecesOf } from './model.js';
import { SHAPES } from './shapes.js';

const TEAM = { blue: 0x3f8fe8, red: 0xe5533f, neutral: 0xe0b64a };

// The model is there as soon as its file has been read; until then the group is empty.
export function buildPlane(id, team) {
    const s = SHAPES[id] ?? SHAPES.f16, k = s.scale;
    const plane = new Group(), glass = new Group(), moving = {}, own = [];
    plane.add(glass);
    const lambert = color => new MeshLambertMaterial({ color, side: DoubleSide });
    const looks = {
        paint: lambert(s.paint), accent: lambert(TEAM[team]), dark: lambert(0x2a3238), glass: lambert(0x1c2a33),
        disc: new MeshBasicMaterial({ color: 0x9fb0ba, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide }),
        flame: new MeshBasicMaterial({ color: 0xffb25a, transparent: true, opacity: 0.75 }),
    };
    let gone = false;
    piecesOf(SHAPES[id] ? id : 'f16').then(pieces => {
        if (gone) return;
        for (const { geometry, look, move = [], pivot, axis, turn } of pieces) {
            const mesh = new Mesh(geometry, looks[look]);
            mesh.position.copy(pivot);
            (look === 'glass' ? glass : plane).add(mesh);
            // One surface can do the work of two, as on the F-16.
            const angles = move.map(() => 0);
            move.forEach((name, i) => (moving[name] ??= []).push(value => {
                angles[i] = value;
                mesh.quaternion.setFromAxisAngle(axis, turn * angles.reduce((a, b) => a + b));
            }));
        }
    }, error => console.error(`The 3D model of ${id} is missing.`, error));

    const add = (geometry, material, x = 0, y = 0, z = 0, to = plane) => {
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, y, z);
        to.add(mesh);
        own.push(geometry);
        return mesh;
    };
    const lying = geometry => geometry.rotateX(-Math.PI / 2); // from along y to along -z
    const both = list => (list ?? []).flatMap(([x, ...rest]) => (x ? [[-x, ...rest], [x, ...rest]] : [[x, ...rest]])).map(p => p.map(v => v * k));

    const leg = (name, [x, y, z, down, wheel]) => {
        const strut = add(new CylinderGeometry(wheel * 0.2, wheel * 0.2, down, 6).translate(0, -down / 2, 0), looks.dark, x, y, z);
        add(new CylinderGeometry(wheel, wheel, wheel * 0.6, 14).rotateZ(Math.PI / 2), looks.dark, 0, wheel - down, 0, strut);
        strut.visible = false;
        moving[name] = [value => { strut.visible = value > 0.02; strut.scale.y = Math.max(0.05, value); }];
    };
    if (s.gear) {
        const [left, right] = both([s.gear.main]), [nose] = both([s.gear.nose]);
        leg('landingGearLeftMain', left);
        leg('landingGearRightMain', right);
        leg('landingGearNose', nose);
    }

    const flames = both(s.jets).map(([x, y, z, r]) => {
        const flame = add(lying(new ConeGeometry(r * 0.75, r * 8, 12)).rotateY(Math.PI), looks.flame, x, y, z + r * 4);
        flame.visible = false;
        return flame;
    });

    // Spinning propellers: blades to be seen when slow, a disc when fast.
    const order = both(s.props).sort((a, b) => a[0] - b[0]).map(([x, y, z, r]) => {
        const prop = new Group();
        prop.position.set(x, y, z);
        for (let i = 0; i < s.blades; ++i) {
            const blade = add(slab([[0, 0], [r * 0.12, r * 0.4], [r * 0.08, r], [-r * 0.08, r]].map(([a, b]) => new Vector3(a, b, 0)), 0.04), looks.dark, 0, 0, 0, prop);
            blade.rotation.z = (2 * Math.PI * i) / s.blades;
        }
        add(new CylinderGeometry(r, r, 0.02, 24).rotateX(Math.PI / 2), looks.disc, 0, 0, 0, prop);
        plane.add(prop);
        return prop;
    });

    if (s.hook) {
        const hook = new Group();
        hook.position.set(0, s.hook[0], s.hook[1]);
        add(lying(new CylinderGeometry(0.05, 0.05, 2, 6)), looks.dark, 0, 0, 1, hook);
        plane.add(hook);
        moving.tailHook = [value => { hook.rotation.x = value * 0.6; }];
    }

    return {
        group: plane,
        length: (s.tail - s.nose) * k,
        span: s.span * k,
        nose: s.nose * k,
        tail: s.tail * k,
        glass, // to be taken off when somebody looks out from inside
        seat: s.seat && new Vector3(0, s.seat[0] * k, s.seat[1] * k), // the eyes of the pilot
        wideCabin: Boolean(s.wide),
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
        // The pieces of the model stay, for the next aircraft of its kind.
        dispose() {
            gone = true;
            for (const geometry of own) geometry.dispose();
            for (const look of Object.values(looks)) look.dispose();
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

// The shape that comes closest to the category of a DIS type for the air: fighters, bombers, transports, trainers, helicopters, civil ones.
const LIKE = {
    1: 'f16', 2: 'a4', 3: 'b737', 4: 'c130', 5: 'c130', 40: 't38', 84: 'c172', 85: 'c172', 86: 'a320', 87: 'a320',
    20: 'helicopter', 21: 'helicopter', 22: 'helicopter', 23: 'helicopter', 24: 'helicopter', 25: 'helicopter',
};
const OTHERS = { groundVehicle: 'tank', amphibiousVehicle: 'amphibious', surfaceVessel: 'ship', submersibleVessel: 'submarine' };

// A platform of another program: { kind, team, entityType }.
export function buildContact({ kind, team, entityType }) {
    return buildPlane(OTHERS[kind] ?? LIKE[entityType.split('.')[3]] ?? 'f16', team);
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
