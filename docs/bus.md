# On the sen bus

What the fleet publishes, and how to command it from another program. The full interface, with every field, is in
[fleet.stl](../fleet/stl/fleet/fleet.stl) and [types.stl](../fleet/stl/fleet/types.stl). The names of the buses are set in
[config/fleet.yaml](../config/fleet.yaml).

| Bus | Object | Class | What |
|---|---|---|---|
| `ig.result` | one for each aircraft, with its name | `rpr.Aircraft` | The aircraft for image generators and other simulations |
| `ig.result` | `flare_<n>` | `rpr.Expendables` | A burning flare, for as long as it burns |
| `ig.result` | `detonations` | `base.MunitionEventSource` | Explosions, as events |
| `fleet.aircraft` | one for each aircraft, with its name | `fleet.SmartAircraft` | Instruments, task and commands |
| `fleet.control` | `manager` | `fleet.FleetManager` | Adding and removing aircraft, weather, explosions |
| `fleet.control` | `commandPost` | `fleet.CommandPost` | Orders in plain language |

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
| `navigationLightsOn`, `antiCollisionLightsOn`, `formationLightsOn`, `landingLightsOn` | The lights. The landing lights go on with the gear |

## Flares: `rpr.Expendables`

Type 8.2.225.2.1.0.0. A flare leaves the aircraft to the left or right, is slowed down by the air, falls, and disappears
after five seconds. Nothing in the simulation reacts to it.

## Explosions: `munitionDetonation`

An event of `detonations`, with the fields of the RPR FOM. The class comes from Iris.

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
two lines about it in [config/fleet.yaml](../config/fleet.yaml), and start both programs. The queries that Iris needs are in its
own configuration already:

```sql
SELECT rpr.BaseEntity FROM ig.result
SELECT base.MunitionEventSource FROM ig.result
```

## Commanding it

Every command answers with a `Reply`: whether it was `accepted`, and a `message` that says what the pilot does now or why not.
A refused command changes nothing.

| On an aircraft | What |
|---|---|
| `flyHeading`, `setAltitude`, `setSpeed` | Degrees true, feet, knots of calibrated airspeed |
| `flyRoute`, `orbit` | Waypoints, or circles over a point |
| `hardTurn`, `flyFigure` | A tight turn, or one of seven aerobatic figures |
| `joinFormation` | Metres to the right, behind and above a leader |
| `chase`, `evade`, `mockFight` | Contests of flying |
| `dropFlares` | 1 to 20 flares, four a second |
| `levelOff` | Drops the task |

| On `manager` | What |
|---|---|
| `spawn`, `remove` | Adds an aircraft in the air, or takes one away |
| `setWeather` | Wind and turbulence |
| `detonate` | Shows an explosion |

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
