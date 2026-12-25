// A formation in the shape of a picture: many light aircraft, one for each dot of it, to be seen from above.
import { form, number } from './forms.js';
import { pointFrom } from './fleet.js';

const GRID = 48;

// The dots of a picture: `count` places, evenly spread over its dark (or, on a dark picture, its light) parts.
// `pixels` has GRID x GRID values of 0 to 1 for how much ink there is. Returns [x, y] from -0.5 to 0.5, y down.
export function dots(pixels, count, size = GRID) {
    const ink = [];
    for (let i = 0; i < size * size; ++i) if (pixels[i] > 0.5) ink.push([(i % size + 0.5) / size - 0.5, (Math.floor(i / size) + 0.5) / size - 0.5]);
    if (ink.length < count) return ink;
    // Always the place that is farthest from those already taken, which finds corners and ends of lines first.
    const taken = [ink[0]], far = ink.map(p => Math.hypot(p[0] - ink[0][0], p[1] - ink[0][1]));
    while (taken.length < count) {
        const best = far.indexOf(Math.max(...far));
        taken.push(ink[best]);
        ink.forEach((p, i) => { far[i] = Math.min(far[i], Math.hypot(p[0] - ink[best][0], p[1] - ink[best][1])); });
    }
    return taken;
}

// Places in metres [right, behind] around the first one, with the nearest two `space` apart.
export function formationOf(list, space) {
    let nearest = Infinity;
    list.forEach((a, i) => list.forEach((b, k) => { if (k > i) nearest = Math.min(nearest, Math.hypot(a[0] - b[0], a[1] - b[1])); }));
    const middle = [...list].sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
    return [middle, ...list.filter(p => p !== middle)].map(([x, y]) => [((x - middle[0]) * space) / nearest, ((y - middle[1]) * space) / nearest]);
}

async function inkOf(draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = GRID;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff';
    c.fillRect(0, 0, GRID, GRID);
    draw(c);
    const { data } = c.getImageData(0, 0, GRID, GRID);
    const dark = Array.from({ length: GRID * GRID }, (_, i) => 1 - (0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2]) / 255);
    // The ink is what there is less of.
    return dark.filter(v => v > 0.5).length > dark.length / 2 ? dark.map(v => 1 - v) : dark;
}

export function picture(app, dialog) {
    const f = form(dialog, `<h2>Picture in the sky</h2>
        <p class="note">Adds light aircraft in the middle of the view that make the shape of a picture or of a few letters, seen from the map.</p>
        <label>Picture <input name="file" type="file" accept="image/*"></label>
        <label>or text <input name="text" maxlength="4" value="SEN"></label>
        <label>How many <input name="count" type="number" min="5" max="60" value="40"></label>
        <label>Closest, m <input name="space" type="number" min="30" max="500" value="50"></label>
        <label>Direction, ° <input name="heading" type="number" min="0" max="360" value="0"></label>
        <div class="row"><button type="button" class="cancel quiet">Cancel</button><button>Put it in the sky</button></div>`,
    async e => {
        dialog.close();
        const image = e.file.files[0] && await createImageBitmap(e.file.files[0]);
        const pixels = await inkOf(c => {
            if (image) {
                const scale = Math.min(GRID / image.width, GRID / image.height);
                c.drawImage(image, (GRID - image.width * scale) / 2, (GRID - image.height * scale) / 2, image.width * scale, image.height * scale);
            } else {
                c.fillStyle = '#000';
                c.font = 'bold 100px sans-serif';
                const wide = c.measureText(e.text.value).width;
                c.setTransform(GRID * 0.96 / wide, 0, 0, Math.min(GRID * 0.96 / wide, 0.5) * 1.4, GRID * 0.02, GRID * 0.7);
                c.fillText(e.text.value, 0, 0);
            }
        });
        const list = formationOf(dots(pixels, number(e.count, 40)), number(e.space, 50));
        if (list.length < 2) return app.hint('There is nothing to see in that picture.');
        await app.pictureInTheSky(list, number(e.heading));
    });
    f.querySelector('.cancel').onclick = () => dialog.close();
}

// Puts one aircraft at each place and lets them follow the first one.
export async function flyPicture(fleet, list, { lat, lon }, headingDeg, { model = 'c172', name = 'dot', altitudeFt } = {}) {
    const about = fleet.models.find(m => m.id === model), names = [];
    let n = 1;
    while (fleet.aircraft.has(`${name}${n}_1`)) ++n;
    for (const [i, [right, behind]] of list.entries()) {
        const at = pointFrom({ lat, lon }, headingDeg + 90 + (Math.atan2(behind, right) * 180) / Math.PI, Math.hypot(right, behind)), one = `${name}${n}_${i + 1}`;
        const reply = await fleet.spawn({ name: one, model, latitudeDeg: at.lat, longitudeDeg: at.lon, altitudeFt: altitudeFt ?? about.cruiseAltitudeFt, headingDeg });
        if (!reply.accepted) throw new Error(reply.message);
        names.push(one);
        await fleet.until(() => fleet.aircraft.has(one), 5);
        if (i) await fleet.order(one, 'joinFormation', names[0], right, behind, 0);
    }
    return names;
}
