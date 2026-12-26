// The hologram of an aircraft: lines of light that turn slowly and come apart, with what each part is doing now. What is broken is red.
import { Matrix4, Quaternion, Vector3 } from '../vendor/three.js';
import { FAILURES } from './catalog.js';
import { explodedOf } from './exploded.js';

const CYAN = [0.42, 0.9, 1], PALE = [0.75, 0.97, 1], AMBER = [1, 0.77, 0.36], RED = [1, 0.28, 0.2];
const TURN = 0.16;           // radians a second, by itself
const RISE = 1.3, WAIT = 0.5; // s that it takes to appear, and before it comes apart
// Several thin lines close together look like one that glows.
const SOFT = [[0, 0, 0.75], [1, 0, 0.22], [-1, 0, 0.22], [0, 1, 0.22], [0, -1, 0.22], [2, 2, 0.07], [-2, -2, 0.07], [2, -2, 0.07], [-2, 2, 0.07]];

const LINE = {
    vertex: `#version 300 es
        layout(location = 0) in vec3 place;
        uniform mat4 whole, model;
        uniform vec2 nudge;
        out float high; out float deep;
        void main() { vec4 p = model * vec4(place, 1.0); high = p.y; gl_Position = whole * p; deep = gl_Position.w; gl_Position.xy += nudge * gl_Position.w; }`,
    fragment: `#version 300 es
        precision highp float;
        uniform vec3 colour; uniform float strong, risen, middle, size;
        in float high; in float deep; out vec4 ink;
        void main() {
            if (high > risen) discard;
            float edge = exp(-abs(high - risen) / (0.03 * size)), fade = clamp(1.1 - (deep - middle) / (1.5 * size), 0.18, 1.0);
            vec3 light = (colour * fade + vec3(0.6, 0.9, 1.0) * edge) * strong;
            ink = vec4(light, max(light.r, max(light.g, light.b)));
        }`,
};
const FACE = {
    vertex: `#version 300 es
        layout(location = 0) in vec3 place; layout(location = 1) in vec3 side;
        uniform mat4 whole, model;
        uniform vec3 eye;
        out float high; out float rim;
        void main() { vec4 p = model * vec4(place, 1.0); high = p.y; rim = 1.0 - abs(dot(normalize(mat3(model) * side), normalize(eye - p.xyz))); gl_Position = whole * p; }`,
    fragment: `#version 300 es
        precision highp float;
        uniform vec3 colour; uniform float strong, risen;
        in float high; in float rim; out vec4 ink;
        void main() { if (high > risen) discard; vec3 light = colour * strong * (0.022 + 0.16 * rim * rim * rim); ink = vec4(light, max(light.r, max(light.g, light.b))); }`,
};

const degrees = radians => `${Math.round((radians * 180) / Math.PI)}°`;
const percent = value => `${Math.round(value * 100)} %`;

// What the labels say: [title, the parts that it is about, what it reads, the failures that make it red].
const LABELS = [
    ['Fuel', ['fuel'], a => `${Math.round(a.instruments.fuelPercent)} %   ${Math.round(a.instruments.fuelKg).toLocaleString('en')} kg`, ['fuelLeak']],
    ['Flaps', ['leftFlap', 'rightFlap'], (a, v) => degrees(v('leftFlap')), ['flapsStuck']],
    ['Ailerons', ['rightAileron', 'leftAileron'], (a, v) => `${degrees(v('leftAileron'))}   ${degrees(v('rightAileron'))}`, ['aileronsStuck', 'hydraulics']],
    ['Elevator', ['rightStabilatorStabilatorNumber2', 'leftStabilatorStabilatorNumber1'], (a, v) => degrees(v('leftStabilatorStabilatorNumber1')), ['hydraulics']],
    ['Rudder', ['rudder'], (a, v) => degrees(v('rudder')), ['rudderStuck', 'hydraulics']],
    ['Speed brake', ['speedBrake'], (a, v) => percent(Math.abs(v('speedBrake'))), []],
    ['Landing gear', ['gear'], (a, v) => (v('landingGearLeftMain') > 0.98 ? 'Down' : v('landingGearLeftMain') < 0.02 ? 'Up' : percent(v('landingGearLeftMain'))), ['gearStuck']],
    ['Wing', ['wingRight'], a => `${a.instruments.loadG.toFixed(1)} g`, ['wingDamage']],
];

export class Hologram {
    name = null;          // whose it is
    #app;
    #box;
    #canvas;
    #pen;
    #title;
    #button;
    #gl;
    #programs;
    #model = null;        // { parts, length, span } with buffers
    #begin = 0;           // when it began to appear, ms
    #apart = 0;           // how far apart it is, 0 to 1
    #wanted = null;       // whether it shall be apart, or null while nobody said so
    #look = { turn: 0.7, tilt: 0.38 };
    #spin = 0;
    #last = 0;

