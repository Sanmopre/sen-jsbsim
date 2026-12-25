// Places on the round earth, in metres around a point that is not far away: x east, y up, z south, all as they are at that point.
import { Matrix4, Quaternion, Vector3 } from '../vendor/three.js';
import { placeOf } from './fleet.js';

const RAD = Math.PI / 180, A = 6378137, E2 = 6.69437999014e-3;

// Metres along the axes of the earth, WGS 84.
function fromCentre(lat, lon, alt, to) {
    const p = lat * RAD, l = lon * RAD, n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2), out = (n + alt) * Math.cos(p);
    return to.set(out * Math.cos(l), out * Math.sin(l), (n * (1 - E2) + alt) * Math.sin(p));
}

// East, up and south at a place.
function axes(lat, lon) {
    const [sp, cp, sl, cl] = [Math.sin(lat * RAD), Math.cos(lat * RAD), Math.sin(lon * RAD), Math.cos(lon * RAD)];
    return new Matrix4().makeBasis(new Vector3(-sl, cl, 0), new Vector3(cp * cl, cp * sl, sp), new Vector3(sp * cl, sp * sl, -cp));
}

export class Frame {
    // From here to metres along the axes of the earth.
    matrix;
    #back;
    #turnBack;

    constructor(lat, lon) {
        this.matrix = axes(lat, lon).setPosition(fromCentre(lat, lon, 0, new Vector3()));
        this.#back = this.matrix.clone().invert();
        this.#turnBack = axes(lat, lon).transpose();
    }

    at(lat, lon, alt = 0, to = new Vector3()) {
        return fromCentre(lat, lon, alt, to).applyMatrix4(this.#back);
    }

    // The other way round: { lat, lon, alt }
    place(at) {
        return placeOf(at.clone().applyMatrix4(this.matrix));
    }

    // The turn from the axes here to east, up and south at another place.
    upright({ lat, lon }) {
        return new Quaternion().setFromRotationMatrix(axes(lat, lon).premultiply(this.#turnBack));
    }
}
