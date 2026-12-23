// What a person who flies sees over the view: a head-up display, drawn on a canvas of its own.
import { Vector3 } from '../vendor/three.js';
import { drawHorizon } from './horizon.js';

const RAD = Math.PI / 180, GREEN = '#8dffb0', AMBER = '#ffc861', ALARM = '#ff7a6b';
const TEAMS = { blue: '#7dbbff', red: '#ff8274', neutral: '#eee4c8' };
const SCOPE = 10000; // m from the middle of the scope to its edge

const three = n => String(((Math.round(n) % 360) + 360) % 360).padStart(3, '0');
const far = metres => (metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`);

export class Hud {
    #ball = Object.assign(document.createElement('canvas'), { width: 300, height: 300 });

    constructor(canvas, world) {
        this.canvas = canvas;
        this.world = world;
        this.pen = canvas.getContext('2d');
    }

    clear() {
        this.pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    // state: { me: the aircraft, inside, hands, height, having, others: [{ name, team, at, turn, away, rival, target }], score, alarm, lines, dim }
    draw(w, h, state) {
        const { pen, canvas } = this, sharp = Math.min(2, devicePixelRatio), i = state.me.instruments;
        if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) Object.assign(canvas, { width: Math.round(w * sharp), height: Math.round(h * sharp) });
        pen.setTransform(sharp, 0, 0, sharp, 0, 0);
        pen.clearRect(0, 0, w, h);
        this.#tunnel(w, h, state.dim);
        pen.lineCap = 'round';
        pen.textBaseline = 'middle';
        // A dark rim, so that it can be read against snow and sky.
        pen.shadowColor = 'rgb(0 0 0 / .85)';
        pen.shadowBlur = 5 * sharp;
        const mine = this.world.where(state.me.name);
        if (mine && state.inside) this.#ladder(mine, i, h);
        for (const other of state.others) this.#mark(other, w, h);
        this.#numbers(w, h, i, state);
        this.#compass(w, i);
        if (mine) this.#scope(w, h, mine, i, state.others);
        if (!state.inside) this.#attitude(w, h, i);
        this.#words(w, h, state);
        pen.shadowBlur = 0;
    }

    #text(text, x, y, { size = 14, align = 'left', colour = GREEN, bold = false } = {}) {
        const { pen } = this;
        pen.font = `${bold ? 700 : 500} ${size}px "Segoe UI", system-ui, sans-serif`;
        pen.textAlign = align;
        pen.fillStyle = colour;
        pen.fillText(text, x, y);
    }

    #line(points, colour = GREEN, width = 1.6) {
        const { pen } = this;
        pen.strokeStyle = colour;
        pen.lineWidth = width;
        pen.beginPath();
        points.forEach(([x, y], k) => pen[k ? 'lineTo' : 'moveTo'](x, y));
        pen.stroke();
    }

    // Where a direction is in the window: degrees from north, and up from the horizon.
    #towards(heading, up) {
        const flat = Math.cos(up * RAD);
        const way = new Vector3(Math.sin(heading * RAD) * flat, Math.sin(up * RAD), -Math.cos(heading * RAD) * flat);
        return this.world.project(way.multiplyScalar(5000).add(this.world.cameraAt));
    }

    // Horizon, steps of ten degrees, the nose and where the aircraft really goes. All of it lies on the world outside.
    #ladder({ turn }, i, h) {
        const { pen } = this;
        const nose = new Vector3(0, 0, -5000).applyQuaternion(turn), middle = this.world.project(nose.clone().add(this.world.cameraAt));
        if (middle.front) {
            const { x, y } = middle;
            this.#line([[x - 14, y], [x - 5, y], [x, y + 6], [x + 5, y], [x + 14, y]]);
        }
        const heading = Math.atan2(nose.x, -nose.z) / RAD, pitch = Math.asin(nose.y / 5000) / RAD, reach = h * 0.28;
        const near = p => p.front && middle.front && Math.hypot(p.x - middle.x, p.y - middle.y) < reach;
        for (let up = -80; up <= 80; up += 10) {
            if (Math.abs(up - pitch) > 25) continue;
            // As wide in the window however high it is, where the circles of the sky get small.
            const half = (up ? 5 : 14) / Math.max(0.15, Math.cos(up * RAD)), gap = up ? half * 0.4 : 0;
            pen.setLineDash(up < 0 ? [6, 5] : []);
            for (const side of [-1, 1]) {
                const from = this.#towards(heading + side * gap, up), to = this.#towards(heading + side * half, up);
                if (!near(from) || !near(to)) continue;
                this.#line([[from.x, from.y], [to.x, to.y]], GREEN, up ? 1.4 : 2);
                if (up) this.#text(Math.abs(up), to.x + (to.x - from.x) * 0.25, to.y + (to.y - from.y) * 0.25, { size: 12, align: 'center' });
            }
            pen.setLineDash([]);
        }
        if (i.groundSpeedKt < 20) return;
        const path = this.#towards(i.trackDeg, Math.atan2(i.verticalFpm / 101.27, i.groundSpeedKt) / RAD);
        if (!near(path)) return;
        pen.strokeStyle = GREEN;
        pen.lineWidth = 2;
        pen.beginPath();
        pen.arc(path.x, path.y, 7, 0, 2 * Math.PI);
        pen.stroke();
        this.#line([[path.x - 18, path.y], [path.x - 7, path.y]], GREEN, 2);
        this.#line([[path.x + 7, path.y], [path.x + 18, path.y]], GREEN, 2);
        this.#line([[path.x, path.y - 7], [path.x, path.y - 14]], GREEN, 2);
    }

    // A frame around somebody, or an arrow at the edge that points to the chosen one.
    #mark({ name, team, at, away, target }, w, h) {
        const { pen } = this, p = this.world.project(at), colour = TEAMS[team], edge = 60;
        const seen = p.front && p.x > 0 && p.x < w && p.y > 0 && p.y < h;
        if (!seen) {
            if (!target) return;
            let x = p.x - w / 2, y = p.y - h / 2;
            if (!p.front) x = -x, y = -y;
            const angle = Math.atan2(y, x) || 0, r = Math.min((w / 2 - edge) / Math.abs(Math.cos(angle) || 1e-6), (h / 2 - edge) / Math.abs(Math.sin(angle) || 1e-6), h * 0.36);
            pen.save();
            pen.translate(w / 2 + Math.cos(angle) * r, h / 2 + Math.sin(angle) * r);
            pen.rotate(angle);
            this.#line([[-12, -11], [8, 0], [-12, 11]], colour, 3.5);
            pen.restore();
            const inwards = r - 28 - 50 * Math.abs(Math.cos(angle)); // the words are wider than high
            this.#text(`${name} ${far(away)}`, w / 2 + Math.cos(angle) * inwards, h / 2 + Math.sin(angle) * inwards, { align: 'center', colour, size: 13 });
            return;
        }
        const s = target ? 19 : 8;
        if (target) {
            pen.strokeStyle = colour;
            pen.lineWidth = 2;
            pen.strokeRect(p.x - s, p.y - s, 2 * s, 2 * s);
            this.#text(name, p.x, p.y - s - 11, { align: 'center', colour, bold: true });
            this.#text(far(away), p.x, p.y + s + 12, { align: 'center', colour });
        } else {
            this.#line([[p.x, p.y - s], [p.x + s, p.y], [p.x, p.y + s], [p.x - s, p.y], [p.x, p.y - s]], colour, 1.4);
            if (away < 5000) this.#text(name, p.x, p.y + s + 9, { align: 'center', colour, size: 11 });
        }
    }

    #numbers(w, h, i, { me, hands, height }) {
        const x = Math.min(w * 0.2, 270), y = h / 2, slow = i.speedKt < me.model.minSpeedKt * 1.1;
        const left = w / 2 - x, right = w / 2 + x;
        this.#text(Math.round(i.speedKt), left, y, { size: 30, align: 'right', bold: true, colour: slow ? ALARM : GREEN });
        this.#text('kt', left + 6, y + 5, { size: 13 });
        this.#text(`M ${i.mach.toFixed(2)}`, left, y + 30, { align: 'right' });
        this.#text(`${i.loadG.toFixed(1)} g`, left, y + 50, { size: 16, align: 'right', colour: i.loadG > 0.9 * me.model.maxLoadG ? AMBER : GREEN });
        this.#text(`α ${i.angleOfAttackDeg.toFixed(0)}°`, left, y + 70, { align: 'right' });
        this.#text((Math.round(i.altitudeFt / 10) * 10).toLocaleString('en'), right, y, { size: 30, bold: true });
        this.#text('ft', right - 6, y + 5, { size: 13, align: 'right' });
        const climb = Math.round(i.verticalFpm / 100) * 100;
        this.#text(`${climb > 0 ? '+' : ''}${climb.toLocaleString('en')} ft/min`, right, y + 30);
        if (height < 5000) this.#text(`${(Math.round(height / 10) * 10).toLocaleString('en')} ft above ground`, right, y + 50, { colour: height < 1500 ? AMBER : GREEN });
        this.#text(`Fuel ${Math.round(i.fuelPercent)} %`, right, y + 70, { colour: i.fuelPercent < 12 ? ALARM : GREEN });
        // The throttle as a bar: where the hand is, and where the engine lever is.
        const top = y - 110, long = 80, bar = left - 6;
        this.#line([[bar, top], [bar, top + long]], 'rgb(141 255 176 / .4)', 6);
        this.#line([[bar, top + long * (1 - i.throttle)], [bar, top + long]], i.afterburner ? AMBER : GREEN, 6);
        this.#line([[bar - 12, top + long * (1 - hands.throttle)], [bar + 6, top + long * (1 - hands.throttle)]], '#fff', 2.5);
        this.#text(i.afterburner ? 'Afterburner' : 'Throttle', bar - 18, top + 6, { size: 12, align: 'right', colour: i.afterburner ? AMBER : GREEN });
        if (i.speedbrake > 0.1) this.#text('Brakes out', bar - 18, top + 24, { size: 12, align: 'right', colour: AMBER });
    }

    #compass(w, i) {
        const { pen } = this, y = 34, wide = Math.min(170, w * 0.2), perDegree = wide / 30, words = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        for (let d = Math.ceil((i.headingDeg - 30) / 5) * 5; d <= i.headingDeg + 30; d += 5) {
            const x = w / 2 + (d - i.headingDeg) * perDegree, on = ((d % 360) + 360) % 360;
            this.#line([[x, y], [x, y - (d % 10 ? 5 : 9)]]);
            if (d % 30 === 0 && Math.abs(d - i.headingDeg) > 5) this.#text(words[on] ?? three(on), x, y - 18, { size: 12, align: 'center' });
        }
        pen.strokeStyle = GREEN;
        pen.strokeRect(w / 2 - 24, y + 5, 48, 23);
        this.#text(three(i.headingDeg), w / 2, y + 17, { size: 16, align: 'center', bold: true });
    }

    // Everybody around from above, with the nose up.
    #scope(w, h, { at }, i, others) {
        const { pen } = this, r = Math.min(80, h * 0.11), x = r + 24, y = h - r - 24, turn = -i.headingDeg * RAD;
        pen.save();
        pen.shadowBlur = 0;
        pen.fillStyle = 'rgb(8 20 16 / .55)';
        pen.strokeStyle = 'rgb(141 255 176 / .55)';
        pen.lineWidth = 1.2;
        for (const part of [1, 0.5]) {
            pen.beginPath();
            pen.arc(x, y, r * part, 0, 2 * Math.PI);
            if (part === 1) pen.fill();
            pen.stroke();
        }
        this.#line([[x, y - 6], [x, y + 6]]);
        this.#line([[x - 5, y], [x + 5, y]]);
        for (const o of others) {
            const east = o.at.x - at.x, south = o.at.z - at.z, away = Math.min(1, Math.hypot(east, south) / SCOPE), way = Math.atan2(east, -south) + turn;
            const px = x + Math.sin(way) * away * r, py = y - Math.cos(way) * away * r, up = o.at.y - at.y;
            pen.fillStyle = TEAMS[o.team];
            pen.beginPath();
            pen.arc(px, py, o.target ? 4.5 : 3, 0, 2 * Math.PI);
            pen.fill();
            if (o.target) this.#line([[px - 7, py + 7], [px + 7, py + 7]], TEAMS[o.team], 2);
            // Higher or lower than 300 m from here.
            if (Math.abs(up) > 300) this.#line([[px, py], [px, py - Math.sign(up) * 9]], TEAMS[o.team], 1.5);
        }
        this.#text(`${SCOPE / 1000} km`, x + r * 0.72, y + r * 0.86, { size: 11 });
        pen.restore();
    }

    #attitude(w, h, i) {
        drawHorizon(this.#ball, i);
        const size = Math.min(160, h * 0.22);
        this.pen.drawImage(this.#ball, w - size - 24, h - size - 24, size, size);
    }

    #words(w, h, { alarm, lines, score, having }) {
        lines.forEach((text, k) => this.#text(text, w / 2, h - 92 + 21 * k, { align: 'center', size: 15, colour: '#fff' }));
        const urgent = having ? alarm : 'Too low: your pilot has it. You get it back when it climbs';
        if (urgent) this.#text(urgent, w / 2, h * 0.27, { align: 'center', size: 21, bold: true, colour: ALARM });
        if (!score) return;
        // Who has been behind whom, as two bars that fill towards the end of the round.
        const wide = 150, y = 92;
        for (const [side, part, won, text, colour] of [[-1, score.mine, score.won, 'You behind them', '#8dffb0'], [1, score.theirs, score.lost, 'Them behind you', ALARM]]) {
            const from = w / 2 + side * 26;
            this.#line([[from, y], [from + side * wide, y]], 'rgb(255 255 255 / .25)', 5);
            if (part > 0) this.#line([[from, y], [from + side * wide * Math.min(1, part), y]], colour, 5);
            this.#text(text, from + (side * wide) / 2, y + 15, { size: 12, align: 'center', colour });
            this.#text(won, w / 2 + side * 11, y, { size: 19, align: 'center', bold: true, colour: '#fff' });
        }
    }

    // Pulling hard for long takes the sight away from the outside in. Only a picture: it changes nothing in the flying.
    #tunnel(w, h, dim) {
        if (dim <= 0.02) return;
        const { pen } = this, fade = pen.createRadialGradient(w / 2, h / 2, h * (0.55 - 0.45 * dim), w / 2, h / 2, Math.hypot(w, h) * (0.62 - 0.27 * dim));
        fade.addColorStop(0, 'rgb(0 0 0 / 0)');
        fade.addColorStop(1, `rgb(0 0 0 / ${Math.min(0.96, dim * 1.2)})`);
        pen.fillStyle = fade;
        pen.fillRect(0, 0, w, h);
    }
}
