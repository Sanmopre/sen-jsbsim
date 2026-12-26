// The sign of the assistant: rings that breathe while it waits, open while it listens, turn while it thinks and move with its voice.
const COLOURS = { idle: '150 205 235', listening: '255 197 92', thinking: '124 188 255', speaking: '127 226 255' };
const TURN = 2 * Math.PI;

export class Core {
    state = 'idle';
    level = () => null; // how loud it speaks now, 0 to 1, or null when nobody can tell
    #loud = 0;
    #drawn = 0;

    constructor(canvas) {
        this.canvas = canvas;
        this.pen = canvas.getContext('2d');
        this.still = matchMedia('(prefers-reduced-motion: reduce)');
        const step = now => {
            // At rest a few pictures a second are enough.
            if (now - this.#drawn > (this.state === 'idle' ? 120 : 30) && canvas.offsetParent !== null) { this.#drawn = now; this.#draw(now / 1000); }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    #draw(t) {
        const { canvas, pen, state } = this, size = canvas.clientWidth, sharp = Math.min(2, devicePixelRatio), colour = COLOURS[state];
        if (canvas.width !== Math.round(size * sharp)) canvas.width = canvas.height = Math.round(size * sharp);
        if (this.still.matches) t = 0;
        // Voices of the system do not tell how loud they are, so it looks as if.
        const now = state === 'speaking' ? this.level() ?? 0.45 + 0.35 * Math.sin(t * 11) * Math.sin(t * 4.3) : state === 'listening' ? 0.4 + 0.2 * Math.sin(t * 5) : 0.08 + 0.05 * Math.sin(t * 1.4);
        this.#loud += (now - this.#loud) * 0.45;
        const loud = this.#loud, r = size / 2, speed = { idle: 0.15, listening: 0.5, thinking: 2.4, speaking: 0.7 }[state];
        const ring = (radius, width, light, pieces, gap, turn) => {
            pen.lineWidth = width;
            pen.strokeStyle = `rgb(${colour} / ${light})`;
            for (let i = 0; i < pieces; ++i) {
                pen.beginPath();
                pen.arc(0, 0, radius, turn + ((i + gap / 2) * TURN) / pieces, turn + ((i + 1 - gap / 2) * TURN) / pieces);
                pen.stroke();
            }
        };
        pen.setTransform(sharp, 0, 0, sharp, r * sharp, r * sharp);
        pen.clearRect(-r, -r, size, size);
        const glow = pen.createRadialGradient(0, 0, 0, 0, 0, r * (0.5 + 0.45 * loud));
        glow.addColorStop(0, `rgb(255 255 255 / ${0.75 + 0.25 * loud})`);
        glow.addColorStop(0.18, `rgb(${colour} / ${0.55 + 0.4 * loud})`);
        glow.addColorStop(1, `rgb(${colour} / 0)`);
        pen.fillStyle = glow;
        pen.beginPath();
        pen.arc(0, 0, r, 0, TURN);
        pen.fill();
        ring(r * (0.42 + 0.1 * loud), 1.6, 0.9, 3, 0.18, t * speed);
        ring(r * (0.62 + 0.12 * loud), 2.6, 0.55, 24, 0.55, -t * speed * 0.6);
        ring(r * 0.9, 1.2, 0.75, 2, 0.3, t * speed * 0.4);
        ring(r * 0.9, 3, 0.9, 2, 0.86, -t * speed);
    }
}
