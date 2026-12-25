// The orders for what several aircraft do together: tactics and displays.
import { DISPLAYS, TEAM_TACTICS, teamOrder } from './catalog.js';
import { RIVALS, fill, form, number, otherSide, others, pointPicker, side } from './forms.js';

const FIELDS = `
    <label data-for="rivals">Rivals <select name="rivals">${RIVALS}</select></label>
    <label data-for="charge">Whom <select name="charge"></select></label>
    <label data-for="text">Text <input name="text" maxlength="16" pattern="[A-Za-z0-9 !\\-]+" value="HOLA"></label>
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

function together(app, box, tactic, { needs }) {
    const [leader] = app.names();
    const f = form(box, `${FIELDS}<p class="note about"></p><button class="go">Go</button>`,
        e => {
            return app.order('flyTogether', [teamOrder(tactic, app.names(), {
                rivals: needs.includes('rivals') ? side(app, e.rivals.value) : [], charge: needs.includes('charge') ? e.charge.value : '',
                point: needs.includes('point') ? point.at : null, headingDeg: number(e.heading), sizeKm: number(e.size, 20), text: needs.includes('text') ? e.text.value : '',
            })]);
        });
    for (const field of f.querySelectorAll('[data-for]')) if (!needs.includes(field.dataset.for)) field.remove();
    for (const row of f.querySelectorAll('.row')) if (!row.children.length) row.remove();
    f.querySelector('.about').textContent = [ABOUT[tactic], app.names().length > 1 && `${leader} leads.`].filter(Boolean).join(' ');
    const show = () => { f.querySelector('.go').disabled = needs.includes('point') && !point.at; };
    const point = pointPicker(app, f.querySelector('.mark') ?? {}, 'Click on the place.', show);
    if (f.elements.rivals) f.elements.rivals.value = otherSide(app);
    if (f.elements.heading) f.elements.heading.value = Math.round(app.fleet.aircraft.get(leader).instruments.headingDeg);
    const renew = () => { if (f.elements.charge) fill(f.elements.charge, others(app), app); };
    renew();
    show();
    return { renew };
}

const all = (app, tactics) => Object.fromEntries(Object.entries(tactics).map(([id, tactic]) => [id, {
    title: tactic.name, whom: tactic.needs.includes('charge'), off: app.names().length < tactic.from ? `takes ${tactic.from}` : '',
    show: (app, box) => together(app, box, id, tactic),
}]));

export const team = app => all(app, TEAM_TACTICS);
export const display = app => all(app, DISPLAYS);
