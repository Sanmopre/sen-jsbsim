// The view: aircraft, their trails and the ground in 3D, with a camera that also makes it a map.
import {
    BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Euler, Fog, Group, HemisphereLight,
    CanvasTexture, Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PerspectiveCamera, Points, PointsMaterial, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from '../vendor/three.js';
import { Ground, Plane } from './ground.js';
import { buildCabin, buildContact, buildPlane } from './planes.js';
import { poseOf } from './fleet.js';

const RAD = Math.PI / 180;
const TEAMS = { blue: new Color(0x4fa3ff), red: new Color(0xff5a47), neutral: new Color(0xf0dca0) };
const LONGEST = 300; // points of a trail
const HAZE = 0x9db4c2;
const SMOKES = { white: [0.96, 0.96, 0.96], red: [0.86, 0.1, 0.1], yellow: [0.98, 0.8, 0.12], green: [0.15, 0.62, 0.25], blue: [0.2, 0.4, 0.9] };
const SMOKE_TIME = 240; // s that smoke hangs in the air
const PUFFS = 40000; // at most
const BLASTS = { small: 15, medium: 40, large: 90 }; // m, how far the fire of an explosion reaches
const BLAST_TIME = 2.5; // s

const INSIDE = 70; // degrees that a pilot sees from top to bottom

const FRUSTUM = new LineBasicMaterial({ color: 0xffe08a });

// The edges of the field of view of a camera for Iris in degrees from its axis, and the height between them.
function edgesOf({ fov }) {
    let { left = -39.6, right = 39.6, top = 25, bottom = -25 } = fov ?? {}; // what Iris takes by itself, on a wide screen
    if (right <= left) left = -left; // half-angles, as Iris reads them
    if (top <= bottom) bottom = -bottom;
    return { left, right, top, bottom, fov: Math.min(170, Math.max(0.1, top - bottom)) };
}

export class World {
    selected = new Set();
    onPick = () => {};    // (name or null, whether to add it to the selection)
    onMenu = () => {};    // after a click with the right button: (name or null, x, y)
    onPlace = null;       // set while the user marks points on the ground: ({ lat, lon })
    cameras = false;      // whether to show the cameras for Iris
    through = null;       // name of the camera for Iris that the view looks through, or null
    onDrawn = () => {};   // after each picture: (width, height)
    head = { yaw: 0, pitch: 0 }; // where the pilot looks in the cockpit, degrees to the right and up
    #cabin = null;        // around the pilot, in the cockpit
    #turned = new Quaternion(); // the head, which moves softly
    #frusta = new Map();  // name of a camera to { lines, label, shape }
    #planes = new Map();
    #points = [];
    #flares = new Map();  // name to its light
    #shots = new Map();   // name to { body, trail, path } of a missile or bullet
    #rod = new CylinderGeometry(1, 1, 1, 8).rotateX(Math.PI / 2); // along z
    #blasts = [];         // { mesh, size, begin }
    #ball = new SphereGeometry(1, 16, 12);
    #view = 'around';
    #follow = null;       // name of the aircraft that the camera follows
    #camera = new PerspectiveCamera(45, 1, 1, 6e6);
    #look = { centre: new Vector3(), turn: 30 * RAD, tilt: 25 * RAD, away: 30000 };
    #scene = new Scene();
    #last = 0;

    constructor(canvas, labels, fleet) {
        this.canvas = canvas;
        this.labels = labels;
        this.fleet = fleet;
        this.renderer = new WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
        this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
        this.#scene.background = new Color(HAZE);
        this.#scene.fog = new Fog(HAZE, 60000, 300000);
        this.#scene.add(new HemisphereLight(0xe6f0f8, 0x5d6656, 2.2));
        const sun = new DirectionalLight(0xfff2dc, 2.2);
        sun.position.set(-1, 1.4, -1);
        this.#scene.add(sun);
        this.route = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf2b84b }));
        this.route.frustumCulled = false;
        this.#scene.add(this.route);
        this.smoke = smoke();
        this.#scene.add(this.smoke);
        this.ropes = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x20262b }));
        this.ropes.frustumCulled = false;
        this.#scene.add(this.ropes);
        this.#listen();
    }

    // Puts the origin of the scene here. Only while there are no aircraft.
    begin(lat, lon) {
        if (this.ground) this.#scene.remove(this.ground.group);
        this.ground?.dispose();
        this.#look.centre.set(0, 0, 0);
        this.plane = new Plane(lat, lon);
        this.ground = new Ground(this.plane);
        this.#scene.add(this.ground.group);
    }

    async places(url) {
        for (const [text, lat, lon] of await (await fetch(url)).json()) {
            this.#points.push({ element: this.#label(text, 'place'), lat, lon, place: true });
        }
    }

    get view() { return this.#view; }

    look(view, name = this.#follow) {
        this.through = null;
        this.#view = view;
        this.#getOut();
        if (view === 'map') {
            Object.assign(this.#look, { turn: 0, tilt: 89.9 * RAD, away: Math.max(this.#look.away, 60000) });
        } else {
            if (name && this.#planes.has(name)) this.#follow = name;
            const plane = this.#planes.get(this.#follow);
            const near = (plane?.shape.length ?? 15) * 5;
            if (view === 'cockpit') return this.#enter(plane);
            if (view === 'behind') Object.assign(this.#look, { turn: 0, tilt: 12 * RAD, away: near });
            else if (this.#look.tilt > 80 * RAD || this.#look.away > 20000) Object.assign(this.#look, { turn: 30 * RAD, tilt: 22 * RAD, away: near * 2.5 });
        }
    }

    // Puts the camera on the seat of the pilot.
    #enter(plane) {
        if (!plane?.shape.seat) return this.look('behind');
        this.#look.away = 50;
        this.head = { yaw: 0, pitch: 0 };
        this.#turned.identity();
        plane.shape.glass.visible = false;
        this.#cabin = buildCabin(plane.shape.wideCabin);
        plane.group.add(this.#cabin.group);
        this.#cabin.group.position.copy(plane.shape.seat);
        this.#cabin.leave = () => { plane.group.remove(this.#cabin.group); plane.shape.glass.visible = true; };
    }

    #getOut() {
        this.#cabin?.leave();
        this.#cabin?.dispose();
        this.#cabin = null;
    }

    // Where an aircraft or contact is drawn now: { at, turn }, or nothing.
    where(name) {
        const { position: at, quaternion: turn } = this.#planes.get(name)?.group ?? {};
        return at && { at, turn };
    }

    // Where a point is in the window, and whether it is in front of the camera.
    project(at) {
        const p = (this._q ??= new Vector3()).copy(at).applyMatrix4(this.#camera.matrixWorldInverse), front = p.z < 0;
        p.applyMatrix4(this.#camera.projectionMatrix);
        return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight, front };
    }

    get cameraAt() { return this.#camera.position; }

    follow(name) {
        this.through = null;
        this.#follow = name;
    }

    // Shows all of these aircraft at once.
    frame(names, tilt = 40) {
        const planes = names.filter(n => this.#planes.has(n)).map(n => [n, this.#planes.get(n)]);
        for (const [name, plane] of planes) this.#pose(name, plane); // new ones may not have been drawn yet
        const poses = planes.map(([, plane]) => plane.group.position);
        if (!poses.length) return;
        const centre = poses.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(poses.length);
        const reach = Math.max(...poses.map(p => p.distanceTo(centre)));
        this.#follow = this.through = null;
        this.#getOut();
        this.#view = tilt > 80 ? 'map' : 'around';
        Object.assign(this.#look, { centre, tilt: Math.min(tilt, 89.9) * RAD, turn: tilt > 80 ? 0 : 30 * RAD, away: Math.max(400, reach * 3.2) });
    }

    // For the tests and for a view that a link asks for.
    set camera({ turn, tilt, away }) {
        Object.assign(this.#look, { turn: turn * RAD, tilt: tilt * RAD, away });
    }

    get centre() {
        return { lat: this.plane.lat(this.#look.centre.z), lon: this.plane.lon(this.#look.centre.x) };
    }

    get away() { return this.#look.away; }

    // Where the view is seen from: metres and degrees.
    get eye() {
        const { x, y, z } = this.#camera.position, to = this.#camera.getWorldDirection(new Vector3());
        return { lat: this.plane.lat(z), lon: this.plane.lon(x), alt: y, yaw: Math.atan2(to.x, -to.z) / RAD, pitch: Math.asin(to.y) / RAD };
    }

    // A good place for a camera on an entity: metres forward, right and up.
    seat(name, place) {
        const { length = 15, span = 12 } = this.#planes.get(name)?.shape ?? {};
        const [x, y, z] = {
            Cockpit: [length * 0.35, 0, length * 0.12], Behind: [-length * 2, 0, length * 0.45], Belly: [length * 0.1, 0, -length * 0.12],
            'Left wing': [0, -span * 0.55, length * 0.05], Tail: [-length * 0.5, 0, length * 0.3],
        }[place].map(v => Math.round(v * 10) / 10);
        return { x, y, z };
    }

    // The points of a route or the centre of a circle, as the user marks them.
    mark(points) {
        for (const p of this.#points.filter(p => !p.place)) p.element.remove();
        this.#points = this.#points.filter(p => p.place);
        points.forEach(({ lat, lon }, i) => this.#points.push({ element: this.#label(String(i + 1), 'point'), lat, lon }));
    }

    add(name) {
        const aircraft = this.fleet.find(name);
        const { group, ...shape } = aircraft.model ? buildPlane(aircraft.model.id, aircraft.team) : buildContact(aircraft);
        group.rotation.order = 'YXZ';
        const colour = TEAMS[aircraft.team];
        const trail = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, side: DoubleSide, depthWrite: false }));
        trail.geometry.setAttribute('position', new BufferAttribute(new Float32Array(LONGEST * 6), 3).setUsage(DynamicDrawUsage));
        trail.geometry.setAttribute('color', new BufferAttribute(new Float32Array(LONGEST * 8), 4).setUsage(DynamicDrawUsage));
        trail.geometry.setIndex(Array.from({ length: LONGEST - 1 }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3]).flat());
        trail.frustumCulled = false;
        const mast = new LineSegments(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(6), 3)), new LineBasicMaterial({ color: colour, transparent: true, opacity: 0.55 }));
        mast.frustumCulled = false;
        this.#scene.add(group, trail, mast);
        const label = this.#label('', 'plane');
        label.dataset.team = aircraft.team;
        label.classList.toggle('contact', !aircraft.model);
        this.#planes.set(name, { group, shape, trail, mast, label, colour, ribbon: [] });
    }

    remove(name) {
        const plane = this.#planes.get(name);
        if (!plane) return;
        if (this.#follow === name) this.#getOut();
        for (const o of [plane.group, plane.trail, plane.mast]) this.#scene.remove(o);
        plane.shape.dispose();
        plane.trail.geometry.dispose();
        plane.mast.geometry.dispose();
        plane.label.remove();
        this.#planes.delete(name);
        if (this.#follow !== name) return;
        this.#follow = null;
        if (this.#view === 'cockpit') this.look('around', null);
    }

    explode({ lat, lon, alt, size }) {
        if (!this.plane) return;
        const mesh = new Mesh(this.#ball, new MeshBasicMaterial({ color: 0xffc36b, transparent: true, depthWrite: false }));
        mesh.position.set(this.plane.x(lon), alt, this.plane.z(lat));
        mesh.visible = false; // until the next picture gives it a size
        this.#scene.add(mesh);
        this.#blasts.push({ mesh, size: BLASTS[size], begin: performance.now() });
    }

    draw(now) {
        if (!this.plane) return;
        const seconds = Math.min(0.2, (now - this.#last) / 1000);
        this.#last = now;
        const { clientWidth: w, clientHeight: h } = this.canvas;
        const size = this.renderer.getSize(this._size ??= new Vector3());
        if (size.x !== w || size.y !== h) {
            this.renderer.setSize(w, h, false);
            this.#camera.aspect = w / h;
            this.#camera.updateProjectionMatrix();
        }
        for (const [name, plane] of this.#planes) this.#pose(name, plane);
        this.#aim();
        this.#lookThrough();
        const eye = this.#camera.position;
        this.ground.update(eye, this.#look.centre);
        this.#scene.fog.near = Math.max(60000, eye.y * 3);
        this.#scene.fog.far = Math.max(300000, eye.y * 9);
        for (const [name, plane] of this.#planes) {
            const aircraft = this.fleet.find(name);
            const away = eye.distanceTo(plane.group.position);
            // Far away the shape is drawn larger than life, so that its attitude can still be seen.
            plane.zoom = Math.max(1, (away * 0.026) / plane.shape.length);
            plane.group.scale.setScalar(plane.zoom);
            plane.shape.update(aircraft.parts ?? [], aircraft.instruments.afterburner, seconds);
            this.#ribbon(aircraft, plane, eye);
            this.#mast(plane);
        }
        this.#ropes();
        this.#smoke();
        this.#fires(eye);
        this.#shooting(eye);
        this.#showCameras(eye);
        this.#route();
        this.renderer.render(this.#scene, this.#camera);
        this.#write(w, h);
        this.onDrawn(w, h);
    }

    #pose(name, plane) {
        const pose = poseOf(this.fleet.find(name), this.fleet);
        if (!pose) return;
        plane.group.position.set(this.plane.x(pose.lon), pose.alt, this.plane.z(pose.lat));
        if (pose.between) {
            // Straight from the one attitude to the other: angles of their own would jump near the vertical.
            const [a, b, f] = pose.between;
            plane.group.quaternion.copy(attitude(a)).slerp(attitude(b), f);
        } else plane.group.rotation.set(pose.pitch * RAD, -pose.heading * RAD, -pose.roll * RAD);
        plane.heading = pose.heading * RAD;
    }

    #aim() {
        const look = this.#look, followed = this.#planes.get(this.#follow);
        if (this.#cabin && followed) return this.#sit(followed);
        if (followed) look.centre.copy(followed.group.position);
        else if (this.#view === 'map') look.centre.y = 0;
        let turn = look.turn;
        if (this.#view === 'behind' && followed) {
            // The camera swings round softly, and not at all while the nose points straight up or down.
            const to = followed.heading;
            this._swing = (this._swing ?? to) + Math.atan2(Math.sin(to - (this._swing ?? to)), Math.cos(to - (this._swing ?? to))) * 0.06;
            turn += this._swing;
        }
        const flat = Math.cos(look.tilt) * look.away;
        this.#camera.position.set(look.centre.x - Math.sin(turn) * flat, look.centre.y + Math.sin(look.tilt) * look.away, look.centre.z + Math.cos(turn) * flat);
        const floor = this.ground.height(this.#camera.position.x, this.#camera.position.z) + 15;
        if (this.#camera.position.y < floor) this.#camera.position.y = floor;
        this.#camera.near = Math.max(1, look.away * 0.002);
        this.#camera.updateProjectionMatrix();
        this.#camera.lookAt(look.centre);
        this.#camera.updateMatrixWorld();
    }

    #sit({ group, shape }) {
        this.#look.centre.copy(group.position);
        this.#turned.slerp(new Quaternion().setFromEuler(new Euler(this.head.pitch * RAD, -this.head.yaw * RAD, 0, 'YXZ')), 0.25);
        this.#camera.near = 0.05;
        this.#camera.updateProjectionMatrix();
        this.#camera.position.copy(shape.seat).applyQuaternion(group.quaternion).add(group.position);
        this.#camera.quaternion.copy(group.quaternion).multiply(this.#turned);
        this.#camera.updateMatrixWorld();
    }

    // Where a camera for Iris is and looks, or nothing while its entity is not here. `grown`: as if the entity were as large as it is drawn.
    #cameraPose({ name, kind: { type, value } }, grown) {
        const turned = (yaw, pitch, roll) => {
            const body = new Group();
            body.rotation.set(pitch * RAD, -yaw * RAD, -roll * RAD, 'YXZ');
            return body.quaternion;
        };
        if (type === 'fleet.FreeCamera') {
            const { position: p, orientation: o } = value;
            return { at: new Vector3(this.plane.x(p.lon), p.alt, this.plane.z(p.lat)), turn: turned(o.yaw, o.pitch, o.roll) };
        }
        const plane = this.#planes.get(value.entity);
        if (!plane) return null;
        const body = plane.group.quaternion.clone(), p = value.position ?? value.situation.position;
        const at = new Vector3(p.y, p.z, -p.x).multiplyScalar(grown ? plane.zoom ?? 1 : 1).applyQuaternion(body).add(plane.group.position);
        if (value.situation) {
            const o = value.situation.orientation;
            return { at, turn: body.multiply(turned(o.yaw, o.pitch, o.roll)) };
        }
        // Iris turns the gimbal and tells where it looks. Without Iris only fixed angles are known.
        const status = this.fleet.feedback.get(name)?.gimbal?.status;
        if (status) return { at, turn: turned(status.azimuthDeg, status.elevationDeg, 0) };
        const { pan = 0, tilt = 0 } = value.function.type === 'iris.GimbalAngles' ? value.function.value : {};
        return { at, turn: body.multiply(turned(pan, tilt, 0)) };
    }

    #lookThrough() {
        const camera = this.through && this.fleet.cameras.get(this.through), pose = camera && this.#cameraPose(camera, false);
        const { fov = this.#cabin ? INSIDE : 45 } = pose ? edgesOf(camera) : {};
        if (this.#camera.fov !== fov) {
            this.#camera.fov = fov;
            this.#camera.updateProjectionMatrix();
        }
        if (!pose) return;
        this.#camera.near = 0.5;
        this.#camera.updateProjectionMatrix();
        this.#camera.position.copy(pose.at);
        this.#camera.quaternion.copy(pose.turn);
        this.#camera.updateMatrixWorld();
        if (!this.#follow) this.#look.centre.copy(new Vector3(0, 0, -2000).applyQuaternion(pose.turn).add(pose.at));
    }

    // The cameras for Iris as pyramids that open to where they look.
    #showCameras(eye) {
        const there = this.cameras ? this.fleet.cameras : new Map();
        for (const [name, { lines, label }] of this.#frusta) {
            if (there.has(name)) continue;
            this.#scene.remove(lines);
            lines.geometry.dispose();
            label.remove();
            this.#frusta.delete(name);
        }
        for (const [name, camera] of there) {
            let frustum = this.#frusta.get(name);
            if (!frustum) {
                const lines = new LineSegments(new BufferGeometry(), FRUSTUM);
                lines.frustumCulled = false;
                this.#scene.add(lines);
                frustum = { lines, label: this.#label(name, 'camera') };
                this.#frusta.set(name, frustum);
            }
            const { lines } = frustum, pose = this.#cameraPose(camera, true), { left, right, top, bottom } = edgesOf(camera);
            lines.visible = Boolean(pose) && !this.through;
            const shape = [left, right, top, bottom].join();
            if (frustum.shape !== shape) {
                frustum.shape = shape;
                const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => new Vector3(Math.tan(x * RAD), Math.tan(y * RAD), -1).normalize());
                const tip = new Vector3();
                lines.geometry.dispose();
                lines.geometry = new BufferGeometry().setFromPoints(corners.flatMap((c, i) => [tip, c, c, corners[(i + 1) % 4]]));
            }
            if (!pose) continue;
            lines.position.copy(pose.at);
            lines.quaternion.copy(pose.turn);
            lines.scale.setScalar(Math.max(4, eye.distanceTo(pose.at) * 0.09));
        }
    }

    // A band as wide as the wings that shows where the aircraft has been and how it was banked.
    #ribbon(aircraft, plane, eye) {
        const { trail, ribbon, colour, group } = plane;
        const from = ribbon.at(-1)?.time ?? -1;
        for (const s of aircraft.trail) {
            if (s.time <= from) continue;
            const e = new Euler(s.pitch * RAD, -s.heading * RAD, -s.roll * RAD, 'YXZ');
            ribbon.push({ time: s.time, at: new Vector3(this.plane.x(s.lon), s.alt, this.plane.z(s.lat)), wing: new Vector3(1, 0, 0).applyEuler(e) });
        }
        if (ribbon.length > LONGEST - 1) ribbon.splice(0, ribbon.length - LONGEST + 1);
        // The aircraft is drawn a moment in the past: leave out what it has not reached yet.
        const shown = Date.now() - this.fleet.clock - this.fleet.lag;
        const p = trail.geometry.attributes.position.array, c = trail.geometry.attributes.color.array;
        let n = 0;
        const put = (at, wing, age) => {
            const half = Math.max(plane.shape.span * 0.1, eye.distanceTo(at) * 0.0022);
            for (const side of [-half, half]) {
                p.set([at.x + wing.x * side, at.y + wing.y * side, at.z + wing.z * side], 3 * n);
                c.set([colour.r, colour.g, colour.b, 0.75 * (1 - age) ** 1.5], 4 * n);
                ++n;
            }
        };
        for (const s of ribbon) if (s.time < shown) put(s.at, s.wing, Math.min(1, (shown - s.time) / (LONGEST * 420)));
        put(group.position, new Vector3(1, 0, 0).applyEuler(group.rotation), 0);
        trail.geometry.attributes.position.needsUpdate = trail.geometry.attributes.color.needsUpdate = true;
        trail.geometry.setDrawRange(0, Math.max(0, (n / 2 - 1) * 6));
        trail.visible = !(this.#cabin && plane === this.#planes.get(this.#follow));
    }

    // From the tail of whoever tows to the nose of the glider.
    #ropes() {
        const end = ({ group, shape }, side) => group.localToWorld(new Vector3(0, 0, side * shape.length * 0.45)).toArray();
        const flat = [...this.#planes].flatMap(([name, tug]) => {
            const glider = this.#planes.get(this.fleet.find(name)?.mission?.towing);
            if (!glider) return [];
            tug.group.updateMatrixWorld();
            glider.group.updateMatrixWorld();
            return [...end(tug, 1), ...end(glider, -1)];
        });
        this.ropes.visible = flat.length > 0;
        if (!flat.length) return;
        this.ropes.geometry.dispose();
        this.ropes.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(flat), 3));
    }

    // The smoke of a display drifts away with the wind and gets thinner.
    #smoke() {
        const p = this.smoke.geometry.attributes.position.array, c = this.smoke.geometry.attributes.color.array;
        const now = Date.now() - this.fleet.clock - this.fleet.lag, { windKt, windFromDeg } = this.fleet.weather;
        const drift = -windKt * 0.514, east = Math.sin(windFromDeg * RAD) * drift, south = -Math.cos(windFromDeg * RAD) * drift;
        let n = 0;
        for (const name of this.#planes.keys()) {
            for (const s of this.fleet.find(name)?.smoke ?? []) {
                const age = (now - s.time) / 1000;
                if (age < 0 || age > SMOKE_TIME || n >= PUFFS) continue;
                p.set([this.plane.x(s.lon) + east * age, s.alt, this.plane.z(s.lat) + south * age], 3 * n);
                c.set([...SMOKES[s.colour], 0.8 * (1 - age / SMOKE_TIME)], 4 * n);
                ++n;
            }
        }
        this.smoke.visible = n > 0;
        this.smoke.geometry.setDrawRange(0, n);
        this.smoke.geometry.attributes.position.needsUpdate = this.smoke.geometry.attributes.color.needsUpdate = true;
    }

    // Flares and explosions. Like the aircraft they are drawn larger than life when they are far away.
    #fires(eye) {
        for (const [name, light] of this.#flares) {
            if (this.fleet.flares.has(name)) continue;
            this.#scene.remove(light);
            light.material.dispose();
            this.#flares.delete(name);
        }
        for (const [name, { lat, lon, alt, velocity: [north, east, down], time }] of this.fleet.flares) {
            let light = this.#flares.get(name);
            if (!light) {
                light = new Mesh(this.#ball, new MeshBasicMaterial({ color: 0xfff0c0 }));
                this.#scene.add(light);
                this.#flares.set(name, light);
            }
            const t = Math.min(1, (Date.now() - time) / 1000);
            light.position.set(this.plane.x(lon) + east * t, alt - down * t, this.plane.z(lat) - north * t);
            light.scale.setScalar(Math.max(0.6, eye.distanceTo(light.position) * 0.0025) * (0.85 + 0.3 * Math.random()));
        }
        this.#blasts = this.#blasts.filter(({ mesh, size, begin }) => {
            const age = (performance.now() - begin) / 1000 / BLAST_TIME;
            if (age >= 1) {
                this.#scene.remove(mesh);
                mesh.material.dispose();
                return false;
            }
            mesh.visible = true;
            mesh.scale.setScalar(Math.max(size, eye.distanceTo(mesh.position) * 0.012) * (1 - (1 - age) ** 4));
            // From fire to smoke.
            mesh.material.color.setRGB(1 - 0.75 * age, 0.65 - 0.4 * age, 0.25);
            mesh.material.opacity = 0.9 * (1 - age);
            return true;
        });
    }

    // Missiles with a trail of smoke, and bullets as short streaks of light.
    #shooting(eye) {
        for (const [name, { body, trail }] of this.#shots) {
            if (this.fleet.shots.has(name)) continue;
            this.#scene.remove(body, trail);
            body.material.dispose();
            trail.geometry.dispose();
            trail.material.dispose();
            this.#shots.delete(name);
        }
        for (const [name, { lat, lon, alt, velocity: [north, east, down], time, missile }] of this.fleet.shots) {
            let shot = this.#shots.get(name);
            if (!shot) {
                const body = new Mesh(this.#rod, new MeshBasicMaterial({ color: missile ? 0xffffff : 0xffd860 }));
                const trail = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf4f4f0, transparent: true, opacity: 0.7 }));
                trail.frustumCulled = false;
                this.#scene.add(body, trail);
                shot = { body, trail, path: [] };
                this.#shots.set(name, shot);
            }
            const { body, trail, path } = shot, t = Math.max(0, Math.min(5, (Date.now() - time) / 1000));
            body.position.set(this.plane.x(lon) + east * t, alt - down * t, this.plane.z(lat) - north * t);
            body.lookAt(body.position.x + east, body.position.y - down, body.position.z - north);
            const thick = Math.max(missile ? 0.15 : 0.08, eye.distanceTo(body.position) * 0.0012);
            body.scale.set(thick, thick, Math.max(missile ? 3 : 12, thick * 12));
            if (!missile) continue;
            path.push(body.position.clone());
            if (path.length > LONGEST) path.shift();
            trail.geometry.dispose();
            trail.geometry = new BufferGeometry().setFromPoints(path);
        }
    }

    // A thin line down to the ground, to judge height and place.
    #mast({ mast, group }) {
        const { x, y, z } = group.position;
        const a = mast.geometry.attributes.position;
        a.array.set([x, y, z, x, this.ground.height(x, z), z]);
        a.needsUpdate = true;
        mast.visible = this.#look.away > 600 && !this.#cabin;
    }

    // The route that the first of the selected aircraft flies, or the one being marked.
    #route() {
        const marked = this.#points.filter(p => !p.place);
        const first = this.fleet.aircraft.get([...this.selected][0]);
        const points = marked.length ? marked.map(p => ({ ...p, alt: 0 })) : (first?.mission?.route ?? []).map(p => ({ lat: p.latitudeDeg, lon: p.longitudeDeg, alt: p.altitudeFt * 0.3048 }));
        const key = JSON.stringify(points.map(p => [p.lat, p.lon, p.alt]));
        this.route.visible = points.length > 1;
        if (key === this._route) return;
        this._route = key;
        const flat = points.flatMap(p => { const x = this.plane.x(p.lon), z = this.plane.z(p.lat); return [x, Math.max(p.alt, this.ground.height(x, z) + 60), z]; });
        this.route.geometry.dispose();
        this.route.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(flat), 3));
    }

    #label(text, kind) {
        const element = document.createElement('div');
        element.className = kind;
        element.textContent = text;
        this.labels.append(element);
        return element;
    }

    #write(w, h) {
        const place = (element, at, dx, dy, show) => {
            const p = (this._p ??= new Vector3()).copy(at).project(this.#camera);
            const seen = show && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
            element.hidden = !seen;
            if (seen) element.style.transform = `translate(${((p.x + 1) / 2) * w + dx}px, ${((1 - p.y) / 2) * h + dy}px)`;
            return seen && { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
        };
        const close = this.#planes.size > 12 && this.#look.away > 4000;
        for (const [name, plane] of this.#planes) {
            const i = this.fleet.find(name).instruments, on = this.selected.has(name);
            const text = close && !on ? name : `${name}  ${Math.round(i.speedKt)} kt  ${Math.round(i.altitudeFt / 100) * 100} ft`;
            if (plane.label.textContent !== text) plane.label.textContent = text;
            plane.label.classList.toggle('on', on);
            plane.screen = place(plane.label, plane.group.position, 14, -24, true);
        }
        for (const { lines, label } of this.#frusta.values()) place(label, lines.position, 8, 6, lines.visible);
        for (const p of this.#points) {
            const x = this.plane.x(p.lon), z = this.plane.z(p.lat);
            const at = new Vector3(x, this.ground.height(x, z), z);
            const away = at.distanceTo(this.#camera.position);
            place(p.element, at, 0, 0, !p.place || (away < 260000 && (this.#look.away > 1500 || (this.#cabin && away < 60000))) || (this.#view === 'map' && away < 1.5e6));
        }
    }

    heightAt({ lat, lon }) {
        return this.ground.height(this.plane.x(lon), this.plane.z(lat));
    }

    // Where a point of the window meets the ground.
    groundAt(x, y) {
        const { clientWidth: w, clientHeight: h } = this.canvas;
        const eye = this.#camera.position, ray = new Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(this.#camera).sub(eye).normalize();
        if (ray.y > -0.005) return null;
        let height = 0, at;
        for (let i = 0; i < 6; ++i) {
            at = eye.clone().addScaledVector(ray, (height - eye.y) / ray.y);
            height = this.ground.height(at.x, at.z);
        }
        return { lat: this.plane.lat(at.z), lon: this.plane.lon(at.x) };
    }

    // Who is at this point of the window: the nearest one, or else the one whose label is there.
    #at(x, y) {
        let best = null, least = 26;
        for (const [name, { screen }] of this.#planes) {
            const d = screen ? Math.hypot(screen.x - x, screen.y - y) : Infinity;
            if (d < least) [best, least] = [name, d];
        }
        const on = ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom;
        return best ?? [...this.#planes].find(([, { screen, label }]) => screen && on(label.getBoundingClientRect()))?.[0] ?? null;
    }

    #listen() {
        const canvas = this.canvas, look = this.#look, touching = new Map();
        let moved = 0;
        const zoom = factor => { look.away = Math.min(4e6, Math.max(18, look.away * factor)); };
        canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.04 : 0.0012))); }, { passive: false });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        canvas.addEventListener('pointerdown', e => {
            canvas.setPointerCapture(e.pointerId);
            touching.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (touching.size === 1) moved = 0;
        });
        canvas.addEventListener('pointermove', e => {
            const was = touching.get(e.pointerId);
            if (!was) return;
            const dx = e.clientX - was.x, dy = e.clientY - was.y;
            if (touching.size === 2) {
                const other = [...touching].find(([id]) => id !== e.pointerId)[1];
                zoom(Math.hypot(was.x - other.x, was.y - other.y) / Math.max(1, Math.hypot(e.clientX - other.x, e.clientY - other.y)));
            }
            Object.assign(was, { x: e.clientX, y: e.clientY });
            moved += Math.abs(dx) + Math.abs(dy);
            if (moved < 5) return;
            this.through = null;
            if (this.#cabin) {
                this.head = { yaw: clamp(this.head.yaw - dx * 0.2, 150), pitch: clamp(this.head.pitch + dy * 0.2, 85) };
                return;
            }
            // On the map a drag moves the map; elsewhere it turns the camera, and with Shift or the right button moves it.
            if (this.#view === 'map' || e.shiftKey || e.buttons === 2) {
                this.#follow = null;
                const metres = (look.away * 0.83) / canvas.clientHeight, c = Math.cos(look.turn), s = Math.sin(look.turn);
                look.centre.x -= (dx * c - dy * s) * metres;
                look.centre.z -= (dx * s + dy * c) * metres;
            } else {
                look.turn += dx * 0.006;
                look.tilt = Math.min(89.9 * RAD, Math.max(-60 * RAD, look.tilt + dy * 0.005));
            }
        });
        const up = e => {
            if (!touching.delete(e.pointerId) || e.type !== 'pointerup' || moved >= 5) return;
            if (e.button === 2) {
                if (!this.onPlace) this.onMenu(this.#at(e.clientX, e.clientY), e.clientX, e.clientY);
                return;
            }
            if (this.onPlace) {
                const at = this.groundAt(e.clientX, e.clientY);
                if (at) this.onPlace(at);
                return;
            }
            this.onPick(this.#at(e.clientX, e.clientY), e.ctrlKey || e.metaKey || e.shiftKey);
        };
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
    }
}

const clamp = (x, most) => Math.max(-most, Math.min(most, x));

const attitude = s => new Quaternion().setFromEuler(new Euler(s.pitchDeg * RAD, -s.headingDeg * RAD, -s.rollDeg * RAD, 'YXZ'));

// Puffs of smoke: soft round dots, at least a few pixels wide so that they show from far away.
function smoke() {
    const disc = document.createElement('canvas');
    disc.width = disc.height = 64;
    const c = disc.getContext('2d'), fade = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,255,255,1)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = fade;
    c.fillRect(0, 0, 64, 64);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(DynamicDrawUsage));
    const material = new PointsMaterial({ size: 26, map: new CanvasTexture(disc), vertexColors: true, transparent: true, depthWrite: false });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = max(gl_PointSize, 4.0);\n#include <logdepthbuf_vertex>');
    };
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    return points;
}
