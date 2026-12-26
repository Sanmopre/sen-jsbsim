# What is by others

sen-jsbsim itself is under the [Apache License 2.0](LICENSE), the license of sen. These parts are by others and keep their own license.

## In this repository

| Files | From | License |
|---|---|---|
| `fleet/sen_replayer/` | [sen](https://github.com/airbus/sen) 0.7.2, with one change, see its `source.txt` | Apache 2.0 |
| `fom/rpr/` | RPR FOM 2.0 by [SISO](https://www.sisostandards.org/), unmodified | SISO's own, in each file. Reprinted with permission from SISO Inc. |
| `models/jsbsim/f16/` | The F-16 of [JSBSim](https://github.com/JSBSim-Team/jsbsim) 1.3.1, with the change that `f16.xml` describes | GPL, as `f16.xml` says: [version 2](licenses/GPL-2.0.txt) or any other |
| `models/jsbsim/C130/` | The C-130 of JSBSim 1.3.1, with the change that `C130.xml` describes | LGPL 2.1, the license of JSBSim: the file names none of its own |
| `submodules/jsbsim/` (a link to its repository) | JSBSim 1.3.1, unmodified | LGPL 2.1 (`COPYING` there). Some of its aircraft, engines and systems are under the GPL, as their files say |
| `web/vendor/cesium/` | Parts of [CesiumJS](https://github.com/CesiumGS/cesium), packed by `tools/vendor` | Apache 2.0. [Its license](web/vendor/cesium/LICENSE.md) also names the libraries inside it |
| `web/vendor/manrope.woff2` | The font [Manrope](https://github.com/googlefonts/manrope), its Latin letters, unmodified from [Fontsource](https://fontsource.org/fonts/manrope) | SIL Open Font License 1.1 (`web/vendor/manrope.LICENSE.txt`) |
| `web/vendor/milsymbol.js` | Parts of [milsymbol](https://github.com/spatialillusions/milsymbol) by Måns Beckman, packed by `tools/vendor` | MIT (`web/vendor/milsymbol.LICENSE.txt`) |
| `web/vendor/three.js` | Parts of [three.js](https://threejs.org/), packed by `tools/vendor` | MIT (`web/vendor/three.LICENSE.txt`) |
| `web/data/countries-50m.json` | [Natural Earth](https://www.naturalearthdata.com/), packed by Michael Bostock | ISC (`web/data/countries-50m.LICENSE.txt`); the data is in the public domain |
| `web/data/navigation.json.gz` | Airports, runways, frequencies and radio beacons of [OurAirports](https://ourairports.com/data/), packed by `tools/navdata.js` | In the public domain |
| `web/models/tacview/` | 3D models from the [Tacview public repository](https://github.com/Vyrtuoz/Tacview) by Frantz "Vyrtuoz" Raia and contributors, unmodified, see [the list](web/models/tacview/README.md) | [GPL 3](web/models/tacview/LICENSE.txt) |

The aircraft of JSBSim and the 3D models of Tacview are data that the program reads when it runs. They are not part of its code, so their
GPL does not extend to it.

## In the files with heights

| Files | From | License |
|---|---|---|
| `*.pmtiles` of the [heights releases](https://github.com/Sanmopre/sen-jsbsim/releases/tag/heights-1) | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) by Mapzen, rounded and packed by `tools/heights` | Open data of many sources, which [have to be named](tools/heights/credits.txt) |

## Also in the releases

The folder `licenses` of a release has the texts.

| What | License |
|---|---|
| sen and the libraries inside it | Apache 2.0, and those in `licenses/sen` |
| JSBSim, built into the `fleet` library, with its aircraft, engines and systems | As above |
| [Electron](https://www.electronjs.org/) with Chromium, the window | MIT, and those in `app/LICENSES.chromium.html` |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) with ONNX Runtime, which understand speech and speak | Apache 2.0, and MIT (`licenses/speech.txt`) |
| `speech/`: the model [Canary 180M Flash](https://huggingface.co/nvidia/canary-180m-flash) by NVIDIA, converted to ONNX by the makers of sherpa-onnx | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `speech/voice/`: the voices of [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad with its British dictionary, converted to ONNX by the makers of sherpa-onnx | Apache 2.0 (`LICENSE`) |
| Node.js, inside Electron | MIT, and those in `licenses/Node.txt` |
| The npm packages of the commander | In `commander/node_modules`, each with its own |
| The runtime libraries of the compiler | GCC: GPL 3 with the GCC Runtime Library Exception. Windows: Microsoft's terms for redistributable files |

JSBSim's LGPL lets you use the releases with a JSBSim that you changed. Each release is built from the tag of its version in
[this repository](https://github.com/Sanmopre/sen-jsbsim), which also names the exact JSBSim: change the one in `submodules/jsbsim`
and build it again, as the [README](https://github.com/Sanmopre/sen-jsbsim#readme) describes.
