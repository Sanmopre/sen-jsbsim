// Where everybody will be soon: a ribbon ahead of each aircraft, if it goes on as it does now, until it has the heading and height that its pilot wants.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3 } from '../vendor/three.js';
import { bearingTo, pointFrom } from './fleet.js';

const RAD = Math.PI / 180, STEPS = 40, AHEAD = 45; // points of a ribbon, and s that it reaches ahead
const COLOURS = { blue: new Color(0x8fd0ff), red: new Color(0xff9a80), neutral: new Color(0xffe6a8) };
const round = degrees => ((((degrees + 180) % 360) + 360) % 360) - 180; // the short way

// Places from now on: [{ lat, lon, alt, heading, t }]. from: where it is and its heading; turning: degrees a second to the right.
export function predict({ lat, lon, alt, heading }, { speedKt = 0, groundSpeedKt = speedKt, verticalFpm = 0 }, turning, mission, { seconds = AHEAD, steps = STEPS } = {}) {
    const dt = seconds / (steps - 1), speed = groundSpeedKt * 0.5144, goal = mission?.route?.[mission.nextWaypoint];
    const wanted = goal ? bearingTo({ lat, lon }, { lat: goal.latitudeDeg, lon: goal.longitudeDeg }) : mission?.targetHeadingDeg ?? -1;
    // Only if it turns the right way for that; in a fight the pilot changes its mind all the time.
    let left = wanted >= 0 && round(wanted - heading) * turning > 0 ? Math.abs(round(wanted - heading)) : 270;
    const height = (mission?.targetAltitudeFt ?? 0) * 0.3048, climb = verticalFpm * 0.00508, stops = height > 0 && (height - alt) * climb > 0;
    const found = [{ lat, lon, alt, heading, t: 0 }];
    for (let i = 1; i < steps; ++i) {
        const some = Math.min(left, Math.abs(turning) * dt) * Math.sign(turning);
        left -= Math.abs(some);
        const at = pointFrom({ lat, lon }, heading + some / 2, speed * dt);
        ({ lat, lon } = at);
        heading += some;
        alt += climb * dt;
        if (stops && (height - alt) * climb < 0) alt = height;
        found.push({ lat, lon, alt: Math.max(0, alt), heading, t: i * dt });
    }
    return found;
}

export class Paths {
    #world;
    #bands = new Map(); // name to { mesh, turning, was }

    constructor(world) {
        this.#world = world;
    }

    clear() {
        for (const name of this.#bands.keys()) this.#drop(name);
    }

    // Before each picture. eye: what it is seen from.
    draw(eye) {
        const { fleet, earth } = this.#world, now = performance.now();
        for (const name of this.#bands.keys()) if (!this.#world.where(name)) this.#drop(name);
        for (const [name, who] of [...fleet.aircraft, ...fleet.others.map(c => [c.name, c])]) {
            const { at } = this.#world.where(name) ?? {}, i = who.instruments;
            if (!at || !i) continue;
            const band = this.#bands.get(name) ?? this.#make(name, who.team), heading = i.trackDeg ?? i.headingDeg;
            // How fast it turns, from how its way over the ground changes.
            if (band.was && now - band.was.now > 200) {
                const each = round(heading - band.was.heading) / ((now - band.was.now) / 1000);
                band.turning += (Math.max(-25, Math.min(25, each)) - band.turning) * 0.35;
                band.was = { heading, now };
            }
            band.was ??= { heading, now };
            // In a loop nobody knows, and somebody on the ground or on the water needs no ribbon.
            const steep = Math.max(0, 1 - Math.max(0, Math.abs(i.pitchDeg) - 25) / 25), strong = (i.groundSpeedKt ?? i.speedKt) > 40 ? steep : 0;
            band.strong += (strong - band.strong) * 0.1;
            band.mesh.visible = band.strong > 0.03;
            if (!band.mesh.visible) continue;
            const points = predict({ ...earth.place(at), heading }, i, Math.abs(band.turning) < 0.25 ? 0 : band.turning, who.mission);
            const { position: { array: p }, color: { array: c } } = band.mesh.geometry.attributes, { r, g, b } = band.colour;
            const upright = earth.upright(points[0]), here = new Vector3(), wing = new Vector3();
            points.forEach(({ lat, lon, alt, heading: to, t }, n) => {
                earth.at(lat, lon, alt, here);
                const half = Math.max(2, eye.distanceTo(here) * 0.0022), wave = ((t / 6 - now / 1400) % 1 + 1) % 1; // light that runs ahead
                wing.set(Math.cos(to * RAD), 0, Math.sin(to * RAD)).applyQuaternion(upright).multiplyScalar(half);
                const alpha = 0.75 * band.strong * Math.min(1, t / 1.5) * (1 - t / AHEAD) ** 1.1 * (0.35 + 0.65 * wave ** 2);
                for (const [k, side] of [[0, -1], [1, 1]]) {
                    p.set([here.x + side * wing.x, here.y + side * wing.y, here.z + side * wing.z], (2 * n + k) * 3);
                    c.set([r, g, b, alpha], (2 * n + k) * 4);
                }
            });
            for (const a of Object.values(band.mesh.geometry.attributes)) a.needsUpdate = true;
        }
    }

    #make(name, team) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(STEPS * 6), 3).setUsage(DynamicDrawUsage));
        geometry.setAttribute('color', new BufferAttribute(new Float32Array(STEPS * 8), 4).setUsage(DynamicDrawUsage));
        geometry.setIndex(Array.from({ length: STEPS - 1 }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3]).flat());
        const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, side: DoubleSide, depthWrite: false }));
        mesh.frustumCulled = false;
        this.#world.show(mesh);
        const band = { mesh, colour: COLOURS[team] ?? COLOURS.neutral, turning: 0, strong: 0, was: null };
        this.#bands.set(name, band);
        return band;
    }

    #drop(name) {
        const { mesh } = this.#bands.get(name);
        this.#world.hide(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.#bands.delete(name);
    }
}
