// Small live pictures of aircraft, as from a camera with a long lens: one of whoever is chosen, one of whoever the last event was about.
const FACTS = 250;            // ms between two readings of the numbers in a picture
const EVERY = 80;             // ms between two pictures, in turns
const STAY = 9000;            // ms that a window stays with somebody before it looks for somebody else by itself
const WIDE = 272, HIGH = 153; // px
const NOISE = 420;            // ms of a cut

const two = n => String(n).padStart(2, '0');

export class Lives {
    #app;
    #box;
    #windows;
    #last = 0;
    #turn = 0;
    #noise;
    #event = null; // whom the last event was about: { name, time }

    constructor(app, box) {
        this.#app = app;
        this.#box = box;
        this.#windows = [false, true].map((heat, i) => this.#make(heat, i));
        this.#noise = document.createElement('canvas');
        Object.assign(this.#noise, { width: 160, height: 90 });
        const pen = this.#noise.getContext('2d'), image = pen.createImageData(160, 90);
        for (let k = 0; k < image.data.length; k += 4) image.data.set([0, 0, 0, 255].fill(Math.random() ** 2 * 255, 0, 3), k);
        pen.putImageData(image, 0, 0);
    }

    #make(heat, i) {
        const element = document.createElement('div'), canvas = document.createElement('canvas'), bar = document.createElement('div');
        const name = document.createElement('b'), look = document.createElement('button'), close = document.createElement('button'), sharp = Math.min(2, devicePixelRatio);
        element.className = 'live';
        Object.assign(canvas, { width: WIDE * sharp, height: HIGH * sharp, title: 'Look at it' });
        canvas.setAttribute('aria-label', `Live picture ${i + 1}`);
        const one = { element, canvas, pen: canvas.getContext('2d'), name: '', shown: null, heat, since: -Infinity, pinned: false, facts: [], read: 0, closed: false };
        const showLook = () => { look.textContent = one.heat ? 'IR' : 'TV'; look.title = one.heat ? 'Infrared. Press for black and white' : 'Black and white. Press for infrared'; };
        look.onclick = () => { one.heat = !one.heat; showLook(); };
        close.textContent = '✕';
        close.setAttribute('aria-label', `Close live picture ${i + 1}`);
        close.onclick = () => { one.closed = true; };
        canvas.onclick = () => { if (one.name) this.#app.effects.lock(one.name); };
        showLook();
        bar.append(name, look, close);
        element.append(canvas, bar);
        one.label = name;
        this.#box.append(element);
        return one;
    }

    // Puts somebody into a window, where it stays.
    watch(name) {
        const one = this.#windows.find(w => w.name === name) ?? this.#windows[1];
        Object.assign(one, { closed: false, pinned: true });
        this.#cut(one, name);
    }

    // Opens the windows that were closed.
    open() {
        for (const one of this.#windows) one.closed = false;
    }

    happened(name) {
        if (this.#app.fleet.find(name)) this.#event = { name, time: performance.now() };
    }

    #cut(one, name) {
        if (one.name === name) return;
        Object.assign(one, { name, since: performance.now(), read: 0 });
        one.label.textContent = name;
        one.label.dataset.team = this.#app.fleet.find(name)?.team ?? 'neutral';
    }

    // Who is worth a look.
    #choose(now) {
        const { fleet, selected, target } = this.#app, [first, second] = this.#windows, names = [...fleet.aircraft.keys()];
        for (const one of this.#windows) if (one.name && !fleet.find(one.name)) Object.assign(one, { name: '', pinned: false, since: -Infinity });
        const thrill = name => { const a = fleet.aircraft.get(name); return Math.abs(a.instruments.loadG) + Math.abs(a.instruments.rollDeg) / 45 + (a.troubles?.length ? 4 : 0); };
        const best = not => names.filter(n => n !== not).sort((a, b) => thrill(b) - thrill(a))[0];
        const chosen = [...selected][0] ?? (fleet.find(target) && target);
        if (!first.pinned && (chosen || !first.name || now - first.since > STAY)) this.#cut(first, chosen || best(second.name) || names[0] || '');
        const event = this.#event && now - this.#event.time < STAY && fleet.find(this.#event.name) && this.#event.name !== first.name ? this.#event.name : null;
        if (second.pinned) return;
        if (event && now - second.since > 2500) this.#cut(second, event);
        else if (!second.name || second.name === first.name || now - second.since > STAY) this.#cut(second, best(first.name) ?? '');
    }

    get names() { return this.#box.hidden ? [] : this.#windows.filter(w => !w.closed && w.name).map(w => w.name); }

    // on: whether they are wanted and there is room. Hands what is due to `snap` of the view.
    draw(on, snap) {
        const now = performance.now();
        this.#box.hidden = !on;
        if (!on || now - this.#last < EVERY) return;
        this.#last = now;
        this.#choose(now);
        for (const one of this.#windows) one.element.hidden = one.closed || !one.name;
        const open = this.#windows.filter(one => !one.element.hidden), one = open[++this.#turn % open.length];
        if (one) this.#picture(one, now, snap);
    }

    #picture(one, now, snap) {
        const { pen, canvas: { width: w, height: h }, name, heat, since } = one, k = w / WIDE, i = this.#app.fleet.find(name).instruments;
        // Slowly round it, by a hand that is not quite steady.
        const shake = [Math.sin(now / 410) + Math.sin(now / 173), Math.sin(now / 350) + Math.cos(now / 211)].map(v => v * 0.12);
        const seen = snap(name, { turn: (i.headingDeg ?? 0) + (heat ? 140 : 40) + (now / 1000) * 2.5 + shake[0], tilt: 24 + 8 * Math.sin(now / 9000) + shake[1], heat }, pen, w, h);
        if (!seen) return;
        one.element.dataset.look = heat ? 'heat' : 'grey';
        const cut = 1 - (now - since) / NOISE;
        pen.setTransform(k, 0, 0, k, 0, 0);
        if (cut > 0) {
            pen.globalAlpha = Math.min(1, cut * 1.6);
            pen.drawImage(this.#noise, -Math.random() * 60, -Math.random() * 40, WIDE * 1.5, HIGH * 1.5);
        }
        pen.globalAlpha = 0.1;
        pen.fillStyle = '#000';
        for (let y = (now / 60) % 3; y < HIGH; y += 3) pen.fillRect(0, y, WIDE, 1);
        pen.globalAlpha = 0.9;
        this.#marks(pen, one, i, now);
        pen.globalAlpha = 1;
        pen.setTransform(1, 0, 0, 1, 0, 0);
    }

    #marks(pen, one, i, now) {
        const [x, y] = [WIDE / 2, HIGH / 2];
        pen.strokeStyle = pen.fillStyle = '#fff';
        pen.lineWidth = 1;
        pen.beginPath();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            pen.moveTo(x + dx * 9, y + dy * 9);
            pen.lineTo(x + dx * 30, y + dy * 30);
        }
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            pen.moveTo(x + sx * 64, y + sy * 34);
            pen.lineTo(x + sx * 64, y + sy * 42);
            pen.lineTo(x + sx * 54, y + sy * 42);
        }
        pen.stroke();
        if (now - one.read > FACTS) {
            const d = new Date(), at = (v, [plus, minus]) => `${Math.abs(v).toFixed(4)}${v < 0 ? minus : plus}`;
            Object.assign(one, { read: now, facts: [
                `${at(i.latitudeDeg, 'NS')} ${at(i.longitudeDeg, 'EW')}`,
                `ALT ${Math.round(i.altitudeFt).toLocaleString('en')}  SPD ${Math.round(i.speedKt)}`,
                `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}Z`,
            ] });
        }
        pen.font = '600 9.5px Manrope, system-ui, sans-serif';
        pen.textBaseline = 'alphabetic';
        pen.shadowColor = '#000';
        pen.shadowBlur = 3;
        pen.fillText(one.facts[0], 8, HIGH - 19);
        pen.fillText(one.facts[1], 8, HIGH - 8);
        pen.textAlign = 'right';
        pen.fillText(one.facts[2], WIDE - 8, HIGH - 8);
        if (now % 1200 < 750) pen.fillText('● LIVE', WIDE - 8, HIGH - 19);
        pen.textAlign = 'left';
        pen.shadowBlur = 0;
    }
}
