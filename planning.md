# Smart aircraft fleet: plan

Remote-controlled aircraft that fly like aircraft. Each one has a full JSBSim flight model and its own
pilot logic. A web page and an LLM command any number of them at a high level ("intercept Viper 2",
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
| Manoeuvres | 120 Hz | Flies a task: route, orbit, intercept, formation, loop, barrel roll... |
| Commands on sen | on demand | Methods on each aircraft. Each is checked and answered with accepted, or refused and why |
| LLM commander | on an order | Reads the situation, turns an order in plain language into commands |

The LLM is slow and can be wrong, so it never touches the controls. If it is late or offline the aircraft
keep flying their last task. The web page and the LLM use the same commands.

```
 browser (web GUI) ──┐ WebSocket            ┌── LLM commander (Python)
                     └──► sen jsonrpc ◄─────┘
                              │
                        sen objects
              ┌───────────────┼───────────────┐
        fleet manager    aircraft 1..n     commander inbox
                              │
                      autopilot + JSBSim ──► rpr.Aircraft on ig.result ──► Iris
```

## Pieces

| Folder | What |
|---|---|
| `flight/` | C++ library: JSBSim aircraft, autopilot, manoeuvres. Knows nothing about sen, so it is tested alone |
| `models/` | One small file per aircraft model: limits, gains, DIS type, moving parts |
| `fleet/` | sen package: the STL interface and the objects that publish the library |
| `web/` | The web GUI: map, aircraft list, telemetry, commands, chat with the commander |
| `commander/` | The LLM commander |
| `config/` | sen configurations to run it |
| `tests/` | Flight tests, interface tests, web tests |

## Steps

- [~] 0. Build sen 0.7.2 (the version Iris uses) and JSBSim 1.3.1 in the test machine
- [ ] 1. Flight library: spawn a model in the air, hold bank, load factor, altitude, heading, speed
- [ ] 2. Handling tuned for each aircraft model
- [ ] 3. Manoeuvres: route, orbit, intercept, formation, aerobatics
- [ ] 4. Wind and turbulence
- [ ] 5. sen objects: fleet manager, aircraft, `rpr.Aircraft` attributes, articulated parts
- [ ] 6. Web GUI
- [ ] 7. LLM commander

Later, not in the first version: take-off and landing, terrain avoidance, weapons and sensors, failures.

## Tests

- **Flight tests** run the real JSBSim models without graphics, faster than real time. For each model: does it
  hold heading, altitude and speed; does it stay inside its load factor, bank and stall limits; how fast does it
  roll and how smoothly; does each manoeuvre finish. They also run in turbulence.
- **sen tests** start the real program, then connect from outside, spawn aircraft, send commands and read back
  the published `rpr.Aircraft` data.
- **Web GUI tests** drive the page in a real browser against the running program.
- **LLM commander tests** use a scripted stand-in for the model, so they are repeatable and free.
