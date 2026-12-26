A fleet of remote-controlled aircraft that fly like aircraft, with a web page to command them. Everything is inside: sen 0.7.2,
JSBSim, Node and all libraries. Nothing has to be installed.

- **Windows:** extract `fleet-*-windows-x64.zip` and double-click `Play.bat`. The program is not signed, so Windows may warn
  about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-*-linux-x64.tar.gz` and run `./play`.

The page opens in the browser. **More > Scenario** starts the mock fight over Huelva. Closing the window stops it all.

## New in 0.0.5

- **[Tactical map](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.5/docs/web-page.md#the-chart):** the world as a dark chart, like a screen in a command centre. No atmosphere and no colours of nature, but
  height lines, the highest points in feet, a grid, borders and range rings round the chosen aircraft.
- **Navigation data:** 10,890 airports with runways and frequencies, and 11,008 radio beacons, all without internet. Click one for its details.
  From the open data of OurAirports. Airspaces, airways and waypoints are not in it, and it is not for
  real navigation.
- **More > Ground** switches each of these on and off.
- **Fixed:** the fight over Huelva begins now even when the leader of a team is gone, for example after a collision.

Known: thin, faint lines can show between map squares.

Not tried yet: a real graphics card, Cesium ion with a real token, a real gamepad, microphone and voices, LM Studio, Claude with a real
key, and Iris itself instead of a stand-in. The program needs about 0.8 GB of memory while it starts.

On Windows with `ether` switched on, sen now and then does not start properly, or one program does not see another. Start them again.

More in the [README](https://github.com/Sanmopre/sen-jsbsim#readme).
