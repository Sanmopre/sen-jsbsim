// The panels for what several aircraft do together: tactics and displays.
import { DISPLAYS, SMOKES, TEAM_TACTICS, teamOrder } from './catalog.js';
import { RIVALS, fill, form, number, options, otherSide, others, pointPicker, side } from './forms.js';
import { picture } from './picture.js';

const FIELDS = `
    <div class="row" data-for="rivals"><label>Rivals <select name="rivals">${RIVALS}</select></label></div>
    <div class="row" data-for="charge"><label>Whom <select name="charge"></select></label></div>
    <div class="row" data-for="text"><label>Text <input name="text" maxlength="16" pattern="[A-Za-z0-9 !\\-]+" value="HOLA"></label></div>
    <div class="row"><button type="button" class="mark" data-for="point">Mark the place</button>
        <label data-for="heading">Direction, ° <input name="heading" type="number" min="0" max="360" value="0"></label>
        <label data-for="size">Size, km <input name="size" type="number" min="0.5" max="200" step="0.5" value="20"></label></div>`;

const ABOUT = {
    patrol: 'Pairs fly a racetrack, one of them always facing the direction. They meet whoever comes near and take turns when the fuel gets low.',
    sweep: 'A line of pairs clears the way across the place, in that direction.',
    escort: 'They weave above the one they look after, and turn towards whoever comes near.',
    regroup: 'Everybody breaks off and forms up on the first one, who then flies in that direction.',
    weave: 'Two fly across each other in that direction, so that each sees who is behind the other.',
    lufbery: 'One behind the other in a circle: everybody covers the one ahead.',
    tacticalTurn: 'A wide line abreast turns there one after the other, and ends side by side again.',
    heart: 'Two draw one half each. It stands in the sky for the models that can climb that well; for the others it lies flat, to be seen from the map.',
    skyWriting: 'Five fly side by side, and each lets out smoke where its line of the letters has a dot. To be read on the map, along the direction.',
    missingMan: 'They fly over the place, and one of them leaves towards the sky.',
    pitchOut: 'One after the other breaks away every two seconds, and then they join up again.',
};

function together(app, box, tactics) {
    const names = app.names();
    const f = form(box, `<label>What <select name="tactic">${options(tactics)}</select></label>${FIELDS}
        <p class="note about"></p><button class="go">Go</button><p class="note few"></p>`,
    async e => {
        const tactic = e.tactic.value, needs = tactics[tactic].needs;
        await app.order('flyTogether', [teamOrder(tactic, app.names(), {
            rivals: needs.includes('rivals') ? side(app, e.rivals.value) : [], charge: needs.includes('charge') ? e.charge.value : '',
            point: needs.includes('point') ? point.at : null, headingDeg: number(e.heading), sizeKm: number(e.size, 20), text: needs.includes('text') ? e.text.value : '',
        })]);
        point.clear();
    });
    const show = () => {
        const id = f.elements.tactic.value, { needs, from } = tactics[id];
        for (const field of f.querySelectorAll('[data-for]')) field.hidden = !needs.includes(field.dataset.for);
        f.querySelector('.about').textContent = ABOUT[id] ?? '';
        f.querySelector('.few').textContent = names.length < from ? `Pick ${from} aircraft or more for this.` : `The first of them, ${names[0]}, leads.`;
        f.querySelector('.go').disabled = names.length < from || (needs.includes('point') && !point.at);
    };
    const point = pointPicker(app, f.querySelector('.mark'), 'Click on the place.', () => show());
    f.elements.tactic.onchange = show;
    f.elements.rivals.value = otherSide(app);
    f.elements.heading.value = Math.round(app.fleet.aircraft.get(names[0]).instruments.headingDeg);
    const renew = () => fill(f.elements.charge, others(app), app);
    renew();
    show();
    return { renew };
}

export const team = (app, box) => together(app, box, TEAM_TACTICS);

export function display(app, box) {
    const panel = together(app, box, DISPLAYS);
    form(box, `<h3>Smoke</h3><div class="smokes">${Object.entries(SMOKES).map(([id, text]) => `<button value="${id}" data-smoke="${id}">${text}</button>`).join('')}</div>`,
        (_, button) => app.order('setSmoke', [button.value]));
    picture(app, box);
    return panel;
}
