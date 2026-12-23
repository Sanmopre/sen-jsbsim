// Small pieces of the panels.
import { kindOf } from './catalog.js';

// A form from HTML of our own; what comes from the simulation is only ever added as text.
export function form(box, html, submit) {
    const element = document.createElement('form');
    element.innerHTML = html;
    element.onsubmit = e => {
        e.preventDefault();
        submit(element.elements, e.submitter);
    };
    box.append(element);
    return element;
}

export const options = entries => Object.entries(entries).map(([value, text]) => `<option value="${value}">${text.name ?? text}</option>`).join('');
export const number = (input, or = 0) => (input.value === '' ? or : Number(input.value));

export function others(app) {
    return [...app.fleet.aircraft.values()].filter(a => !app.selected.has(a.name)).concat(app.fleet.others);
}

// Keeps the choice if it is still there; otherwise takes the contact that was picked last.
export function fill(select, aircraft, app) {
    const wanted = select.value || app.target;
    select.replaceChildren(...aircraft.map(a => new Option(a.kind ? `${a.name} (${a.team}, ${kindOf(a)} of ${a.source})` : `${a.name} (${a.team})`, a.name)));
    if (aircraft.some(a => a.name === wanted)) select.value = wanted;
}

export const RIVALS = '<option value="red">Red team</option><option value="blue">Blue team</option><option value="all">All the others</option>';

// The names of a side, as chosen from RIVALS.
export const side = (app, choice) => others(app).filter(a => choice === 'all' || a.team === choice).map(a => a.name);
export const otherSide = app => ({ blue: 'red', red: 'blue' })[app.fleet.aircraft.get(app.names()[0])?.team] ?? 'all';

// A button that marks one point on the ground. Returns { at, clear }.
export function pointPicker(app, button, text, change = () => {}) {
    const chosen = { at: null, clear() { chosen.at = null; app.stopPlacing(); change(); } };
    button.onclick = () => app.place(text, points => {
        if (points.length > 1) points.splice(0, points.length - 1); // the last click counts
        chosen.at = points[0];
        app.world.mark(points);
        change();
    });
    return chosen;
}
