# The web page

Start the fleet (see the [README](../README.md#build-and-run-linux)) and open <http://localhost:8080/fleet/>. The pictures
here are of the aircraft that the configuration starts with, over the Alps, and of the Huelva scenario.

![The page with one F-16 selected](images/overview.jpg)

- **Left:** all aircraft with their speed, altitude and task. The colour is the team.
- **Middle:** the view, with the path that each aircraft has flown.
- **Right:** instruments and orders for the selected aircraft.
- **Bottom left:** the radio, for orders in plain language, and the news: figures finished, waypoints passed, answers of the pilots.

## Looking around

| Button | View |
|---|---|
| **Map** | From above, north is up. Drag to move |
| **Around** | Drag to turn around the aircraft that the camera follows |
| **Behind** | From behind the aircraft |
| **Tour** | Goes from one aircraft to the next by itself, to where the most is going on |

The wheel zooms. Shift or the right mouse button with a drag moves the view. Far away, aircraft are drawn larger than they are.

The 3D models are from [Tacview](https://github.com/Vyrtuoz/Tacview), by Frantz "Vyrtuoz" Raia and contributors, under the GPL 3:
[credits and list](../web/models/tacview/README.md). The parts in the colour of the team are the fins and the flaps, which really move.
Tacview has no Cessna 310 and no Schweizer 2-33, so a Diamond DA42 and an ASK 21 stand in for them. Of other programs, every vehicle,
ship, submarine and helicopter looks like the one here. The pictures further down still show the simple shapes from before.

![The 3D models](images/models.jpg)

## Choosing aircraft

Click on one in the list or in the view. With Ctrl or Shift you add more, and **All**, **Blue** and **Red** choose a whole group.
Orders go to every aircraft that is chosen. If a pilot cannot do something, the news say why.

## Orders

### Fly

Heading, altitude, speed and hard turns. Altitude and speed do not end what the aircraft is doing; a heading does.

**Drop flares** lets go of up to 20 burning flares, four a second. They fall and burn out after five seconds. They are only
there to be seen.

**Best climb** goes up as fast as the model can. **Fly it by hand** puts you in the cockpit: see
[Flying yourself](#flying-yourself).

![Flares falling behind an F-16](images/flares.jpg)

### Route

Press **Mark points**, click on the ground, in any view, and then **Fly the route**. **Circle the last point** makes the
aircraft circle there instead.

![Marking a route on the map](images/route.jpg)

Below that are a **holding pattern** over a point, the **search** of an area, being over a point **on time**, and a **line in the
sky**: mark its way on the ground, drag its points up and down, and the aircraft follows it as well as it can.

![Drawing a line in the sky](images/line.jpg)

### Formation

With several aircraft chosen, pick the leader, a shape and the spacing, and press **Join up**. With one aircraft chosen, it
joins the leader you pick. **In flights of four** makes groups of four that fly the shape together.

Ordered again with another shape, they change places without crossing each other. When the leader flies a loop, a barrel roll, a
wingover, a lazy eight or a chandelle, the whole formation flies it.

![Four F-16s on their way to Huelva, with the panel for formations](images/formation.jpg)

### Aerobatics

27 figures, for the models that are made for them. The pilot first gets to the right speed, and refuses if there is not
enough height, or if this model cannot do it. **Put several in a row** flies up to twelve without a break. Below are the things that
test pilots do, such as weightless parabolas or an emergency descent.

![A P-51 coming down from a loop](images/aerobatics.jpg)

### Chase

**Chase** gets behind another aircraft and stays there. In a **Mock fight** every pilot tries to get behind a rival, and
**Shake them off** only defends. It is a contest of flying.
**Way to do it** picks one particular tactic instead, such as a high yo-yo or a rolling scissors.

**Fire missile** sends a missile from each chosen aircraft after the one in the list, and **Fire bullets**, under *Fly*, fires
up to 50 straight ahead. Both are effects as in a video game: they explode, and the target flies on.

![A missile on its way to an F-15, and bullets ahead of the F-16 that fired both](images/missile.jpg)

### Team

What several aircraft do together: attack from two sides, cover each other, patrol, escort. Choose the aircraft, then the tactic,
and the panel asks for what else it needs. The first one leads. All of it is flying only.

![A patrol of two, with the panel for teams](images/team.jpg)

### Display

A bomb burst, an opposition pass, a heart, the missing man, writing in the sky, and smoke in five colours. The writing and, for
most models, the heart are to be seen from above, on the **Map**. **Put it in the sky** turns up to forty aircraft into the dots
of a picture or a text that you choose.

### Towing a glider

For a Cessna 172, *Fly* has **Tow a glider**. It slows down, and a glider appears behind it on a rope of 50 m, which really
pulls: they climb more slowly together, and the rope breaks when it is torn too hard. After **Let go of the rope** the glider
glides down by itself, twelve metres forward for each metre of height.

![A Cessna with a glider on the rope](images/tow.jpg)

### Parts

Every moving part, as it is published on sen, while it moves.

![An F-16 in a hard turn, with the positions of its moving parts](images/parts.jpg)

## Flying yourself

**Fly yourself** at the top puts you in the cockpit of one aircraft, with a gamepad, a joystick or the keyboard:

| What | |
|---|---|
| **Mock fight, one against one** | Off the coast of Huelva, against the same model as yours |
| **Mock fight, two against two** | The same with a wingman, who fights on your side |
| **The big mock fight over Huelva** | The [scenario](#the-scenarios), with you as one of the blue or the red team, in the model you choose |
| **Just fly** | Alone, with any model |
| **Take over the chosen aircraft** | Whatever it is doing. **Fly it by hand** in its orders does the same |

![Choosing a flight, with all the controls](images/fly-dialog.jpg)

![In the cockpit over the Alps. The arrow points at the rival, who is out of sight](images/cockpit.jpg)

| | Keyboard | Gamepad |
|---|---|---|
| Roll and pitch | Arrows, down pulls | Left stick |
| Rudder | `Q`, `E` | LB, RB |
| Throttle, up to the afterburner | `W`, `S` | RT, LT |
| Speed brakes | `B` | D-pad down |
| Look around | Drag the mouse | Right stick |
| Keep looking at the rival | Hold `L` | Hold the right stick down |
| Next rival | `N`, or click on one | Y |
| Bullets, missile, flares | `Space`, `M`, `F` | A, X, B |
| From inside or from behind | `V` | Back |
| Give it back to the pilot | `Escape` | Start |

A **joystick** has no common order of its axes, so the dialog asks which one is the rudder and which one the throttle. Move them
and watch the numbers. The browser remembers it, and also whether pitch goes the other way round. Browsers only see a gamepad
or joystick after you press a button on it.

- **The display** shows speed, Mach number, load and angle of attack on the left, height, climb and fuel on the right, and the
  horizon where it really is. The circle is where the aircraft goes, the small wings where its nose points. The rival has a
  frame, or an arrow when it is out of sight. The scope at the bottom left shows everybody within 10 km from above; a line up or
  down means more than 300 m higher or lower.
- **`V`** changes to the view from behind, where an artificial horizon takes the place of the lines in the sky.
- **Talking:** `T` works here as well, held while you speak to the other pilots, and their answers show at the top.
- **In a mock fight** time counts while you are behind a rival: within 1.5 km, with your nose on it and in the 60 degrees behind
  it. Fifteen seconds win the round, for you or for them. Bullets and missiles are only to be seen, as always, and do not count.

![On the tail of a rival: the bar at the top fills](images/fly-tail.jpg)

- **The stick asks, and the autopilot flies:** the aircraft stays inside its limits, and with the stick in the middle it goes
  straight on. Near the ground your pilot takes over, and gives the aircraft back once it climbs. So it does when nothing
  comes from you for a second, for example because the browser tab is hidden. After you give it back, it goes on with the fight.
- **Pulling hard for long** makes the view go dark from the outside in. That is only a picture.
- **Collisions are real:** whoever hits another aircraft is gone, and the page offers another go.
- **Speed brakes** move on every model that has them, but in the F-16 and the F-15 they do not slow it down, because the
  JSBSim files of these two leave their drag out.

![The view from behind](images/fly-behind.jpg)

Several people can fly at the same time, each in a browser of their own, if the page is
[open to other computers](../README.md#build-and-run-linux).

## Aircraft, vehicles and ships of other programs

What [other programs](bus.md#flying-with-other-programs) publish is in the list below the aircraft, and in the view with a
slanted label. It cannot be commanded, but it can be the target of an order: choose aircraft of yours, click on the contact, and
**Chase** opens with it filled in. It is among the leaders in **Formation** and the rivals in **Chase** as well.

Aircraft fly with the ones that are fast enough. Over vehicles, ships and other slow ones they circle, and in a mock fight they
make low passes over them.

![A ship of another program, with the panel for chasing it](images/contacts.jpg)

## Adding and removing aircraft

**Add aircraft** puts one or several in the air in the middle of the view. **Remove** takes away the ones that are chosen.

![The dialog to add aircraft](images/add.jpg)

## Cameras for Iris

**Cameras** opens the panel with the cameras that [Iris](https://github.com/Sanmopre/Iris) shows. The first line says whether Iris is
there; without it you can prepare the cameras all the same. Every change is sent at once.

![Two cameras attached to an F-16 and one on a gimbal below it](images/cameras.jpg)

| New camera | Where it is |
|---|---|
| **Free** | Stands still on the earth. **Put it on the ground** and click, or **Take this view** to have it where you are looking from now |
| **Attached** | Moves and turns with an aircraft, a contact, or anything else that Iris shows. **Cockpit**, **Behind** and the others are places to start from |
| **Gimbal** | Is carried by an entity, and turns by itself: it holds angles or a direction, tracks an entity, looks at a point, locks the ground, scans a sector, turns at a rate, or is stowed. **Steer** turns it by hand. **Mechanics** has the limits, speeds, stabilisation and tracker |

New ones go on the first of the chosen aircraft. Every camera also has its **Image**: the sensor, the field of view (as a size or edge by edge),
mirroring, and the nearest and furthest distance that is drawn.

A **sensor** is what a camera sees through, and several can share one. **Daylight** has zoom, focus, exposure, haze and turbulence,
**Infrared** has colours, gain and temperatures, and both let you switch each stage of the image on and off.

- **Look through** shows roughly what the camera sees, here on the page and without its sensor. Drag the view to leave it. Without Iris it
  does not know where a gimbal looks unless it holds angles.
- **What Iris says** tells whether the camera is shown or what it waits for, and what its lens and gimbal do.
- **Copy for the configuration** gives the lines for [config/fleet.yaml](../config/fleet.yaml) that bring the cameras back at every start.
  Without them they are gone when the fleet stops.

![Looking through a camera behind the F-16](images/camera-through.jpg)

Where each camera goes in the window of Iris, and streaming its picture, are settings of Iris itself.

## Weather

**Weather** sets the wind and the turbulence for everybody.

## Mountains

With Iris running next to the fleet and `ether` switched on, the pilots know the ground of Iris, and the line at the top says
**ground from Iris**. There is nothing to press. They climb in time for mountains in their way, stay about 1000 ft above them, and
go back to the altitude that you gave them afterwards. The news say when that begins.

![An F-16 that was told to fly at 6500 ft crosses the mountains north of Innsbruck at 9200 ft](images/mountains.jpg)

Who cannot climb fast enough circles up in front of the mountains first. A light aircraft cannot get over the highest ones, and says so.

![A Cessna circles up in front of the mountains, with "circling up in front of mountains" as its task](images/circling-up.jpg)

Without Iris the ground is the sea level, whatever relief the page shows, so keep the aircraft high over mountains then. What the fleet
asks Iris, and how to limit it, is in [The ground, from Iris](bus.md#the-ground-from-iris). In the pictures a stand-in for Iris answers with
the heights that the page draws.

## Explosions

Press **Explosion** and click on the ground. It harms nobody. Aircraft that touch each other or the ground also explode,
and are gone. The pilots look out for each other, so that is rare. Either way it is told in the news and on the sen bus.

![An explosion below an F-16](images/explosion.jpg)

## Recording and playing

**Record** starts a recording of everything that happens, a scenario too, and **Stop** ends it. It goes to the folder `recordings`
next to the program, with the date and time as its name; the news say where. With all 23 aircraft
of the Huelva scenario a minute takes about 30 MB.

**Play recording** plays a recording of sen. Give the path of its folder on the computer where the fleet runs, or choose one that
was made here. It can come from any program that uses sen: aircraft, vehicles and ships that are not of this fleet appear as those
of [other programs](#aircraft-vehicles-and-ships-of-other-programs). Meanwhile the live fleet waits, and nobody can be given
orders. When the recording is over, or with **Stop**, the fleet goes on from where it was.

![A recording of the mock fight over Huelva while it plays](images/recording.jpg)

## The scenarios

**Scenario**, then choose one and press **Play**. The mock fight over Huelva removes the aircraft that are there, and then plays for about six minutes: fourteen blue aircraft
meet five red ones over the coast of Huelva, with formations, aerobatics, a mock fight, and a fly-past with flares. Keep the
page open while it plays, and try **Tour**.

![The mock fight over Huelva](images/huelva.jpg)

The **display team** is seven F-16 with smoke in the colours of the Spanish flag: loops and rolls in close formation, two soloists
who meet over the coast, a heart, and a bomb burst. It takes about 13 minutes.

![The display team](images/display.jpg)

## Talking to the pilots

Hold **Hold to talk** at the bottom left, or the key `T`, say an order, and let go. The pilot does it and answers aloud, each with a voice of
their own. You can also write the order. Whoever you call by radio also reports what comes of it, such as a figure that is finished.

![Three orders by radio at the bottom left, with the answers of the pilots](images/radio.jpg)

Short orders in English are understood by the page itself, at once and without a commander. Say who, then what:

| Say | For example |
|---|---|
| Who | "Viper one", "Vipers", "Blue team", "Viper one and Herky", "Everybody". Without a name it goes to those who are picked |
| Where to | "turn left heading two seven zero", "turn right 30 degrees", "break left", "go north", "orbit" |
| Height, speed | "climb to 25,000 feet", "descend to flight level one five zero", "climb to angels 20", "speed 350 knots" |
| Figures | "do a barrel roll to the left", "Immelmann", "fly a zoom climb" |
| With others | "join on Viper two", "follow Herky", "high yo-yo on Toro one", "attack the red team", "shake off Toro one", "fox two on Toro one" |
| For show | "drop six flares", "smoke on", "guns" |
| Questions | "status", "say fuel", "what's your position", "radio check" |

A heading or a figure can go with a height and a speed: "Viper one, turn north, climb to 20,000 feet, speed 400 knots". What the page does not
understand to the last word goes to the [commander](commander.md), which also takes several steps, places by name and other
languages: "blue team, climb to 25,000 ft and circle over Huelva".

If it cannot be done, the pilot says why: "Herky, unable, this aircraft is not built for aerobatics". When several are called, the first one
answers for all who can.

### The settings of the radio

**Voices** switches the voices off and on. The rest is in **Settings**:

![The settings of the radio](images/radio-settings.jpg)

- **You speak:** the language that the browser listens for. The short orders are English; the commander takes the others.
- **Understand speech on this computer:** without it, the browser sends what you say to its own speech service, Google's for Chrome. With it,
  nothing leaves your computer. The browser downloads the language the first time. Where it cannot do that, the setting is grey.
- **Crackle of the radio:** the click and hiss around each call.

### If nobody hears you

- The browser asks for the microphone the first time. If you said no, allow it next to the address of the page.
- A grey **Hold to talk** means that this browser does not understand speech. Chrome and Edge do. Writing works everywhere.
- The microphone only works on `localhost` and `https` addresses, so not on the page of another computer.
- Names are hard for speech recognition. One that is nearly right counts, and names like Viper, Falcon or Eagle work better than codes.
- If pilots only answer in writing, the browser has no voices: the settings then say so. On Linux it may need a package such as `speech-dispatcher`.
