A fleet of remote-controlled aircraft that fly like aircraft, with a web page to command them. Everything is inside: sen 0.7.2,
JSBSim, Node and all libraries. Nothing has to be installed.

- **Windows:** extract `fleet-*-windows-x64.zip` and double-click `Play.bat`. The program is not signed, so Windows may warn
  about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-*-linux-x64.tar.gz` and run `./play`.

The page opens in the browser. **More > Scenario** starts the mock fight over Huelva. Closing the window stops it all.

## New in 0.0.4

- **New look:** clear glass panels, a slight glow and a modern font. Without a graphics card the panels are plain and dark.
- **[Right-click menu](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#orders):** everything an aircraft can do, from the view or the list, also for several at once.
- **[Cesium globe](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#the-ground) and [2D map](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#the-2d-map):** the world on a globe, or flat with NATO symbols. The ground is open relief,
  your own 3D Tiles, or the maps of Cesium ion with a free token.
- **3D models:** aircraft, missiles and the platforms of other programs look like themselves, with models from Tacview in
  one plain colour for each force: blue for friendly, red for opposing, gold for others.
- **[Fly any aircraft](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#flying-yourself):** take over whichever is there, seen from behind, also in the middle of a mock fight.
- **[Failures](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#failures):** ten things that can break, such as an engine, the flaps, the rudder or a wing, from the right-click menu. The
  pilots cope with them, and glide to a soft landing without an engine. Programs on the bus have `fail`, `repair` and `troubles`.
- **[Huelva](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.4/docs/web-page.md#the-scenarios):** the mock fight now has missiles, bullets and flares. They are for the picture and harm nobody.
- **License:** Apache 2.0. The files of others keep their own, listed in `THIRD-PARTY.md`.

Not tried yet: a real graphics card, Cesium ion with a real token, a real gamepad, microphone and voices, LM Studio, Claude with a real
key, and Iris itself instead of a stand-in. The program needs about 0.8 GB of memory while it starts.

On Windows with `ether` switched on, sen now and then does not start properly, or one program does not see another. Start them again.

More in the [README](https://github.com/Sanmopre/sen-jsbsim#readme).
