// The menu that opens with a right click: combo boxes with everything that the chosen aircraft can do, and below them what the
// order that was picked still needs.
import { orders } from './orders.js';

const EDGE = 12; // px that stay free around it

export class Menu {
    #app;
    #$;
    #contact = null;  // name of somebody of another program, when the menu is about sending aircraft after them
    #current = null;  // what the order shown answered: { renew }
    #for = '';        // the aircraft that it was opened for
    #before = null;   // what had the focus

    // $: finds an element by its id.
    constructor(app, $) {
        this.#app = app;
        this.#$ = $;
        const menu = $('menu');
        $('menu_close').onclick = () => this.close();
        $('orders').addEventListener('ordered', ({ detail }) => this.#ordered(detail));
        // While points are marked on the ground, clicks there belong to the order.
        document.addEventListener('pointerdown', e => { if (this.shown && !menu.contains(e.target) && !app.world.onPlace) this.close(); });
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !this.shown || document.querySelector('dialog[open]')) return;
            if (app.world.onPlace) app.stopPlacing();
            else this.close();
        });
        new ResizeObserver(() => this.#fit()).observe(menu);
        addEventListener('resize', () => this.#fit());
    }

    get contact() { return this.#contact; }
    get shown() { return !this.#$('menu').hidden; }

    // Opens it at this point of the window for the chosen aircraft, or for sending them after `contact`.
    open(x, y, contact = null) {
        const $ = this.#$, names = this.#app.names();
        if (!this.shown) this.#before = document.activeElement;
        this.#app.stopPlacing();
        this.#contact = contact;
        this.#for = names.join();
        const ours = names.length === 1 ? names[0] : `${names.length} aircraft`;
        $('menu_who').textContent = !contact ? ours : names.length ? `${ours}, about ${contact}` : contact;
        $('menu_who').title = names.join(', ');
        $('menu_fly').hidden = $('menu_hologram').hidden = Boolean(contact) || names.length !== 1;
        $('remove').hidden = Boolean(contact);
        $('menu_note').textContent = contact && !names.length ? 'It belongs to another program and takes no orders. Choose aircraft of yours, and right-click it again to send them after it.' : '';
        $('menu_note').hidden = !$('menu_note').textContent;
        this.#choices(names.length > 0);
        $('menu').hidden = false;
        Object.assign($('menu').style, { left: `${x}px`, top: `${y}px` });
        this.#fit();
        $('menu').focus({ preventScroll: true });
    }

    close() {
        if (!this.shown) return;
        const menu = this.#$('menu'), inside = menu.contains(document.activeElement);
        menu.hidden = true;
        this.#app.stopPlacing();
        this.#show(null);
        if (inside && this.#before?.isConnected) this.#before.focus({ preventScroll: true });
    }

    // Aircraft or contacts came or went, or others were chosen.
    refresh() {
        if (!this.shown) return;
        if (this.#app.names().join() !== this.#for || (this.#contact && !this.#app.fleet.find(this.#contact))) this.close();
        else this.#current?.renew?.();
    }

    // One combo box for each kind of order.
    #choices(any) {
        const boxes = [];
        for (const [name, parts] of any ? Object.entries(orders(this.#app)) : []) {
            const label = document.createElement('label'), select = document.createElement('select'), all = new Map();
            select.append(new Option('Choose', ''));
            for (const [part, list] of Object.entries(parts)) {
                const group = part ? document.createElement('optgroup') : select;
                if (part) group.label = part;
                for (const [id, order] of Object.entries(list)) {
                    if (this.#contact && !order.whom) continue;
                    const option = new Option(order.off ? `${order.title} (${order.off})` : order.title, id);
                    option.disabled = Boolean(order.off);
                    all.set(id, order);
                    group.append(option);
                }
                if (part && group.children.length) select.append(group);
            }
            if (!all.size) continue;
            select.onchange = () => {
                for (const { lastChild: other } of this.#$('choices').children) if (other !== select) other.value = '';
                this.#show(all.get(select.value));
            };
            select.setAttribute('aria-label', name);
            label.append(name, select);
            boxes.push(label);
        }
        this.#$('choices').replaceChildren(...boxes);
        this.#show(null);
    }

    #show(order) {
        this.#app.stopPlacing();
        this.#$('orders').replaceChildren();
        this.#$('menu_says').textContent = '';
        this.#current = order?.show(this.#app, this.#$('orders')) ?? null;
    }

    // It closes when somebody does it. Otherwise it says why not, and everything can be changed and sent again.
    #ordered(replies) {
        const refused = replies.filter(r => !r.accepted), why = [...new Set(refused.map(r => (replies.length > 1 && r.name ? `${r.name}: ${r.message}` : r.message)))].join('\n');
        if (refused.length && refused.length === replies.length) this.#$('menu_says').textContent = why;
        else this.close();
        if (refused.length && refused.length < replies.length) this.#app.flash(why);
    }

    // Keeps it inside the window, also when it grows.
    #fit() {
        const menu = this.#$('menu');
        if (menu.hidden) return;
        const { offsetWidth: w, offsetHeight: h, style } = menu;
        style.left = `${Math.max(EDGE, Math.min(parseFloat(style.left), innerWidth - w - EDGE))}px`;
        style.top = `${Math.max(EDGE, Math.min(parseFloat(style.top), innerHeight - h - EDGE))}px`;
    }
}
