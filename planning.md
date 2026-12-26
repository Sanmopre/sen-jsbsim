# Smart aircraft fleet: plan

Remote-controlled aircraft that fly like aircraft. Each one has a full JSBSim flight model and its own
pilot logic. A web page and an LLM command any number of them at a high level ("get behind Viper 2",
"hold over the bay"), and every one of them is published on sen as an `rpr.Aircraft`, so Iris can draw it.

This replaces the first prototype (terminal UI, joystick, one aircraft).

Status marks: `[x]` works and is tested, `[~]` in progress, `[ ]` not started.

## Priorities

1. **Realistic movement.** Nothing ever sets an aircraft's position, attitude or speed after it spawns.
   All control goes through the same stick, rudder, throttle and gear inputs a pilot has, and JSBSim works
   out the motion. If the aircraft cannot do something, it does not happen.
2. **Several aircraft models** in the same run, each with its own limits and handling.
3. **Many aircraft** at once, commanded from one web page or by the LLM.
4. **Full `rpr.Aircraft` data**, including every moving part the flight model has.

## Layers

| Layer | Rate | Job |
|---|---|---|
| Flight model (JSBSim) | 120 Hz | Aerodynamics, engines, fuel, landing gear, wind and turbulence |
| Autopilot | 120 Hz | Turns wanted bank, load factor and speed into stick, rudder and throttle, inside the model's limits |
| Manoeuvres | 120 Hz | Flies a task: route, orbit, formation, loop, barrel roll, chase, mock fight... |
| Commands on sen | on demand | Methods on each aircraft. Each is checked and answered with accepted, or refused and why |
| LLM commander | on an order | Reads the situation, turns an order in plain language into commands |

The LLM is slow and can be wrong, so it never touches the controls. If it is late or offline the aircraft
keep flying their last task. The web page and the LLM use the same commands.

```
 browser (web GUI) ──┐ WebSocket            ┌── LLM commander (Node)  
                     └──► sen jsonrpc ◄─────┘
                              │
                        sen objects
              ┌───────────────┼───────────────┐
        fleetManager     aircraft 1..n     commandManager 
                              │
                      autopilot + JSBSim ──► rpr.Aircraft on ig.result ──► Iris
```

## Pieces

| Folder | What |
|---|---|
| `flight/` | C++ library: JSBSim aircraft, autopilot, pilot. Knows nothing about sen, so it is tested alone |
| `models/` | One file per aircraft model: limits, cruise, gains, DIS code, moving parts. `models/jsbsim/` has two corrected JSBSim aircraft |
| `fom/` | The RPR FOM 2.0 as a sen package, and the event sources of Iris |
| `iris/` | The cameras, sensors and answers of Iris as a sen package: Iris' own STL files, unmodified |
| `fleet/` | sen package: the STL interface and the objects that publish the library |
| `web/` | The web page, plain JavaScript without a build step. `vendor/` has the packed libraries of others. `js/sen.js` and `js/fleet.js` also serve the commander and the tests |
| `web/scenarios/` | The mock fight over Huelva |
| `commander/` | The LLM commander, Node 22. `services/` has one file for each kind of language model |
| `config/` | The sen configuration |
| `tools/` | `vendor` packs the libraries of the page (`npm ci && npm run build`), `tune` finds the gains of a model, `get-sen.sh` downloads sen, `play.js` plays the scenario without a browser |
| `release/` | The release for Windows and Linux: what goes in |
| `app/` | The window of the release, made with Electron: starts sen and the commander, shows the page, understands speech. `launcher.cpp` is the program in the top folder |
| `tests/` | Flight tests (C++), commander and end-to-end tests (JavaScript) |

## Decisions

- **A person flies through the same pilot.** The stick asks for a roll rate and a load, and the autopilot flies them inside the limits, so every
  model can be flown with a gamepad, and the pilot is there when the ground comes near. Rivals see no difference.
- **Every manoeuvre is flown.** A figure is a list of steps such as "pull until the nose is up" with a goal for each, and the pilot
  moves the controls until it is reached. Who cannot do it (too little height, wrong model) refuses first. Before a dive the
  pilot works out the height that it takes to come out of it, by flying it ahead in thought.
- **A team has no brain of its own.** Every member gets the same order with the same list, and works out its part from what it
  sees. So nothing is lost when one of them leaves, and it works across programs.
- **The rope to the glider is a force** at the tail of the one and the nose of the other, inside JSBSim: a spring with a damper that
  can only pull, and that breaks.
- **Flares and explosions are simple on purpose.** A flare is a point that falls against the drag of the air for five seconds.
  A crash removes the aircraft and is told as a `munitionDetonation`; an explosion that is asked for harms nobody. The
  realism is in the aircraft.
