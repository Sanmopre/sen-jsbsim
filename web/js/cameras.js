// The panel that makes the cameras of the image generator Iris: free, attached and on a gimbal, with their sensors.
// Every change goes out at once. The settings are the ones of Iris' own classes, see iris/stl.

const STRUCTS = {
    free: 'fleet.FreeCamera', attached: 'fleet.AttachedCamera', gimbal: 'fleet.GimbalCamera',
    eo: 'fleet.ElectroOptic', ir: 'fleet.Infrared',
};
const KIND = Object.fromEntries(Object.entries(STRUCTS).map(([kind, type]) => [type, kind]));
const NAMES = { free: 'Free', attached: 'Attached', gimbal: 'On a gimbal', eo: 'Daylight', ir: 'Infrared' };
export const kindOfCamera = item => KIND[item.kind.type];

const EO_STAGES = ['geometry', 'exposure', 'haze', 'turbulence', 'blur', 'depthOfField', 'distortion', 'vignetting', 'chromaticAberration',
    'veilingGlare', 'bloom', 'starburst', 'ghosts', 'blooming', 'smear', 'spectral', 'bayer', 'noise', 'fixedPattern', 'defects', 'agc',
    'response', 'quantization', 'sharpening', 'compression', 'interlacing', 'symbology'];
const IR_STAGES = ['atmosphere', 'clouds', 'optics', 'lag', 'noise', 'fixedPattern', 'drift', 'columnNoise', 'defects', 'quantization', 'agc',
    'dde', 'symbology', 'nuc', 'frameRate'];
const STAGE_WORDS = {
    agc: 'Automatic gain', dde: 'Detail enhancement', nuc: 'Shutter corrections', bayer: 'Colour filter', lag: 'Detector lag',
    geometry: 'Zoom from the lens', symbology: 'Settings on the image', smear: 'Vertical smear', defects: 'Dead pixels',
};
const words = key => STAGE_WORDS[key] ?? key.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, c => c.toUpperCase());
// What Iris does by itself: everything but the symbology.
const usual = stages => Object.fromEntries(stages.map(s => [s, s !== 'symbology']));

// Iris tells which profiles it has. These are the ones that it comes with, for as long as it is not there.
const PROFILES = ['Airborne turret (15 in)', 'Drone 3-axis gimbal', 'Ground PTZ mast', 'Naval EO director'];
const TURRET = {
    panContinuous: true, panMinDeg: -180, panMaxDeg: 180, tiltMinDeg: -90, tiltMaxDeg: 30, panRateMaxDegS: 60, tiltRateMaxDegS: 60,
    accelerationDegS2: 150, bandwidthHz: 4, stabilized: true, derotate: true, jitterUrad: 5, vibrationUrad: 120, trackNoiseUrad: 15,
    trackLatencyS: 0.033, trackLead: true, coastS: 3, onTargetDeg: 0.1, stowPanDeg: 180, stowTiltDeg: 0,
};

const FUNCTIONS = {
    GimbalAngles: 'Hold angles to the mount', GimbalAzimuthElevation: 'Hold a direction in space', GimbalTrack: 'Track an entity',
    GimbalLookAt: 'Look at a point', GimbalLookAtGround: 'Look at the ground at a place', GimbalLockPoint: 'Lock what is in the centre now',
    GimbalScan: 'Scan a sector', GimbalRates: 'Turn at a constant rate', GimbalStow: 'Stow', GimbalRelease: 'Release',
};

const lat = { min: -90, max: 90 }, lon = { min: -180, max: 180 }, positive = { min: 0 }, half = { min: -180, max: 180 }, quarter = { min: -90, max: 90 };

export class CameraPanel {
    #app; #box; #picked = null; #draft = null; #sent = Promise.resolve(); #busy = 0; #open = new Set(['Where', 'What it does', 'Steer', 'Lens']);
    #edges = new Set(); // cameras whose field of view is edited edge by edge
    #form; #says; #list; #sensors; #iris; #targets; #stick = null;