    constructor(app, box) {
        this.#app = app;
        this.#box = box;
        const $ = (tag, props = {}) => Object.assign(document.createElement(tag), props);
        this.#canvas = $('canvas');
        const over = $('canvas'), head = $('div', { className: 'head' }), group = $('div', { className: 'group' }), close = $('button', { textContent: 'Close', className: 'quiet' });
        this.#pen = over.getContext('2d');
        this.#title = $('h2');
        this.#button = $('button');
        this.#canvas.setAttribute('aria-label', 'Hologram of the aircraft');
        group.append(this.#button, close);
        head.append(this.#title, group);
        box.append(this.#canvas, over, head);
        this.#button.onclick = () => this.apart(!this.#goal);
        close.onclick = () => this.close();
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.name && !document.querySelector('dialog[open], #menu:not([hidden])')) this.close(); });
        let from = null;
        over.onpointerdown = e => { from = [e.clientX, e.clientY]; over.setPointerCapture(e.pointerId); };
        over.onpointermove = e => {
            if (!from) return;
            this.#look.turn += (e.clientX - from[0]) * 0.008;
            this.#look.tilt = Math.max(-1.4, Math.min(1.4, this.#look.tilt + (e.clientY - from[1]) * 0.006));
            from = [e.clientX, e.clientY];
        };
        over.onpointerup = over.onpointercancel = () => { from = null; };
    }

    get #goal() { return this.#wanted ?? performance.now() - this.#begin > (RISE + WAIT) * 1000; }

    get shown() { return this.name; }

