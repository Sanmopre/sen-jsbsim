# 3D models from Tacview

The 3D models in this folder are from the [Tacview public repository](https://github.com/Vyrtuoz/Tacview) (folder
`3D Models/Data/Meshes`, commit fa34e77260 of 2026-12-10) of [Tacview](https://www.tacview.net/), the flight data analysis tool.

- **Credits:** Tacview, Frantz "Vyrtuoz" Raia (Raia Software) and the contributors to that repository. It does not say who made each
  model, and neither do these files.
- **License:** [GNU General Public License version 3](LICENSE.txt), the license of that repository. There is no warranty.
- **Changes:** none. The files are only packed: `gunzip` gives the original, byte for byte.

They are data that the web page reads when it runs, and not part of its code, which is under the Apache License 2.0. The page itself
adds one plain colour for each force, propellers, landing gear and flames, and cuts out the flaps and rudders so that they can move: see
[shapes.js](../../js/shapes.js) and [model.js](../../js/model.js).

| File | Shown as |
|---|---|
| `FixedWing.F-16.obj` | F-16C |
| `FixedWing.F-15.obj` | F-15C |
| `FixedWing.A-4.obj` | A-4F |
| `FixedWing.T-38.obj` | T-38A |
| `FixedWing.P-51D.obj` | P-51D |
| `FixedWing.C-130.obj` | C-130H |
| `FixedWing.B737-MAX-8.obj` | Boeing 737 |
| `FixedWing.A320.obj` | Airbus A320 |
| `FixedWing.C172.obj` | Cessna 172 |
| `FixedWing.DA42.obj` | Cessna 310: Tacview has none, this is a Diamond DA42 |
| `FixedWing.ASK21.obj` | Schweizer 2-33: Tacview has none, this is an ASK 21 |
| `Rotorcraft.UH-60.obj` | Helicopters of other programs |
| `Vehicle.Tank.M1.obj` | Ground vehicles of other programs |
| `Vehicle.APC.BTR-80.obj` | Amphibious vehicles of other programs |
| `Watercraft.Frigate.obj` | Ships of other programs |
| `Watercraft.Project 877.obj` | Submarines of other programs |
| `Missile.AIM-9M.obj` | Missiles |
