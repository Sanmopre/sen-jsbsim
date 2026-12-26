# sen-jsbsim

A fleet of remote-controlled aircraft that fly like aircraft. Each one has a full
[JSBSim](https://github.com/JSBSim-Team/jsbsim) flight model and a pilot of its own who moves nothing but stick, rudder,
throttle and gear. You say what to do, from a web page or in plain language, and every aircraft is published on
[sen](https://github.com/airbus/sen) as an `rpr.Aircraft` with all its moving parts.

- **Eleven models:** F-16C, F-15C, A-4F, T-38A, P-51D, C-130H, Boeing 737, Airbus A320, Cessna 172 and 310, and a glider that
  a light aircraft tows.
- **Commands:** heading, altitude, speed, routes, orbits, holding patterns, searches, arriving on time, a line drawn in the sky,
  27 aerobatic figures and any sequence of them, and what test pilots do.
- **Fly yourself:** take any aircraft over, with a gamepad, a joystick or the keyboard, also in the middle of a mock fight.
- **Tactics**, flying only: 16 for one aircraft, such as yo-yos, scissors and intercepts, and 15 for a team, such as bracket,
  sandwich, Thach weave, patrol and escort.
- **Formations and displays:** 14 shapes that change without crossing, loops flown together, and with smoke: bomb burst,
  opposition pass, a heart, writing in the sky.
- **Other programs' platforms:** aircraft, vehicles, ships and every other `rpr.Platform` that another sen program publishes
  can be followed, chased, evaded, and taken as leader or rival, like the aircraft of the fleet.
- **Flares and explosions**, kept simple: flares that fall and burn out, and an explosion where aircraft collide or hit the
  ground, or wherever you ask for one. They are there to be seen and fool or harm nobody.
- **Missiles and bullets**, as in a video game and only for the picture: a missile goes straight at its target at one made-up
  speed, a bullet flies straight on, and whoever they reach flies on unharmed.
- **Failures:** let engines fail or burn, fuel leak, flaps, gear or controls stick. The flight model feels it, the pilot copes, and
  [page and Iris show it](docs/web-page.md#failures).
- **Mountains:** with Iris running, the pilots know its terrain and [stay above it](docs/web-page.md#mountains).
- **Web page:** the whole fleet in 3D on a Cesium globe, or on a [2D map with NATO symbols](docs/web-page.md#the-2d-map), with instruments, trails and orders
  for one or many. It is a dark [chart](docs/web-page.md#the-chart) with height lines, airports, runways and radio beacons. The [ground](docs/web-page.md#the-ground) is open relief, your own 3D Tiles, or the maps of Cesium ion.
- **[Effects](docs/web-page.md#effects)** like in the operations room of a film, each showing something real: a flight down from space, target locks, live camera pictures, events that pulse on the map,
  land that rises as a hologram, predicted paths, and aircraft that come apart as lines of light. One switch turns them off.
- **Cameras for Iris:** free ones, attached ones and ones on a gimbal, with daylight and infrared sensors, made on the web page.
- **Recordings:** record what happens with one button, and play any recording of sen, also those of other programs.
- **Radio:** hold a key and say the order. The pilots answer aloud. Short orders are understood at once, without any language model.
- **Talos**, [the voice of the room](docs/assistant.md): ask it for a status report, who is lowest on fuel or to show you somebody, by voice or in writing. It passes
  orders on to the pilots, and says by itself when an engine burns or a missile is on its way. It answers to Jarvis too.
- **Commander:** a program that turns orders in plain language into commands, with the help of a language model: one that runs on
  your computer, such as in Ollama, or Claude.
- **Two scenarios over Huelva, Spain:** fourteen aircraft against five in a mock fight with missiles and bullets that harm nobody, and a display team of seven with smoke.

![From the whole earth down to the fight over Huelva, and an F-16 that comes apart as a hologram](docs/images/effects.gif)

![The web page: an F-16 over the Alps with its instruments and the menu with its orders](docs/images/menu.jpg)

![Flying yourself in the mock fight over Huelva](docs/images/flying.jpg)

## Documentation

- [The web page](docs/web-page.md): every view, order and dialog, with pictures.
- [Talos](docs/assistant.md): the voice of the room, what it understands and what it tells.
- [The commander](docs/commander.md): orders in plain language, and choosing the language model, also one on your computer.
- [On the sen bus](docs/bus.md): what is published, how to show it in Iris, and how to command it from another program.
- [Plan and design](planning.md): how it works inside, what is where, the decisions, and how it is tested.
- [Ideas](ideas.md): what could come next. Nothing in it is decided.

## Download and play

Take the file for your computer from the [releases](https://github.com/Sanmopre/sen-jsbsim/releases). Everything is inside:
sen, JSBSim, the window and all libraries.

- **Windows:** extract `fleet-<version>-windows-x64.zip` and double-click `Fleet.exe`. The program is not signed, so Windows may
  warn about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-<version>-linux-x64.tar.gz` and double-click
  `fleet`, or run `./fleet`. It needs a desktop, such as GNOME or KDE.

The program opens in a window of its own, with five aircraft over the Alps. **Right-click an aircraft** for everything it can do, or to
fly it yourself. **More > Scenario** starts the mock fight over Huelva. Closing the window stops it all, and `F11` fills the screen. It [understands what you say](docs/web-page.md#talking-to-the-pilots) without the
internet. If you prefer your browser, start `tools/browser.bat` or `tools/browser.sh`. The [commander](#commander) starts too when it has a model:
with `ANTHROPIC_API_KEY` set, or with a local one chosen in `config/commander.json`.

## Build and run (Linux)

You need CMake 3.22 or later, Ninja, a C++17 compiler, and Node 22 for the commander and the tests.

```sh
git submodule update --init            # JSBSim 1.3.1
tools/get-sen.sh                       # sen 0.7.2 into .sen/
cmake -S . -B build -G Ninja -Dsen_DIR="$(ls -d "$PWD"/.sen/sen-*)/cmake/sen"
cmake --build build
./run.sh
```

Then open <http://localhost:8080/fleet/>, or use `npm ci --prefix app && npm start --prefix app` instead of `run.sh` for the window. **Scenario > Play** starts the mock fight over Huelva, and **Tour** lets the camera
follow the action by itself. Without a browser: `node tools/play.js`, or `node tools/play.js display`.

On **Windows** you need Visual Studio 2022 with C++ and CMake, and Git Bash for `tools/get-sen.sh`. Build with
`cmake -S . -B build -Dsen_DIR=<sen>/cmake/sen` and `cmake --build build --config Release`, then make a release folder as below
and start `Fleet.exe` in it.

### Make a release

```sh
npm ci --omit=dev --prefix commander
npm ci --prefix app && npm run pack --prefix app      # the window
tools/get-speech.sh                                   # what it needs to understand speech and to speak, 280 MB
cmake --install build --prefix <folder>      # everything in one folder
cpack --config build/CPackConfig.cmake       # the zip or tar.gz
```

GitHub does this for every pull request, tests the unpacked result on both systems, and publishes it when `main` has a new version
number in [CMakeLists.txt](CMakeLists.txt). So to make the next release, change that number.

The page is served on this computer only. To reach it from others set `address: 0.0.0.0` in
[config/fleet.yaml](config/fleet.yaml), and mind that there is no password.

## Talk to the pilots

Hold `T`, say "Viper one, turn left heading two seven zero, climb to 25,000 feet", and let go. The pilot does it and answers aloud. Orders
that are short like this need nothing else: [what you can say](docs/web-page.md#talking-to-the-pilots).

![Three orders by radio at the bottom left, with the answers of the pilots](docs/images/radio.jpg)

## Talk to Talos

Say "Talos, status report", "Jarvis, show me viper two" or "Talos, tell the blue team to climb to 25,000 feet". It answers in a calm British voice
that needs no internet: [all it understands](docs/assistant.md).

![Talos answers above its sign](docs/images/assistant.jpg)

## Commander

For anything longer, such as "blue team, climb to 25,000 ft and circle over Huelva", there is the commander, a program with a language model behind
it. Choose the model with `use` in [config/commander.json](config/commander.json): `claude` (the default, needs `ANTHROPIC_API_KEY`), `ollama` or
`lmstudio` for one on your own computer, or `other` for any server with an API like OpenAI's. A release starts the commander by itself; in the
repository:

```sh
cd commander
npm install        # only for Claude
node main.js       # or: node main.js --use ollama --model qwen3.5:9b
```

[The commander, and its language model](docs/commander.md) has the setup of each, step by step. Mind there what it says about the context of a local
model. If the commander is off or slow, the aircraft go on with their last command.

## On the bus

| Bus | What |
|---|---|
| `ig.result` | One `rpr.Aircraft` for each aircraft: position with dead reckoning, moving parts, engines, lights, team. One `rpr.Expendables` for each burning flare, and one `rpr.Munition` for each missile or bullet in the air. The `base.MunitionEventSource` called `detonationManager`, whose `munitionDetonation` events are the explosions. The aircraft that fires sends a `weaponFire`. For image generators such as Iris. The platforms of other programs are found here |
| `fleet.aircraft` | One [`fleet.SmartAircraft`](fleet/stl/fleet/fleet.stl) for each aircraft: instruments, task, and the commands |
| `local.contacts` | One [`fleet.Contact`](fleet/stl/fleet/fleet.stl) for each platform of another program. Not sent over the network |
| `ig.env` | The cameras and sensors for Iris: `iris.FreeView`, `iris.AttachView`, `iris.GimbalView`, `iris.ElectroOpticSensor`, `iris.InfraredSensor` |
| `fleet.control` | `fleetManager` (add and remove aircraft, weather, explosions), `commandManager` (orders in plain language), `cameraManager` (cameras for Iris) and `recordingManager` (record and play) |

Every one of these buses can be changed in [config/fleet.yaml](config/fleet.yaml). See [Choosing the buses](docs/bus.md#choosing-the-buses).

## Another aircraft model

Copy the file in [models/](models/) that is closest, name the JSBSim aircraft in it, set the limits, the cruise and the DIS
code, and list the moving parts with the JSBSim property that drives each. `build/tune submodules/jsbsim models/<id>.xml` then works out the gains of the
autopilot, and `build/tests/flight_tests` flies the model through everything that the others can do.

## Know before you fly

- Aircraft start in the air. There is no take-off or landing. Only a glider, or an aircraft whose engines have all failed, comes
  down gently, and is gone then.
- Aircraft that touch each other or the ground explode and are gone. The pilots look out for each other, so
  this is rare.
- The pilots know the ground only from Iris: they ask it, and climb over mountains or circle up in front of them. See
  [The ground](docs/bus.md#the-ground-from-iris). Without Iris the ground is the sea level, so keep them high over the Alps then.
- The fleet meets other programs only when sen's `ether` transport is on, which it is not by default. See
  [Flying with other programs](docs/bus.md#flying-with-other-programs).
- The relief of the web page comes from the [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). To have it without
  internet, download [Spain and Portugal](https://github.com/Sanmopre/sen-jsbsim/releases/tag/heights-1) (about 1 GB, with the rest of the world coarsely) into the
  folder `heights`: [how](docs/web-page.md#heights-without-internet). With neither it shows land, sea and borders from [Natural Earth](https://www.naturalearthdata.com/), or [your own 3D Tiles](docs/web-page.md#the-ground).

## License

[Apache License 2.0](LICENSE), like sen: use, change and share it, also commercially, and keep the notices. JSBSim (LGPL 2.1), some of its
aircraft (GPL), the 3D models of Tacview (GPL 3), the RPR FOM and a few other parts are by others and keep their own license: [what is by others](THIRD-PARTY.md).
