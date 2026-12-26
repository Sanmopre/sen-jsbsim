// The view: aircraft, their trails and the ground in 3D, with a camera that also makes it a map, or a flat map with symbols.
import {
    BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, Line, LineBasicMaterial, LineSegments,
    Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Points, PointsMaterial, Quaternion, Scene, SphereGeometry, Vector3,
} from '../vendor/three.js';
import { Cesium } from './cesium.js';
import { Chart } from './chart.js';
import { Frame } from './earth.js';
import { Ground } from './ground.js';
import { StoredHeights } from './heights.js';
import { symbolFor } from './nato.js';
import { Stage } from './stage.js';
import { buildContact, buildPlane } from './planes.js';
import { distanceBetween, poseOf } from './fleet.js';

const RAD = Math.PI / 180;
const TEAMS = { blue: new Color(0x4fa3ff), red: new Color(0xff5a47), neutral: new Color(0xf0dca0) };
const LONGEST = 300; // points of a trail
// How well the view is drawn, from the best to what a computer without a graphics card can do: smooth edges, how coarse the ground may be, sharpness.
const EFFORTS = [{ msaa: 4, coarse: 3, sharp: 1 }, { msaa: 1, coarse: 3, sharp: 1 }, { msaa: 1, coarse: 6, sharp: 1 }, { msaa: 1, coarse: 6, sharp: 0.6 }, { msaa: 1, coarse: 8, sharp: 0.4 }];
const SLOW = 100; // ms for a picture, on average, that make it take the next one
const FIELD = 45 * RAD; // how high the view opens
const SMOKES = { black: [0.07, 0.07, 0.07], grey: [0.32, 0.32, 0.33], fuel: [0.85, 0.9, 0.95], white: [0.96, 0.96, 0.96], red: [0.86, 0.1, 0.1], yellow: [0.98, 0.8, 0.12], green: [0.15, 0.62, 0.25], blue: [0.2, 0.4, 0.9] };
const SMOKE_TIME = 240; // s that smoke hangs in the air
// Puffs: how many s they last, how thick they are, how many m wide at first, and how many m wider each second.
const PUFF = [SMOKE_TIME, 0.8, 26, 0];
const BROKEN = { black: [40, 0.9, 9, 2.5], grey: [12, 0.25, 5, 1.5], fuel: [14, 0.4, 5, 1.5] }; // the same for what comes out of something broken
const PUFFS = 40000; // at most
const BLASTS = { small: 15, medium: 40, large: 90 }; // m, how far the fire of an explosion reaches
const BLAST_TIME = 2.5; // s
const BALLS = 22; // of fire in an explosion

// How much of its way something that moves softly makes in this time, if it makes this much in each of 60 pictures a second.
const part = (each, seconds) => 1 - (1 - each) ** (60 * Math.max(0, seconds));

