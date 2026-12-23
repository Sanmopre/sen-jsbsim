A fleet of remote-controlled aircraft that fly like aircraft, with a web page to command them. Everything is inside: sen 0.7.2,
JSBSim, Node and all libraries. Nothing has to be installed.

- **Windows:** extract `fleet-*-windows-x64.zip` and double-click `Play.bat`. The program is not signed, so Windows may warn
  about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-*-linux-x64.tar.gz` and run `./play`.

The page opens in the browser. **Scenario > Play** starts the mock fight over Huelva. Closing the window stops it all.

## New in 0.0.2

- **Manoeuvres:** 27 aerobatic figures and sequences of them, tactics for one aircraft and for teams, 14 formations, displays
  with smoke, a glider on tow, and flying by hand with a gamepad or the keyboard.
- **Recordings:** record with one button, and play any recording of sen.
- **Cameras for Iris:** free, attached and gimbal cameras, made on the page. They were tested with a stand-in for Iris, not with
  Iris itself, which only sees them when `ether` is switched on in `config/fleet.yaml`.
- **Fixed:** aircraft in the mock fight pull out of a dive in time.

A `config/fleet.yaml` from 0.0.1 does not work with this version, because it has new settings. Make your changes in the new one.

More in the [README](https://github.com/Sanmopre/sen-jsbsim#readme).
