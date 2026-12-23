// Flying by hand, with a gamepad or the keyboard. The pilot takes over again when the ground comes near or the orders stop.
import { form } from './forms.js';

const KEYS = { ArrowLeft: ['roll', -1], ArrowRight: ['roll', 1], ArrowDown: ['pull', 1], ArrowUp: ['pull', -1], KeyQ: ['rudder', -1], KeyE: ['rudder', 1], KeyW: ['lever', 1], KeyS: ['lever', -1] };
const EVERY = 50; // ms
let stop = null;

const dead = x => (Math.abs(x) < 0.08 ? 0 : x);

function stick(app, name) {
    const down = new Set(), hand = { roll: 0, pull: 0, rudder: 0, throttle: app.fleet.aircraft.get(name).instruments.throttle };
    let waiting = false;
    const key = e => {
        if (e.type === 'keydown' && e.code === 'Escape') return stop?.();
        if (!KEYS[e.code] || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        e.preventDefault();
        if (e.type === 'keydown') down.add(e.code);
        else down.delete(e.code);
    };
    const read = () => {
        const to = { roll: 0, pull: 0, rudder: 0, lever: 0 };
        for (const code of down) to[KEYS[code][0]] += KEYS[code][1];
        const pad = navigator.getGamepads?.().find(p => p?.connected);
        if (pad) {
            const { axes, buttons } = pad;
            to.roll += dead(axes[0] ?? 0);
            to.pull += dead(axes[1] ?? 0); // the stick towards the pilot
            to.rudder += dead(axes[2] ?? 0);
            to.lever += (buttons[7]?.value ?? 0) - (buttons[6]?.value ?? 0);
        }
        // Keys are all or nothing: move the stick there in a moment, not at once.
        for (const k of ['roll', 'pull', 'rudder']) hand[k] += (Math.max(-1, Math.min(1, to[k])) - hand[k]) * (pad ? 0.7 : 0.25);
        hand.throttle = Math.max(0, Math.min(1, hand.throttle + (to.lever * EVERY) / 2000));
    };
    const timer = setInterval(async () => {
        read();
        if (waiting) return;
        waiting = true;
        try {
            const reply = await app.fleet.order(name, 'takeStick', hand.roll, hand.pull, hand.rudder, hand.throttle);
            if (!reply.accepted) { app.hint(`${name}: ${reply.message}`); stop?.(); setTimeout(() => app.hint(), 4000); }
        } catch { stop?.(); }
        waiting = false;
    }, EVERY);
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    return () => {
        clearInterval(timer);
        removeEventListener('keydown', key);
        removeEventListener('keyup', key);
    };
}

export function byHand(app, box) {
    const [name] = app.names();
    const f = form(box, `<button class="hand"></button>
        <p class="note">Arrows or the left stick: roll and pitch. Q and E or the right stick: rudder. W and S or the triggers: throttle. Escape gives it back.</p>`,
    () => {
        if (stop) return stop();
        const end = stick(app, name);
        stop = () => { stop = null; end(); show(); };
        document.activeElement?.blur();
        show();
    });
    const show = () => { f.querySelector('.hand').textContent = stop ? 'Give it back to the pilot' : 'Fly it by hand'; };
    show();
}

// Whoever picks another aircraft lets go of this one.
export const letGo = () => stop?.();
