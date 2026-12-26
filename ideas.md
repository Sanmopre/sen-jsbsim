<a href="README.md"><img src="app/icon.svg" alt="TALOS" width="56" align="right"></a>

# Ideas

What could be added to the fleet. Nothing here is decided. Part of it has been built since, such as most manoeuvres and tactics, the
cameras, the terrain from Iris, recordings, missiles in the picture and the 2D map; [planning.md](planning.md) has what is there. Written on
23 December 2026, after reading this repository, its RPR FOM files, JSBSim 1.3.1 and the documentation of Iris.

**Sizes** are guesses: **S** is one small change, **M** has several parts, **L** is a project of its own.

**Contents:** [Where to start](#where-to-start) · [Manoeuvres](#1-manoeuvres) · [Tactics](#2-tactics) ·
[Formations and displays](#3-formations-and-displays) · [Take-off, landing and the ground](#4-take-off-landing-and-the-ground) ·
[Missions](#5-missions) · [Pilots](#6-pilots) · [Aircraft models](#7-aircraft-models) ·
[Systems and failures](#8-systems-and-failures) · [Weather](#9-weather) · [What to publish](#10-what-to-publish) ·
[Effects](#11-effects) · [Web page](#12-web-page) · [Commander](#13-commander) · [Scenarios and games](#14-scenarios-and-games) ·
[Tools and tests](#15-tools-and-tests) · [Other programs](#16-other-programs) · [Good to know](#good-to-know)

## Where to start

1. **[Smoke, fire, contrails and damage](#10-what-to-publish) (P1 to P4, S).** Iris draws all of them already from attributes of
   `rpr.Aircraft` that the fleet leaves empty. This gives the most to look at for the least work.
2. **[Cameras for Iris](#10-what-to-publish) (P5, M).** The fleet publishes the views, so Iris shows a cockpit, a chase plane or a
   tower without anybody touching it.
3. **[Terrain](#4-take-off-landing-and-the-ground) (G1, M).** The pilots take the sea level as ground. Low flying, landing, valleys and
   ground vehicles all wait for this.
4. **[Take-off and landing](#4-take-off-landing-and-the-ground) (G2 to G5, L).** The largest gap in a simulator of aircraft, and
   the start of airports, carriers and whole missions.
5. **[Team tactics](#2-tactics) (T9 to T16, M).** The mock fight is every pilot for themselves today. Pairs that work together
   would change how the Huelva scenario looks.
6. **[Record and replay](#12-web-page) (W1, M).** sen has a recorder already, and a good fight deserves a second look.

---

## 1. Manoeuvres

Today: heading, hard turn, route, orbit, and seven figures (loop, Immelmann, split S, barrel roll, aileron roll, half Cuban eight,
wingover). Like those, each new one is flown with stick, rudder and throttle, and refused by models that cannot do it.

### Aerobatic figures

| # | Idea | How it is flown | Size |
|---|---|---|---|
| M1 | Cuban eight | Two half Cuban eights, one after the other. Nearly free | S |
| M2 | Reverse half Cuban eight | Up at 45 degrees, half roll, then pull through | S |
| M3 | Lazy eight | Two slow wingovers, one to each side. Good for transports and light aircraft too | S |
| M4 | Chandelle | A climbing half turn that ends just above the stall | S |
| M5 | Slow roll and point roll | A level roll in 2, 4 or 8 stops. Needs the rudder and forward stick to hold the nose up | M |
| M6 | Knife edge | Straight on, on the side, held up by rudder and body | M |
| M7 | Inverted flight | Straight, level and upside down, for as long as the engine likes it | S |
| M8 | Vertical roll | Straight up while rolling, until the speed is gone | S |
| M9 | Hammerhead | Straight up, then a turn around the rudder at the top, and down again. Best with a propeller | M |
| M10 | Humpty bump | Straight up, a tight half loop, and straight down | S |
| M11 | Square loop, clover leaf | A loop with corners; four loops that each turn 90 degrees | M |
| M12 | Outside loop, bunt | Pushing instead of pulling. Few models may do it, so mostly good refusals | M |
| M13 | Snap roll | A stall on one wing on purpose. Depends on how good the model is past the stall | M |
| M14 | Spin and recovery | Three turns down and out again. The recovery is the interesting part | L |
| M15 | Tailslide, falling leaf | Falling backwards, or from side to side. Check first what JSBSim does at zero speed | L |
| M16 | Cobra, high angle of attack pass | Only for a model with thrust vectoring, such as the F-22 | L |
| M17 | Figure sequences | A list of figures flown without a break, planned for speed and height. "Loop, half Cuban, point roll, wingover" | M |
| M18 | Figures by drawing | Draw a line in 3D on the page and the pilot flies what is possible of it | L |

### Everyday and test flying

| # | Idea | What it is | Size |
|---|---|---|---|
| M19 | Racetrack and holding pattern | Two straight legs and two half turns, with a proper entry. Used by tankers, patrols and airliners | S |
| M20 | Climb to altitude at best speed | The fastest or cheapest climb, worked out from the model | M |
| M21 | Zoom climb | Speed traded for height, up to above the ceiling and back over the top | S |
| M22 | Emergency descent | Idle, speed brakes, steep spiral | S |
| M23 | Arrive at a time | "Over Huelva at 12:04:30". The pilot changes speed to be there on the second | M |
| M24 | Slow flight, stall and recovery | Gear and flaps out, down to the shudder, then a clean recovery | M |
| M25 | Supersonic dash | Through Mach 1 and back, with the fuel it costs | S |
| M26 | Weightless parabola | About 20 seconds at 0 g, again and again, as research aircraft fly it | S |
| M27 | Low pass | Fast and low along a line, then a steep pull up. Over the sea today, over land after G1 | S |
| M28 | Glide | Engine off at best glide speed. Shows how far each model gets | S |
| M29 | Search patterns | Ladder, expanding square and sector search over an area | S |
| M30 | Fly by hand | One person takes the stick of one aircraft with a gamepad in the browser, with the autopilot as a safety net | M |

## 2. Tactics

Today: chase, evade, and a mock fight in which each pilot chooses alone between chasing and shaking off. All of this stays a contest of
flying, in which being behind somebody is the score.

### One against one

| # | Idea | What the pilot does | Size |
|---|---|---|---|
| T1 | Pursuit curves | Points ahead of, at or behind the rival, to close in, hold or avoid flying past. The base for the next ones | S |
| T2 | High and low yo-yo | Climbs out of a turn to not overshoot, or dips into it to cut the corner | M |
| T3 | Lag roll, displacement roll | Rolls around the outside of the rival's turn to stay behind | M |
| T4 | Flat and rolling scissors | Two aircraft weave across each other, each trying to be the slower one. Superb to watch | M |
| T5 | Break turn and reversal | The hardest turn at the right moment, and back when the rival flies past | S |
| T6 | Defensive spiral | A steep turning dive where the height pays for the speed | M |
| T7 | Extend and come back | Leaves with full power and no load, then turns around with speed in hand | S |
| T8 | Energy or angles | The model decides the style: a P-51 dives and climbs away, an F-16 turns. Uses the performance that `tools/tune` can measure | M |

### Two and more

| # | Idea | What the team does | Size |
|---|---|---|---|
| T9 | Leader and wingman | The wingman keeps a loose place, watches behind the leader, and calls when somebody comes up | M |
| T10 | Bracket | Two aircraft split left and right, so that the rival can turn towards only one | M |
| T11 | Drag and bag | One lets itself be chased past the other | M |
| T12 | Thach weave | Two weave across each other so that each passes behind the other's chaser | M |
| T13 | Defensive split, sandwich | The pair splits in two or turns in together around the chaser | M |
| T14 | Lufbery circle | Everybody covers the one ahead in one big circle. Made for the P-51s | S |
| T15 | Sharing out rivals | The team decides who takes whom, so that three do not chase one. An easy win for the Huelva scenario | S |
| T16 | Regroup | Everybody breaks off, meets at a point and forms up again | S |

### Before the fight

| # | Idea | What it is | Size |
|---|---|---|---|
| T17 | Combat air patrol | Pairs fly a racetrack in turns, one always facing the threat, and relieve each other when fuel gets low | M |
| T18 | Intercept | The fastest or least visible way to meet somebody far away, ending behind them | M |
| T19 | Escort | Fighters weave above a transport and turn towards whoever comes near, then return | M |
| T20 | Sweep | A line of pairs flies ahead and clears an area | S |
| T21 | Pincer, high-low, decoy pair | Ready-made ways to come in from several sides, as one order for a group | M |
| T22 | Identification pass | Intercepts an airliner, comes up beside it, rocks the wings and leads it away. Uses real rules for civil interception | M |
| T23 | Hiding in terrain, clouds and sun | Pilots only see what is in view, so valleys, clouds and the sun become useful. Needs G1 and A3 | L |

## 3. Formations and displays

Today: vic, echelon left and right, line abreast, trail and diamond.

| # | Idea | What it is | Size |
|---|---|---|---|
| F1 | More shapes | Finger four, fluid four, box, wall, combat spread, arrow, big V of nine, stack. Only offsets in `web/js/orders.js` | S |
| F2 | Changing shape in flight | From diamond to line abreast on a call, with safe ways across | M |
| F3 | Formation of formations | Flights of four that keep their place in a squadron of sixteen | S |
| F4 | Formation loop and roll | A whole diamond through a loop. The place of a follower has to turn with the leader, not with the horizon | L |
| F5 | Pitch-out and rejoin | One after the other breaks away every two seconds, then joins up again | S |
| F6 | Tactical turns | A line abreast 2 km wide turns 90 degrees and everybody ends up in place | M |
| F7 | Display figures | Bomb burst, opposition pass, crossover break, heart in the sky, missing man | M |
| F8 | Display team | A complete show in the style of the Patrulla Águila, with coloured smoke (P2) and a script on the page | L |
| F9 | Sky writing | Give a word, and five aircraft write it with smoke dots | M |
| F10 | Shapes from a picture | Forty light drones or Cessnas make a logo seen from the ground | M |
| F11 | Towing | A glider or a banner behind a tow aircraft. JSBSim can apply an outside force for the rope | L |

## 4. Take-off, landing and the ground

| # | Idea | What it is and needs | Size |
|---|---|---|---|
| G1 | Terrain | The height of the land from the same open tiles as the page, kept on disk, handed to JSBSim through its ground callback. The pilots look ahead and keep clear of it | M |
| G2 | Take-off | Roll, rotate, gear up, climb out. JSBSim has the wheels, brakes and steering already | M |
| G3 | Landing | Glide path, flare, touch down, brakes, spoilers. Today everything below 3 m counts as a crash, so that rule needs the vertical speed | L |
| G4 | Approaches | Straight in along an ILS, the overhead break of fighters, and the traffic circuit of a Cessna | M |
| G5 | Go-around, touch and go | When the runway is not free or the approach is poor | S |
| G6 | Airports | Runways from open data. Huelva has no large airport, so Seville, Jerez, Rota or Morón would be the bases | M |
| G7 | Taxiing | From the parking place to the runway and back, along a graph of taxiways | L |
| G8 | Take-off in formation | Pairs side by side, or a stream every ten seconds | S after G2 |
| G9 | Aircraft carrier | A ship that sails, a catapult and arresting wires. JSBSim ships `catapult.xml` and `hook.xml`, our F-16 has a hook, and Iris has a CVN-65 with a wake. The A-4F is the right aircraft for it | L |
| G10 | Emergency landing | On a beach or a road, after an engine failure (S1) | M |
| G11 | Short and rough fields | The C-130 on a dirt strip | M |
| G12 | Low level flight | Along a valley at 150 m, through the Alps, with the terrain on the page. Needs G1 | M |

## 5. Missions

Tasks that take several manoeuvres and several minutes. Each could be one command, and one tool for the commander.

| # | Idea | What happens | Size |
|---|---|---|---|
| X1 | Air-to-air refuelling | A tanker flies a racetrack. Receivers queue, connect, take fuel and leave. JSBSim has a refuelling switch, and close formation is there already | L |
| X2 | Scramble | Two fighters go from the ground to an intercept in the shortest time | M after G2 |
| X3 | Search and rescue | A C-130 searches a stretch of sea for a boat of another program and circles over it | M |
| X4 | Parachute drop | A C-130 slows down, opens the ramp and lets go of persons (P11) or crates (P12) over a point, with the wind counted in | M |
| X5 | Fire fighting | Aircraft take turns dropping water over a forest fire, a real theme in Huelva. Smoke, water and fire can all be published | L |
| X6 | Reconnaissance | Flies strips over an area so that a camera in Iris sees all of it | M |
| X7 | Maritime patrol | Goes from ship to ship, one low pass over each, and reports what it is. Uses contacts | S |
| X8 | Airline traffic | Airliners on real airways with climb, cruise and descent, as life in the background | M |
| X9 | Medical or VIP flight | From A to B in the least time, with an escort | S |
| X10 | Air policing | An airliner that stops answering, and a pair that goes to look. Combines X2 and T22 | M |
| X11 | Weather flight | Flies through a storm and publishes the wind it measures | S after A2 |
| X12 | Random jobs | Every aircraft gets a random sensible job, for ever. A living sky with nobody at the page | M |

## 6. Pilots

| # | Idea | What it is | Size |
|---|---|---|---|
| L1 | Skill | Rookie to ace: reaction time, how close to the limits, how steady in formation | S |
| L2 | Character | Bold, careful, stubborn. Changes when they give up a chase and how close they fly | S |
| L3 | G tolerance | Grey-out and blackout after too long at high load, instead of today's simple tiredness. Shown as tunnel vision on the page | M |
| L4 | Eyes | A pilot sees only what is not behind the wings, too far, in cloud or in the sun, and can lose somebody | M |
| L5 | Radio calls | "Viper 2, break left!" as text in the news, then as speech in the browser | S |
| L6 | Fuel sense | Says when only the way home is left, and leaves by itself. Today the pilot only warns | S |
| L7 | Mistakes | Overshoots, wrong heading, late answers. Rare, and off by default | S |
| L8 | Learning pilots | One autopilot demand per step is a fine action for reinforcement learning, and the library is much faster than real time without sen | L |
| L9 | Pilots written in Python | A script decides the manoeuvres of one aircraft through sen's Python component. A contest of scripts | M |
| L10 | Memory and statistics | Hours flown, time spent behind others, figures done. A logbook for each name | S |

## 7. Aircraft models

Each needs a file in `models/`, its gains from `tools/tune` and the flight tests. JSBSim 1.3.1 has data for all of these except where
noted. None has been tried here, and JSBSim itself marks many as alpha or beta, so expect corrections as with the F-16 and C-130.

| # | Aircraft | Why | Size |
|---|---|---|---|
| R1 | F-4N Phantom, F-104, F-80C | More fighters of different ages, for fights between unequal ones | S each |
| R2 | F-22 | Thrust vectoring, for M16. Its JSBSim file is under the GPL, which matters for the release | M |
| R3 | T-37, T-6 Texan II, PC-7 | Trainers. The PC-7 suits a display team | S each |
| R4 | B-17, OV-10 | Four propellers to publish, and a twin that flies slowly | M |
| R5 | B747, 787, MD-11, Fokker 50 and 100 | Traffic for the background, and the 747 as a tanker | S each |
| R6 | Concorde | Mach 2 at 55,000 ft, with a nose that droops | M |
| R7 | DHC-6 Twin Otter, L-410 | Short runways and parachutists | S each |
| R8 | J-3 Cub, Camel, Fokker Dr.I, Wright Flyer | Slow and old. A dogfight at 90 knots looks completely different | M |
| R9 | Gliders (SGS 1-26 and 2-33) | Need thermals (A5) and a pilot who looks for them | M |
| R10 | Helicopter (AH-1S) | `helicopterMainRotor` and `helicopterTailRotor` exist in the RPR FOM. Needs a different autopilot that can hover | L |
| R11 | Quadcopter (F450) | Small drones in swarms. Also a new autopilot | L |
| R12 | Airships and balloons | Slow giants for a festival over Huelva | M |
| R13 | X-15, Space Shuttle | Dropped from high up and gliding down from the edge of space | L |
| R14 | Flying boat (Short S.23) | Lands on water, which JSBSim models with its hydrodynamics system | L |
| R15 | Eurofighter, F/A-18, A400M | What Spain flies. **Not in JSBSim**: a model has to be made from public figures. Iris has 3D models of the F/A-18 and A400M already | L each |
| R16 | Loads | Fuel tanks, cargo and passengers as point masses that change how it flies | S |
| R17 | Versions and paint | F-16A, C and D by DIS code, and `camouflageType` | S |

## 8. Systems and failures

This serves the first aim of the project, a detailed simulation behind each `rpr.Platform`.

| # | Idea | What it is | Size |
|---|---|---|---|
| S1 | Engine failure | Flame-out, relight, flying on with the other one. JSBSim can stop each engine | S |
| S2 | Stuck and lost surfaces | A flap that stays out, a rudder that does not move. The pilot has to notice and cope | M |
| S3 | Fuel system | Tanks, pumps, leaks, crossfeed, dumping. A leak shifts the balance and can be seen as a trail | M |
| S4 | Hydraulics and electrics | Pumps, circuits and buses with what hangs on each. Gear and brakes go when the pressure goes | L |
| S5 | Emergency gear | The gear does not lock, so it is shaken out or landed without. Needs G3 | M |
| S6 | Bird strike, lightning, icing | Events with consequences: thrust, instruments, drag and weight | M |
| S7 | Instruments that lie | A blocked pitot tube, and the difference between what is true and what is shown | M |
| S8 | Overload | Too much g bends the aircraft and costs performance from then on | S |
| S9 | Afterburner and engine temperature | Stages of the afterburner, heat for infrared pictures, limits on time | M |
| S10 | Cabin and oxygen | Pressure over height, and what happens when it is lost | S |
| S11 | Failure panel | A page with a switch for each failure, for one aircraft or by chance | S |
| S12 | Damage in the mock fight | Points for time behind a rival, shown as light smoke for those who lost. Game rules, no weapon model | S |

## 9. Weather

Today: one wind and one turbulence for everybody.

| # | Idea | What it is | Size |
|---|---|---|---|
| A1 | Wind by height | Several layers, with a jet stream for the airliners | S |
| A2 | Storms | Areas with strong turbulence and up and down draughts, which pilots fly around | M |
| A3 | Clouds and visibility | Layers that hide aircraft from each other's pilots (L4), and that the page draws | M |
| A4 | Real weather | Wind, temperature and pressure of today from an open forecast service | M |
| A5 | Thermals and mountain waves | Rising air for gliders, wind over ridges. Waves need G1 | M |
| A6 | Gusts | Single gusts of a known shape. JSBSim has them ready, as `atmosphere/cosine-gust` | S |
| A7 | Microburst | The classic danger on approach. JSBSim has a place for it but the code there is empty, so we would write it | M |
| A8 | Wake turbulence | A Cessna that crosses behind an A320 gets rolled. Also makes flying behind a tanker honest | M |
| A9 | Temperature and pressure | A hot day in Seville: longer take-offs, weaker engines | S |
| A10 | Night and seasons | Time of day decides the lights, the page and who sees whom | S |

## 10. What to publish

Today: `rpr.Aircraft`, `rpr.Munition`, `rpr.Expendables`, and the events `weaponFire` and `munitionDetonation`.
The column **Iris** says whether Iris shows it now, according to its documentation of 18 December 2026. The classes marked with \*
come from the FOM files in this repository, so their types are generated already.

### Attributes and objects for the picture

| # | Idea | What to publish | Iris | Size |
|---|---|---|---|---|
| P1 | Contrails | `trailingEffectsCode`\*, by temperature and height, not only by altitude | Yes | S |
| P2 | Smoke | `engineSmokeOn`\* as display smoke, or for old engines at full power | Yes, in one colour | S |
| P3 | Fire and smoke plumes | `flamesPresent`\*, `smokePlumePresent`\* for failures (S1) | Yes | S |
| P4 | Damage | `damageState`\* from slight to destroyed. An aircraft that crashes could fall burning instead of vanishing | Yes | S |
| P5 | Cameras | `iris.AttachView`, `FreeView` and `GimbalView` on `ig.env`: cockpit, chase, tower, a gimbal that tracks a rival. The film director of the page's *Tour* could steer them. Needs the STL files of Iris | Yes | M |
| P6 | Wreckage | Parts that fall after a collision, as `rpr.Expendables`\* or a class of their own | As flares, so they need their own mapping | M |
| P7 | Lights with meaning | `navigationLightsOn`\* and others switched by night, war, take-off or a call to flash | Not yet | S |
| P8 | Canopy, ramp, refuelling probe | `hatchState`\*, `rampDeployed`\*, and articulated parts. JSBSim's F-16 has a canopy that opens | Parts if the model has them | S |
| P9 | Signatures | `infraredSignatureIndex`\*, `radarCrossSectionSignatureIndex`\* by engine power and angle | Not yet | S |
| P10 | Tanks and pods under the wings | Objects with `isPartOf`\* and `relativeSpatial`\*, or attached parts | Not yet | M |

### Other objects in the world

| # | Idea | What to publish | Iris | Size |
|---|---|---|---|---|
| P11 | Parachutists | `rpr.Human`\* with stance `parachuting`, falling simply. Also a pilot who bails out before a crash | A cube | S |
| P12 | Crates and dropped tanks | `rpr.Supplies`\* under parachutes | A cube | S |
| P13 | Ships | `rpr.SurfaceVessel`\* on a route: fishing boats off Huelva, or a carrier with the DIS type 1.3.225.1.2.1.0 | The carrier with its wake; others a cube | M |
| P14 | Cars and airport vehicles | `rpr.GroundVehicle`\* along roads. Iris has eight civilian car types and a pickup. Needs G1 | Yes | M |
| P15 | Airport things | Windsock, tower, hangars and beacons as `rpr.CulturalFeature`\* | A cube | S |
| P16 | Birds | Flocks as `rpr.NonHuman`\*, which pilots avoid | A cube | M |
| P17 | Balloons and kites | Slow obstacles for a rally | A cube | S |
| P18 | Rings and pylons | Gates for races (C1) | A cube, which would even do | S |
| P19 | Satellites | `rpr.Spacecraft`\* from public orbit data | A cube, very far away | M |
| P20 | Smoke and burning ground | `rpr.EnvironmentObject`\* and its children for craters, smoke and flames after a crash | Not read | M |

### What the aircraft know and send out

These have no picture in Iris. They make the fleet useful to other simulations, and the web page can draw them.

| # | Idea | What to publish | Size |
|---|---|---|---|
| P21 | Transponder | `rpr.NatoIFFTransponder`\* with squawk code, ident, altitude and emergency 7500, 7600 or 7700. Easy, and airliners need it | S |
| P22 | Radios | `rpr.RadioTransmitter`\* and `RadioReceiver`\* with frequency and whether somebody is talking (L5) | S |
| P23 | Voice | The spoken calls as `encodedAudioRadioSignal`\* | L |
| P24 | Search radar | `rpr.EmitterSystem`\* and `RadarBeam`\* with a simple sweeping cone and a list of who is in it. For maps and displays, not for guiding anything | M |
| P25 | Weather and altimeter radar | `EmitterSystem`\* with the functions for weather and for radar altimeters | S |
| P26 | Collisions as RPR events | `collision`\* with both masses and speeds, next to today's `munitionDetonation`. The event is part of `rpr.Aircraft` here already | S |
| P27 | Formations as units | `rpr.AggregateEntity`\* with the shape (`vee`, `wedge`, `line`, `column`) and its members. On a bus of its own, since Iris would draw it as a cube | M |
| P28 | Refuelling and supplies | `serviceRequest`\*, `resupplyOffer`\*, `resupplyReceived`\* between tanker and receiver (X1) | S after X1 |
| P29 | Simulation control | `startResume`\*, `stopFreeze`\*, `createEntity`\*, `removeEntity`\*, so that another program can run the exercise. They need a class that carries them in `fom/mapping.xml` | M |
| P30 | Event reports | `eventReport`\* for things such as out of fuel, next to the `news` | S |
| P31 | Weather | Iris does not read any yet, but NETN has classes for wind, clouds and precipitation. Their files would have to be added here | M |
| P32 | Time of day | `ig_interface.CelestialSphere`, so that all programs share one sun. Iris has the class and does not read it yet | S |
| P33 | Data link | Every aircraft of a team shares what it sees, as tracks. Shows the difference between what is true and what is known | L |
| P34 | Flight plan and intent | A `fleet.` class with the path of the next minute, for the page and for avoiding each other | S |
| P35 | More instruments | Engine temperatures, fuel in each tank, g history, what the autopilot wants. Useful for S1 to S9 | S |

## 11. Effects

Effects stay at the level of a video game, as [planning.md](planning.md) says: made-up numbers, nobody harmed.

| # | Idea | What it is | Size |
|---|---|---|---|
| E1 | Confetti and fireworks | Coloured bursts for the end of a display. Iris would need new colours, the page is quick | S |
| E2 | Flare patterns | An angel shape, a curtain, or one of each aircraft in turn. Only timing | S |
| E3 | Water drop | A cloud of drops for fire fighting (X5) | M |
| E4 | Paintball | A bullet that arrives leaves a coloured mark on the page and counts a point. Nothing else changes | S |
| E5 | Vapour | White vapour over the wings at high g and a cone near Mach 1. Drawn by the page, and later by Iris | M |
| E6 | Sonic boom | A ring on the map that shows where it is heard, and the sound | S |
| E7 | Tyre smoke, dust and spray | On touch down, on dirt, and low over the sea | S after G3 |
| E8 | Laser show, searchlights | Beams from the ground at night | S |
| E9 | Shooting gallery | Balloons as targets for the game missiles, which pop | S |

## 12. Web page

| # | Idea | What it is | Size |
|---|---|---|---|
| W1 | Record and replay | A record button, then a bar to go back and forth. sen has the recorder and the replayer | M |
| W2 | Cockpit view | From inside, with a head-up display: speed, height, horizon, g and a marker on the rival | M |
| W3 | Instrument panel | A page for one aircraft with round or glass instruments, for a tablet next to the screen | M |
| W4 | Fly with a gamepad | See M30 | M |
| W5 | Fight analysis | Speed, height, g and turn rate of two aircraft over time, and who was behind whom | M |
| W6 | Performance charts | Turn rate against speed for each model, with the aircraft as a moving dot on it | M |
| W7 | Scenario editor | Place aircraft, draw routes, give orders at times or on conditions, and save it as a file. Today a scenario is code | L |
| W8 | Radar scope | A round display for controllers, with labels, vectors and history dots (P21) | M |
| W9 | Film director | *Tour* with better cuts: fly-by, slow motion, from the wing, two-shot | M |
| W10 | Sound | Engines by distance and speed, wind, the boom of E6, radio voices | M |
| W11 | Satellite picture and buildings | Colour on the relief. Mind the terms of each source | M |
| W12 | Time | Pause, slow motion, and up to ten times faster for long flights. The library can do it; all buses have to follow | M |
| W13 | Several people | Each with a team and a password, so that friends can play blue against red | L |
| W14 | Phone page | Big buttons for a few orders | S |
| W15 | VR | The 3D view with a headset, or the fight as a model on a table | L |
| W16 | Export | Tracks for Tacview, Google Earth (KML) or CSV | S |
| W17 | Orders on the picture | Right click on an aircraft or the ground for a menu, and drag to turn | S |
| W18 | Photo mode | Stop, move the camera, choose the light and save a large picture | S |

## 13. Commander

First of all, try it with the real Claude: so far only a stand-in has played it.

| # | Idea | What it is | Size |
|---|---|---|---|
| K1 | Two commanders | One for blue and one for red, who do not see each other's orders. Claude against Claude over Huelva | M |
| K2 | Voice | Speak the order and hear the answer, with the speech functions of the browser | S |
| K3 | Air traffic controller | Keeps all aircraft apart, gives clearances and lines them up for landing | M |
| K4 | Commentator | Tells the fight like a sports reporter, from the news and the positions | S |
| K5 | Debrief | Afterwards says what happened, who did well and what to try next, with times that jump in the replay (W1) | M |
| K6 | Scenario writer | "Make me an evening air show with four teams" becomes a scenario file for W7 | M |
| K7 | Standing orders | "Whenever somebody gets below 20 % fuel, send them home", kept and watched by the program, not by Claude | M |
| K8 | Flying instructor | Watches a person at the gamepad (M30) and gives advice | M |
| K9 | Smaller model for simple orders | "Viper 1, heading 270" does not need the largest one. Faster and cheaper | S |
| K10 | Order book | A set of orders with the right result, to measure how good the commander is and compare models | M |
| K11 | Through MCP | The commands as MCP tools, so that any assistant can fly. sen has a gateway for this | S |

## 14. Scenarios and games

| # | Idea | What it is | Size |
|---|---|---|---|
| C1 | Air race | Pylons and rings over the Ría de Huelva, with times and a ranking | M |
| C2 | Aerobatic contest | Every pilot flies the same sequence in a box of 1 km, and a program gives marks for roundness and heading | M |
| C3 | Air show over El Rompido | Solos, teams, historic aircraft and a finale, about 15 minutes | M |
| C4 | Capture the flag | Teams have to orbit a point for a minute without being chased away | M |
| C5 | Tag | One aircraft is "it" until it spends five seconds behind somebody else | S |
| C6 | Tournament | One against one, model against model, a hundred times, with a table at the end. Runs without the page, faster than real time | S |
| C7 | Historic scenes | 1917 with Camels, 1944 with Mustangs and a B-17, the 1970s with Phantoms | M |
| C8 | Seville approach | A busy evening: airliners, a Cessna that is lost, and one emergency | L |
| C9 | Alps crossing | Bad weather, icing and low passes, with a C-130 and light aircraft | M |
| C10 | Rescue off the coast | Search, find, drop a raft, lead a ship there | L |
| C11 | Carrier day | Start, patrol, refuel and land | L |
| C12 | Endless sky | X12 as screen saver, with the film director (W9) | S after X12 |
| C13 | Exercise with ground and sea | Together with the ground vehicle and the ship that this project is to have, all as `rpr.Platform` | L |

## 15. Tools and tests

| # | Idea | What it is | Size |
|---|---|---|---|
| D1 | Check against real figures | Climb, top speed and turn rate of each model against published ones, as a table in the documentation | M |
| D2 | Benchmark | How many aircraft fit in real time: 23 take less than one core, but where is the end? | S |
| D3 | Several cores | One thread for each group of aircraft, for hundreds of them | M |
| D4 | Same start, same end | A fixed seed and stepped time, so that a fight can be repeated exactly | S |
| D5 | Compare two versions | Fly the same scenario before and after a change and show the differences | M |
| D6 | Model workshop | A page that shows a new JSBSim model, its limits, gains and moving parts, and what is missing | M |
| D7 | Data for training | Thousands of flights saved as tables, for learning pilots (L8) or recognising manoeuvres | M |
| D8 | Manoeuvre recogniser | Names what an aircraft is doing from its path alone, also for contacts. Feeds K4 and K5 | M |
| D9 | Check of the bus | Reports what looks wrong in published objects: jumps, impossible speeds, empty fields | S |

## 16. Other programs

| # | Idea | What it is | Size |
|---|---|---|---|
| O1 | Real traffic | Airliners over Andalusia from OpenSky as `rpr.Aircraft`, which appear here as contacts. Read its terms first | M |
| O2 | DIS gateway | The fleet in any simulator that speaks DIS, which is close to RPR | M |
| O3 | FlightGear or X-Plane | Fly there and meet the fleet here. JSBSim can already send its state to FlightGear | M |
| O4 | Two fleets | Two computers, blue against red. Contacts work already but have not been tried between two machines | S |
| O5 | Handing over | An aircraft moves from one program to another in flight. sen has no ownership transfer, so it would be our own agreement | L |
| O6 | Avoiding contacts better | Collisions with aircraft of other programs, agreed by both sides through the `collision` event | M |
| O7 | Hardware | A stick, throttle or a small motion platform driven from the bus | M |
| O8 | Ground station for drones | The fleet speaks MAVLink, so known drone software can show and command it | M |

## Good to know

- **Only the F-16 has a 3D model in Iris** among our ten aircraft; the other nine are drawn as cubes of 40 m. Models and a line for
  each in the configuration of Iris would do more for the picture than most ideas here.
- **Whatever is an `rpr.BaseEntity` on the entity bus is drawn by Iris.** What has no model becomes a cube, so invisible things
  belong on another bus. Radios, transponders and radars are no `BaseEntity` and do no harm.
- **Iris reads no weather and no time of day** from the bus yet. Both are on its roadmap.
- **Not on this list:** realistic flight, guidance, seekers or damage of weapons. Weapons stay visual effects.
- **What unlocks the most:** G1 (terrain) for low flight, landing, cars and mountain weather; G2 and G3 for airports, carriers and
  whole missions; W1 (replay) for analysis, debriefs and films; D4 (repeatable flights) for tournaments and comparisons.

## Sources

- This repository, the RPR FOM 2.0 files in [fom/rpr](fom/rpr), and the `aircraft`, `systems` and `src` folders of
  [JSBSim 1.3.1](https://github.com/JSBSim-Team/jsbsim).
- Iris: [entities](https://github.com/Sanmopre/Iris/blob/main/docs/features/entities.md),
  [effects](https://github.com/Sanmopre/Iris/blob/main/docs/features/effects.md),
  [what it reads](https://github.com/Sanmopre/Iris/blob/main/docs/sen/consumed.md) and its
  [roadmap](https://github.com/Sanmopre/Iris/blob/main/docs/development/roadmap.md).
- Manoeuvres: [basic fighter manoeuvres](https://en.wikipedia.org/wiki/Basic_fighter_maneuvers) and
  [aerobatic manoeuvres](https://en.wikipedia.org/wiki/Aerobatic_maneuver).
- sen: [recorder](https://airbus.github.io/sen/latest/components/recording.html),
  [Python](https://airbus.github.io/sen/latest/components/py.html) and
  [MCP gateway](https://airbus.github.io/sen/latest/components/mcp_gateway.html).
- The ideas about other tools and services (OpenSky, DIS, FlightGear, X-Plane, MAVLink, forecasts) are from general knowledge and
  were not looked into.