    constructor(app, box) {
        this.#app = app;
        this.#box = box;
        const { fleet } = app;
        const button = (text, run) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.onclick = run;
            return b;
        };
        const row = (label, ...buttons) => {
            const div = element('div', 'row');
            div.append(element('span', 'note', label), ...buttons);
            return div;
        };
        this.#iris = element('p', 'note');
        this.#list = element('ul');
        this.#sensors = element('ul');
        this.#form = element('form');
        this.#form.onsubmit = e => e.preventDefault();
        this.#says = element('p', 'says');
        this.#says.setAttribute('role', 'status');
        const targets = element('datalist');
        targets.id = 'entities';
        box.append(
            this.#iris, this.#list,
            row('New camera', button('Free', () => this.create('free')), button('Attached', () => this.create('attached')), button('Gimbal', () => this.create('gimbal'))),
            this.#sensors,
            row('New sensor', button('Daylight', () => this.create('eo')), button('Infrared', () => this.create('ir'))),
            this.#says, this.#form, targets, button('Copy for the configuration', () => this.#export()),
        );
        this.#iris.id = 'iris_link';
        this.#list.id = 'camera_list';
        this.#sensors.id = 'sensor_list';
        box.lastChild.id = 'camera_copy';
        this.#targets = targets;
        fleet.addEventListener('cameras', () => this.refresh());
        // Not the form: it would show the old settings if this comes between the answer to a change and the change itself.
        fleet.addEventListener('iris', () => this.#showLists());
        fleet.addEventListener('feedback', ({ detail }) => { this.#showLists(); if (detail === this.#picked) this.#showFeedback(); });
    }

    get #fleet() { return this.#app.fleet; }
    get picked() { return this.#picked; }
    set shown(on) {
        this.#box.parentElement.hidden = !on;
        this.#app.world.cameras = on;
        if (on) this.refresh();
        else this.#preview(false);
    }
    get shown() { return !this.#box.parentElement.hidden; }

    // ---- making and changing ----

    create(kind, name = this.#free(kind === 'eo' || kind === 'ir' ? kind : 'camera')) {
        const { world } = this.#app, entity = this.#someone();
        const zero = { x: 0, y: 0, z: 0 }, level = { yaw: 0, pitch: 0, roll: 0 };
        const made = {
            free: () => ({ position: this.#hereabouts(), orientation: level }),
            attached: () => ({ entity, situation: { position: { ...zero, ...world.seat(entity, 'Behind') }, orientation: { ...level, pitch: -8 } } }),
            gimbal: () => ({
                entity, position: { ...zero, ...world.seat(entity, 'Belly') }, profile: '', configuration: null,
                function: { type: 'iris.GimbalAngles', value: { pan: 0, tilt: -10 } },
            }),
            eo: () => ({
                focalLengthMm: 0, horizontalFovDeg: 30, focusDistanceM: 0, gainMode: 'automatic', manualGainDb: 0, exposureTimeS: 0,
                exposureCompensationEv: 0, visibilityKm: 23, turbulence: 0, stages: null,
            }),
            ir: () => ({
                gainMode: 'automatic', manualGain: 0, manualLevel: 0.5, palette: 'whiteHot', blackHot: false, display: 'sensor',
                temperatureMinC: 0, temperatureMaxC: 0, visibilityKm: 0, stages: null,
            }),
        }[kind]();
        const item = { name, kind: { type: STRUCTS[kind], value: made } };
        if (kind !== 'eo' && kind !== 'ir') Object.assign(item, { fov: null, clip: null, mirror: 'none', sensorObject: '' });
        this.#picked = name;
        this.#draft = item;
        this.#render();
        this.#send();
        return name;
    }

    #free(stem) {
        let n = 1;
        while (this.#fleet.cameras.has(`${stem}_${n}`) || this.#fleet.sensors.has(`${stem}_${n}`)) ++n;
        return `${stem}_${n}`;
    }

    // The entity that is most likely meant: a selected aircraft, or the contact that was picked last.
    #someone() {
        return this.#app.names()[0] ?? (this.#app.target || [...this.#fleet.aircraft.keys()][0] || '');
    }

    #hereabouts() {
        const { world } = this.#app;
        if (!world.plane) return { lat: 0, lon: 0, alt: 1000 };
        const at = world.centre;
        return { ...at, alt: Math.round(world.heightAt(at) + 50) };
    }

    #item(name = this.#picked) {
        return this.#fleet.cameras.get(name) ?? this.#fleet.sensors.get(name);
    }

    // Sends what is in the form. One after the other, so that the last change also arrives last.
    #send(item = this.#draft) {
        const copy = structuredClone(item), sensor = !('sensorObject' in copy);
        ++this.#busy;
        return (this.#sent = this.#sent.then(async () => {
            try {
                const reply = await (sensor ? this.#fleet.setSensor(copy) : this.#fleet.setCamera(copy));
                this.#say(reply.accepted ? '' : reply.message);
                return reply.accepted;
            } catch (error) {
                this.#say(error.message);
                return false;
            } finally {
                --this.#busy;
            }
        }));
    }

    #say(text) { this.#says.textContent = text ?? ''; }

    async #remove() {
        const name = this.#picked;
        await this.#sent;
        const reply = await (this.#fleet.cameras.has(name) ? this.#fleet.removeCamera(name) : this.#fleet.removeSensor(name));
        this.#say(reply.accepted ? '' : reply.message);
    }

    // The name is what Iris knows it by, so a new name means a new object.
    async #rename(name) {
        const old = this.#picked, draft = { ...structuredClone(this.#draft), name };
        if (this.#item(name)) return this.#say(`There already is something called ${name}.`), this.#render();
        if (!await this.#send(draft)) return this.#render();
        const sensor = this.#fleet.sensors.has(old);
        if (sensor) {
            for (const camera of this.#fleet.cameras.values())
                if (camera.sensorObject === old) await this.#send({ ...camera, sensorObject: name });
            await this.#fleet.removeSensor(old);
        } else {
            await this.#fleet.removeCamera(old);
        }
        if (this.#edges.delete(old)) this.#edges.add(name);
        this.pick(name);
    }

    pick(name) {
        this.#preview(false);
        this.#picked = name;
        this.#draft = structuredClone(this.#item(name) ?? null);
        this.#say('');
        this.refresh(true);
    }

    // ---- showing ----

    refresh(anew = false) {
        if (!this.shown) return;
        this.#showLists();
        const now = this.#item();
        if (this.#busy) return;
        if (!now) {
            if (this.#picked) this.#preview(false);
            this.#picked = this.#draft = null;
            this.#form.replaceChildren();
        } else if (anew || !same(now, this.#draft)) {
            this.#draft = structuredClone(now);
            this.#render();
        }
    }

    #showLists() {
        if (!this.shown) return;
        const { iris } = this.#fleet;
        this.#iris.textContent = !iris ? 'Iris is not here. The cameras wait for it. It finds them when ether is on in config/fleet.yaml.'
            : /^1\./.test(iris.interfaceVersion) ? `Iris is here. Cameras that it shows: ${iris.availableCameras.length}.`
                : `Iris is here, but with interface ${iris.interfaceVersion || 'before 1.0'}. This was made for 1.x.`;
        const names = new Set([...this.#fleet.aircraft.keys(), ...this.#fleet.others.map(c => c.name), ...(iris?.availableEntities ?? []).map(e => e.entity)]);
        const key = [...names].join();
        if (this.#targets.dataset.key !== key) {
            this.#targets.dataset.key = key;
            this.#targets.replaceChildren(...[...names].map(n => new Option(n, n)));
        }
        const fill = (list, items, about) => {
            const wanted = [...items.values()];
            while (list.children.length > wanted.length) list.lastChild.remove();
            wanted.forEach((item, i) => {
                let row = list.children[i]?.firstChild;
                if (!row) {
                    const li = element('li');
                    row = element('button');
                    row.type = 'button';
                    row.append(element('b'), element('span', 'num'), element('small'));
                    row.onclick = () => this.pick(row.dataset.name);
                    li.append(row);
                    list.append(li);
                }
                row.dataset.name = item.name;
                row.setAttribute('aria-pressed', item.name === this.#picked);
                [item.name, NAMES[kindOfCamera(item)], about(item)].forEach((text, k) => {
                    if (row.children[k].textContent !== text) row.children[k].textContent = text;
                });
            });
        };
        fill(this.#list, this.#fleet.cameras, camera => {
            const { entity } = camera.kind.value, status = this.#fleet.feedback.get(camera.name)?.status;
            const where = [entity && `on ${entity}`, camera.sensorObject && `through ${camera.sensorObject}`].filter(Boolean).join(', ');
            return [where, status === undefined ? '' : status || 'shown by Iris'].filter(Boolean).join(': ') || 'still';
        });
        fill(this.#sensors, this.#fleet.sensors, sensor => {
            const users = [...this.#fleet.cameras.values()].filter(c => c.sensorObject === sensor.name).map(c => c.name);
            return users.length ? `for ${users.join(', ')}` : 'not used by any camera';
        });
    }

    #render() {
        this.#stick?.();
        const kind = kindOfCamera(this.#draft), sensor = kind === 'eo' || kind === 'ir';
        const head = element('div', 'row');
        const name = this.#text('Name', () => this.#draft.name, v => this.#rename(v), { pattern: '[A-Za-z][A-Za-z0-9_]*', title: 'Letters, digits and _, starting with a letter', own: true });
        const remove = element('button', 'quiet', 'Remove');
        remove.type = 'button';
        remove.onclick = () => this.#remove();
        head.append(name);
        if (!sensor) {
            const look = element('button', 'preview', 'Look through');
            look.type = 'button';
            look.setAttribute('aria-pressed', this.#app.world.through === this.#picked);
            look.onclick = () => this.#preview(this.#app.world.through !== this.#picked);
            head.append(look);
        }
        head.append(remove);
        const parts = { free: () => this.#freeForm(), attached: () => this.#attachedForm(), gimbal: () => this.#gimbalForm(), eo: () => this.#eoForm(), ir: () => this.#irForm() }[kind]();
        this.#form.replaceChildren(head, ...parts, ...(sensor ? [] : this.#imageForm()), this.#section('What Iris says', element('dl', 'feedback')));
        this.#showFeedback();
    }

    #preview(on) {
        const { world } = this.#app;
        if (on) world.through = this.#picked;
        else if (world.through) world.through = null;
        this.#form.querySelector('.preview')?.setAttribute('aria-pressed', on);
    }

    // ---- the parts of a form ----

    #section(title, ...contents) {
        const details = element('details'), summary = element('summary', '', title);
        const keep = open => { if (open) this.#open.add(title); else this.#open.delete(title); };
        details.append(summary, ...contents);
        details.open = this.#open.has(title);
        // The browser tells of the toggle a little later, and by then the form may have been drawn again, with the section closed.
        summary.onclick = () => keep(!details.open);
        details.ontoggle = () => keep(details.open);
        return details;
    }

    #label(text, input) {
        const label = element('label', '', text);
        input.setAttribute('aria-label', text); // without the options of a list
        label.append(input);
        return label;
    }

    // After a change: send it, and draw the form again if other fields come with it.
    #changed(again) {
        if (again) this.#render();
        this.#send();
    }

    #text(text, get, set, { own = false, ...attributes } = {}) {
        const input = Object.assign(element('input'), { value: get(), autocomplete: 'off', required: own });
        for (const [key, value] of Object.entries(attributes)) input.setAttribute(key, value);
        input.onchange = () => {
            if (!input.reportValidity()) return;
            set(input.value.trim());
            if (!own) this.#changed();
        };
        return this.#label(text, input);
    }

    #entity(text, object, key = 'entity') {
        return this.#text(text, () => object[key], v => { object[key] = v; }, { list: 'entities', placeholder: 'name or marking' });
    }

    #number(text, object, key, { again = false, ...limits } = {}) {
        const input = Object.assign(element('input'), { type: 'number', step: 'any', required: true, ...limits, value: Number(object[key].toFixed(7)) });
        input.onchange = () => {
            if (!input.reportValidity()) return;
            object[key] = Number(input.value);
            this.#changed(again);
        };
        return this.#label(text, input);
    }

    #choice(text, get, set, options, again = false) {
        const select = element('select');
        select.append(...Object.entries(options).map(([value, name]) => new Option(name, value)));
        select.value = get();
        select.onchange = () => { set(select.value); this.#changed(again); };
        return this.#label(text, select);
    }

    #check(text, object, key, again = false) {
        const input = Object.assign(element('input'), { type: 'checkbox', checked: object[key] });
        input.onchange = () => { object[key] = input.checked; this.#changed(again); };
        const label = element('label', 'check');
        label.append(input, text);
        return label;
    }

    #button(text, run) {
        const button = element('button', '', text);
        button.type = 'button';
        button.onclick = run;
        return button;
    }

    // Lets the user click on the ground once.
    #place(text, set) {
        this.#app.place(text, ([at]) => {
            this.#app.stopPlacing();
            set({ ...at, alt: this.#app.world.heightAt(at) });
            this.#changed(true);
        });
    }

    #orientation(o) {
        return row(this.#number('Yaw, °', o, 'yaw', half), this.#number('Pitch, °', o, 'pitch', quarter), this.#number('Roll, °', o, 'roll', half));
    }

    #offset(p) {
        return row(this.#number('Forward, m', p, 'x'), this.#number('Right, m', p, 'y'), this.#number('Up, m', p, 'z'));
    }

    // ---- cameras ----

    #freeForm() {
        const { position: p, orientation: o } = this.#draft.kind.value;
        return [this.#section('Where',
            row(this.#number('Latitude, °', p, 'lat', lat), this.#number('Longitude, °', p, 'lon', lon), this.#number('Altitude, m', p, 'alt')),
            this.#orientation(o),
            row(
                this.#button('Put it on the ground', () => this.#place('Click where the camera should stand. It is put 10 m above the ground.', at => Object.assign(p, at, { alt: Math.round(at.alt + 10) }))),
                this.#button('Take this view', () => {
                    this.#preview(false);
                    const { yaw, pitch, ...at } = this.#app.world.eye;
                    Object.assign(p, { ...at, alt: Math.round(at.alt) });
                    Object.assign(o, { yaw: Math.round(yaw * 10) / 10, pitch: Math.round(pitch * 10) / 10, roll: 0 });
                    this.#changed(true);
                }),
            ),
        )];
    }

    #attachedForm() {
        const value = this.#draft.kind.value, { position: p, orientation: o } = value.situation;
        const seats = element('div', 'row');
        const angles = { Cockpit: [0, 0], Behind: [0, -8], Belly: [0, -20], 'Left wing': [70, 0], Tail: [0, -5] };
        for (const [seat, [yaw, pitch]] of Object.entries(angles)) {
            seats.append(this.#button(seat, () => {
                Object.assign(p, this.#app.world.seat(value.entity, seat));
                Object.assign(o, { yaw, pitch, roll: 0 });
                this.#changed(true);
            }));
        }
        return [this.#section('Where', this.#entity('Attached to', value), this.#offset(p), this.#orientation(o), seats)];
    }

    #gimbalForm() {
        const value = this.#draft.kind.value, profiles = this.#fleet.feedback.get(this.#picked)?.gimbal?.availableProfiles ?? PROFILES;
        const known = Object.fromEntries([...new Set([...profiles, value.profile].filter(Boolean))].map(p => [p, p]));
        const mechanics = [
            this.#choice('Profile', () => value.profile, v => { value.profile = v; }, { '': 'The one that Iris uses by itself', ...known }),
            this.#choice('Settings', () => (value.configuration ? 'own' : ''), v => {
                // The profile's own numbers to start from, if Iris has told them.
                value.configuration = v ? { ...(this.#fleet.feedback.get(this.#picked)?.gimbal?.configuration ?? TURRET) } : null;
            }, { '': 'Those of the profile', own: 'My own' }, true),
        ];
        if (value.configuration) {
            const c = value.configuration, n = (text, key, limits = positive) => this.#number(text, c, key, limits);
            mechanics.push(
                this.#check('Turns round and round', c, 'panContinuous', true),
                ...(c.panContinuous ? [] : [row(n('Left limit, °', 'panMinDeg', half), n('Right limit, °', 'panMaxDeg', half))]),
                row(n('Lower limit, °', 'tiltMinDeg', half), n('Upper limit, °', 'tiltMaxDeg', half)),
                row(n('Pan rate, °/s', 'panRateMaxDegS'), n('Tilt rate, °/s', 'tiltRateMaxDegS')),
                row(n('Acceleration, °/s²', 'accelerationDegS2'), n('Bandwidth, Hz', 'bandwidthHz')),
                row(this.#check('Stabilised', c, 'stabilized'), this.#check('Horizon stays level', c, 'derotate')),
                row(n('Jitter, µrad', 'jitterUrad'), n('Vibration, µrad', 'vibrationUrad')),
                row(n('Tracker noise, µrad', 'trackNoiseUrad'), n('Tracker delay, s', 'trackLatencyS')),
                this.#check('The tracker looks ahead', c, 'trackLead'),
                row(n('Goes on without target, s', 'coastS'), n('On target within, °', 'onTargetDeg', { min: 0, max: 180 })),
                row(n('Stowed pan, °', 'stowPanDeg', half), n('Stowed tilt, °', 'stowTiltDeg', half)),
            );
        }
        return [
            this.#section('Where', this.#entity('Carried by', value), this.#offset(value.position)),
            this.#section('What it does', ...this.#functionForm(value)),
            this.#section('Steer', ...this.#stickForm()),
            this.#section('Mechanics', ...mechanics),
        ];
    }

    #functionForm(value) {
        const type = value.function.type.replace('iris.', ''), v = value.function.value;
        const fresh = {
            GimbalAngles: () => ({ pan: 0, tilt: 0 }), GimbalAzimuthElevation: () => ({ azimuth: 0, elevation: 0 }),
            GimbalTrack: () => ({ entity: [this.#app.target, ...this.#fleet.aircraft.keys()].find(n => n && n !== value.entity) ?? '' }),
            GimbalLookAt: () => ({ position: this.#hereabouts() }), GimbalLookAtGround: () => { const { lat, lon } = this.#hereabouts(); return { lat, lon }; },
            GimbalScan: () => ({ centerAzimuth: 0, width: 90, elevation: -5, bars: 2, barSpacing: 5, rate: 20 }), GimbalRates: () => ({ pan: 10, tilt: 0 }),
        };
        const n = (text, key, limits) => this.#number(text, v, key, limits);
        const fields = {
            GimbalAngles: () => [row(n('Pan, °', 'pan', half), n('Tilt, °', 'tilt', half))],
            GimbalAzimuthElevation: () => [row(n('Azimuth, °', 'azimuth', half), n('Elevation, °', 'elevation', quarter))],
            GimbalTrack: () => [this.#entity('Entity', v)],
            GimbalLookAt: () => [
                row(this.#number('Latitude, °', v.position, 'lat', lat), this.#number('Longitude, °', v.position, 'lon', lon), this.#number('Altitude, m', v.position, 'alt')),
                this.#button('Click on the ground', () => this.#place('Click on what the camera should look at.', at => Object.assign(v.position, at))),
            ],
            GimbalLookAtGround: () => [
                row(n('Latitude, °', 'lat', lat), n('Longitude, °', 'lon', lon)),
                this.#button('Click on the ground', () => this.#place('Click on what the camera should look at.', at => Object.assign(v, { lat: at.lat, lon: at.lon }))),
            ],
            GimbalLockPoint: () => [element('p', 'note', 'Holds the point of the ground in the centre of the image. After steering it locks the new one.')],
            GimbalScan: () => [
                row(n('Centre, °', 'centerAzimuth', half), n('Width, °', 'width', { min: 0, max: 360 }), n('Rate, °/s', 'rate', { min: 0.1 })),
                row(n('Elevation, °', 'elevation', quarter), n('Bars', 'bars', { min: 1, step: 1 }), n('Bar spacing, °', 'barSpacing')),
            ],
            GimbalRates: () => [row(n('Pan, °/s', 'pan'), n('Tilt, °/s', 'tilt'))],
            GimbalStow: () => [], GimbalRelease: () => [element('p', 'note', 'The motors are off and the camera looks along the mount.')],
        };
        return [
            this.#choice('Function', () => type, t => { value.function = { type: `iris.${t}`, value: fresh[t]?.() ?? {} }; }, FUNCTIONS, true),
            ...fields[type](),
        ];
    }

    // A stick to drag. While it is held it is sent again and again: the fleet lets go of it by itself if this page is gone.
    #stickForm() {
        const pad = element('div', 'stick'), knob = element('i'), name = this.#picked;
        pad.append(knob);
        pad.tabIndex = 0;
        pad.setAttribute('role', 'application');
        pad.setAttribute('aria-label', 'Steer the gimbal: drag, or use the arrow keys');
        let x = 0, y = 0, timer = null;
        const send = () => this.#fleet.steer(name, x, y).then(r => { if (!r.accepted) this.#say(r.message); }, error => this.#say(error.message));
        const show = () => { knob.style.translate = `${x * 42}px ${-y * 42}px`; };
        const hold = (toX, toY) => {
            [x, y] = [toX, toY].map(v => Math.max(-1, Math.min(1, v)));
            show();
            if (timer) return;
            send();
            timer = setInterval(send, 100);
        };
        const release = () => {
            if (!timer) return;
            clearInterval(timer);
            timer = null;
            x = y = 0;
            show();
            send();
        };
        const point = e => {
            const box = pad.getBoundingClientRect();
            hold(((e.clientX - box.left) / box.width) * 2.6 - 1.3, 1.3 - ((e.clientY - box.top) / box.height) * 2.6);
        };
        pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); point(e); };
        pad.onpointermove = e => { if (pad.hasPointerCapture(e.pointerId)) point(e); };
        pad.onpointerup = pad.onpointercancel = pad.onblur = release;
        const keys = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, 0.5], ArrowDown: [0, -0.5] };
        pad.onkeydown = e => { if (keys[e.key]) { e.preventDefault(); hold(...keys[e.key]); } };
        pad.onkeyup = e => { if (keys[e.key]) release(); };
        this.#stick = release;
        return [pad, element('p', 'note', 'Drag to turn the camera. When you let go it does its function again.')];
    }

    #imageForm() {
        const d = this.#draft, f = d.fov;
        const mode = !f ? 'auto' : this.#edges.has(d.name) || f.left !== -f.right || f.bottom !== -f.top ? 'edges' : 'size';
        const size = f && { width: 2 * f.right, height: 2 * f.top };
        const sized = (text, key, set) => {
            const label = this.#number(text, size, key, { min: 0.01, max: 178 }), input = label.querySelector('input'), send = input.onchange;
            input.onchange = () => { if (input.checkValidity()) set(Number(input.value) / 2); send(); };
            return label;
        };
        const sensors = Object.fromEntries([...this.#fleet.sensors.values()].map(s => [s.name, `${s.name} (${NAMES[kindOfCamera(s)].toLowerCase()})`]));
        if (d.sensorObject && !sensors[d.sensorObject]) sensors[d.sensorObject] = d.sensorObject;
        return [this.#section('Image',
            this.#choice('Sensor', () => d.sensorObject, v => { d.sensorObject = v; }, { '': 'None, a plain image', ...sensors }),
            this.#choice('Field of view', () => mode, v => {
                if (v === 'edges') this.#edges.add(d.name); else this.#edges.delete(d.name);
                if (v === 'auto') d.fov = null;
                else if (!f) d.fov = { left: -30, right: 30, top: 17.5, bottom: -17.5 };
                else if (v === 'size') d.fov = { left: -(f.right - f.left) / 2, right: (f.right - f.left) / 2, top: (f.top - f.bottom) / 2, bottom: -(f.top - f.bottom) / 2 };
            }, { auto: 'That of the sensor, or of Iris', size: 'Width and height', edges: 'Each edge' }, true),
            ...(mode === 'size' ? [row(sized('Width, °', 'width', a => Object.assign(f, { left: -a, right: a })), sized('Height, °', 'height', a => Object.assign(f, { bottom: -a, top: a })))] : []),
            ...(mode === 'edges' ? [
                row(this.#number('Left, °', f, 'left', quarter), this.#number('Right, °', f, 'right', quarter)),
                row(this.#number('Bottom, °', f, 'bottom', quarter), this.#number('Top, °', f, 'top', quarter)),
            ] : []),
            this.#choice('Mirror', () => d.mirror, v => { d.mirror = v; }, { none: 'No', horizontal: 'Left to right', vertical: 'Top to bottom', horizontalAndVertical: 'Both' }),
            this.#choice('Nearest and furthest', () => (d.clip ? 'own' : ''), v => { d.clip = v ? { near: 0.5, far: 100000 } : null; }, { '': 'Chosen by Iris', own: 'My own' }, true),
            ...(d.clip ? [row(this.#number('Near, m', d.clip, 'near', { min: 0.01 }), this.#number('Far, m', d.clip, 'far', { min: 0.02 }))] : []),
        )];
    }

    // ---- sensors ----

    #eoForm() {
        const s = this.#draft.kind.value, n = (text, key, limits = positive) => this.#number(text, s, key, limits);
        const zoom = s.focalLengthMm > 0 ? 'mm' : 'deg';
        return [
            this.#section('Lens',
                this.#choice('Zoom by', () => zoom, v => Object.assign(s, v === 'mm' ? { focalLengthMm: 50, horizontalFovDeg: 0 } : { focalLengthMm: 0, horizontalFovDeg: 30 }), { deg: 'Field of view', mm: 'Focal length' }, true),
                row(zoom === 'mm' ? n('Focal length, mm', 'focalLengthMm', { min: 0.1 }) : n('Field of view, °', 'horizontalFovDeg', { min: 0, max: 180 }), n('Focus, m (0: by itself)', 'focusDistanceM')),
                element('p', 'note', 'A camera that has its own field of view does not zoom with the sensor.')),
            this.#section('Exposure',
                this.#choice('Gain', () => s.gainMode, v => { s.gainMode = v; }, { automatic: 'Automatic', manual: 'By hand' }, true),
                s.gainMode === 'manual' ? row(n('Gain, dB', 'manualGainDb', { min: 0, max: 48 }), n('Exposure, s (0: 2 ms)', 'exposureTimeS')) : n('Brighter, EV', 'exposureCompensationEv', { min: -3, max: 3 })),
            this.#section('Air', row(n('Visibility, km (0: clear)', 'visibilityKm'), n('Turbulence, 0 to 3', 'turbulence', { min: 0, max: 3 }))),
            this.#stagesForm(s, EO_STAGES),
        ];
    }

    #irForm() {
        const s = this.#draft.kind.value, n = (text, key, limits = positive) => this.#number(text, s, key, limits);
        const cold = { min: -273.15 };
        return [
            this.#section('Image of the sensor',
                this.#choice('Shows', () => s.display, v => { s.display = v; }, { sensor: 'What the sensor sees', temperature: 'Temperatures', emissivity: 'Emissivity' }, true),
                ...(s.display === 'temperature' ? [row(n('Coldest, °C', 'temperatureMinC', cold), n('Hottest, °C', 'temperatureMaxC', cold)), element('p', 'note', 'Both 0: from -10 to 60 °C.')] : []),
                this.#choice('Colours', () => s.palette, v => { s.palette = v; }, { whiteHot: 'Grey', ironbow: 'Ironbow', rainbow: 'Rainbow', green: 'Green' }, true),
                ...(s.palette === 'whiteHot' ? [this.#check('Hot is black', s, 'blackHot')] : [])),
            this.#section('Exposure',
                this.#choice('Gain', () => s.gainMode, v => { s.gainMode = v; }, { automatic: 'Automatic', manual: 'By hand' }, true),
                ...(s.gainMode === 'manual' ? [row(n('Gain (0: 4)', 'manualGain'), n('Level, 0 to 1', 'manualLevel', { min: 0, max: 1 }))] : [])),
            this.#section('Air', n('Visibility, km (0: that of the scene)', 'visibilityKm')),
            this.#stagesForm(s, IR_STAGES),
        ];
    }

    #stagesForm(sensor, names) {
        const boxes = element('div', 'stages'), buttons = element('div', 'row');
        if (sensor.stages) {
            boxes.append(...names.map(name => this.#check(words(name), sensor.stages, name)));
            const all = on => this.#button(on ? 'All on' : 'All off', () => { for (const name of names) sensor.stages[name] = on; this.#changed(true); });
            buttons.append(all(true), all(false));
        }
        return this.#section('Stages of the image',
            this.#choice('Stages', () => (sensor.stages ? 'own' : ''), v => { sensor.stages = v ? usual(names) : null; }, { '': 'As Iris has them', own: 'My own choice' }, true), boxes, buttons);
    }

    // ---- what comes back ----

    #showFeedback() {
        const list = this.#form.querySelector('.feedback');
        if (!list) return;
        const f = this.#fleet.feedback.get(this.#picked), lines = {};
        const deg = v => `${v.toFixed(1)}°`;
        if (!f) lines.State = this.#fleet.sensors.has(this.#picked) ? 'See the cameras that use it' : 'Nothing yet';
        else {
            lines.State = f.status || 'Shown';
            if (f.electroOptic) {
                const { status: s, focalLengthMinMm: least, focalLengthMaxMm: most } = f.electroOptic;
                Object.assign(lines, {
                    Lens: `${least.toFixed(1)} to ${most.toFixed(0)} mm`, 'Field of view': `${deg(s.horizontalFovDeg)} × ${deg(s.verticalFovDeg)}`, Focus: `${s.focusDistanceM.toFixed(0)} m`,
                    Exposure: `${(s.exposureTimeS * 1000).toFixed(2)} ms, f/${s.fNumber.toFixed(1)}, ${s.gainDb.toFixed(1)} dB`,
                });
            }
            if (f.infrared) {
                const s = f.infrared.status;
                Object.assign(lines, {
                    'Field of view': `${deg(s.horizontalFovDeg)} × ${deg(s.verticalFovDeg)}`, Span: `${s.spanMinC.toFixed(1)} to ${s.spanMaxC.toFixed(1)} °C`, Air: `${s.airC.toFixed(1)} °C`,
                    Correction: s.nuc ? 'under way' : `${s.nucCount} so far`,
                });
            }
            if (f.gimbal) {
                const { status: s, profile, target, error } = f.gimbal;
                Object.assign(lines, {
                    Profile: profile, Gimbal: words(s.mode) + (s.mode === 'track' ? ` ${target}: ${s.trackState}` : ''), ...(error && { Problem: error }),
                    'Pan, tilt': `${deg(s.panDeg)}, ${deg(s.tiltDeg)}${s.atLimit ? ', at its limit' : ''}`, 'Looks at': `${deg(s.azimuthDeg)}, ${deg(s.elevationDeg)}`,
                    'Off by': `${s.errorDeg.toFixed(2)}°${s.onTarget ? ', on target' : ''}`,
                    ...(s.point && { Point: `${s.point.lat.toFixed(5)}, ${s.point.lon.toFixed(5)}, ${(s.slantRangeM / 1000).toFixed(2)} km away` }),
                });
            }
        }
        list.replaceChildren(...Object.entries(lines).flatMap(([name, text]) => [element('dt', '', name), element('dd', '', text)]));
    }

    // sen reads JSON as well, but in the configuration what is not set has to be left out.
    #export() {
        const lines = items => [...items.values()].map(i => `\n          - ${JSON.stringify(i, (_, v) => (v === null ? undefined : v))}`).join('') || ' []';
        const dialog = document.getElementById('camera_export'), text = dialog.querySelector('textarea');
        text.value = `        startSensors:${lines(this.#fleet.sensors)}\n        startCameras:${lines(this.#fleet.cameras)}\n`;
        dialog.showModal();
        text.select();
        navigator.clipboard?.writeText(text.value).catch(() => {});
    }
}

function element(tag, className = '', text = '') {
    const e = document.createElement(tag);
    if (className) e.className = className;
    e.textContent = text;
    return e;
}

function row(...contents) {
    const div = element('div', 'row');
    div.append(...contents);
    return div;
}

// Whether both say the same. Some numbers come back with fewer digits than they were sent with, and what has no fields as null.
function same(a, b) {
    if (isEmpty(a) && isEmpty(b)) return true;
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => same(a[k], b[k]));
}

function isEmpty(value) {
    return value === null || (typeof value === 'object' && !Object.keys(value).length);
}
