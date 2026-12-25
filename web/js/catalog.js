// Everything the pilots know, with the names that people see. The page, the scenarios and the commander share it.

export const FIGURES = {
    loop: 'Loop', immelmann: 'Immelmann', splitS: 'Split S', barrelRoll: 'Barrel roll',
    aileronRoll: 'Aileron roll', halfCubanEight: 'Half Cuban eight', wingover: 'Wingover', cubanEight: 'Cuban eight',
    reverseHalfCubanEight: 'Reverse half Cuban eight', lazyEight: 'Lazy eight', chandelle: 'Chandelle', slowRoll: 'Slow roll',
    fourPointRoll: 'Four-point roll', eightPointRoll: 'Eight-point roll', knifeEdge: 'Knife edge', invertedFlight: 'Inverted flight',
    verticalRoll: 'Vertical roll', hammerhead: 'Hammerhead', humptyBump: 'Humpty bump', squareLoop: 'Square loop',
    cloverLeaf: 'Clover leaf', outsideLoop: 'Outside loop', bunt: 'Bunt', snapRoll: 'Snap roll', spin: 'Spin',
    tailslide: 'Tailslide', fallingLeaf: 'Falling leaf', cobra: 'Cobra',
};

export const EXERCISES = {
    zoomClimb: 'Zoom climb', emergencyDescent: 'Emergency descent', slowFlight: 'Slow flight', supersonicDash: 'Supersonic dash',
    weightless: 'Weightless parabolas', lowPass: 'Low pass', glide: 'Glide', highAlphaPass: 'High angle of attack pass',
};

export const SEARCHES = { ladder: 'Ladder', expandingSquare: 'Expanding square', sector: 'Sectors' };

export const TACTICS = {
    purePursuit: 'Pure pursuit', leadPursuit: 'Lead pursuit', lagPursuit: 'Lag pursuit', highYoYo: 'High yo-yo', lowYoYo: 'Low yo-yo',
    lagRoll: 'Lag roll', displacementRoll: 'Displacement roll', flatScissors: 'Flat scissors', rollingScissors: 'Rolling scissors',
    breakTurn: 'Break turn and reversal', defensiveSpiral: 'Defensive spiral', extend: 'Extend and come back',
    energyFight: 'Energy fight', anglesFight: 'Angles fight', intercept: 'Intercept', identify: 'Identification pass',
};

// needs: what an order has to say besides who takes part. from: how many it takes.
export const TEAM_TACTICS = {
    shareRivals: { name: 'Share out the rivals', needs: ['rivals'], from: 1 },
    wingman: { name: 'Leader and wingman', needs: ['rivals'], from: 2 },
    bracket: { name: 'Bracket', needs: ['rivals'], from: 2 },
    pincer: { name: 'Pincer', needs: ['rivals'], from: 2 },
    highLow: { name: 'High and low', needs: ['rivals'], from: 2 },
    decoy: { name: 'Decoy pair', needs: ['rivals'], from: 2 },
    dragAndBag: { name: 'Drag and bag', needs: ['rivals'], from: 2 },
    sandwich: { name: 'Sandwich', needs: ['rivals'], from: 2 },
    split: { name: 'Defensive split', needs: ['rivals'], from: 2 },
    weave: { name: 'Thach weave', needs: ['rivals', 'heading'], from: 2 },
    lufbery: { name: 'Lufbery circle', needs: ['rivals', 'size'], from: 2 },
    patrol: { name: 'Combat air patrol', needs: ['rivals', 'point', 'heading', 'size'], from: 1 },
    sweep: { name: 'Sweep', needs: ['rivals', 'point', 'heading', 'size'], from: 1 },
    escort: { name: 'Escort', needs: ['charge', 'rivals'], from: 1 },
    regroup: { name: 'Regroup', needs: ['heading'], from: 1 },
};

export const DISPLAYS = {
    pitchOut: { name: 'Pitch-out and rejoin', needs: [], from: 2 },
    tacticalTurn: { name: 'Tactical turn', needs: ['heading'], from: 2 },
    crossoverBreak: { name: 'Crossover break', needs: [], from: 2 },
    bombBurst: { name: 'Bomb burst', needs: [], from: 2 },
    oppositionPass: { name: 'Opposition pass', needs: ['point', 'heading'], from: 2 },
    heart: { name: 'Heart', needs: ['point', 'heading'], from: 2 },
    missingMan: { name: 'Missing man', needs: ['point', 'heading'], from: 3 },
    skyWriting: { name: 'Sky writing', needs: ['point', 'heading', 'text'], from: 5 },
};

