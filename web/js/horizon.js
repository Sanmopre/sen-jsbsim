// The artificial horizon.
export function drawHorizon(canvas, { rollDeg, pitchDeg, headingDeg }) {
    const pen = canvas.getContext('2d'), r = canvas.width / 2, perDegree = r / 32;
    pen.save();
    pen.clearRect(0, 0, 2 * r, 2 * r);
    pen.beginPath();
    pen.arc(r, r, r, 0, 2 * Math.PI);
    pen.clip();
    pen.translate(r, r);
    pen.rotate((-rollDeg * Math.PI) / 180);
    pen.translate(0, pitchDeg * perDegree);
    pen.fillStyle = shades(pen, 0, -45 * perDegree, '#7dbcf0', '#1f5fa8');
    pen.fillRect(-3 * r, -200 * perDegree, 6 * r, 200 * perDegree);
    pen.fillStyle = shades(pen, 0, 45 * perDegree, '#94704a', '#3d2a1a');
    pen.fillRect(-3 * r, 0, 6 * r, 200 * perDegree);
    pen.strokeStyle = pen.fillStyle = '#fff';
    pen.lineWidth = 3;
    pen.font = '600 17px Manrope, system-ui, sans-serif';
    pen.textBaseline = 'middle';
    line(pen, -3 * r, 0, 3 * r, 0);
    for (let p = -90; p <= 90; p += 5) {
        if (!p || Math.abs(p - pitchDeg) > 22) continue;
        const half = p % 10 ? r * 0.13 : r * 0.28;
        line(pen, -half, -p * perDegree, half, -p * perDegree);
        if (p % 10 === 0) pen.fillText(Math.abs(p), half + 6, -p * perDegree);
    }
    pen.restore();
    pen.save();
    pen.translate(r, r);
    pen.strokeStyle = '#ffc55c';
    pen.lineWidth = 6;
    pen.beginPath();
    for (const s of [-1, 1]) {
        pen.moveTo(s * r * 0.52, 0);
        pen.lineTo(s * r * 0.2, 0);
        pen.lineTo(s * r * 0.2, r * 0.08);
    }
    pen.moveTo(-3, 0);
    pen.lineTo(3, 0);
    pen.stroke();
    pen.fillStyle = 'rgb(12 18 24 / .8)';
    pen.beginPath();
    pen.roundRect(-31, r * 0.68, 62, 30, 15);
    pen.fill();
    pen.fillStyle = '#fff';
    pen.font = '700 21px Manrope, system-ui, sans-serif';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(String(Math.round(headingDeg) % 360).padStart(3, '0'), 0, r * 0.68 + 16);
    pen.restore();
}

// From one colour at the horizon to another far from it.
function shades(pen, from, to, near, far) {
    const colours = pen.createLinearGradient(0, from, 0, to);
    colours.addColorStop(0, near);
    colours.addColorStop(1, far);
    return colours;
}

function line(pen, x0, y0, x1, y1) {
    pen.beginPath();
    pen.moveTo(x0, y0);
    pen.lineTo(x1, y1);
    pen.stroke();
}