- **Missiles and bullets are video game effects.** A missile is a point that moves straight at its target at a fixed, made-up
  speed; a bullet is a point that moves straight on. No motor, aerodynamics, guidance or damage, and it should stay that way.
- **What breaks, breaks between the pilot and the flight model.** `Systems` (`flight/src/systems.cpp`) changes the controls on their way to JSBSim,
  starves engines, drains tanks and pulls at a wing. The pilot is not told before it would notice, and then gets the model with lower
  limits, so every manoeuvre minds them unchanged; to get out of a dive it may still use all that the aircraft can do. Without an
  engine it flies like a glider. Failures only come from an order, never from missiles, bullets or by themselves.
- **The simulation library first, sen second.** `flight/` runs hundreds of times faster than real time without sen, which
  makes it possible to fly every model through every manoeuvre in under a minute.
- **The gains are computed, not guessed.** `tools/tune` flies each model many times and picks the gains, with limits on
  how hard they may be and on how fast a hand moves the stick. Without those limits the tuner finds jittery controls.
- **Position goes out with dead reckoning.** A new position is sent only when a receiver that extrapolates would be more than
  2 cm or 0.06 degrees off. Twenty-three aircraft take well under one processor core.
- **The commander does not know which language model it has.** `commander/services.js` says what a model has to offer; there is one
  file for the Claude API and one for the chat completions that Ollama, LM Studio, llama.cpp and others speak. `config/commander.json` chooses.
- **One tool for each command.** The tools check every input, put right what small models write a little wrong,
  refusals of the pilots go back to the model, and a new order cuts a wait short.
- **Short orders need no language model.** `web/js/phrases.js` takes the usual radio calls apart with fixed rules, and only when every word
  makes sense. A model takes seconds, and a pilot told to break should not. Pilots answer with the reply of the command itself, so
  what is heard is what happens.
- **Ears and voices are those of the browser**, so there is nothing to install.
- **The window is Electron.** It has the engine of Chrome inside, so the page, its 3D view and the microphone are the same on Windows and Linux, whatever is
  installed. WebView2 and WebKitGTK are smaller, but they are parts of the system and differ between the two. It also has a Node, which runs the commander.
- **The window has ears of its own**, as Electron has no speech recognition: sherpa-onnx with NVIDIA's Canary 180M Flash (`app/ears.js`). Of six models it understood
  the most orders. It does not know names such as Viper, so `web/js/mending.js` looks for the words of the radio that sound most like what was heard, and
  the rules of `phrases.js` decide which version makes sense. In recordings of 160 short orders with artificial voices, that takes it from 66 to 143 right, and one was taken for another.
- **The assistant is rules first, a model second.** `web/js/requests.js` takes the usual questions and requests, one pattern for each whole sentence, so a
  half-understood one is never carried out. The rest goes to the commander, whichever model that is, which answers in its name and can use the page
  through `commandManager`, in the same words. `web/js/happenings.js` is the only place that finds out what happens; the assistant, the commander and
  the effects all listen to it.
- **Its voice comes with the window.** Linux often has no voices, and those of Windows differ from one computer to the next. `app/mouth.js` runs Kokoro in a
  process of its own and looks the sounds of words up in a dictionary; names that are not in it get simple rules. On two cores of a cloud computer a sentence
  takes about 0.8 of its own length to make, so sentences are made one ahead.
- **Nothing outlives the window.** sen and the commander run under the launcher (`--keep`), which ends them when the window is gone, also after a crash.
- **Contacts are only seen, never touched.** The pilots get them as traffic, extrapolated to each of their steps, so every
  manoeuvre works with them unchanged. Who is too slow to fly with gets circled over, or low passes in a mock fight. The page
  and the commander read them as `fleet.Contact`, so that the dead reckoning is in one place.
- **Cameras go through `cameraManager`.** Iris takes its cameras as objects of a host, whose settings only that host can change, so the
  page asks the fleet for them. The settings are Iris' own types, so there is nothing to translate.
- **The ground is asked for, not loaded.** Iris answers one place at a time and only knows what it has loaded, so the flight library
  keeps what it has heard, and works out itself which places matter to somebody soon. The pilots get the highest ground in
  their way as if it were below them, so that whatever minded the ground before minds mountains too.
- **The buses are settings.** Each is a property in `config/fleet.yaml`, read by sen itself. Page, commander and tests find them
  through `buses.json` and the fleet manager, so a name is not written down in the code of any of them.