// Whether the processor draws in place of a graphics card, as far as the browser tells.
function withoutCard(canvas) {
    const gl = canvas.getContext('webgl2'), names = gl?.getExtension('WEBGL_debug_renderer_info');
    return /swiftshader|llvmpipe|basic render/i.test(gl?.getParameter(names?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? '');
}

const FRUSTUM = new LineBasicMaterial({ color: 0xffe08a });

// The edges of the field of view of a camera for Iris in degrees from its axis, and the height between them.
function edgesOf({ fov }) {
    let { left = -39.6, right = 39.6, top = 25, bottom = -25 } = fov ?? {}; // what Iris takes by itself, on a wide screen
    if (right <= left) left = -left; // half-angles, as Iris reads them
    if (top <= bottom) bottom = -bottom;
    return { left, right, top, bottom, fov: Math.min(170, Math.max(0.1, top - bottom)) };
}

// A bullet: something that shines, along z.
function streak(rod) {
    const group = new Mesh(rod, new MeshBasicMaterial({ color: 0xffd860 }));
    return { group, dispose: () => group.material.dispose() };
}

export class World {
    selected = new Set();
    onPick = () => {};    // (name or null, whether to add it to the selection)
    onMenu = () => {};    // after a click with the right button: (name or null, x, y)
    onPlace = null;       // set while the user marks points on the ground: ({ lat, lon })
    cameras = false;      // whether to show the cameras for Iris
    through = null;       // name of the camera for Iris that the view looks through, or null
    onDrawn = () => {};   // after each picture: (width, height)
    onScene = () => {};   // before each picture, with everybody in place: (what everything is seen from, whether the view is flat)
    onSnap = () => {};    // before each picture, for other pictures of single aircraft: (a function that takes one, see #snap)
    soft = false;         // whether the camera flies from one view to the next, where glide() asks for it
    marked = null;        // name of the aircraft that has a card of its own, and so needs no label
    chase = null;         // while a person flies: { yaw, pitch, watch }, degrees to look to the right and up, or the name of somebody to look at
    #turned = null;       // which way the camera looks, with the turns of whoever it follows
    #aside = { turn: 0, tilt: 0 }; // how far the camera has turned for that, which it does softly
    #frusta = new Map();  // name of a camera to { lines, label, shape }
    #planes = new Map();
    #points = [];
    #flares = new Map();  // name to its light
    #shots = new Map();   // name to { body, trail, path } of a missile or bullet
    #rod = new CylinderGeometry(1, 1, 1, 8).rotateX(Math.PI / 2); // along z
    #blasts = [];         // { at, balls, size, begin }
    #ball = new SphereGeometry(1, 16, 12);
    #view = 'around';
    #follow = null;       // name of the aircraft that the camera follows
    // What the picture is taken with; Cesium's camera does the same.
    #lens = new PerspectiveCamera(45, 1, 1, 6e6);
    #flatLens = new OrthographicCamera();
    #camera = this.#lens;
    #look = { at: { lat: 0, lon: 0, alt: 0 }, turn: 30 * RAD, tilt: 25 * RAD, away: 30000 };
    #seen = this.#look;   // where the camera really is: the same as #look, or on the way there
    #glide = null;        // while the camera flies: { begin, ms, from, dive }
    #scene = new Scene();
    #last = 0;
    best = false;         // whether to draw as well as it can, however long it takes: for pictures
    #effort = 0;
    #pace = { mean: 0, count: 0 };
    #unseen = false;

    constructor(canvas, over, labels, fleet) {
        this.canvas = canvas;
        this.labels = labels;
        this.fleet = fleet;
        this.credits = document.createElement('span');
        this.cesium = new Cesium.Scene({
            canvas, creditContainer: this.credits, orderIndependentTranslucency: false,
            contextOptions: { webgl: { alpha: false, powerPreference: 'high-performance' } },
        });
        if (withoutCard(canvas)) this.#effort = EFFORTS.length - 1;
        this.cesium.globe = Object.assign(new Cesium.Globe(), { baseColor: Cesium.Color.fromCssColorString('#070e15'), showGroundAtmosphere: false });
        this.cesium.fog.renderable = false; // it only spares the work for what is far away
        this.cesium.backgroundColor = Cesium.Color.fromCssColorString('#030609');
        this.cesium.light = new Cesium.DirectionalLight({ direction: new Cesium.Cartesian3(0, 0, -1), intensity: 2.5 });
        document.addEventListener('visibilitychange', () => { this.#unseen = true; });
        this.cesium.renderError.addEventListener((_, error) => console.error('The view cannot be drawn.', error));
        this.stored = new StoredHeights(fleet.sen.url, fleet.page);
        this.ground = new Ground(this.cesium, this.stored);
        this.chart = new Chart(over, this);
        this.stage = this.cesium.primitives.add(new Stage(this.#scene));
        this.route = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf2b84b }));
        this.route.frustumCulled = false;
        this.#scene.add(this.route);
        this.smoke = smoke();
        this.#scene.add(this.smoke);
        this.ropes = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0xa9b8c0 }));
        this.ropes.frustumCulled = false;
        this.#scene.add(this.ropes);
        this.#listen();
    }

    // Puts the origin of the scene here. Only while there are no aircraft.
    begin(lat, lon) {
        this.#look.at = { lat, lon, alt: 0 };
        this.earth = new Frame(lat, lon);
        this.stage.frame = this.earth;
        for (const p of this.#points) p.there = null;
    }

    get view() { return this.#view; }

    // Whether the ground lies there like on paper, with north up: a drag moves it.
    get fromAbove() { return this.#view === 'map' || this.#view === 'flat'; }

    // Whether the picture is the flat one, with symbols.
    get #flat() { return this.#view === 'flat' && !this.through; }

    look(view, name = this.#follow) {
        this.through = null;
        this.#view = view;
        if (this.fromAbove) {
            Object.assign(this.#look, { turn: 0, tilt: 89.9 * RAD, away: Math.max(this.#look.away, view === 'flat' && this.#follow ? 30000 : 60000) });
        } else {
            if (name && this.#planes.has(name)) this.#follow = name;
            const plane = this.#planes.get(this.#follow);
            const near = (plane?.shape.length ?? 15) * 5;
            if (view === 'behind') Object.assign(this.#look, { turn: 0, tilt: 12 * RAD, away: near });
            else if (this.#look.tilt > 80 * RAD || this.#look.away > 20000) Object.assign(this.#look, { turn: 30 * RAD, tilt: 22 * RAD, away: plane ? near * 1.5 : this.#look.away });
        }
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

    // The camera stays with somebody. most: how far away it may be, m.
    follow(name, most = Infinity) {
        this.through = null;
        this.#follow = name;
        this.#look.away = Math.min(this.#look.away, most);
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
        if (this.#view !== 'flat') this.#view = tilt > 80 ? 'map' : 'around';
        if (this.fromAbove) tilt = 89.9;
        Object.assign(this.#look, { at: this.earth.place(centre), tilt: tilt * RAD, turn: this.fromAbove ? 0 : 30 * RAD, away: Math.max(400, reach * 3.2) });
    }

    // Lets the camera fly to whatever view is asked for next, instead of being there at once. `from`: where it begins, if not here.
    glide(seconds, from = null) {
        if (!this.soft || !this.earth) return;
        const { at, turn, tilt, away } = this.#seen;
        this.#glide = { begin: performance.now(), ms: seconds * 1000, from: { at: { ...at }, turn: this.#turned ?? turn, tilt, away, ...from }, dive: Boolean(from) };
    }

    // From the whole earth down to what the view shows.
    dive(seconds) {
        this.glide(seconds, { at: { ...this.#look.at, alt: 0 }, turn: 0, tilt: 89.9 * RAD, away: 1.9e7 });
    }

    // From so far away the aircraft would only cover the earth.
    get #high() { return this.#glide?.dive && this.#seen.away > 1.2e6; }

    // How far a dive has come, from 0 to 1, or null.
    get diving() { return this.#glide?.dive ? Math.min(1, (performance.now() - this.#glide.begin) / this.#glide.ms) : null; }

    // Whoever takes the mouse does not want to wait for the end of a flight.
    hurry() {
        if (this.#glide && this.#glide.begin + this.#glide.ms - performance.now() > 350) this.glide(0.35);
    }

    // For the tests and for a view that a link asks for.
    set camera(look) {
        this.#glide = null;
        this.seen = look;
    }

    // The same, but the camera may still be on its way there.
    set seen({ turn, tilt, away }) {
        Object.assign(this.#look, { turn: turn * RAD, tilt: tilt * RAD, away });
    }

    get centre() {
        const { lat, lon } = this.#now.at;
        return { lat, lon };
    }

    get away() { return this.#now.away; }

    // How far the camera is tilted down, degrees: 90 from straight above.
    get tilt() { return this.#now.tilt / RAD; }

    // What the view shows, also before the next picture.
    get #now() { return this.#glide ? this.#seen : this.#look; }

    // Where the view is seen from: metres and degrees.
    get eye() {
        if (this.#flat) return { ...this.centre, alt: this.#seen.away, yaw: 0, pitch: -90 };
        const at = this.earth.place(this.#camera.position), to = this.#camera.getWorldDirection(new Vector3()).applyQuaternion(this.earth.upright(at).invert());
        return { ...at, yaw: Math.atan2(to.x, -to.z) / RAD, pitch: Math.asin(to.y) / RAD };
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
        for (const p of this.#points) p.element.remove();
        this.#points = points.map(({ lat, lon }, i) => ({ element: this.#label(String(i + 1), 'point'), lat, lon }));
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
        for (const o of [plane.group, plane.trail, plane.mast]) this.#scene.remove(o);
        plane.shape.dispose();
        plane.trail.geometry.dispose();
        plane.mast.geometry.dispose();
        plane.label.remove();
        this.#planes.delete(name);
        if (this.#follow === name) this.#follow = null;
    }

    explode({ lat, lon, alt, size }) {
        if (!this.earth) return;
        // Every ball of fire flies its own way, and some burn longer than others.
        const balls = Array.from({ length: BALLS }, (_, i) => {
            const up = 1 - (2 * i + 1) / BALLS, round = Math.sqrt(1 - up * up), turn = i * 2.4 + Math.random();
            return { way: new Vector3(round * Math.cos(turn), up, round * Math.sin(turn)).multiplyScalar(0.35 + 0.4 * Math.random()), wide: 0.55 + 0.5 * Math.random(), quick: 0.8 + 0.6 * Math.random() };
        });
        this.#blasts.push({ at: this.earth.at(lat, lon, alt), balls, size: BLASTS[size], begin: performance.now() });
    }

    draw(now) {
        if (!this.earth) return;
        const seconds = Math.min(0.2, (now - this.#last) / 1000);
        const before = this.#last, effort = this.#efforts(now - before);
        this.#last = now;
        const { canvas } = this, { clientWidth: w, clientHeight: h } = canvas, sharp = Math.min(2, devicePixelRatio) * effort.sharp;
        this.cesium.msaaSamples = effort.msaa;
        this.cesium.globe.maximumScreenSpaceError = effort.coarse;
        if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) Object.assign(canvas, { width: Math.round(w * sharp), height: Math.round(h * sharp) });
        this.cesium.pixelRatio = sharp;
        this.#lens.aspect = w / h;
        for (const [name, plane] of this.#planes) this.#pose(name, plane, now);
        this.#aim((now - before) / 1000);
        this.#lookThrough();
        const flat = this.#flat;
        // On the flat map everything is as far away as the map is.
        const eye = flat ? { distanceTo: () => this.#seen.away } : this.#camera.position;
        for (const [name, plane] of this.#planes) {
            const aircraft = this.fleet.find(name);
            const away = eye.distanceTo(plane.group.position);
            // Far away the shape is drawn larger than life, so that its attitude can still be seen.
            plane.zoom = Math.max(1, (away * 0.036) / plane.shape.length);
            plane.group.scale.setScalar(plane.zoom);
            plane.group.visible = !flat && !this.#high; // on the flat map the symbol stands for it
            plane.shape.update(aircraft.parts ?? [], aircraft.instruments.afterburner, seconds, aircraft.troubles);
            this.#ribbon(aircraft, plane, eye);
            this.#mast(plane);
        }
        this.#ropes();
        this.#smoke(eye);
        this.#fires(eye);
        this.#shooting(eye);
        this.#showCameras(eye);
        this.#route();
        this.onScene(eye, flat);
        if (!this.through && !this.plain) this.onSnap((...how) => this.#snap(...how));
        this.#show(this.#camera, this.#seen.at, flat);
        this.chart.prepare();
        this.#render();
        this.#write(w, h);
        this.chart.draw(w, h);
        this.onDrawn(w, h);
    }

    #render() {
        this.cesium.initializeFrame();
        this.cesium.render(Cesium.JulianDate.now(this._time ??= new Cesium.JulianDate()));
    }

    // Draws an aircraft as a camera with a long lens sees it from `turn` and `tilt`, degrees, and copies that to `pen`, w x h large.
    // heat: as in an infrared picture. It uses the canvas of the view, before the picture for that is drawn. Answers whether there is one.
    #snap(name, { turn, tilt, heat = false }, pen, w, h) {
        const plane = this.#planes.get(name), { width, height } = this.canvas;
        if (!plane?.at) return false;
        const { shape: { length }, group } = plane, near = this.#camera.position.distanceTo(group.position) < 4000 && !this.#flat;
        // Only what is as large as in reality: lines, labels and what is drawn larger from far away do not belong there.
        const bodies = new Map([...this.#planes.values()].map(p => [p.group, p])), was = this.#scene.children.map(o => [o, o.visible]);
        for (const [o, visible] of was) {
            o.visible = bodies.has(o) || o === this.smoke ? bodies.has(o) || visible : near && visible && [...this.#shots.values()].some(s => s.body === o);
            if (bodies.has(o)) o.scale.setScalar(1);
        }
        const lens = (this._long ??= new PerspectiveCamera(10, 1, 1, 6e6)), away = length * 14, part = Math.min(width / w, height / h);
        const upright = this.earth.upright(plane.at), [t, up] = [turn * RAD, tilt * RAD];
        lens.fov = (2 * Math.atan(((length * 2.3 * h) / w) * (height / (h * part)) / 2 / away)) / RAD;
        lens.aspect = width / height;
        lens.updateProjectionMatrix();
        lens.position.set(-Math.sin(t) * Math.cos(up), Math.sin(up), Math.cos(t) * Math.cos(up)).multiplyScalar(away).applyQuaternion(upright).add(group.position);
        lens.up.set(0, 1, 0).applyQuaternion(upright);
        lens.lookAt(group.position);
        lens.updateMatrixWorld();
        this.#show(lens, plane.at, false);
        this.chart.prepare({ from: 6000, centre: plane.at });
        const coarse = this.cesium.globe.maximumScreenSpaceError;
        this.cesium.globe.maximumScreenSpaceError = 4 * coarse;
        this.stage.heat = heat ? 1 : 0;
        this.#render();
        this.stage.heat = 0;
        this.cesium.globe.maximumScreenSpaceError = coarse;
        pen.drawImage(this.canvas, (width - w * part) / 2, (height - h * part) / 2, w * part, h * part, 0, 0, w, h);
        for (const [o, visible] of was) {
            o.visible = visible;
            if (bodies.has(o)) o.scale.setScalar(bodies.get(o).zoom);
        }
        return true;
    }

    // Puts something of three.js into the view, or takes it away.
    show(object) { this.#scene.add(object); }
    hide(object) { this.#scene.remove(object); }

    // Where an aircraft or contact is in the window and how large, or nothing while it is out of sight: { x, y, size }.
    screenOf(name) { return this.#planes.get(name)?.screen || null; }

    // The missiles in the air: [name, where it is drawn].
    get missiles() { return [...this.#shots].filter(([name]) => this.fleet.shots.get(name)?.missile).map(([name, { body }]) => [name, body.position]); }

    // ms to wait after each picture where the computer has trouble to draw. The longer pictures take, the longer.
    get rest() { return this.#pace.mean > SLOW ? Math.min(200, 0.4 * this.#pace.mean) : 0; }

    // Whether the computer has to save effort, also around the view.
    get plain() { return !this.best && this.#effort > 1; }

    // Makes it easier for a computer that is slow for a while.
    #efforts(ms) {
        const pace = this.#pace;
        if (this.best) return EFFORTS[0];
        if (this.#unseen) this.#unseen = false; // no pictures were due while the page was not in sight
        else {
            pace.mean = pace.count ? pace.mean + (Math.min(ms, 1000) - pace.mean) * 0.2 : ms;
            if (++pace.count > 12 && pace.mean > SLOW && this.#effort < EFFORTS.length - 1) {
                ++this.#effort;
                pace.count = 0;
            }
        }
        return EFFORTS[this.#effort];
    }

    // Gives Cesium the same camera, and a light that comes over the left shoulder of the map.
    #show(lens, middle, flat) {
        const { camera, light, fog } = this.cesium, { matrix } = this.earth;
        const along = (x, y, z) => new Vector3(x, y, z).applyQuaternion(lens.quaternion).transformDirection(matrix);
        for (const [key, v] of [['direction', along(0, 0, -1)], ['up', along(0, 1, 0)], ['right', along(1, 0, 0)]]) Object.assign(camera[key], { x: v.x, y: v.y, z: v.z });
        const { x, y, z } = lens.position.clone().applyMatrix4(matrix);
        Object.assign(camera.position, { x, y, z });
        const aspectRatio = this.canvas.clientWidth / this.canvas.clientHeight;
        if (flat) {
            if (!(camera.frustum instanceof Cesium.OrthographicFrustum)) camera.frustum = new Cesium.OrthographicFrustum();
            Object.assign(camera.frustum, { width: lens.right - lens.left, aspectRatio, near: 1, far: 5e7 });
        } else {
            if (!(camera.frustum instanceof Cesium.PerspectiveFrustum)) camera.frustum = new Cesium.PerspectiveFrustum();
            // Cesium wants the angle of the longer side.
            const fov = lens.fov * RAD;
            Object.assign(camera.frustum, { fov: aspectRatio > 1 ? 2 * Math.atan(Math.tan(fov / 2) * aspectRatio) : fov, aspectRatio, near: lens.near, far: 5e8 });
        }
        fog.enabled = !flat;
        const upright = this.earth.upright(middle), from = (...v) => new Vector3(...v).normalize().applyQuaternion(upright).transformDirection(matrix);
        this.stage.up = Cesium.Cartesian3.clone(from(0, 1, 0));
        this.stage.sun = Cesium.Cartesian3.clone(from(-1, 1.4, -1));
        Cesium.Cartesian3.negate(this.stage.sun, light.direction);
    }

    #pose(name, plane, now) {
        const pose = poseOf(this.fleet.find(name), this.fleet);
        if (!pose) return;
        const { lat, lon, alt } = pose;
        this.earth.at(lat, lon, alt, plane.group.position);
        if (pose.between) {
            // Straight from the one attitude to the other: angles of their own would jump near the vertical.
            const [a, b, f] = pose.between;
            plane.group.quaternion.copy(attitude(a)).slerp(attitude(b), f);
        } else plane.group.quaternion.copy(attitude({ headingDeg: pose.heading, pitchDeg: pose.pitch, rollDeg: pose.roll }));
        plane.group.quaternion.premultiply(this.earth.upright(pose));
        plane.heading = pose.heading * RAD;
        plane.at = { lat, lon, alt };
        // Asking for the ground takes a while.
        if (!(now - plane.asked < 250)) Object.assign(plane, { asked: now, ground: this.ground.height(lat, lon) });
    }

    #aim(seconds) {
        const look = this.#look, followed = this.#planes.get(this.#follow);
        if (followed?.at) look.at = followed.at;
        else if (this.fromAbove) look.at.alt = 0;
        let { turn, tilt } = look;
        if (this.#view === 'behind' && followed) {
            // The camera swings round softly, and not at all while the nose points straight up or down.
            const to = followed.heading;
            this._swing = (this._swing ?? to) + Math.atan2(Math.sin(to - (this._swing ?? to)), Math.cos(to - (this._swing ?? to))) * part(0.06, seconds);
            turn += this._swing;
        }
        const seen = this.#seen = this.#gliding({ ...look, turn, tilt });
        ({ turn, tilt } = seen);
        this.#turned = turn;
        const centre = this.earth.at(seen.at.lat, seen.at.lon, seen.at.alt), upright = this.earth.upright(seen.at);
        const { clientWidth: w, clientHeight: h } = this.canvas;
        this.#camera = this.#flat ? this.#flatLens : this.#lens;
        if (this.#flat) {
            const high = seen.away * Math.tan(FIELD / 2), wide = (high * w) / h;
            Object.assign(this.#camera, { left: -wide, right: wide, top: high, bottom: -high, near: 1, far: 5e7 });
            this.#camera.updateProjectionMatrix();
            // From so far that the whole side of the earth is in sight.
            this.#camera.position.set(0, 1e7, 0).applyQuaternion(upright).add(centre);
            this.#camera.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2).premultiply(upright);
            this.#camera.updateMatrixWorld();
            return;
        }
        const aside = this.#lookAside(turn, tilt, followed, upright, part(0.2, seconds));
        turn += aside.turn;
        tilt = Math.min(89 * RAD, Math.max(-80 * RAD, tilt + aside.tilt));
        const flat = Math.cos(tilt) * seen.away;
        this.#camera.position.set(-Math.sin(turn) * flat, Math.sin(tilt) * seen.away, Math.cos(turn) * flat).applyQuaternion(upright).add(centre);
        const under = this.earth.place(this.#camera.position), floor = this.ground.height(under.lat, under.lon) + 15;
        if (under.alt < floor) this.earth.at(under.lat, under.lon, floor, this.#camera.position);
        this.#camera.near = Math.max(1, seen.away * 0.002);
        this.#camera.updateProjectionMatrix();
        // Whoever flies sees the aircraft a little below the middle, with the way ahead above it.
        this.#camera.up.set(0, 1, 0).applyQuaternion(upright);
        this.#camera.lookAt(this.chase ? centre.addScaledVector(this.#camera.up, 0.1 * seen.away) : centre);
        this.#camera.updateMatrixWorld();
    }

    // Where the camera is on its way to `to`.
    #gliding(to) {
        const glide = this.#glide, k = glide && (performance.now() - glide.begin) / glide.ms;
        if (!glide || k >= 1) {
            this.#glide = null;
            return to;
        }
        const { from, dive } = glide, f = k * k * k * (k * (6 * k - 15) + 10), far = distanceBetween(from.at, to.at); // slow at both ends
        // Up on the way if it is far, so that one sees where it goes.
        const away = Math.exp(Math.log(from.away) + (Math.log(to.away) - Math.log(from.away)) * f) + 0.6 * Math.max(0, far - Math.max(from.away, to.away)) * Math.sin(Math.PI * k) ** 2;
        // While it gets closer the place comes to the middle as fast as it grows.
        const g = from.away > 1.5 * to.away && far < from.away ? Math.min(1, (from.away - away) / (from.away - to.away)) : f;
        const mix = (a, b, part = f) => a + (b - a) * part, short = (a, b, turn) => ((((b - a) % turn) + 1.5 * turn) % turn) - turn / 2;
        const late = dive ? Math.max(0, (k - 0.55) / 0.45) ** 2 * (3 - 2 * Math.max(0, (k - 0.55) / 0.45)) : f; // it dives straight down, and lifts its eyes at the end
        return {
            at: { lat: mix(from.at.lat, to.at.lat, g), lon: ((from.at.lon + short(from.at.lon, to.at.lon, 360) * g + 540) % 360) - 180, alt: mix(from.at.alt, to.at.alt, g) },
            turn: from.turn + short(from.turn, to.turn, 2 * Math.PI) * late, tilt: mix(from.tilt, to.tilt, late), away,
        };
    }

    // Turns the camera round the aircraft that a person flies, towards where that person wants to look.
    #lookAside(turn, tilt, followed, upright, some) {
        const to = { turn: 0, tilt: 0 }, aside = this.#aside, watched = this.chase && this.#planes.get(this.chase.watch);
        if (watched && followed) {
            const way = watched.group.position.clone().sub(followed.group.position).normalize().applyQuaternion(upright.clone().invert());
            Object.assign(to, { turn: Math.atan2(way.x, -way.z) - turn, tilt: 8 * RAD - Math.asin(way.y) - tilt });
        } else if (this.chase) Object.assign(to, { turn: this.chase.yaw * RAD, tilt: -this.chase.pitch * RAD });
        else return Object.assign(aside, to);
        aside.turn += Math.atan2(Math.sin(to.turn - aside.turn), Math.cos(to.turn - aside.turn)) * some;
        aside.tilt += (to.tilt - aside.tilt) * some;
        return aside;
    }

    // Where a camera for Iris is and looks, or nothing while its entity is not here. `grown`: as if the entity were as large as it is drawn.
    #cameraPose({ name, kind: { type, value } }, grown) {
        const turned = (yaw, pitch, roll, upright = null) => {
            const body = new Group();
            body.rotation.set(pitch * RAD, -yaw * RAD, -roll * RAD, 'YXZ');
            return upright ? body.quaternion.premultiply(upright) : body.quaternion;
        };
        if (type === 'fleet.FreeCamera') {
            const { position: p, orientation: o } = value;
            return { at: this.earth.at(p.lat, p.lon, p.alt), turn: turned(o.yaw, o.pitch, o.roll, this.earth.upright(p)) };
        }
        const plane = this.#planes.get(value.entity);
        if (!plane?.at) return null;
        const body = plane.group.quaternion.clone(), p = value.position ?? value.situation.position;
        const at = new Vector3(p.y, p.z, -p.x).multiplyScalar(grown ? plane.zoom ?? 1 : 1).applyQuaternion(body).add(plane.group.position);
        if (value.situation) {
            const o = value.situation.orientation;
            return { at, turn: body.multiply(turned(o.yaw, o.pitch, o.roll)) };
        }
        // Iris turns the gimbal and tells where it looks. Without Iris only fixed angles are known.
        const status = this.fleet.feedback.get(name)?.gimbal?.status;
        if (status) return { at, turn: turned(status.azimuthDeg, status.elevationDeg, 0, this.earth.upright(plane.at)) };
        const { pan = 0, tilt = 0 } = value.function.type === 'iris.GimbalAngles' ? value.function.value : {};
        return { at, turn: body.multiply(turned(pan, tilt, 0)) };
    }

    #lookThrough() {
        const camera = this.through && this.fleet.cameras.get(this.through), pose = camera && this.#cameraPose(camera, false);
        const { fov = 45 } = pose ? edgesOf(camera) : {};
        if (this.#lens.fov !== fov) {
            this.#lens.fov = fov;
            this.#lens.updateProjectionMatrix();
        }
        if (!pose) return;
        this.#camera.near = 0.5;
        this.#camera.updateProjectionMatrix();
        this.#camera.position.copy(pose.at);
        this.#camera.quaternion.copy(pose.turn);
        this.#camera.updateMatrixWorld();
        if (!this.#follow) this.#look.at = this.earth.place(new Vector3(0, 0, -2000).applyQuaternion(pose.turn).add(pose.at));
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
            const wing = new Vector3(1, 0, 0).applyQuaternion(attitude({ headingDeg: s.heading, pitchDeg: s.pitch, rollDeg: s.roll })).applyQuaternion(this.earth.upright(s));
            ribbon.push({ time: s.time, at: this.earth.at(s.lat, s.lon, s.alt), wing });
        }
        if (ribbon.length > LONGEST - 1) ribbon.splice(0, ribbon.length - LONGEST + 1);
        // The aircraft is drawn a moment in the past: leave out what it has not reached yet.
        const shown = Date.now() - this.fleet.clock - this.fleet.lag;
        const p = trail.geometry.attributes.position.array, c = trail.geometry.attributes.color.array;
        const strong = BROKEN[aircraft.smoke?.at(-1)?.colour] && shown - aircraft.smokedAt < 1000 ? 0 : 0.75; // it would hide what comes out of a broken aircraft
        let n = 0;
        const put = (at, wing, age) => {
            const half = Math.max(plane.shape.span * 0.1, eye.distanceTo(at) * 0.0022);
            for (const side of [-half, half]) {
                p.set([at.x + wing.x * side, at.y + wing.y * side, at.z + wing.z * side], 3 * n);
                c.set([colour.r, colour.g, colour.b, strong * (1 - age) ** 1.5], 4 * n);
                ++n;
            }
        };
        const tail = plane.shape.length * plane.zoom * 0.5; // it starts there, so that it hides nothing of the aircraft
        for (const s of ribbon) if (s.time < shown && s.at.distanceTo(group.position) > tail) put(s.at, s.wing, Math.min(1, (shown - s.time) / (LONGEST * 420)));
        put(new Vector3(0, 0, tail).applyQuaternion(group.quaternion).add(group.position), new Vector3(1, 0, 0).applyQuaternion(group.quaternion), 0);
        trail.geometry.attributes.position.needsUpdate = trail.geometry.attributes.color.needsUpdate = true;
        trail.geometry.setDrawRange(0, Math.max(0, (n / 2 - 1) * 6));
    }

    // From the tail of whoever tows to the nose of the glider.
    #ropes() {
        const end = ({ group, shape }, z) => group.localToWorld(new Vector3(0, 0, shape[z])).toArray();
        const flat = [...this.#planes].flatMap(([name, tug]) => {
            const glider = this.#planes.get(this.fleet.find(name)?.mission?.towing);
            if (!glider) return [];
            tug.group.updateMatrixWorld();
            glider.group.updateMatrixWorld();
            return [...end(tug, 'tail'), ...end(glider, 'nose')];
        });
        this.ropes.visible = flat.length > 0;
        if (!flat.length) return;
        this.ropes.geometry.dispose();
        this.ropes.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(flat), 3));
    }

    // Smoke and explosions. The smoke of a display drifts away with the wind and gets thinner.
    #smoke(eye) {
        const { position, color, size: { array: size } } = this.smoke.geometry.attributes, p = position.array, c = color.array;
        const now = Date.now() - this.fleet.clock - this.fleet.lag, { windKt, windFromDeg } = this.fleet.weather;
        const drift = -windKt * 0.514, east = Math.sin(windFromDeg * RAD) * drift, south = -Math.cos(windFromDeg * RAD) * drift;
        let n = 0;
        for (const name of this.#planes.keys()) {
            for (const s of this.fleet.find(name)?.smoke ?? []) {
                const age = (now - s.time) / 1000;
                const [lasts, thick, first, wider] = BROKEN[s.colour] ?? PUFF;
                if (age < (first === PUFF[2] ? 0 : 0.15) || age > lasts || n >= PUFFS) continue; // it comes out behind, not in the middle
                if (s.frame !== this.earth) Object.assign(s, { frame: this.earth, at: this.earth.at(s.lat, s.lon, s.alt) });
                p.set([s.at.x + east * age, s.at.y, s.at.z + south * age], 3 * n);
                c.set([...SMOKES[s.colour], thick * (1 - age / lasts)], 4 * n);
                size[n] = Math.min(26, first + wider * age);
                ++n;
            }
        }
        // Explosions: a flash, then balls of fire that fly apart and turn into smoke.
        this.#blasts = this.#blasts.filter(b => performance.now() - b.begin < BLAST_TIME * 1000);
        for (const { at, balls, size: reach, begin } of this.#blasts) {
            const age = (performance.now() - begin) / 1000 / BLAST_TIME, far = Math.max(reach, eye.distanceTo(at) * 0.012), open = 1 - (1 - age) ** 5;
            for (const { way, wide, quick } of n + BALLS < PUFFS ? balls : []) {
                const cold = Math.min(1, age * 1.9 * quick);
                p.set([at.x + way.x * far * open, at.y + way.y * far * open, at.z + way.z * far * open], 3 * n);
                c.set([1 - 0.78 * cold, 0.72 * (1 - cold) ** 1.6 + 0.2 * cold, 0.3 * (1 - cold) ** 3 + 0.2 * cold, 0.85 * (1 - age) ** 1.3], 4 * n);
                size[n++] = far * wide * (0.35 + 0.75 * open);
            }
            if (age < 0.12 && n < PUFFS) {
                p.set([at.x, at.y, at.z], 3 * n);
                c.set([1, 0.95, 0.8, 1 - age / 0.12], 4 * n);
                size[n++] = far * 1.7;
            }
        }
        this.smoke.visible = n > 0;
        this.smoke.geometry.setDrawRange(0, n);
        for (const attribute of Object.values(this.smoke.geometry.attributes)) attribute.needsUpdate = true;
    }

    // Flares. Like the aircraft they are drawn larger than life when they are far away.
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
            this.earth.at(lat, lon, alt, light.position).add(new Vector3(east, -down, -north).multiplyScalar(t));
            light.scale.setScalar(Math.max(0.6, eye.distanceTo(light.position) * 0.0025) * (0.85 + 0.3 * Math.random()));
        }
    }

    // Missiles with a trail of smoke, and bullets as short streaks of light.
    #shooting(eye) {
        for (const [name, { body, trail, dispose }] of this.#shots) {
            if (this.fleet.shots.has(name)) continue;
            this.#scene.remove(body, trail);
            dispose();
            trail.geometry.dispose();
            trail.material.dispose();
            this.#shots.delete(name);
        }
        for (const [name, { lat, lon, alt, velocity: [north, east, down], time, missile }] of this.fleet.shots) {
            let shot = this.#shots.get(name);
            if (!shot) {
                const { group: body, dispose } = missile ? buildPlane('missile') : streak(this.#rod);
                const trail = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf4f4f0, transparent: true, opacity: 0.7 }));
                trail.frustumCulled = false;
                this.#scene.add(body, trail);
                shot = { body, trail, dispose, path: [] };
                this.#shots.set(name, shot);
            }
            const { body, trail, path } = shot, t = Math.max(0, Math.min(5, (Date.now() - time) / 1000));
            this.earth.at(lat, lon, alt, body.position).add(new Vector3(east, -down, -north).multiplyScalar(t));
            body.lookAt(body.position.x + east, body.position.y - down, body.position.z - north);
            const thick = Math.max(0.08, eye.distanceTo(body.position) * 0.0012);
            if (!missile) {
                body.scale.set(thick, thick, Math.max(12, thick * 12));
                continue;
            }
            body.rotateY(Math.PI); // its nose is at -z
            body.scale.set(thick / 0.08, thick / 0.08, Math.max(1, thick * 4)); // the real one is 3 m long and 0.13 m thick
            path.push(body.position.clone());
            if (path.length > LONGEST) path.shift();
            trail.geometry.dispose();
            trail.geometry = new BufferGeometry().setFromPoints(path);
        }
    }

    // A thin line down to the ground, to judge height and place.
    #mast({ mast, group, at, ground }) {
        if (!at) return;
        const a = mast.geometry.attributes.position;
        a.array.set([...group.position.toArray(), ...this.earth.at(at.lat, at.lon, ground).toArray()]);
        a.needsUpdate = true;
        mast.visible = this.#seen.away > 600 && !this.#flat;
    }

    // The route that the first of the selected aircraft flies, or the one being marked.
    #route() {
        const marked = this.#points;
        const first = this.fleet.aircraft.get([...this.selected][0]);
        const points = marked.length ? marked.map(p => ({ ...p, alt: 0 })) : (first?.mission?.route ?? []).map(p => ({ lat: p.latitudeDeg, lon: p.longitudeDeg, alt: p.altitudeFt * 0.3048 }));
        const key = JSON.stringify(points.map(p => [p.lat, p.lon, p.alt]));
        this.route.visible = points.length > 1;
        if (key === this._route) return;
        this._route = key;
        // In steps, so that a long leg goes round the earth and not through it.
        const steps = points.flatMap((p, i) => {
            const to = points[i + 1];
            return to ? Array.from({ length: 16 }, (_, k) => ({ lat: p.lat + ((to.lat - p.lat) * k) / 16, lon: p.lon + ((to.lon - p.lon) * k) / 16, alt: p.alt + ((to.alt - p.alt) * k) / 16 })) : [p];
        });
        const flat = steps.flatMap(p => this.earth.at(p.lat, p.lon, Math.max(p.alt, this.ground.height(p.lat, p.lon) + 60)).toArray());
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
        const flat = this.#flat, close = this.#planes.size > 12 && this.#seen.away > 4000;
        for (const [name, plane] of this.#planes) {
            const who = this.fleet.find(name), i = who.instruments, on = this.selected.has(name), { label } = plane;
            let dx = 14, dy = -24;
            if (flat) {
                const symbol = symbolFor(who, { chosen: on, brief: close && !on });
                if (plane.written !== symbol.key) {
                    plane.symbol = symbol.draw();
                    label.innerHTML = plane.symbol.svg;
                }
                plane.written = symbol.key;
                [dx, dy] = [-plane.symbol.x, -plane.symbol.y];
            } else {
                const text = close && !on ? name : `${name}  ${Math.round(i.speedKt)} kt  ${Math.round(i.altitudeFt / 100) * 100} ft`;
                if (plane.written !== text) label.textContent = plane.written = text;
            }
            label.classList.toggle('symbol', flat);
            label.classList.toggle('on', on);
            label.classList.toggle('marked', !flat && this.marked === name);
            // Half of the aircraft in points of the window. Close up, the label goes above it instead of over its nose.
            const size = flat ? 0 : (plane.shape.length * plane.zoom * h) / 4 / Math.tan((this.#camera.fov / 2) * RAD) / this.#camera.position.distanceTo(plane.group.position);
            plane.screen = place(label, plane.group.position, dx, dy - 0.6 * Math.max(0, size - 14), !this.#high);
            if (plane.screen) plane.screen.size = size;
        }
        for (const { lines, label } of this.#frusta.values()) place(label, lines.position, 8, 6, lines.visible);
        for (const p of this.#points) {
            // The ground may still be loading, so look again now and then.
            if (!p.there || !(performance.now() - p.asked < 3000)) Object.assign(p, { asked: performance.now() + 500 * Math.random(), there: this.earth.at(p.lat, p.lon, this.ground.height(p.lat, p.lon)) });
            place(p.element, p.there, 0, 0, true);
        }
    }

    // Where in the window the aircraft and their labels are: [left, top, right, bottom] of each.
    get written() {
        return [...this.#planes.values()].filter(p => p.screen).map(({ screen: { x, y, size } }) => (this.#flat ? [x - 24, y - 24, x + 90, y + 24] : [x - 10, y - 30 - 0.6 * Math.max(0, size - 14), x + 150, y + 10]));
    }

    heightAt({ lat, lon }) {
        return this.ground.height(lat, lon);
    }

    // Where a point of the window meets the ground.
    groundAt(x, y) {
        const { clientWidth: w, clientHeight: h } = this.canvas;
        const at = new Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, -1).unproject(this.#camera);
        const ray = this.#flat ? new Vector3(0, 0, -1).applyQuaternion(this.#camera.quaternion) : at.clone().sub(this.#camera.position).normalize();
        // Down along the ray, each time as far as the ground would be if it were level from there on.
        for (let i = 0; i < 25; ++i) {
            const place = this.earth.place(at), above = place.alt - this.ground.height(place.lat, place.lon);
            if (Math.abs(above) < 0.5) return { lat: place.lat, lon: place.lon };
            const down = -ray.dot(new Vector3(0, 1, 0).applyQuaternion(this.earth.upright(place)));
            if (down < 0.005) return null;
            at.addScaledVector(ray, above / down);
        }
        const { lat, lon } = this.earth.place(at);
        return { lat, lon };
    }

    // Who is at this point of the window: the nearest one, or else the one whose label is there.
    #at(x, y) {
        let best = null, least = Infinity;
        for (const [name, { screen }] of this.#planes) {
            const d = screen ? Math.hypot(screen.x - x, screen.y - y) : Infinity;
            if (d < least && d < Math.max(26, screen.size)) [best, least] = [name, d];
        }
        const on = ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom;
        return best ?? [...this.#planes].find(([, { screen, label }]) => screen && on(label.getBoundingClientRect()))?.[0] ?? null;
    }

    #listen() {
        const canvas = this.canvas, look = this.#look, touching = new Map();
        let moved = 0;
        const zoom = factor => { look.away = Math.min(1e7, Math.max(18, look.away * factor)); };
        canvas.addEventListener('wheel', e => { e.preventDefault(); this.hurry(); zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.04 : 0.0012))); }, { passive: false });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        canvas.addEventListener('pointerdown', e => {
            canvas.setPointerCapture(e.pointerId);
            this.hurry();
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
            // On the map a drag moves the map; elsewhere it turns the camera, and with Shift or the right button moves it.
            if (!this.chase && (this.fromAbove || e.shiftKey || e.buttons === 2)) {
                this.#follow = null;
                const metres = (look.away * 0.83) / canvas.clientHeight, c = Math.cos(look.turn), s = Math.sin(look.turn);
                const { lat, lon, alt } = look.at, east = -(dx * c - dy * s) * metres, south = -(dx * s + dy * c) * metres;
                look.at = { lat: Math.max(-85, Math.min(85, lat - south / 111320)), lon: ((lon + east / (111320 * Math.cos(lat * RAD)) + 540) % 360) - 180, alt };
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
            const name = this.#at(e.clientX, e.clientY);
            this.chart.pick(...(name ? [] : [e.clientX, e.clientY]));
            this.onPick(name, e.ctrlKey || e.metaKey || e.shiftKey);
        };
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
    }
}

const attitude = s => new Quaternion().setFromEuler(new Euler(s.pitchDeg * RAD, -s.headingDeg * RAD, -s.rollDeg * RAD, 'YXZ'));

// Puffs of smoke: soft round dots.
function smoke() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute('size', new BufferAttribute(new Float32Array(PUFFS), 1).setUsage(DynamicDrawUsage));
    const material = new PointsMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    return points;
}
