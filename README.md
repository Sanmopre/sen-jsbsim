# sen-jsbsim

A fleet of remote-controlled aircraft that fly like aircraft. Each one has a full
[JSBSim](https://github.com/JSBSim-Team/jsbsim) flight model and a pilot of its own who moves nothing but stick, rudder,
throttle and gear. You say what to do, from a web page or in plain language, and every aircraft is published on
[sen](https://github.com/airbus/sen) as an `rpr.Aircraft` with all its moving parts.

- **Eleven models:** F-16C, F-15C, A-4F, T-38A, P-51D, C-130H, Boeing 737, Airbus A320, Cessna 172 and 310, and a glider that
  a light aircraft tows.
- **Commands:** heading, altitude, speed, routes, orbits, holding patterns, searches, arriving on time, a line drawn in the sky,
  27 aerobatic figures and any sequence of them, and what test pilots do.
- **Fly yourself:** take any aircraft over and sit in its cockpit, with a gamepad, a joystick or the keyboard, or join a mock fight.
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
- **Mountains:** with Iris running, the pilots know its terrain and [stay above it](docs/web-page.md#mountains).
- **Web page:** the whole fleet in 3D over real relief, or as a map, with instruments, trails and orders for one or many.
- **Cameras for Iris:** free ones, attached ones and ones on a gimbal, with daylight and infrared sensors, made on the web page.
- **Recordings:** record what happens with one button, and play any recording of sen, also those of other programs.
- **Radio:** hold a key and say the order. The pilots answer aloud. Short orders are understood at once, without any language model.
- **Commander:** a program that turns orders in plain language into commands, with the help of a language model: one that runs on
  your computer, such as in Ollama, or Claude.
- **Two scenarios over Huelva, Spain:** fourteen aircraft against five in a mock fight, and a display team of seven with smoke.

![The web page: an F-16 over the Alps with its instruments and orders](docs/images/overview.jpg)

![Flying yourself: the cockpit over the Alps, with a rival out of sight to the left](docs/images/cockpit.jpg)

## Documentation

- [The web page](docs/web-page.md): every view, order and dialog, with pictures.
- [On the sen bus](docs/bus.md): what is published, how to show it in Iris, and how to command it from another program.
- [Plan and design](planning.md): how it works inside, what is where, the decisions, and how it is tested.

## Download and play

Take the file for your computer from the [releases](https://github.com/Sanmopre/sen-jsbsim/releases). Everything is inside:
sen, JSBSim, Node and all libraries.

- **Windows:** extract `fleet-<version>-windows-x64.zip` and double-click `Play.bat`. The program is not signed, so Windows may
  warn about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-<version>-linux-x64.tar.gz` and run `./play`, or
  right-click it and choose *Run as a Program*.

The page opens in the browser, with five aircraft over the Alps. **Scenario > Play** starts the mock fight over Huelva, and
**Fly yourself** puts you in it. Closing the window stops it all. The [commander](#commander) starts too when it has a model:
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

Then open <http://localhost:8080/fleet/>. **Scenario > Play** starts the mock fight over Huelva, and **Tour** lets the camera
follow the action by itself. Without a browser: `node tools/play.js`, or `node tools/play.js display`.

On **Windows** you need Visual Studio 2022 with C++ and CMake, and Git Bash for `tools/get-sen.sh`. Build with
`cmake -S . -B build -Dsen_DIR=<sen>/cmake/sen` and `cmake --build build --config Release`, then make a release folder as below
and start `Play.bat` in it.

### Make a release

```sh
npm ci --omit=dev --prefix commander
cmake --install build --prefix <folder>      # everything in one folder
cpack --config build/CPackConfig.cmake       # the zip or tar.gz
```

GitHub does this for every pull request, tests the unpacked result on both systems, and publishes it when `main` has a new version
number in [CMakeLists.txt](CMakeLists.txt). So to make the next release, change that number.

The page is served on this computer only. To reach it from others set `address: 0.0.0.0` in
[config/fleet.yaml](config/fleet.yaml), and mind that there is no password.

## Commander

The commander understands what the [short orders](docs/web-page.md#talking-to-the-pilots) do not, such as "blue team, climb to
25,000 ft and circle over Huelva". Which language model does the thinking is a setting, `use` in
[config/commander.json](config/commander.json):

| `use` | Model |
|---|---|
| `claude` | Claude Opus 5.6 through the Claude API. The default |
| `ollama` | One on your computer, in [Ollama](https://ollama.com) |
| `lmstudio` | One on your computer, in [LM Studio](https://lmstudio.ai) |
| `other` | Any other with an API like the chat completions of OpenAI: llama.cpp, vLLM, or a service on the internet. Fill in its `url` and `model` |

Then start it, or let the release do so:

```sh
cd commander
npm install        # only for Claude
node main.js       # --use ollama --model qwen3.5:9b and so on come before the settings
```

- **A local model** has to be able to call tools, and needs a context of 16,000 tokens or more, better 32,000. The orders come with all
  commands and the whole picture, and a server with less cuts off the beginning without a word. For Ollama:
  `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`, and `ollama pull qwen3.5:9b`. Tell the commander the same number in `context`. Without a
  graphics card the first order takes minutes, the next ones less. It was tried with Qwen 3.5 4B.
  The llama.cpp server wants port 8080 like the fleet, so give it another one.
- **Claude** needs `ANTHROPIC_API_KEY`, or `ant auth login`
  ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)). Opus 5.6 needs an account with 30-day data
  retention. Orders are billed to your account.
- With each order the positions and names of the aircraft go to the model: with a local one they stay on your computer.
- A key for another service goes in the environment variable that `keyVariable` names, never in the file.
- `effort` is how long the model may think, where it knows that setting. `none`, as set for Ollama, answers fastest.

If the commander is off or slow, the aircraft go on with their last command. Another kind of API takes one more file in
[commander/services/](commander/services.js).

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

- Aircraft start in the air. There is no take-off or landing. Only a glider comes down gently, and is gone then.
- Aircraft that touch each other or the ground explode and are gone. The pilots look out for each other, so
  this is rare.
- The pilots know the ground only from Iris: they ask it, and climb over mountains or circle up in front of them. See
  [The ground](docs/bus.md#the-ground-from-iris). Without Iris the ground is the sea level, so keep them high over the Alps then.
- The fleet meets other programs only when sen's `ether` transport is on, which it is not by default. See
  [Flying with other programs](docs/bus.md#flying-with-other-programs).
- The relief of the web page comes from the [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). Without
  internet it shows land, sea and borders from [Natural Earth](https://www.naturalearthdata.com/).