- **Recordings are made by sen's recorder, and played by the fleet.** The replayer of sen cannot share a program with live
  objects: it changes how sen shows every object of the classes that it plays, and the live ones then crash. `fleet/src/playback.cpp`
  plays instead, with the replayed objects of sen (`fleet/sen_replayer/`) and the types of each recording kept apart.
- **The fleet steps aside for a recording.** Both may have the same names. It waits, and goes on from where it was.
- **The page works without internet.** Relief comes from files in `heights/`, or else from open elevation tiles if there is a connection.
- **Heights come over sen, not from the web server.** That one keeps every file in memory, many times over. `heightManager` reads single squares
  from the disk, and the page asks for them on a connection of its own. The files are a release of their own (`heights.yml`), since 1 GB with every version would be a waste.
- **Cesium draws, three.js only thinks.** Cesium has the globe, the 3D Tiles and the only canvas. The shapes and the maths of the aircraft stay
  in three.js, and `web/js/stage.js` hands them to Cesium, so that a mountain hides an aircraft behind it.
- **The 2D map is the same scene** through a lens without perspective, with labels in place of the aircraft. So orders, routes and
  tiles work in it without code of their own.
- **The page is a chart, not a landscape.** No atmosphere and no colours of nature, as Santiago asked: what counts are heights, places and who is where.
  Height lines and grid are drawn by the shader of the globe (`web/js/chart.js`), so they are sharp from any distance and work on any
  terrain. Names and signs are on a canvas above it, which leaves out what would cover something else.
- **The ground is a choice of the browser, not a setting in `config/`.** A token of Cesium ion is a secret, and files get committed.
- **The libraries of the page are packed small.** While it starts, sen's web server takes over 100 bytes of memory for each byte in
  `web/`. So Cesium goes in as one packed file with only what is used, which the browser unpacks.
- **Pilots differ a little.** In a mock fight some pull harder than others, always the same for the same name, and nobody can
  pull hard for long. Otherwise equal aircraft would circle for ever.

## Corrections to JSBSim aircraft

- **F-16:** the yaw damper overwrote the pilot's rudder, so the aircraft slipped through every turn.
- **C-130:** the engines push directly instead of through a propeller, because JSBSim takes the thrust of a turbine for power there
  and leaves 80 N per engine. The propellers on the bus turn at the constant 1020 rpm of the real ones.
- **F-15:** the afterburner only lights when the throttle goes to 2, so its model file has `throttle-range="2"`.
- **F-16 and F-15** take off with more fuel than JSBSim gives them, enough for a long mock fight.

## Steps

- [x] 0. Build sen 0.7.2 (the version Iris uses) and JSBSim 1.3.1
- [x] 1. Flight library: spawn in the air, hold bank, load factor, altitude, heading, speed
- [x] 2. Handling tuned for each of the eleven models
- [x] 3. Manoeuvres: route, orbit, hard turn, formation, seven figures, avoiding others
- [x] 4. Wind and turbulence
- [x] 5. sen objects: fleet manager, aircraft, complete `rpr.Aircraft` with articulated parts
- [x] 6. Chase, evade and mock fight. Flying only
- [x] 7. Web page
- [x] 8. LLM commander. Tested with a stand-in for Claude; not yet tried with the real one, which needs an account
- [x] 9. Scenario over Huelva: 14 against 5 of mixed models, two aerobatic pilots, a transport and an airliner
- [x] 10. End-to-end tests and automatic checks on GitHub
- [x] 11. Flares, collisions and explosions
- [x] 12. Orders about the platforms of other programs
- [x] 13. Missiles and bullets, only to be seen
- [x] 14. Recording, and playing any recording of sen
- [x] 15. The manoeuvres, tactics, formations and displays of the list of ideas, a glider on a rope, and a display team over Huelva
- [x] 16. Talking to the pilots, and a commander that works with any language model
- [x] 17. The ground from Iris. Tested with a stand-in for Iris; not yet tried with the real one
- [x] 18. A person flies any aircraft, seen from behind, also in a mock fight
- [x] 19. Failures: ten kinds, with fire and smoke on the page and for Iris. Not yet looked at in Iris itself
- [x] 20. Effects: camera flights, target lock, live pictures, events on the map, a hologram of land and aircraft. Not yet tried on a real graphics card

Not done: take-off and landing. Of the manoeuvres and tactics:

- **Cobra:** it needs an engine whose thrust can be turned, and none of the models has one. Pilots refuse it and say so.
- **Hiding behind mountains or in clouds:** the pilots know the ground from Iris but not who can see whom, and there are no clouds.
- **Smoke in colour in Iris:** the RPR FOM has no colour for it. Only the web page shows the colours.

## Tests

