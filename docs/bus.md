# On the sen bus

What the fleet publishes, and how to command it from another program. The full interface, with every field, is in
[fleet.stl](../fleet/stl/fleet/fleet.stl) and [types.stl](../fleet/stl/fleet/types.stl). The names of the buses are the
ones of [config/fleet.yaml](../config/fleet.yaml), where [each can be changed](#choosing-the-buses).

| Bus | Object | Class | What |
|---|---|---|---|
| `ig.result` | one for each aircraft, with its name | `rpr.Aircraft` | The aircraft for image generators and other simulations |
| `ig.result` | `flare_<n>` | `rpr.Expendables` | A burning flare, for as long as it burns |
| `ig.result` | `missile_<n>`, `bullet_<n>` | `rpr.Munition` | A missile or a bullet, for as long as it flies |
| `ig.result` | `detonationManager` | `base.MunitionEventSource` | Explosions, as events |
| `fleet.aircraft` | one for each aircraft, with its name | `fleet.SmartAircraft` | Instruments, task and commands |
| `local.contacts` | one for each platform of another program, with its name | `fleet.Contact` | What it is, who publishes it, and where it is. Only within this program |
| `fleet.control` | `fleetManager` | `fleet.FleetManager` | Adding and removing aircraft, weather, explosions |
| `fleet.control` | `commandManager` | `fleet.CommandPost` | Orders in plain language |
| `fleet.control` | `cameraManager` | `fleet.CameraManager` | Making, changing and removing cameras for Iris |
| `ig.env` | one for each camera, with its name | `iris.FreeView`, `iris.AttachView`, `iris.GimbalView` | The cameras that Iris shows |
| `ig.env` | one for each sensor, with its name | `iris.ElectroOpticSensor`, `iris.InfraredSensor` | What the cameras see through |
| `fleet.control` | `recordingManager` | `fleet.RecordingManager` | [Recording and playing](#recordings) |
| `fleet.control` | `heightManager` | `fleet.HeightManager` | [Heights of the ground from files](web-page.md#heights-without-internet), for the page |

## Choosing the buses

Every bus is a setting of an object in [config/fleet.yaml](../config/fleet.yaml), which sen reads. A bus is written
`<session>.<bus>`. All of them have to be there: sen does not start without one, and says which is missing.

| Object | Setting | Direction | What | As it comes |
|---|---|---|---|---|
| `fleetManager` | `bus` | out | `fleetManager` itself | `fleet.control` |
| | `aircraftBus` | out | `fleet.SmartAircraft` | `fleet.aircraft` |
| | `entityBus` | out | `rpr.Aircraft` | `ig.result` |
| | `effectBus` | out | Flares, missiles and bullets | `ig.result` |
| | `detonationBus` | out | `detonationManager` | `ig.result` |
| | `contactBus` | out | `fleet.Contact` | `local.contacts` |
| | `platformBus` | in | The platforms of other programs | `ig.result` |
| | `terrainBus` | in | The `RequestManager` of Iris, which knows the ground: the `publishBus` of its configuration | `iris.control` |
| | `recordingBus` | out | `recordingManager` | `fleet.control` |
| | `recordedBuses` | in | What a recording holds: everything on these buses | `[ig.result, fleet.aircraft]` |
| | `controlBus` | in | sen's web server, the `controlBusName` of `jsonrpc`, which has to see the fleet leave before a recording plays | `local.jsonrpc_control` |
| `commandManager` | `bus` | out | `commandManager` itself | `fleet.control` |
| `cameraManager` | `bus` | out | `cameraManager` itself | `fleet.control` |
| | `viewBus` | out | The cameras and sensors for Iris | `ig.env` |
| | `irisBus` | in | What Iris answers: the `publishBus` of its configuration | `iris.control` |
| `pageManager` | `bus` | out | `pageManager` itself | `local.fleet_page` |
| | `controlBus` | in | sen's web server, the `controlBusName` of `jsonrpc` | `local.jsonrpc_control` |
| | `fleetBus` | in | `fleetManager`, for the page: the same as its `bus` | `fleet.control` |
| | `commandBus` | in | `commandManager`, for the page: the same as its `bus` | `fleet.control` |
| | `cameraBus` | in | `cameraManager`, for the page: the same as its `bus` | `fleet.control` |
| | `heightBus` | in | `heightManager`, for the page: the same as its `bus` | `fleet.control` |
| `heightManager` | `bus` | out | `heightManager` itself, which gives the page [heights from files](web-page.md#heights-without-internet) | `fleet.control` |

- The web page, the commander and `tools/play.js` need no settings of their own. They read `fleetBus`, `commandBus`,
  `cameraBus` and `heightBus` from `buses.json`, which is served with the page, and the other buses from `fleetManager`.
- `aircraftBus` and `entityBus` have to differ, and so do `contactBus` and `platformBus`: both have objects of the same names.
- Iris has the buses that it listens to in its own configuration. Change them there too.

## The aircraft: `rpr.Aircraft`

| Attribute | What it holds |
|---|---|
| `entityType`, `alternateEntityType` | The DIS type from the model file, such as 1.2.225.1.3.0.0 for the F-16C |
| `entityIdentifier` | Site 1, application 1, and a number that counts up |
| `marking` | The name, up to 11 characters |
| `forceIdentifier` | `friendly` for blue, `opposing` for red, `neutral` for the others |
| `spatial` | Position, attitude, velocity, acceleration and rotation. A new one is sent only when a receiver that extrapolates would be more than 2 cm or 0.06 degrees off |
| `articulatedParametersArray` | Every moving part: rudder, ailerons, flaps, gear, propellers... |
| `propulsionSystemsData`, `powerPlantOn`, `afterburnerOn` | The engines |
| `flamesPresent`, `smokePlumePresent` | While an engine burns |
| `damageState` | `moderateDamage` while something burns, `slightDamage` with a failed engine or a damaged wing, else `noDamage` |
| `trailingEffectsCode` | `smallTrail` while fuel leaks out |
| `navigationLightsOn`, `antiCollisionLightsOn`, `formationLightsOn`, `landingLightsOn` | The lights. The landing lights go on with the gear |

## Recordings

`recordingManager` has the methods `record()`, `play(path)` and `stop()`, and says in `state`, `path`, `seconds` and `length` what
it is doing. The setting `recordingFolder` of `fleetManager` is where recordings go.

- They are ordinary sen archives, made by sen's own recorder. `sen archive info <folder>` tells what is in one, and
  `sen replay <folder>` plays it without the fleet.
- Playing puts the objects of a recording on the buses that they were recorded from, so Iris sees them like live ones. Their times
  are moved to now, so that receivers extrapolate correctly.
- While a recording plays, the aircraft, flares, shots and `detonationManager` of the live fleet are off the buses, because the
  recording may have the same names. What other programs publish stays.
- Objects that run a program, such as `fleetManager` or those of sen itself, are left out when playing.
- Aircraft of a fleet with another version of `fleet.SmartAircraft` are shown as platforms of another program.

## Flares: `rpr.Expendables`

Type 8.2.225.2.1.0.0. A flare leaves the aircraft to the left or right, is slowed down by the air, falls, and disappears
after five seconds. Nothing in the simulation reacts to it.

## Missiles and bullets: `rpr.Munition`

Visual effects as in a video game. The numbers are made up, nothing about them is worked out, and nobody is harmed.

| | Missile | Bullet |
|---|---|---|
| Type | 2.1.225.1.1.3.0, which Iris has a model for | 2.1.0.2.0.0.0, of no particular type |
| Moves | Straight at where its target is now, at 500 m/s | Straight ahead, at 900 m/s |
| Ends | At the target, at the ground, or after 30 seconds, always in an explosion | In an explosion when it comes within 8 m of somebody or reaches the ground; otherwise it disappears after 2 seconds |

Their `munitionDetonation` has `heHitMedium` for a missile and `heHitSmall` for a bullet, the shot in `munitionObjectIdentifier`,
who fired in `firingObjectIdentifier`, and who was reached, if anyone, in `targetObjectIdentifier`.

## Shots: `weaponFire`

An event of the `rpr.Aircraft` that fires, on the `entityBus`: one for each missile, and one for each whole burst of bullets.

| Field | Missile | Burst of bullets |
|---|---|---|
| `eventIdentifier` | The aircraft, and a number that counts its salvos. The `munitionDetonation` has the same | The same number for all its bullets |
| `firingLocation`, `initialVelocityVector` | of the missile | of the first bullet |
| `firingObjectIdentifier` | the aircraft | the aircraft |
| `munitionObjectIdentifier` | `missile_<n>` | empty, since there are many |
| `quantityFired`, `rateOfFire` | 1, 0 | the number of bullets, 600 a minute |
| `targetObjectIdentifier` | the target | empty |

## Explosions: `munitionDetonation`

An event of `detonationManager`, with the fields of the RPR FOM. The class comes from Iris.

| Field | Two aircraft collide | An aircraft hits the ground | `detonate` was called |
|---|---|---|---|
| `detonationLocation` | halfway between them | where it hit | the place asked for |
| `detonationResultCode` | `entityImpact` | `groundImpact` | `heHitSmall`, `heHitMedium` or `heHitLarge` |
| `firingObjectIdentifier` | the first aircraft | the aircraft | empty |
| `targetObjectIdentifier` | the second aircraft | empty | empty |
| `finalVelocityVector` | of the first aircraft | of the aircraft | zero |
| `munitionType` | empty, no munition is involved | empty | 2.0.0.0.0.0.0, a munition of no particular type |

Aircraft that crash are removed from both buses. An explosion that was asked for harms nobody. Two aircraft count as
colliding when their centres are nearer than a quarter of their wingspans added together. In its first two seconds an
aircraft cannot be hit.

## Showing it in Iris

The fleet and Iris find each other through sen's `ether` transport, which Iris loads already. Take the comment signs from the
lines about it in [config/fleet.yaml](../config/fleet.yaml), and start both programs. The queries that Iris needs are in its
own configuration already:

```sql
SELECT rpr.BaseEntity FROM ig.result
SELECT base.MunitionEventSource FROM ig.result
```

### Cameras

`cameraManager` publishes the cameras that Iris shows. The [web page](web-page.md#cameras-for-iris) makes them, and so can any program,
with the methods below. The interface is in [cameras.stl](../fleet/stl/fleet/cameras.stl), and the settings are the ones of Iris' own
classes, copied unmodified into [iris/stl](../iris/stl/iris) from Iris with interface version 1.1.

| On `cameraManager` | What |
|---|---|
| `setCamera`, `removeCamera` | Adds a camera or changes the one with that name, and takes it away. The kind is a `FreeCamera`, an `AttachedCamera` or a `GimbalCamera` |
| `setSensor`, `removeSensor` | The same for a sensor: `ElectroOptic` or `Infrared`. A camera sees through the sensor that its `sensorObject` names |
| `steer` | Holds the joystick of a gimbal. To be repeated: after a second without it the stick centres itself |

- `cameras` and `sensors` are lists of what is there. `startCameras` and `startSensors` in the configuration are what is there from the
  beginning; the web page writes these lines for you. What is not set, such as `fov`, is left out there.
- Iris answers on its own bus, `iris.control`, with an `iris.ViewFeedback` for each camera: why it is not shown yet, and what its sensor
  and its gimbal do.
- Names are unique among cameras and sensors, and on the bus.
- With the tests built, `./run.sh tests/guests/iris.yaml` starts a stand-in for Iris that answers without drawing anything.

### The ground, from Iris

The fleet asks Iris how high the ground is, with `requestHatHot` of the `ig_interface.RequestManager` that Iris publishes on
`iris.control`. The question is a `GeodeticHatHotRequest` of the type `hot`. Nothing has to be switched on but `ether`.

Questions cost Iris time, so there are as few as possible:

- **Each place is asked for once** and then known to all aircraft. The places are the corners of squares of 4 km, 1 km, 250 m and
  62 m. Iris shows more detail once a camera comes nearer, so a place that is still needed is asked for again after 10 minutes,
  or after 2 minutes and 30 seconds for the two smallest squares.
- **Only where an aircraft is about to fly**, 40 to 90 seconds ahead, and in 4 km squares some minutes ahead.
- **Only when the ground can matter.** The large squares are enough high up. Smaller ones are asked for when the ground is
  nearer than 4000 m, 1000 m and 150 m. Above all mountains of the earth nothing is asked.
- **The most urgent first, and never more than `terrainQuestionsPerSecond`** of `fleetManager`, 20 as it comes, for all aircraft
  together. An aircraft low over hills needs 1 to 4 a second, one that circles hardly any after the first round. 0 switches it off.
- **Where Iris has nothing loaded** the fleet tries again after 5 seconds, then more and more rarely, up to 40 seconds.

`terrain` of `fleetManager` tells whether Iris is there, how many places are known, and how many questions there were in the last second.

What the pilots do with it, with [pictures](web-page.md#mountains):

- They climb in time for what is ahead and stay about 300 m above it, then go back to the altitude that they were given. When the way
  is too short for that, they circle up in front of the mountains first.
- Altitudes, routes and drawn lines below the ground are refused, as far as the ground is known.
- Who touches the ground explodes there, and missiles and bullets end there. Who turns out to be inside a mountain when its height
  becomes known flies out of it.

Iris only knows the ground that it has loaded for its cameras. Where it knows nothing the ground is the sea level. Its heights are
above the WGS84 ellipsoid, like the positions of the aircraft, so over Spain its sea is at about 50 m.

## Flying with other programs

Whatever is an `rpr.Platform` on the `platformBus` and comes from another program is a **contact**: `Aircraft`, `GroundVehicle`,
`AmphibiousVehicle`, `SurfaceVessel`, `SubmersibleVessel`, `Spacecraft` and `MultiDomainPlatform`. Take the comment signs from
the lines about `ether` in [config/fleet.yaml](../config/fleet.yaml), publish on that bus (`ig.result`) in the other program, and it shows
up by itself. The name of a contact goes wherever a command takes the name of another aircraft:

| Command | A contact that flies fast enough | One that is too slow, or drives, sails or dives |
|---|---|---|
| `joinFormation` | Keeps its place next to it | Circles over it, about 1000 m higher, and moves along with it |
| `chase` | Gets behind it and stays there | The same circle |
| `mockFight` | Tries to get behind it | Low passes over it, one after the other |
| `evade` | Shakes it off | Aircraft only: nobody runs from a vehicle or a ship |

- **Too slow** means slower than the aircraft that gets the order can fly. A Cessna can fly next to a helicopter that an F-16
  has to circle over.
- Several aircraft over the same contact stay 300 m above each other. `setAltitude` and `setSpeed` still work.
- Between two updates the position is extrapolated with the dead reckoning that the contact asks for in `spatial`, all nine
  kinds. If the clocks of the two computers differ by more than a second, the time of arrival is used.
- The team follows from `forceIdentifier`: friendly is blue, opposing is red, all else neutral.
- When a contact leaves the bus, or its program ends, the pilots say so and fly on straight and level.
- Pilots keep clear of aircraft of other programs, but nothing explodes if they touch: that would take both programs.
- **Names have to be unique on the bus.** If two programs publish the same name, sen hides the later one from the other
  program and writes a warning. Two fleets on one network therefore need different names for their aircraft. They then see each
  other's aircraft as contacts, and each web page can command the aircraft of both.
- Persons, munitions, flares and other things that are no `rpr.Platform` are not contacts.

[tests/guests](../tests/guests) is a small program that publishes such platforms, to try it out. With a build that has the tests:

```sh
./run.sh tests/guests/guests.yaml   # in a second terminal, next to ./run.sh with ether switched on
```

### When Windows refuses the port

Programs of sen find each other on UDP port 50985. If one of them says `could bind a multicast socket to port 50985 : An attempt was
made to access a socket in a way forbidden by its access permissions`, or if programs on the same computer do not see each other,
Windows may have reserved that port, which it does in blocks for Hyper-V, WSL and Docker. `netsh int ipv4 show excludedportrange
protocol=udp` lists the blocks. If one of them has 50985 in it, tell Windows to take them from higher up, in a terminal that runs as
administrator, and restart the computer:

```bat
netsh int ipv4 set dynamicport udp start=52000 num=13535
```

### When one program does not see another on Windows

On Windows, a program now and then never sees the objects of another one that is running, although other programs do and nothing
complains. It happened in about one of 25 starts of three programs, with sen 0.7.2 on the machines of GitHub, and not in 29 starts on
Linux, where a test has needed a second start once since, perhaps for the same reason. The cause seems to be in sen, not in the network: it also happens without multicast, and when the programs start one after the
other. Close the programs and start them again. If it persists, look at the port, as above.

Once on Windows, sen also stood still while it started with `ether` on: no page, and nothing in the window after `listening on`. Starting
it again is the remedy there too.

## Commanding it

Every command answers with a `Reply`: whether it was `accepted`, and a `message` that says what the pilot does now or why not.
A refused command changes nothing.

| On an aircraft | What |
|---|---|
| `flyHeading`, `setAltitude`, `setSpeed` | Degrees true, feet, knots of calibrated airspeed |
| `flyRoute`, `orbit` | Waypoints, or circles over a point |
| `holdOver`, `searchArea` | A holding pattern with the entry that the rules ask for; a ladder, an expanding square or sectors over an area |
| `arriveAt`, `climbBest` | Over a point after so many seconds; up at full power and the best speed for it |
| `flyLine` | A smooth line through points in space, with their altitudes |
| `takeStick` | Flying by hand: roll, pull, rudder, throttle and speed brakes, at least once a second. Else the pilot takes over again |
| `hardTurn`, `flyFigure`, `flyFigures` | A tight turn, one aerobatic figure, or up to twelve in a row |
| `flyExercise` | What test pilots do: zoom climb, emergency descent, slow flight, supersonic dash, weightless parabolas, low pass, glide, high angle of attack |
| `useTactic` | One particular way to fly against a rival, or to meet it: see [The tactics](#the-tactics) |
| `flyTogether` | A tactic or a display of a team. Every member gets the same order, with the same list of members; the first one leads |
| `setSmoke` | Smoke in a colour, for displays. It is `engineSmokeOn` on the `rpr.Aircraft` too, which has no colour |
| `towGlider`, `releaseRope` | A light aircraft tows a glider, called `<tug>_glider`. Either end can let go |
| `joinFormation` | Metres to the right, behind and above a leader, which can be a contact |
| `chase`, `evade`, `mockFight` | Contests of flying, also with contacts |
| `dropFlares` | 1 to 20 flares, four a second |
| `fireMissile` | A missile after another aircraft or a contact, only for the picture |
| `fireBullets` | 1 to 50 bullets straight ahead, ten a second, only for the picture |
| `fail` | Breaks something: `engineFailure`, `flameOut`, `engineFire`, `fuelLeak`, `flapsStuck`, `gearStuck`, `rudderStuck`, `aileronsStuck`, `hydraulics` or `wingDamage`. The second argument is the engine, from 1; 0 is the first that runs. `failures` of the model says what it can have |
| `repair` | Makes everything work again. What is broken now is in the property `troubles` |
| `levelOff` | Drops the task |

| On `fleetManager` | What |
|---|---|
| `spawn`, `remove` | Adds an aircraft in the air, or takes one away |
| `setWeather` | Wind and turbulence |
| `detonate` | Shows an explosion |

| On `commandManager` | What |
|---|---|
| `giveOrder` | An order in plain language, for the commander. Everything about it is in `conversation` |
| `noteOrder`, `radio` | For who carries out an order without the commander, as the web page does with short ones: puts the order in the conversation, and what a pilot answers |
| `askPage`, `pageAnswered` | For a commander of your own: asks the page on which an order was given to do something, in the [words of Talos](assistant.md#what-it-understands), and what it says about it |
| `pageAsked`, `answerPage` | The other side of that, for a page |
| `ordered`, `answer`, `report` | For a commander of your own: the event with a new order, its answers, and that it is there, every few seconds |

### The tactics

All of them are flying only: nobody fires, and who "wins" is who sits behind the other.

| `useTactic` | What the pilot does |
|---|---|
| `purePursuit`, `leadPursuit`, `lagPursuit` | Points at the rival, ahead of it to close in, or behind it to keep the distance |
| `highYoYo`, `lowYoYo` | Trades speed for height so as not to overshoot, or height for speed to catch up |
| `lagRoll`, `displacementRoll` | Rolls around the outside of the rival's turn and ends behind it |
| `flatScissors`, `rollingScissors` | Turns back and forth, or rolls around the rival, so that it gets ahead |
| `breakTurn`, `defensiveSpiral`, `extend` | Breaks towards the attacker and turns back; spirals down; runs, and comes back with speed |
| `energyFight`, `anglesFight` | Keeps its speed and uses height, or turns as tightly as it can |
| `intercept`, `identify` | Flies to where the rival will be and ends up behind it, or flies up beside it to have a look, keeps it company and leaves |

| `flyTogether` | What the team does |
|---|---|
| `shareRivals`, `wingman` | Each takes the rival that it can reach first, or one attacks while the other covers |
| `bracket`, `pincer`, `highLow` | From both sides, from both sides far apart, or from above and below |
| `decoy`, `dragAndBag`, `sandwich` | One draws the rival away or past the others, who get behind it |
| `split`, `weave`, `lufbery` | Defence: apart in two directions, across each other, or in a circle |
| `patrol`, `sweep`, `escort`, `regroup` | A racetrack in pairs that take turns, a line that clears the way, guarding a slow one, and all together again |
| `pitchOut`, `tacticalTurn`, `crossoverBreak` | Breaking away one by one, turning a wide line, and crossing before the break |
| `bombBurst`, `oppositionPass`, `heart`, `missingMan`, `skyWriting` | Displays, best with smoke |

From JavaScript, in a browser or in Node 22, [web/js/fleet.js](../web/js/fleet.js) does the talking. From the root of this
repository, with the fleet running:

```js
import { Fleet } from './web/js/fleet.js';

const fleet = await new Fleet('ws://localhost:8080').connect();
await fleet.until(() => fleet.aircraft.has('viper1'));
console.log(await fleet.order('viper1', 'flyHeading', 270, 'left'));
console.log(await fleet.order('viper1', 'dropFlares', 6));
console.log(await fleet.detonate(47.1, 11.4, 5000, 'large'));
fleet.close();
```
