A fleet of remote-controlled aircraft that fly like aircraft, with a web page to command them. Everything is inside: sen 0.7.2,
JSBSim, Node and all libraries. Nothing has to be installed.

- **Windows:** extract `fleet-*-windows-x64.zip` and double-click `Play.bat`. The program is not signed, so Windows may warn
  about an unknown publisher: *More info > Run anyway*.
- **Linux** (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-*-linux-x64.tar.gz` and run `./play`.

The page opens in the browser. **Scenario > Play** starts the mock fight over Huelva. Closing the window stops it all.

## New in 0.0.3

- **[Fly yourself](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.3/docs/web-page.md#flying-yourself):** take the cockpit of any aircraft with a gamepad, a joystick or the
  keyboard. Fly freely, take a seat over Huelva, or join a mock fight.
- **[Talk to your pilots](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.3/docs/commander.md):** hold T, say an order, and the pilots answer aloud. Short orders in English need no
  language model. For all others `config/commander.json` chooses one: Claude, Ollama, LM Studio or any server like OpenAI's.
- **[Mountains](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.3/docs/web-page.md#mountains):** with Iris running and `ether` switched on in `config/fleet.yaml`, the pilots know its
  terrain and climb over it or circle up in front of it. Without Iris the ground is the sea level.

Not tried yet: a real gamepad, microphone and voices, LM Studio, Claude with a real key, and the terrain with Iris itself instead of
a stand-in. The speed brakes of the F-16 and F-15 have no effect.

A `config/fleet.yaml` from an earlier version does not work with this one, because it has new settings. Make your changes in the new
one. For programs on the bus: `takeStick` has a fifth argument, `brakes`.

More in the [README](https://github.com/Sanmopre/sen-jsbsim#readme).
