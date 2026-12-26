# The web page

Start the fleet (see the [README](../README.md#build-and-run-linux)) and open <http://localhost:8080/fleet/>. The pictures
here are of the aircraft that the configuration starts with, over the Alps, and of the Huelva scenario.

![The page with one F-16 selected](images/overview.jpg)

- **Left:** all aircraft with their speed, altitude and task. The colour is the team.
- **Middle:** the view, with the path that each aircraft has flown.
- **Right:** the instruments of the chosen aircraft. **Moving parts** opens a list of them.
- **Bottom left:** the news, such as figures finished and waypoints passed, or the radio, for orders in plain language. A dot
  shows that there is something new in the other one.
- **Right-click an aircraft** for everything it can do: see [Orders](#orders).
- **More**, at the top right: aircraft to add, scenarios, cameras, weather, recordings, [effects](#effects), and what [ground](#the-ground) to show.

![What is under More](images/more.jpg)

## Looking around

| Button | View |
|---|---|
| **Map** | From above, north is up. Drag to move |
| **2D** | A flat map from straight above, with [NATO symbols](#the-2d-map) instead of aircraft |
| **Around** | Drag to turn around the aircraft that the camera follows |
| **Behind** | From behind the aircraft |
| **Tour** | Goes from one aircraft to the next by itself, to where the most is going on |

The wheel zooms. Shift or the right mouse button with a drag moves the view; without a drag, the right button opens the menu of an aircraft. Far away, aircraft are drawn larger than they are.

The 3D models are from [Tacview](https://github.com/Vyrtuoz/Tacview), by Frantz "Vyrtuoz" Raia and contributors, under the GPL 3:
[credits and list](../web/models/tacview/README.md). They have no paint: each is in one plain colour that shows its force
identifier, blue for friendly, red for opposing and gold for all others. Their flaps and rudders really move.
Tacview has no Cessna 310 and no Schweizer 2-33, so a Diamond DA42 and an ASK 21 stand in for them. Of other programs, every vehicle,
ship, submarine and helicopter looks like the one here.

![The 3D models](images/models.jpg)

### The 2D map

![The fight over Huelva in 2D, with NATO symbols](images/nato.jpg)

The symbols are those of NATO's APP-6, drawn by [milsymbol](https://github.com/spatialillusions/milsymbol):

- **The frame is the side.** Blue is friendly, red is hostile, all others are neutral, in green.
- **The icon is what it is:** F for fighter, A for attack, C for cargo, T for trainer, and the sign for civil aircraft for airliners, light
  aircraft and gliders.
  Vehicles, ships, submarines and helicopters of other programs get theirs by their DIS type, or the plain frame if it says too little.
- **The arrow is where it goes.** Beside it are the name, type, altitude and speed. Zoomed far out, or with many aircraft, only the name is left.

Everything works as in the other views: click to choose, right-click for orders, click on the map for a route.

## The ground

The page shows the world with [Cesium](https://cesium.com/platform/cesiumjs/). **More > Ground** chooses what is on it:

![Choosing the ground](images/ground.jpg)

Whatever it is, the page shows it as a dark chart: see [The chart](#the-chart).

| Ground | What it needs |
|---|---|
| **Relief from open data** | Internet, or [a file with heights](#heights-without-internet) on your computer. With neither it is land, sea and borders without relief |
| **Your own 3D Tiles** | The address of a `tileset.json`, such as the one that Iris shows. No internet |
| **Cesium, from the internet** | A token of Cesium ion, free with an account at [ion.cesium.com](https://ion.cesium.com/): satellite pictures, shown dark and without colours, and heights of the whole earth |

The page cannot open files by itself, so your tiles need a web server on your computer. It has to let other pages read them (CORS). With Node,
in the folder of the `tileset.json`:

```
npx http-server --cors -p 8003
```

The address is then `http://localhost:8003/tileset.json`. Where your tiles end, the plain map goes on, 500 m lower.

With both an address and a token, choose **Cesium, from the internet**: without internet, the page then shows your own tiles instead, and says so
in the news. The browser remembers the choice and the token, on your computer only. They are in no file, so do not write the token into the
configuration.

### Heights without internet

Download `spain-portugal.pmtiles` (about 1 GB) from [the release with the heights](https://github.com/Sanmopre/sen-jsbsim/releases/tag/heights-1) and put it into
the folder `heights` of the fleet. That is all: the page shows it within seconds, also while it runs, and **More > Ground** says which files it uses.

- **Full detail:** Spain and Portugal, with the Balearics, the Canaries, Ceuta, Melilla, Madeira and the Azores, about 30 m from one height to the next.
- **The rest of the world** is coarse, about 2.5 km from one height to the next. With internet the page gets the details from there.
- **A new version of the fleet** needs the file too: move it to the new folder, or let `folder` of `heightManager` in
  [config/fleet.yaml](../config/fleet.yaml) point to one place for all versions.
- **Other areas** you can pack yourself, with Node and internet, in a copy of the repository. The file appears in `heights`:

```sh
npm ci --prefix tools/heights
node tools/heights/pack.js alps --area=5.5,43.5,16.5,48.5     # west, south, east, north
```

Several files work together. Each is an archive of the open [PMTiles](https://github.com/protomaps/PMTiles) format, with directories that are not compressed. Land is rounded to
1/8 m and the sea to 10 m.

### Good to know about the ground

- **What you see is not what the pilots know.** They know the ground [from Iris](#mountains) only.
- **The sea may look some 50 m too high or too low** with your own tiles or Cesium's. These count heights from the ellipsoid of WGS84, like
  the aircraft and Iris do, and over Spain the sea is about 50 m above it. The relief from open data counts from the sea.
- **It needs a graphics card.** On a computer without one, the page draws simpler and less sharply by itself, to stay usable. The panels are
  then dark and plain instead of glass. So they are when the system asks for less transparency.

## The chart

The earth looks like a screen in a command centre: no atmosphere, a black sky, and dark land that only gets a little lighter with its height. On it are:

![The chart from above, with airports, beacons and range rings](images/chart.jpg)

- **Height lines**, each fifth one stronger. The strip at the bottom right says how many feet lie between them. They get closer as you zoom in, and
  fade where the land is so steep that they would run into each other.
- **Highest points**, small triangles with their height in feet. They come with the relief from open data only.
- **Grid** of degrees and minutes.
- **Airports** with their ICAO code; closer up also name, height and longest runway, and the runways as they lie there. Smaller ones come as you zoom in.
- **Radio beacons:** VOR and DME, TACAN and NDB, with their code and frequency. Close up, a VOR has a ring of 5 nautical miles with the degrees from
  true north.
- **Towns** and the borders between countries.
- **Range rings** round the chosen aircraft, in nautical miles.

**Click on an airport or beacon** for all there is to know: place, height, runways, frequencies. Click elsewhere to close it.

![Seville airport and the beacons around it](images/airport.jpg)

The strip at the bottom right tells the place and height of the ground under the mouse, its direction and distance from the chosen aircraft, and the time in UTC.

**More > Ground** switches each of these off and on. The browser remembers it.

Airports and beacons are open data of [OurAirports](https://ourairports.com/data/), made by volunteers: good for a simulation, **not for real
navigation**. They work without internet. `node tools/navdata.js` in the repository gets the newest. Airspaces, airways and waypoints are not in it.

## Effects

The page moves like the operations room of a film, but everything that it shows is real: positions, events and systems of the simulation.

![From the whole earth down to Huelva, a target lock, a fight with missiles, and an aircraft that comes apart](images/effects.gif)

**More > Effects** has one switch for all of it, and one for each. The browser remembers them.

| Effect | What it does |
|---|---|
| **Flight down from space** | When the page opens and when a scenario begins, the camera falls from the whole earth down to the aircraft, and the chart draws itself in. A click or the wheel ends it. All other changes of the view are flights too |
| **Target lock** | Brackets close around the aircraft that you choose, the camera goes there, and a card beside it types in what it is and does |
| **Live cameras** | Two small pictures, in black and white or infrared. One follows the chosen aircraft, the other goes to whoever something has just happened to. **TV** and **IR** change the look, and a click on the picture goes there |
| **Events on the map** | Missiles, impacts, failures, contacts and losses appear beside the list, and their place on the map pulses. An arrow at the edge shows the way if it is out of sight |
| **Sounds** | A short, quiet one for each event. Browsers allow them after your first click |
| **Hologram of the land** | Seen from the side, the land rises from the sea as a net of light, brighter with its height |
| **Radar sweep** | A beam goes round the chosen aircraft, and whoever it passes lights up |
| **Predicted paths** | A ribbon ahead of each aircraft shows its next 45 seconds, if it goes on as it does now, up to the heading and height that its pilot wants. A missile has a line to its target, and the seconds to the impact |

![Falling towards Huelva while the chart draws itself in](images/dive.jpg)

![A target lock, with the live cameras at the bottom](images/lock.jpg)

![Missiles in the fight over Huelva: the events, and the seconds to the impact](images/events.jpg)

The effects do not change the simulation. A computer without a graphics card leaves out what moves by itself, and so does the page if your system asks for less motion.

### The hologram

**Hologram**, over the instruments or in the menu of an aircraft, shows it as lines of light. It comes apart by itself, and each part says what it is doing now: thrust, fuel,
flaps, rudder, landing gear. What is [broken](#failures) turns red. Drag to turn it. **Put together** closes it up again, and `Escape` ends it.

![The hologram of an F-16 with its engine on fire](images/hologram.jpg)

The shapes are the 3D models of Tacview, cut into parts. These show the outside only, so engine, tank and landing gear are simple shapes, not drawings of the real ones.

## Choosing aircraft

Click on one in the list or in the view. With Ctrl or Shift you add more, and **All**, **Blue** and **Red** choose a whole group.
Orders go to every aircraft that is chosen.

## Orders

Right-click an aircraft, in the view or in the list. The menu has a combo box for each kind of order. Choose one, fill in what it
asks for, and press its button. **Orders** at the top right opens the same menu.

![The menu of an F-16](images/menu.jpg)

- If the aircraft is one of several that are chosen, the menu is for all of them. Otherwise it is chosen alone.
- What these aircraft cannot do is grey, with the reason. If a pilot refuses an order, the menu says why and stays open, so that you
  can change it.
- To mark places on the ground, the menu moves to the right side, out of the way.
- `Escape` or a click elsewhere closes it.

**Fly it yourself** gives you the stick: see [Flying yourself](#flying-yourself). **Look at it** turns the view to the aircraft, and
**Remove** takes it away.

### Fly

Turn, climb or descend, speed. Altitude and speed do not end what the aircraft is doing; a heading does. **Hard turn** is as tight as
the aircraft can, and **Best climb** goes up as fast as the model can.

**Flares** lets go of up to 20 burning flares, four a second. They fall and burn out after five seconds. They are only
there to be seen. **Bullets** fires up to 50 straight ahead.

![Flares falling behind an F-16](images/flares.jpg)

### Go to

For a **route**, press **Mark points**, click on the ground, in any view, and then **Fly the route**.

![Marking a route on the map](images/route.jpg)

There are also **circles** and a **holding pattern** over a point, the **search** of an area, being over a point **on time**, and a
**line in the sky**: mark its way on the ground, drag its points up and down, and the aircraft follows it as well as it can.

![Drawing a line in the sky](images/line.jpg)

### Formation

Pick a shape, then the leader and the spacing, and press **Join up**. With several aircraft chosen, the others go to their places around
the leader. With one aircraft chosen, it joins the leader you pick. **In flights of four** makes groups of four that fly the shape together.

Ordered again with another shape, they change places without crossing each other. When the leader flies a loop, a barrel roll, a
wingover, a lazy eight or a chandelle, the whole formation flies it.

![Four F-16s on their way to Huelva, with the menu for formations](images/formation.jpg)

### Aerobatics

27 figures, for the models that are made for them. The pilot first gets to the right speed, and refuses if there is not
enough height, or if this model cannot do it. **Several in a row** flies up to twelve without a break. At the end of the list are the things that
test pilots do, such as weightless parabolas or an emergency descent.

![A P-51 coming down from a loop](images/aerobatics.jpg)

### Chase, fight

**Chase** gets behind another aircraft and stays there. In a **Mock fight** every pilot tries to get behind a rival, and
**Shake them off** only defends. It is a contest of flying.
The rest of the list are single tactics, such as a high yo-yo or a rolling scissors.

**Missile** sends one from each chosen aircraft after the one that you pick. Missiles and bullets are effects as in a video game: they
explode, and the target flies on.

![A missile of the F-16 on its way to an F-15](images/missile.jpg)

### Team

What several aircraft do together: attack from two sides, cover each other, patrol, escort. Choose the aircraft, then the tactic,
and the menu asks for what else it needs. The first one leads. All of it is flying only.

![A patrol of two, with the menu for teams](images/team.jpg)

### Failures

Break something, and see how the pilot copes:

- **Engine failure, flame-out, engine fire:** of the engine that you choose. The pilot shuts a burning engine down, and starts one that
  only went out again. With another engine it flies on. With none left it glides, puts the gear down and comes down gently, if the ground is flat, and is gone then.
- **Fuel leak:** full tanks last seven minutes.
- **Stuck flaps, landing gear, rudder or aileron, no hydraulic pressure, a damaged wing:** the pilot holds against it and flies slower and more gently.

**Something at random** gives each chosen aircraft a failure of its own, and **Repair** makes everything work again. Which ones there are
depends on the model: a glider has no engine, and a Cessna moves its controls with cables. Nothing breaks by itself, and missiles and
bullets still harm nobody.

A broken aircraft leaves its fight, figure or formation, and refuses what it cannot do any more. Its name in the list and the red signs
over the instruments say what is wrong, also while you [fly it yourself](#flying-yourself): then coping is up to you.

![A Boeing 737 with its right engine on fire](images/failures.jpg)

### Display

A bomb burst, an opposition pass, a heart, the missing man, writing in the sky, and smoke in five colours. The writing and, for
most models, the heart are to be seen from above, on the **Map**. **Picture in the sky**, under **More**, adds up to sixty aircraft
as the dots of a picture or a text that you choose.

### Towing a glider

For a Cessna 172, *Fly* has **Tow a glider**. It slows down, and a glider appears behind it on a rope of 50 m, which really
pulls: they climb more slowly together, and the rope breaks when it is torn too hard. After **Let go of the rope** the glider
glides down by itself, twelve metres forward for each metre of height.

![A Cessna with a glider on the rope](images/tow.jpg)

### Moving parts

Below the instruments: every moving part, as it is published on sen, while it moves.

![An F-16 in a hard turn, with the positions of its moving parts](images/parts.jpg)

## Flying yourself

**Fly it yourself** in the menu of an aircraft lets you take over any aircraft that is there, with a gamepad, a joystick or the keyboard. You see it from
behind. **More > Fly yourself** has the same with a list of all of them, the controls, and the settings of a joystick. You take it over where it is, whatever it is doing: on a route, in a formation, or in the middle of the
[mock fight over Huelva](#the-scenarios). Nobody else comes or goes. To have a rival, add one and let it start a **Mock fight** with yours.
Aircraft of other programs cannot be flown from here.

![Choosing an aircraft, with all the controls](images/fly-dialog.jpg)

![Flying in the mock fight over Huelva](images/flying.jpg)

| | Keyboard | Gamepad |
|---|---|---|
| Roll and pitch | Arrows, down pulls | Left stick |
| Rudder | `Q`, `E` | LB, RB |
| Throttle, up to the afterburner | `W`, `S` | RT, LT |
| Speed brakes | `B` | D-pad down |
| Look around, nearer or farther | Drag the mouse, wheel | Right stick |
| Keep looking at the rival | Hold `L` | Hold the right stick down |
| Next rival | `N`, or click on one | Y |
| Bullets, missile, flares | `Space`, `M`, `F` | A, X, B |
| Straight behind again, after the mouse | `V` | Back |
| Give it back to the pilot | `Escape` | Start |

A **joystick** has no common order of its axes, so the dialog asks which one is the rudder and which one the throttle. Move them
and watch the numbers. The browser remembers it, and also whether pitch goes the other way round. Browsers only see a gamepad
or joystick after you press a button on it.

- **The display** shows speed, Mach number, load and angle of attack on the left, height, climb and fuel on the right, and the
  artificial horizon at the bottom right. The small wings are where the nose points, and the bullets go. The rival has a frame, or an
  arrow when it is out of sight. The scope at the bottom left shows everybody within 10 km from above; a line up or
  down means more than 300 m higher or lower.
- **Talking:** `T` works here as well, held while you speak to the other pilots, and their answers show at the top.
- **In a mock fight**, because the aircraft was in one or because a rival comes after you,
  time counts while you are behind a rival: within 1.5 km, with your nose on it and in the 60 degrees behind it.
  Fifteen seconds win the round, for you or for them. Bullets and missiles are only to be seen, as always, and do not count.

![On the tail of a rival: the bar at the top fills](images/fly-tail.jpg)

- **The stick asks, and the autopilot flies:** the aircraft stays inside its limits, and with the stick in the middle it goes
  straight on. Near the ground your pilot takes over, and gives the aircraft back once it climbs. So it does when nothing
  comes from you for a second, for example because the browser tab is hidden. After you give it back, it goes on with the fight,
  or flies straight on if there is none.
- **Collisions are real:** whoever hits another aircraft is gone, and you can take over another one.
- **Speed brakes** move on every model that has them, but in the F-16 and the F-15 they do not slow it down, because the
  JSBSim files of these two leave their drag out.

![Holding `L` keeps the rival in view](images/fly-watching.jpg)

Several people can fly at the same time, each in a browser of their own, if the page is
[open to other computers](../README.md#build-and-run-linux).

## Aircraft, vehicles and ships of other programs

What [other programs](bus.md#flying-with-other-programs) publish is in the list below the aircraft, and in the view with a
slanted label. It cannot be commanded, but it can be the target of an order: choose aircraft of yours, then right-click
the contact. The menu has the orders that can be about it, with its name filled in.

Aircraft fly with the ones that are fast enough. Over vehicles, ships and other slow ones they circle, and in a mock fight they
make low passes over them.

![A ship of another program, with the menu for chasing it](images/contacts.jpg)

## Adding and removing aircraft

**More > Add aircraft** puts one or several in the air in the middle of the view. **Remove**, in the menu of an aircraft, takes away the
ones that are chosen.

![The dialog to add aircraft](images/add.jpg)

## Cameras for Iris

**More > Cameras** opens the panel with the cameras that [Iris](https://github.com/Sanmopre/Iris) shows. The first line says whether Iris is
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

**More > Weather** sets the wind and the turbulence for everybody.

## Mountains

With Iris running next to the fleet and `ether` switched on, the pilots know the ground of Iris, and the line at the top says
**ground from Iris**. There is nothing to press. They climb in time for mountains in their way, stay about 1000 ft above them, and
go back to the altitude that you gave them afterwards. The news say when that begins.

![An F-16 that was told to fly at 6500 ft crosses the mountains north of Innsbruck at 9500 ft](images/mountains.jpg)

Who cannot climb fast enough circles up in front of the mountains first. A light aircraft cannot get over the highest ones, and says so.

![A Cessna circles up in front of the mountains](images/circling-up.jpg)

Without Iris the ground is the sea level, whatever relief the page shows, so keep the aircraft high over mountains then. What the fleet
asks Iris, and how to limit it, is in [The ground, from Iris](bus.md#the-ground-from-iris). In the pictures a stand-in for Iris answers with
the heights that the page draws.

## Explosions

Press **More > Explosion** and click on the ground. It harms nobody. Aircraft that touch each other or the ground also explode,
and are gone. The pilots look out for each other, so that is rare. Either way it is told in the news and on the sen bus.

![An explosion below an F-16](images/explosion.jpg)

## Recording and playing

**More > Record** starts a recording of everything that happens, a scenario too, and **Stop** at the top ends it. It goes to the folder `recordings`
next to the program, with the date and time as its name; the news say where. With all 23 aircraft
of the Huelva scenario a minute takes about 30 MB.

**More > Play recording** plays a recording of sen. Give the path of its folder on the computer where the fleet runs, or choose one that
was made here. It can come from any program that uses sen: aircraft, vehicles and ships that are not of this fleet appear as those
of [other programs](#aircraft-vehicles-and-ships-of-other-programs). Meanwhile the live fleet waits, and nobody can be given
orders. When the recording is over, or with **Stop**, the fleet goes on from where it was.

![A recording of the mock fight over Huelva while it plays](images/recording.jpg)

## The scenarios

**More > Scenario**, then choose one and press **Play**. The mock fight over Huelva removes the aircraft that are there, and then plays for about six minutes: fourteen blue aircraft
meet five red ones over the coast of Huelva, with formations, aerobatics, a mock fight, and a fly-past with flares. In the fight
they fire missiles and bullets, which are only effects as in a video game: whoever they reach flies on. Keep the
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

Questions about everybody, and what the page itself can do, are for [Talos](assistant.md), the voice of the room: "Talos, who is lowest on fuel?"

If it cannot be done, the pilot says why: "Herky, unable, this aircraft is not built for aerobatics". When several are called, the first one
answers for all who can.

### The settings of the radio

They open with **Settings** at the bottom left:

![The settings of the radio](images/radio-settings.jpg)

- **Voices** switches the voices of the pilots off and on.
- **The assistant speaks, It tells by itself, Its name, It calls you:** see [Talos](assistant.md#its-settings).
- **You speak:** the language that you speak. The window of a release understands English, Spanish, German and French. The short orders are English; the commander takes the others.
- **Understand speech on this computer:** the window of a release always does, and nothing leaves your computer. In a browser, without it, the browser sends what you say to its own speech service, Google's for Chrome. With it,
  nothing leaves your computer. The browser downloads the language the first time. Where it cannot do that, the setting is grey.
- **Crackle of the radio:** the click and hiss around each call.

### If nobody hears you

- In the window, the first order takes a few seconds longer. It gets the names of the aircraft right more often when you say them slowly.
- The browser asks for the microphone the first time. If you said no, allow it next to the address of the page.
- A grey **Hold to talk** means that this browser does not understand speech. Chrome and Edge do. Writing works everywhere.
- The microphone only works on `localhost` and `https` addresses, so not on the page of another computer.
- Names are hard for speech recognition. One that is nearly right counts, and names like Viper, Falcon or Eagle work better than codes.
- If all answers are only in writing, the browser has no voices: the settings then say so. The window of a release has its own. On Linux a browser may need a package such as `speech-dispatcher`.
