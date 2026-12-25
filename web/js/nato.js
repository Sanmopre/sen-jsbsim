// The symbols of NATO's APP-6 for the flat map: the frame tells the side, the icon what it is, the arrow where it goes.
import { Symbol } from '../vendor/milsymbol.js';

const SIDES = { blue: 3, red: 6, neutral: 4 }; // friend, hostile, neutral
const AIR = '01', SPACE = '05', LAND = '15', SEA = '30', BELOW = '35', UNKNOWN = '00';
const CIVIL = '120100';

// The aircraft of the fleet: the entity of APP-6 by model, or else by category.
const MODELS = { a320: CIVIL, b737: CIVIL, a4: '110102', c130: '110107' };
const CATEGORIES = { fighter: '110104', warbird: '110104', trainer: '110112', transport: '110107', light: CIVIL, glider: CIVIL };

// Platforms of other programs: the entity by the category of their DIS type (SISO-REF-010), or else the one for all.
const KINDS = {
    aircraft: [AIR, '110000', {
        1: '110104', 2: '110102', 3: '110103', 4: '110107', 5: '110110', 6: '110108', 7: '110111', 8: '110116', 9: '110125', 40: '110112', 50: '110300',
        20: '110200', 21: '110200', 22: '110200', 23: '110200', 24: '110200', 25: '110200', 26: '110200',
        80: CIVIL, 81: CIVIL, 83: CIVIL, 84: CIVIL, 85: CIVIL, 86: CIVIL, 87: CIVIL, 88: CIVIL,
        90: '120200', 91: '120200', 92: '120200', 93: '120200', 100: '120400', 101: '120500',
    }],
    groundVehicle: [LAND, '000000', { 1: '120200', 2: '120101', 3: '120103', 4: '110900', 5: '110900', 6: '140100', 7: '140100', 8: '140100', 9: '140100', 28: '110500' }],
    surfaceVessel: [SEA, '110000', {
        1: '120100', 2: '120202', 3: '120202', 4: '120203', 5: '120203', 6: '120204', 7: '120500', 8: '120400', 9: '120307', 10: '120307', 11: '120308',
        12: '120100', 13: '120202', 20: '120206', 50: '120204', 51: '120201', 52: '120202', 54: '120302', 80: '140000', 81: '140000', 82: '140000',
    }],
    submersibleVessel: [BELOW, '110100', {}],
    spacecraft: [SPACE, '110100', {}],
};
KINDS.amphibiousVehicle = KINDS.groundVehicle;

// The code of the symbol for an aircraft or contact, 20 digits.
export function codeOf({ model, team, kind, entityType = '' }) {
    let [set, entity] = [UNKNOWN, '000000'];
    if (model) [set, entity] = [AIR, MODELS[model.id] ?? CATEGORIES[model.category] ?? '110000'];
    else if (KINDS[kind]) {
        const [its, usual, special] = KINDS[kind];
        [set, entity] = [its, special[entityType.split('.')[3]] ?? usual];
    }
    return `100${SIDES[team] ?? SIDES.neutral}${set}0000${entity}0000`;
}

const typeOf = ({ model, name, marking }) => (model ? model.name.split(' ').find(word => /\d/.test(word)) ?? model.name : marking && marking !== name ? marking : '');

// What is written on the map for somebody: a key that changes when it has to be drawn again, and how: { svg, x, y }, with the middle of the frame at x, y.
// brief: only with the name
export function symbolFor(who, { chosen, brief }) {
    const { name, instruments: i } = who, code = codeOf(who), flies = code.slice(4, 6) === AIR;
    const direction = (Math.round(i.headingDeg / 3) * 3) % 360, moves = i.speedKt > 1;
    const texts = brief ? {} : { type: typeOf(who), speed: `${Math.round(i.speedKt / 5) * 5} kt`, altitudeDepth: flies ? `${Math.round(i.altitudeFt / 100) * 100} ft` : '' };
    const options = {
        size: 30, standard: 'APP6', civilianColor: false, uniqueDesignation: name, ...texts, ...(moves ? { direction } : {}),
        infoSize: 42, infoColor: '#fff', infoOutlineColor: '#10181e', infoOutlineWidth: 10, ...(chosen ? { outlineColor: '#f2b84b', outlineWidth: 14 } : {}),
    };
    return {
        key: `${code}${JSON.stringify(options)}`,
        draw() {
            const symbol = new Symbol(code, options), { x, y } = symbol.getAnchor();
            return { svg: symbol.asSVG(), x, y };
        },
    };
}