`ctest --test-dir build -j 4 --output-on-failure` runs everything in about half an hour; `-LE e2e` leaves the end-to-end tests out. For each pull
request GitHub runs the first part of them on a build (`test.yml`), and every end-to-end test on the unpacked releases for Windows and Linux
(`release.yml`). Both find new test files by themselves.

- **Flight tests** (`flight/...`, about 350 flights) run the real JSBSim models without graphics, faster than real
  time. In every step of every flight they check that nothing jumps: position against speed, speed against acceleration,
  attitude against rotation, and that load, angle of attack, speed and roll rate stay inside the limits of the model.
  On top of that each kind of flight has its own aims: does it hold heading, altitude and speed, also in rough air; does a
  loop come out where it began; does a formation keep its places in a turn; does nobody touch in a mock fight.
  `ground` flies over made-up mountains and counts how often the pilots ask about them.
  `failures` lets everything that can break on every model break, also in the middle of figures and fights, down to a landing without an engine.
  Losing an aircraft in a crash fails any test but the one for crashes.
- **Survival tests** (`survival/...`) fly the same dangers from other starts and in other weather each time: the fight over Huelva, fights with
  little height, orders of every kind to every model, low over the ground, and fights in which one thing after the other breaks. Nobody may be lost. A failure names the number that repeats it.
- **Commander tests** (`commander`) play both the fleet and the language model with stand-ins, so they are repeatable and free. They also
  cover the short orders by radio, the 3D models and how they come apart, and the predicted paths.
- **End-to-end tests** (`e2e/...`) start the real program with the real configuration and connect from outside:
  - `fleet`: every aircraft has a complete `rpr.Aircraft`, its parts move, and the published movement is smooth for a receiver
    that extrapolates it (less than half a metre off). Flares come and go, and explosions and collisions arrive as events.
  - `cameras`: every kind of camera and sensor made on the page, as a second program (`tests/guests/iris.yaml`) receives them over the
    network. It answers like Iris but draws nothing, so what the picture looks like is only known once the real Iris is tried.
  - `terrain`: the stand-in for Iris knows a mountain. An aircraft climbs over it, and the questions are counted.
  - `contacts`: a second program (`tests/guests`) publishes an aircraft, a drone, vehicles, a ship and a submarine over the
    network. The fleet finds them, flies with, over and against them, from the page too, and notices when they are gone.
  - `commander`: an order goes through sen, the commander program and its client library, and comes back. Only the
    Claude API is played by a local server.
  - `radio`: a spoken order goes from the page to the aircraft and comes back as a voice, also through a stand-in for a model on this computer.
    Microphone and loudspeaker are stand-ins too.
  - `web`: a real browser drives the page: the menu, orders to one and to several, a route on the map, adding, removing, weather.
  - `heights`: the relief from files on this computer with the internet blocked, files that come and go, and broken ones.
  - `ground`: the 2D map and its symbols, and each choice of ground, with a small tileset and a stand-in for Cesium ion. When one
    cannot be had, the next best is shown.
  - `recordings`: records and plays from the page, and compares what is shown with what was flown. Also plays a recording that
    another program made, and damaged ones.
  - `window`: opens the window of a release, speaks an order into it, and closes it. Only runs on releases (`APP=<folder>`).
  - `play`: starts a release without its window the way a person does, also when the port is taken. Only runs on releases (`APP=<folder>`).
  - `interface`: calls every method in the interface files with values that make no sense. Nothing changes and nobody falls.
  - `camera_settings`: cameras and sensors with random settings, all read back from the bus that Iris listens to.
  - `recording_faults`: a recording gives other programs the same objects and events at the same pace; odd paths, damaged files and buttons
    pressed at the wrong time are refused or end well.
  - `together`: a fight against the guests, watched by cameras and recorded, then played while guests and Iris stay.
  - `manoeuvres`: every figure by every model, every tactic, also against a guest, every display of a team with smoke, and a towed glider that is recorded and played.
  - `flying`: takes aircraft over with a gamepad, a joystick and the keyboard that the test plays, every model once, wins and loses a round, and takes a seat in the big fight.
  - `failures`: breaks things from the page, and checks what the pilot says, what the page shows and what Iris would get.
  - `effects`: every effect with what it shows, the switch that turns them off, and a computer that is too slow for them.
  - `monkey`: 900 presses of anything on the page. `MONKEY=<number>` gives another order.
  - `display`: plays the show of the display team and watches that all seven stay close, fly on their back together, and never touch.
  - `huelva`: plays the scenario in about four minutes and watches all 23 aircraft: nobody gets closer than 15 m or
    lower than 60 m, no order is refused, the flying is as wild as it should be, and the simulation keeps up with the clock.
