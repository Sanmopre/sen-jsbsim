// Squares of the map with heights from files on the computer of the fleet, by way of heightManager.
import { Sen } from './sen.js';

const PATIENCE = 5000; // ms to wait for heightManager before going on without it
const KEEP = 300;

export class StoredHeights {
    files = [];
    folder = '';
    onChange = () => {}; // the files are others now, so what was shown may be old
    #sen;
    #name = '';
    #ready;
    #squares = new Map(); // promises of the answers, also of the empty ones, by z/x/y

    constructor(url, page) {
        // A connection of its own, so that large answers do not hold up the aircraft.
        this.#sen = new Sen(url);
        this.#ready = this.#connect(page).catch(error => console.warn(`No heights from this computer: ${error.message}`));
    }

    // The picture of a square, or null if no file has it.
    async square(z, x, y) {
        await this.#ready;
        if (!this.files.length) return null;
        const key = `${z}/${x}/${y}`;
        let answer = this.#squares.get(key);
        if (!answer) {
            answer = this.#sen.invoke('heights', this.#name, 'square', z, x, y)
                .then(text => (text ? new Blob([Uint8Array.from(atob(text), c => c.charCodeAt(0))]) : null));
            answer.catch(() => this.#squares.delete(key));
        }
        this.#squares.delete(key);
        this.#squares.set(key, answer);
        if (this.#squares.size > KEEP) this.#squares.delete(this.#squares.keys().next().value);
        return answer.catch(() => null);
    }

    // Who has to be credited for each file: { file, short, full }.
    async credits() {
        await this.#ready;
        const about = async file => {
            const text = await this.#sen.invoke('heights', this.#name, 'about', file).catch(() => ''), { attribution = '', credits = attribution } = text ? JSON.parse(text) : {};
            return { file, short: attribution.replace(/^Heights: /, '').split(/ \(|\n/)[0], full: credits };
        };
        return (await Promise.all(this.files.map(about))).filter(one => one.full);
    }

    async #connect(page) {
        const { heightBus } = await (await fetch(new URL('buses.json', page))).json();
        if (!heightBus) throw new Error('the configuration has no heightBus');
        await this.#sen.open();
        await new Promise((resolve, reject) => {
            let known = false;
            setTimeout(() => { if (!known) reject(new Error('there is no heightManager')); known = true; }, PATIENCE);
            const take = (name, { files, folder }) => {
                this.#name = name;
                this.folder = folder ?? this.folder;
                if (!files) return;
                const first = !known;
                known = true;
                this.files = files;
                this.#squares.clear();
                if (first) resolve();
                else this.onChange();
            };
            this.#sen.watch('heights', `SELECT fleet.HeightManager FROM ${heightBus}`, { events: false, added: take, changed: take }).catch(reject);
        });
    }
}