    apart(on) {
        if (this.name && on !== this.#goal) this.#app.effects.sound('apart');
        this.#wanted = on;
    }

    async open(name) {
        const aircraft = this.#app.fleet.aircraft.get(name);
        if (!aircraft || !this.#prepare()) return false;
        this.name = name;
        this.#title.textContent = `${name}, ${aircraft.model.name}`;
        this.#box.hidden = false;
        this.#forget();
        this.#wanted = null;
        let model;
        try {
            model = await explodedOf(aircraft.model.id);
        } catch (error) {
            console.error('There is no hologram.', error);
            if (this.name === name) this.close();
            return false;
        }
        if (this.name !== name) return false;
        const { gl } = this, load = numbers => {
            const buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
            return buffer;
        };
        this.#forget();
        this.#model = { ...model, parts: model.parts.map(p => ({ ...p, lineBuffer: load(p.lines), faceBuffer: load(p.faces) })) };
        this.#begin = performance.now();
        this.#apart = 0;
        return true;
    }

    close() {
        this.name = null;
        this.#box.hidden = true;
        this.#forget();
    }

    #forget() {
        for (const p of this.#model?.parts ?? []) for (const b of [p.lineBuffer, p.faceBuffer]) this.gl.deleteBuffer(b);
        this.#model = null;
    }

    get gl() { return this.#gl; }

    #prepare() {
        if (this.#gl) return true;
        const gl = this.#canvas.getContext('webgl2', { antialias: true, alpha: true });
        if (!gl) return false;
        this.#gl = gl;
        const make = ({ vertex, fragment }) => {
            const program = gl.createProgram();
            for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
                const shader = gl.createShader(type);
                gl.shaderSource(shader, text);
                gl.compileShader(shader);
                gl.attachShader(program, shader);
            }
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
            const uniforms = {};
            for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); ++i) { const { name } = gl.getActiveUniform(program, i); uniforms[name] = gl.getUniformLocation(program, name); }
            return { program, uniforms };
        };
        this.#programs = { line: make(LINE), face: make(FACE) };
        const rings = [];
        for (const r of [0.35, 0.7, 0.72]) for (let i = 0; i < 96; ++i) for (const k of [i, i + 1]) rings.push(r * Math.cos((k * Math.PI) / 48), 0, r * Math.sin((k * Math.PI) / 48));
        for (let i = 0; i < 72; ++i) for (const r of [i % 6 ? 0.695 : 0.66, 0.72]) rings.push(r * Math.cos((i * Math.PI) / 36), 0, r * Math.sin((i * Math.PI) / 36));
        this.floor = { count: rings.length / 3, buffer: gl.createBuffer() };
        gl.bindBuffer(gl.ARRAY_BUFFER, this.floor.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rings), gl.STATIC_DRAW);
        return true;
    }

    draw(now = performance.now()) {
        if (!this.name) return;
        const aircraft = this.#app.fleet.aircraft.get(this.name);
        if (!aircraft) return this.close();
        const seconds = Math.min(0.25, (now - this.#last) / 1000), w = this.#canvas.clientWidth, h = this.#canvas.clientHeight, sharp = Math.min(2, devicePixelRatio);
        this.#last = now;
        for (const c of [this.#canvas, this.#pen.canvas]) if (c.width !== Math.round(w * sharp) || c.height !== Math.round(h * sharp)) Object.assign(c, { width: Math.round(w * sharp), height: Math.round(h * sharp) });
        const text = this.#goal ? 'Put together' : 'Take apart';
        if (this.#button.textContent !== text) this.#button.textContent = text;
        const pen = this.#pen;
        pen.setTransform(sharp, 0, 0, sharp, 0, 0);
        pen.clearRect(0, 0, w, h);
        const { gl } = this, model = this.#model;
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!model || !w || !h) return;

        this.#apart += ((this.#goal ? 1 : 0) - this.#apart) * (1 - Math.exp(-3.2 * seconds));
        this.#look.turn += TURN * seconds;
        this.#spin += (4 + 26 * aircraft.instruments.throttle) * seconds;
        const { length, span, apart } = model, size = Math.max(length, span), age = (now - this.#begin) / 1000, ease = this.#apart;
        // Close enough for what there is to see, which gets larger when it comes apart.
        const { turn, tilt } = this.#look, far = (size * (1.55 + 0.5 * ease) + 0.55 * ease * (apart.length - length)) * Math.max(1, 1.25 / (w / h));
        const eye = new Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)).multiplyScalar(far);
        const back = eye.clone().normalize(), right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
        const view = new Matrix4().makeBasis(right, up, back).setPosition(eye).invert(), f = 1 / Math.tan(0.31), near = size * 0.05, end = far + size * 3;
        const whole = new Matrix4().set((f * h) / w, 0, 0, 0, 0, f, 0, 0, 0, 0, (end + near) / (near - end), (2 * end * near) / (near - end), 0, 0, -1, 0).multiply(view);
        const risen = -0.7 * size + (1.5 * size * age) / RISE;

        const troubles = aircraft.troubles ?? [], broken = this.#broken(troubles), values = new Map((aircraft.parts ?? []).map(p => [p.part, p.value]));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        const flicker = 0.93 + 0.07 * Math.sin(now / 37) * Math.sin(now / 91), pulse = 0.65 + 0.35 * Math.sin(now / 160);
        const shared = { whole: whole.elements, eye: eye.toArray(), risen, middle: far, size };
        this.#lines(this.floor.buffer, this.floor.count, { ...shared, risen: 1e9, model: new Matrix4().makeRotationY(-turn * 0.4).scale(new Vector3(size, size, size)).setPosition(0, -0.34 * size, 0).elements, colour: CYAN, strong: 0.22 * Math.min(1, age * 2) }, w, h);
        const anchors = new Map(), one = new Vector3(1, 1, 1);
        for (const p of model.parts) {
            const at = p.pivot.clone().addScaledVector(p.away, ease), way = new Quaternion(), scale = one.clone();
            at.z -= model.middle + (apart.middle - model.middle) * ease;
            if (p.axis) way.setFromAxisAngle(p.axis, p.turn * p.move.reduce((sum, name) => sum + (values.get(name) ?? 0), 0));
            if (p.spin) way.setFromAxisAngle(new Vector3(0, 0, 1), broken.has(p.key) ? 0 : this.#spin);
            if (p.key === 'fill') {
                scale.y = Math.max(0.01, aircraft.instruments.fuelPercent / 100);
                at.y -= p.high * (1 - scale.y);
            }
            const placed = new Matrix4().compose(at, way, scale), red = broken.has(p.key) || p.move.some(m => broken.has(m));
            const colour = red ? RED : p.key === 'fill' || (p.engine && aircraft.instruments.afterburner) ? AMBER : p.move.length || p.engine || p.key === 'fuel' ? PALE : CYAN;
            const strong = flicker * (red ? 1.35 * pulse : 1), use = { ...shared, model: placed.elements, colour };
            // What the skin hides only shows once it is out.
            const inside = p.engine || ['fuel', 'fill', 'gear'].includes(p.key) ? 0.25 + 0.75 * ease : 1;
            this.#faces(p.faceBuffer, p.faces.length / 6, { ...use, strong: strong * inside * (p.key === 'fill' ? 5 : red ? 2.6 : 1) });
            if (p.lines.length) this.#lines(p.lineBuffer, p.lines.length / 3, { ...use, strong: strong * inside * (p.lines.length > 24000 ? 0.4 : 0.62) }, w, h);
            const point = p.anchor.clone().applyMatrix4(placed).applyMatrix4(whole);
            anchors.set(p.key, { x: ((point.x + 1) / 2) * w, y: ((1 - point.y) / 2) * h });
            for (const m of p.move) anchors.set(m, anchors.get(p.key));
        }
        const strong = Math.max(0, Math.min(1, (ease - 0.55) / 0.35));
        if (strong > 0) this.#labels(aircraft, anchors, broken, troubles, values, w, h, strong);
    }

    // The names of the parts that are broken.
    #broken(troubles) {
        const found = new Set();
        for (const { failure, engine } of troubles) {
            if (FAILURES[failure]?.engine) found.add(`engine${engine}`);
            else if (failure === 'aileronsStuck') found.add('leftAileron');
            else for (const [, parts, , reasons] of LABELS) if (reasons.includes(failure)) for (const p of parts) found.add(p);
        }
        return found;
    }

    #labels(aircraft, anchors, broken, troubles, values, w, h, strong) {
        const pen = this.#pen, v = name => values.get(name) ?? 0, words = [];
        const engines = [...anchors.keys()].filter(k => /^engine\d/.test(k));
        for (const [i, key] of engines.entries()) {
            const wrong = troubles.find(t => t.engine === i + 1), says = wrong && { engineFire: wrong.burning ? 'On fire' : 'Burnt out', flameOut: 'Out', engineFailure: 'Failed' }[wrong.failure];
            words.push({ title: engines.length > 1 ? `Engine ${i + 1}` : 'Engine', text: says ?? `${percent(aircraft.instruments.throttle)}${aircraft.instruments.afterburner ? '   Afterburner' : ''}`, at: anchors.get(key), red: Boolean(wrong) });
        }
        for (const [title, parts, read, reasons] of LABELS) {
            const wrong = troubles.find(t => reasons.includes(t.failure)), part = parts.find(p => anchors.has(p) && (!wrong || broken.has(p)));
            if (!part) continue;
            words.push({ title, text: `${read(aircraft, v)}${wrong ? `   ${FAILURES[wrong.failure].short}` : ''}`, at: anchors.get(part), red: Boolean(wrong) });
        }
        // Left and right of it, each beside its part, and none over another.
        words.sort((a, b) => a.at.x - b.at.x);
        const middle = Math.ceil(words.length / 2);
        pen.textBaseline = 'alphabetic';
        for (const [side, list] of [[-1, words.slice(0, middle)], [1, words.slice(middle)]]) {
            list.sort((a, b) => a.at.y - b.at.y);
            const each = Math.min(58, (h - 100) / list.length);
            let y = Math.max(76, (h - each * list.length) / 2 + 26);
            list.forEach((word, i) => {
                const low = h - 26 - (list.length - 1 - i) * each;
                y = Math.min(low, Math.max(y, word.at.y));
                const x = side < 0 ? 18 : w - 18, wide = 118, colour = word.red ? '#ff8a7d' : '#a5e4ee';
                pen.globalAlpha = strong;
                pen.strokeStyle = colour;
                pen.lineWidth = 1;
                pen.beginPath();
                pen.moveTo(x, y + 4);
                pen.lineTo(x - side * wide, y + 4);
                pen.lineTo(x - side * wide + (word.at.x - (x - side * wide)) * strong, y + 4 + (word.at.y - y - 4) * strong);
                pen.globalAlpha = 0.6 * strong;
                pen.stroke();
                pen.globalAlpha = strong;
                pen.fillStyle = colour;
                pen.beginPath();
                pen.arc(word.at.x, word.at.y, word.red ? 4 : 2.2, 0, 7);
                pen.fill();
                pen.textAlign = side < 0 ? 'left' : 'right';
                pen.font = '700 11px Manrope, system-ui, sans-serif';
                pen.fillText(word.title, x, y - 3);
                pen.fillStyle = word.red ? '#ffd0c9' : '#fff';
                pen.font = '600 12px Manrope, system-ui, sans-serif';
                pen.fillText(word.text, x, y + 18);
                y += each;
            });
        }
        pen.globalAlpha = 1;
    }

    #use({ program, uniforms }, values) {
        const { gl } = this;
        gl.useProgram(program);
        for (const [name, where] of Object.entries(uniforms)) {
            const value = values[name];
            if (value === undefined) continue;
            if (typeof value === 'number') gl.uniform1f(where, value);
            else if (value.length === 3) gl.uniform3fv(where, value);
            else if (value.length === 2) gl.uniform2fv(where, value);
            else gl.uniformMatrix4fv(where, false, value);
        }
    }

    #lines(buffer, count, values, w, h) {
        const { gl } = this, { line } = this.#programs;
        this.#use(line, values);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(0);
        gl.disableVertexAttribArray(1);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
        for (const [x, y, part] of SOFT) {
            gl.uniform2f(line.uniforms.nudge, (x * 1.4) / w, (y * 1.4) / h);
            gl.uniform1f(line.uniforms.strong, values.strong * part);
            gl.drawArrays(gl.LINES, 0, count);
        }
    }

    #faces(buffer, count, values) {
        const { gl } = this;
        this.#use(this.#programs.face, values);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.drawArrays(gl.TRIANGLES, 0, count);
    }
}
