// Which 3D model each aircraft has, and where its moving parts are. The files in web/models/tacview are from Tacview and unchanged:
// see the README.md there. The numbers are in the units and axes of the file: x to the right wing, y up, z to the tail.
//
// scale: metres per unit of the file. nose, tail: their z. span: of the wings. seat: [y, z] of the eyes of the pilot.
// glass: what is dark, and taken off for whoever looks out from inside: names of groups of the file, or an outline [z, y] seen from the side,
// which reaches `glassWidth` to both sides.
// wing, tail: parts of the right side, and mirrored on the left. The hinge goes from x[0], z[0] to x[1], z[1], and the part reaches from there
// as far back as `deep`. y: between which heights to look for it. group: the file has it as a group of its own, which ends in L01 or R01.
// whole: turns about a line across, at z `about`.
// turn: angle in radians of a part whose value goes from 0 to 1. brake: such a part in the middle. brakes: doors on both sides, with the hinge at the front.
// rudder: the same, standing up: the hinge goes from y[0], z[0] to y[1], z[1]. fin: from y and z on it has the colour of the team.
// props, jets: [x, y, z, radius], with those at x > 0 also on the left. gear: [x, y, z] of its top, how far down it reaches, radius of the wheel.
export const SHAPES = {
    f16: {
        file: 'FixedWing.F-16.obj', scale: 1, nose: -8.8, tail: 6.2, span: 9.6, paint: 0x9aa5ae, seat: [0.93, -4.45], glass: ['Glass_Canopy01', 'Glass01'], dark: ['EngineL01'],
        parts: [
            { move: ['Aileron', 'Flap'], group: 'Aileron', x: [1.09, 3.65], z: [1.44, 1.8] },
            { move: ['LeadingEdgeFlapSlat'], group: 'Volet', x: [1.36, 4.61], z: [-0.9, 1.3], up: true },
            { move: ['Stabilator'], group: 'Elevator', x: [1.08, 2.86], about: 4.9 },
            { move: ['speedBrake'], group: 'Brake', number: '01', x: [0.71, 1.08], z: [4.57, 4.57], turn: -0.8 },
            { move: ['speedBrake'], group: 'Brake', number: '02', x: [0.71, 1.07], z: [4.57, 4.57], turn: 0.8 },
        ],
        rudder: { group: 'RudderL01', y: [1.24, 3.22], z: [4.33, 5.4] }, fin: { y: 1.24, z: 2.8 },
        jets: [[0, 0.07, 5.5, 0.5]], gear: { main: [0.85, -0.4, 1, 1.5, 0.33], nose: [0, -0.7, -2.9, 1.2, 0.24] }, hook: [-0.55, 3.3],
    },
    f15: {
        file: 'FixedWing.F-15.obj', scale: 1, nose: -12.3, tail: 7.2, span: 12.9, paint: 0x8d9aa6, seat: [1.45, -6.7], glass: ['Glass_Canopy01', 'Glass01'], dark: ['EngineL01', 'EngineR01'],
        parts: [
            { move: ['Flap'], group: 'Flap', x: [1.93, 3.9], z: [1.82, 1.82] },
            { move: ['Aileron'], group: 'Aileron', x: [3.91, 5.6], z: [1.83, 2.2] },
            { move: ['Stabilator'], group: 'Elevator', x: [1.52, 4.25], about: 5.6 },
        ],
        brake: { group: 'BrakeL01', x: [-0.51, 0.51], z: [-3.33, -3.33], turn: -0.8 },
        rudder: { groups: ['RudderL01', 'RudderR01'], y: [0.63, 3.05], z: [5.15, 5.6] }, fin: { y: 0.75, z: 3, from: 1.6 },
        jets: [[0.72, -0.08, 5.6, 0.48]], gear: { main: [1.35, -0.6, 1.2, 1.5, 0.42], nose: [0, -0.6, -6.5, 1.5, 0.32] },
    },
    t38: {
        file: 'FixedWing.T-38.obj', scale: 1, nose: -7.4, tail: 6.7, span: 7.7, paint: 0xe8ebee, seat: [1.0, -3.3], glass: [[-4.6, 0.55], [-3.7, 1.5], [-1, 1.5], [-1, 0.62]], glassWidth: 0.5,
        parts: [
            { move: ['Flap'], x: [0.98, 1.95], z: [2.05, 2], deep: 1, y: [-0.3, 0] },
            { move: ['Aileron'], x: [1.95, 3], z: [2, 1.93], deep: 1, y: [-0.3, 0] },
            { move: ['Stabilator'], x: [0.79, 3], z: [3.9, 3.9], deep: 3, y: [-0.3, 0.04], about: 5.1 },
        ],
        brake: { x: [-0.35, 0.35], z: [-0.6, -0.6], deep: 0.9, y: [-0.8, -0.2], turn: 0.8 },
        rudder: { y: [0.9, 2.2], z: [5.3, 5.2], deep: 1 }, fin: { y: 0.95, z: 3 },
        jets: [[0.33, 0.1, 6.6, 0.28]], gear: { main: [1.3, -0.15, 1.2, 1.1, 0.25], nose: [0, -0.4, -4.3, 1, 0.2] },
    },
    a4: {
        file: 'FixedWing.A-4.obj', scale: 1, nose: -6.1, tail: 8.2, span: 8.4, paint: 0xc9d2d8, seat: [1.62, -3], glass: [[-4.3, 0.95], [-3.4, 1.9], [-1.6, 1.9], [-1.6, 1.05]], glassWidth: 0.42,
        parts: [
            { move: ['Flap'], x: [0.86, 2.35], z: [3, 3], deep: 1, y: [-0.3, 0.2] },
            { move: ['Aileron'], x: [2.4, 3.9], z: [3.05, 3.05], deep: 1, y: [-0.3, 0.2] },
            { move: ['Stabilator'], x: [0.3, 2.2], z: [5.5, 5.5], deep: 3, y: [1.36, 1.62], about: 7.1 },
        ],
        brakes: { x: 1.2, y: [0.45, 1.05], z: 4.4, deep: 1.1 },
        rudder: { y: [1.65, 3.6], z: [7.3, 7.6], deep: 1 }, fin: { y: 1.66, z: 4.2 },
        jets: [[0, 0.6, 7.3, 0.4]], gear: { main: [1.2, -0.2, 0.9, 1.6, 0.28], nose: [0, -0.3, -3.6, 1.6, 0.24] },
    },
    p51d: {
        file: 'FixedWing.P-51D.obj', scale: 1, nose: -3.8, tail: 6.1, span: 11.3, paint: 0xc8ccd0, seat: [0.85, 0.2], glass: [[-0.75, 0.5], [-0.1, 1.1], [1.2, 1.05], [2, 0.5]], glassWidth: 0.4,
        parts: [
            { move: ['Flap'], x: [1.1, 3.35], z: [0.85, 0.6], deep: 1, y: [-1, -0.2] },
            { move: ['Aileron'], x: [3.4, 5.3], z: [0.6, 0.38], deep: 1, y: [-1, -0.1] },
            { move: ['Stabilator'], x: [0.16, 1.9], z: [4.9, 4.85], deep: 0.8, y: [0.05, 0.35] },
        ],
        rudder: { y: [-0.1, 1.6], z: [5.45, 5.4], deep: 1 }, fin: { y: 0.75, z: 4.4 },
        props: [[0, 0, -3.27, 1.68]], blades: 4, gear: { main: [1.8, -0.5, -0.7, 1.4, 0.35], nose: [0, -0.1, 4.4, 0.6, 0.15] },
    },
    c172: {
        file: 'FixedWing.C172.obj', scale: 0.912, nose: -2.95, tail: 5.75, span: 12.06, paint: 0xf1efe8, seat: [1.15, -0.3], wide: true, glass: [[-1.4, 0.2], [-0.85, 0.72], [0.9, 0.62], [1.7, 0.2]], glassWidth: 0.56,
        parts: [
            { move: ['Flap'], x: [0.62, 2.93], z: [0.46, 0.46], deep: 1, y: [0.4, 0.9] },
            { move: ['Aileron'], x: [2.93, 5.87], z: [0.46, 0.33], deep: 1, y: [0.4, 0.95] },
            { move: ['Stabilator'], x: [0.2, 1.5], z: [4.58, 4.58], deep: 1, y: [-0.3, 0] },
        ],
        rudder: { y: [-0.2, 1.4], z: [4.8, 5.36], deep: 1 }, fin: { y: 0.35, z: 3.4 },
        props: [[0, 0, -2.61, 0.98]], blades: 2,
    },
    // Tacview has no Schweizer 2-33: an ASK 21, also a training glider with two seats.
    sgs233: {
        file: 'FixedWing.ASK21.obj', scale: 1.036, nose: -2.3, tail: 4.54, span: 14.95, paint: 0xf4d35e, seat: [0.45, -1.2], glass: [[-1.75, 0.12], [-1, 0.6], [0, 0.6], [0.4, 0.22]], glassWidth: 0.4,
        parts: [
            { move: ['Aileron'], x: [3.7, 7.2], z: [0.42, 0.28], deep: 0.6, y: [0, 0.5] },
            { move: ['Stabilator'], x: [0.05, 1.12], z: [4.25, 4.25], deep: 0.5, y: [0.98, 1.1] },
        ],
        rudder: { y: [0, 0.97], z: [4.2, 4.2], deep: 0.5 }, fin: { y: 0.2, z: 3.5 },
    },
    // Nor a Cessna 310: a Diamond DA42, also a light one with two propellers.
    c310: {
        file: 'FixedWing.DA42.obj', scale: 0.854, nose: -3.3, tail: 5.23, span: 13.18, paint: 0xf1efe8, seat: [0.95, -0.9], wide: true, glass: [[-1.9, 0.3], [-1, 0.95], [0.5, 0.95], [1, 0.3]], glassWidth: 0.66,
        parts: [
            { move: ['Flap'], x: [2.2, 3.85], z: [0.4, 0.38], deep: 0.6, y: [-0.2, 0.35] },
            { move: ['Aileron'], x: [3.9, 6.3], z: [0.38, 0.3], deep: 0.6, y: [-0.1, 0.5] },
            { move: ['Stabilator'], x: [0.03, 1.45], z: [4.9, 4.9], deep: 0.6, y: [1.25, 1.42] },
        ],
        rudder: { y: [0.3, 1.24], z: [4.75, 4.9], deep: 0.8 }, fin: { y: 0.35, z: 3.5 },
        props: [[1.72, 0.04, -1.68, 0.96]], blades: 3, gear: { main: [1.72, -0.2, 0.3, 1.2, 0.26], nose: [0, -0.4, -2.5, 1, 0.22] },
    },
    c130: {
        file: 'FixedWing.C-130.obj', scale: 1, nose: -12, tail: 18.9, span: 39.7, paint: 0x8f9a94, seat: [3.1, -9], wide: true, glass: [[-10.7, 1], [-9.9, 1.9], [-9.2, 1.9], [-9.2, 1]],
        parts: [
            { move: ['Flap'], x: [2.15, 10.4], z: [3.1, 2.6], deep: 2.5, y: [1.4, 2.6] },
            { move: ['Aileron'], x: [10.6, 18.9], z: [2.65, 1.75], deep: 2.5, y: [1.4, 2.8] },
            { move: ['Stabilator'], x: [0.9, 7.7], z: [15.9, 15.7], deep: 2, y: [1.6, 2.2] },
        ],
        rudder: { y: [2.6, 8.6], z: [16.1, 15.6], deep: 2.5 }, fin: { y: 2.8, z: 11 },
        props: [[5.06, 1.55, -3.07, 2.15], [10.09, 1.66, -3.07, 2.15]], blades: 4, gear: { main: [1.7, -1.2, 1.5, 1.5, 0.7], nose: [0, -1.2, -8.5, 1.5, 0.5] },
    },
    b737: {
        file: 'FixedWing.B737-MAX-8.obj', scale: 1, nose: -18.7, tail: 19.9, span: 35.9, paint: 0xf3f5f7, seat: [2.5, -15.4], wide: true, glass: [[-17.2, 0.55], [-16.3, 1.35], [-15.4, 1.35], [-15.4, 0.6]],
        parts: [
            { move: ['Flap'], x: [2, 11], z: [1, 3.2], deep: 2, y: [-1, 0.6] },
            { move: ['Aileron'], x: [11.1, 16], z: [3.5, 5.2], deep: 1.5, y: [0, 1.1] },
            { move: ['Stabilator'], x: [1.2, 4.8], z: [17.8, 19.55], deep: 1.6, y: [1.3, 2.7] },
        ],
        rudder: { y: [3, 8.9], z: [17, 18.95], deep: 2.5 }, fin: { y: 2.7, z: 11.5 },
        gear: { main: [2.9, -0.8, 1.2, 2.3, 0.55], nose: [0, -1.5, -14, 2, 0.4] },
    },
    a320: {
        file: 'FixedWing.A320.obj', scale: 0.716, nose: -22, tail: 26.5, span: 47.63, paint: 0xf3f5f7, seat: [3.4, -18], wide: true, glass: [[-20.6, 0.9], [-19.4, 2], [-18.4, 2], [-18.4, 1]],
        parts: [
            { move: ['Flap'], x: [2.9, 16], z: [2.2, 6.1], deep: 3, y: [-1.9, 1] },
            { move: ['Aileron'], x: [16.3, 22.5], z: [6.3, 8.95], deep: 2, y: [0, 1.4] },
            { move: ['Stabilator'], x: [1.9, 9.2], z: [21.93, 24.45], deep: 2, y: [0.6, 2.2] },
        ],
        rudder: { y: [4, 11.4], z: [21.2, 25.6], deep: 3.5 }, fin: { y: 3.4, z: 13 },
        gear: { main: [3.8, -1.2, 2.5, 3.4, 0.8], nose: [0, -2, -16, 2.8, 0.55] },
    },
    // Only for the platforms of other programs.
    helicopter: { file: 'Rotorcraft.UH-60.obj', scale: 1, nose: -6, tail: 14.8, span: 16.5, paint: 0x6d7a6a, fin: { y: 1.5, z: 11 } },
    tank: { file: 'Vehicle.Tank.M1.obj', scale: 1, nose: -5.7, tail: 4.2, span: 3.94, paint: 0x8b9488, fin: { y: 1.9, z: -9 } },
    amphibious: { file: 'Vehicle.APC.BTR-80.obj', scale: 1, nose: -3.9, tail: 3.9, span: 2.9, paint: 0x8b9488, fin: { y: 1.75, z: -9 } },
    ship: { file: 'Watercraft.Frigate.obj', scale: 1, nose: -63.5, tail: 62, span: 17.7, paint: 0x8f9aa2, fin: { y: 9, z: -99 } },
    submarine: { file: 'Watercraft.Project 877.obj', scale: 1, nose: -32.4, tail: 42.1, span: 13, paint: 0x59636a, fin: { y: 4.7, z: -99 } },
    missile: { file: 'Missile.AIM-9M.obj', scale: 1, nose: -1.55, tail: 1.47, span: 0.5, paint: 0xffffff },
};
