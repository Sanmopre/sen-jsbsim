A fleet of remote-controlled aircraft that fly like aircraft, with a map to command them. Everything is inside: sen 0.7.2,
JSBSim, the window and all libraries. Nothing has to be installed.

- **Windows:** extract `fleet-*-windows-x64.zip` and double-click `Fleet.exe`. The program is not signed, so Windows may warn
  about an unknown publisher: *More info > Run anyway*.
- **Linux** with a desktop (glibc 2.35 or later, such as Ubuntu 22.04): extract `fleet-*-linux-x64.tar.gz` and double-click `fleet`, or
  run `./fleet`.

**Scenario > Play** starts the mock fight over Huelva. Closing the window stops it all.

## New in 0.0.6

- **A window of its own:** Fleet opens as a program instead of in the browser. `Fleet.exe` and `fleet` take the place of `Play.bat` and `play`.
  F11 fills the screen. For the browser as before, start `browser.bat` or `browser.sh` in the folder `tools`.
- **Speech without internet:** the window writes down what you say in English, Spanish, German or French by itself. The short orders to the
  pilots are in English; the rest needs a language model. This makes the downloads larger, over 300 MB each.
- **Heights without internet:** download `spain-portugal.pmtiles` (about 1 GB) from [heights-1](https://github.com/Sanmopre/sen-jsbsim/releases/tag/heights-1)
  and put it into the folder `heights`. Spain and Portugal are in full detail, the rest of the world is coarse.
  [More about it](https://github.com/Sanmopre/sen-jsbsim/blob/0.0.6/docs/web-page.md#heights-without-internet).
- **Fixed:** "heading twenty seven zero" is now 270. It was understood as 000, so the pilot flew north.

Coming from an earlier version with your own `config/fleet.yaml`? It needs the new setting `heightBus` of `pageManager` and the new object
`heightManager`, or sen does not start. Copy both from the new file.

Not tried yet: a real microphone and voices, a real graphics card, Cesium ion with a real token, a real gamepad, LM Studio, Claude with a real
key, and Iris itself instead of a stand-in. The program needs about 0.8 GB of memory while it starts, and more for its window.

On Windows with `ether` switched on, sen now and then does not start properly, or one program does not see another. Start them again.

More in the [README](https://github.com/Sanmopre/sen-jsbsim#readme).
