// The controls of a person who flies: gamepad, joystick and keyboard, all at once.

const KEYS = {
    ArrowLeft: ['roll', -1], ArrowRight: ['roll', 1], ArrowDown: ['pull', 1], ArrowUp: ['pull', -1],
    KeyQ: ['rudder', -1], KeyE: ['rudder', 1], KeyW: ['lever', 1], KeyS: ['lever', -1],
};
// Buttons that count while they are held, and those that count once.
const HOLD = { Space: 'bullets', KeyB: 'brakes', KeyL: 'watch' };
const PRESS = { KeyF: 'flares', KeyM: 'missile', KeyN: 'next', KeyV: 'view', Escape: 'leave' };
// By number, as browsers number the buttons of a gamepad, and those of a joystick, which have no common order.
const PAD = { hold: { 0: 'bullets', 13: 'brakes', 11: 'watch' }, press: { 1: 'flares', 2: 'missile', 3: 'next', 8: 'view', 9: 'leave' } };
const JOYSTICK = { hold: { 0: 'bullets', 4: 'brakes', 5: 'watch' }, press: { 1: 'missile', 2: 'flares', 3: 'next' } };

const limit = x => Math.max(-1, Math.min(1, x));
const dead = (x = 0) => (Math.abs(x) < 0.08 ? 0 : limit(x));

export const gamepad = () => [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.axes.length > 1);

// How this person likes the stick. rudderAxis and throttleAxis are for joysticks, -1 for none.
const KEPT = 'fleet.stick';
export const taste = { invert: false, rudderAxis: -1, throttleAxis: -1 };
try { Object.assign(taste, JSON.parse(localStorage.getItem(KEPT))); } catch { /* nothing kept */ }
export function setTaste(values) {
    Object.assign(taste, values);
    try { localStorage.setItem(KEPT, JSON.stringify(taste)); } catch { /* then only until the page closes */ }
}

export class Hands {
    roll = 0; pull = 0; rudder = 0;
    look = null; // { x, y } of the stick that turns the head, if it is held
    #keys = { roll: 0, pull: 0, rudder: 0 };
    #down = new Set();
    #pressed = new Set(); // buttons of the gamepad
    #first = true;        // what is held already when this begins does not count
    #rest = null;         // where the lever of a joystick stood at the beginning; it counts once it moves

    // act(what): somebody pressed the button for it
    constructor(throttle, act) {
        this.throttle = throttle;
        this.act = act;
        addEventListener('keydown', this.#key);
        addEventListener('keyup', this.#key);
        addEventListener('blur', this.#release);
    }

    close() {
        removeEventListener('keydown', this.#key);
        removeEventListener('keyup', this.#key);
        removeEventListener('blur', this.#release);
    }

    holds(what) {
        return this.#down.has(`key ${what}`) || this.#down.has(`pad ${what}`);
    }

    // Moves the controls by `seconds`.
    read(seconds) {
        const to = { roll: 0, pull: 0, rudder: 0, lever: 0 };
        for (const code of this.#down) if (KEYS[code]) to[KEYS[code][0]] += KEYS[code][1];
        // Keys are all or nothing: move the stick there in a moment, not at once.
        const k = this.#keys, share = 1 - Math.exp(-seconds / 0.17);
        for (const axis of ['roll', 'pull', 'rudder']) k[axis] += (to[axis] - k[axis]) * share;
        const pad = gamepad(), hand = pad ? this.#pad(pad) : { roll: 0, pull: 0, rudder: 0, lever: 0 };
        if (!pad) this.look = null;
        this.roll = limit(k.roll + hand.roll);
        this.pull = limit(k.pull + hand.pull);
        this.rudder = limit(k.rudder + hand.rudder);
        this.throttle = Math.max(0, Math.min(1, (hand.throttle ?? this.throttle) + ((to.lever + hand.lever) * seconds) / 2));
    }

    // Shakes the gamepad, if it can.
    shake(strength, ms = 120) {
        gamepad()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 })?.catch?.(() => {});
    }

    #pad({ axes, buttons, mapping }) {
        const standard = mapping === 'standard', { hold, press } = standard ? PAD : JOYSTICK;
        for (const [i, what] of Object.entries(hold)) this.#down[buttons[i]?.pressed ? 'add' : 'delete'](`pad ${what}`);
        for (const [i, what] of Object.entries(press)) {
            const down = Boolean(buttons[i]?.pressed);
            if (down && !this.#pressed.has(what) && !this.#first) this.act(what);
            this.#pressed[down ? 'add' : 'delete'](what);
        }
        this.#first = false;
        const hand = { roll: dead(axes[0]), pull: dead(axes[1]) * (taste.invert ? -1 : 1), rudder: 0, lever: 0 };
        if (standard) {
            const x = dead(axes[2]), y = dead(axes[3]);
            this.look = x || y ? { x, y } : null;
            hand.rudder = Number(buttons[5]?.pressed ?? 0) - Number(buttons[4]?.pressed ?? 0);
            hand.lever = (buttons[7]?.value ?? 0) - (buttons[6]?.value ?? 0);
            return hand;
        }
        this.look = null;
        hand.rudder = dead(axes[taste.rudderAxis]);
        const lever = axes[taste.throttleAxis];
        if (lever !== undefined) {
            this.#rest ??= lever;
            if (Math.abs(lever - this.#rest) > 0.05) this.#rest = Infinity;
            if (this.#rest === Infinity) hand.throttle = (1 - limit(lever)) / 2; // pushed forward is less
        }
        return hand;
    }

    #key = e => {
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return this.#down.delete(e.code);
        const hold = HOLD[e.code];
        if (!KEYS[e.code] && !hold && !PRESS[e.code]) return;
        e.preventDefault();
        if (e.type === 'keyup') {
            this.#down.delete(e.code);
            if (hold) this.#down.delete(`key ${hold}`);
        } else if (hold) this.#down.add(`key ${hold}`);
        else if (KEYS[e.code]) this.#down.add(e.code);
        else if (!e.repeat) this.act(PRESS[e.code]);
    };

    #release = () => this.#down.clear();
}