export const SMOKES = { white: 'White', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', off: 'No smoke' };

// What can break. engine: whether it is about one of the engines. short: how it reads in a list of what is wrong.
export const FAILURES = {
    engineFailure: { name: 'Engine failure', short: 'has failed', engine: true, note: 'It stops for good. With no other engine left the aircraft glides, and comes down gently if the ground is flat.' },
    flameOut: { name: 'Flame-out', short: 'is out', engine: true, note: 'The engine goes out, and the pilot starts it again within half a minute.' },
    engineFire: { name: 'Engine fire', short: 'is on fire', engine: true, note: 'The pilot shuts the engine down, and the fire goes out after a while.' },
    fuelLeak: { name: 'Fuel leak', short: 'Fuel leak', note: 'Full tanks last seven minutes. After that the aircraft glides.' },
    flapsStuck: { name: 'Stuck flaps', short: 'Flaps stuck', note: 'They come out halfway and stay there. The pilot flies slowly to spare them.' },
    gearStuck: { name: 'Stuck landing gear', short: 'Gear stuck out', note: 'It falls out and stays out. The pilot flies slowly to spare it.' },
    rudderStuck: { name: 'Stuck rudder', short: 'Rudder stuck', note: 'It stays to one side, and the aircraft flies a little sideways.' },
    aileronsStuck: { name: 'Stuck aileron', short: 'Aileron stuck', note: 'One is stuck off centre, and the other one has to do the work of both.' },
    hydraulics: { name: 'No hydraulic pressure', short: 'No hydraulics', note: 'The controls are slow and do not go all the way.' },
    wingDamage: { name: 'Damaged wing', short: 'Wing damaged', note: 'The end of the right wing is torn: less lift there, and more drag.' },
};

// What is wrong with an aircraft, one text for each trouble. Old recordings say nothing about it.
export const troublesOf = ({ troubles = [], model }) => troubles.map(({ failure, engine, burning }) => {
    const { short, engine: one } = FAILURES[failure];
    if (!one) return short;
    return `${model.engines > 1 ? `Engine ${engine}` : 'Engine'} ${failure === 'engineFire' && !burning ? 'burnt out' : short}`;
});

const pairs = (i, d) => [(i % 2 ? -1 : 1) * d * (Math.floor(i / 2) + 1), d * (Math.floor(i / 2) + 1), 0];
// A shape for the first followers; whoever is left flies behind in a wide vic.
const shape = places => (i, d) => {
    if (places[i]) return places[i].map(x => x * d);
    const [right, behind] = pairs(i - places.length, d), last = Math.max(...places.map(p => p[1]));
    return [right, behind + (last + 1) * d, 0];
};

// Offsets in a formation for the i-th follower: metres [right, behind, above].
export const FORMATIONS = {
    'Vic': pairs,
    'Echelon right': (i, d) => [d * (i + 1), d * (i + 1), 0],
    'Echelon left': (i, d) => [-d * (i + 1), d * (i + 1), 0],
    'Line abreast': (i, d) => [(i % 2 ? -1 : 1) * d * (Math.floor(i / 2) + 1), 0, 0],
    'Trail': (i, d) => [0, d * 1.5 * (i + 1), -d * 0.1 * (i + 1)],
    'Diamond': shape([[-1, 1, 0], [1, 1, 0], [0, 2, 0]]),
    'Finger four': shape([[-1, 1, 0], [1, 1, 0], [2, 2, 0]]),
    'Fluid four': shape([[-1, 0.6, 0], [7, 1, 0.5], [8, 1.6, 0.5]]),
    'Box': shape([[4, 0, 0], [0, 5, 0], [4, 5, 0]]),
    'Wall': (i, d) => [(i % 2 ? -1 : 1) * d * 4 * (Math.floor(i / 2) + 1), 0, 0],
    'Combat spread': (i, d) => [(i % 2 ? -1 : 1) * d * 20 * (Math.floor(i / 2) + 1), 0, d * 4 * (Math.floor(i / 2) + 1)],
    'Arrow': shape([[-1, 1, 0], [1, 1, 0], [-2, 2, 0], [2, 2, 0], [0, 1.6, 0], [0, 2.9, 0], [0, 4.2, 0]]),
    'Big V of nine': shape([[-1, 1, 0], [1, 1, 0], [-3, 3, 0], [3, 3, 0], [-4, 4, 0], [-2, 4, 0], [2, 4, 0], [4, 4, 0]]),
    'Stack': (i, d) => [0, d * 0.6 * (i + 1), d * 0.8 * (i + 1)],
};

// Who flies where: [name, its leader, right, behind, above]. In flights of four, each flight is a finger four whose first one
// has its place in the large shape.
export function places(leader, followers, form, space, flights = false) {
    if (!flights) return followers.map((name, i) => [name, leader, ...FORMATIONS[form](i, space)]);
    const all = [leader, ...followers], far = form === 'Combat spread' ? space : 5 * space;
    return all.flatMap((name, i) => {
        if (i === 0) return [];
        if (i % 4 === 0) return [[name, leader, ...FORMATIONS[form](i / 4 - 1, far)]];
        return [[name, all[i - (i % 4)], ...FORMATIONS['Finger four'](i % 4 - 1, space)]];
    });
}

const KINDS = {
    aircraft: 'aircraft', groundVehicle: 'ground vehicle', amphibiousVehicle: 'amphibious vehicle', surfaceVessel: 'ship',
    submersibleVessel: 'submarine', spacecraft: 'spacecraft', multiDomainPlatform: 'platform', other: 'platform',
};
export const kindOf = contact => KINDS[contact.kind];

// The order that every member of a team gets.
export const teamOrder = (tactic, members, { rivals = [], charge = '', point, headingDeg = 0, sizeKm = 20, text = '' } = {}) => ({
    tactic, members, rivals, charge, hasPoint: Boolean(point), latitudeDeg: point?.lat ?? 0, longitudeDeg: point?.lon ?? 0, headingDeg, sizeKm, text,
});
