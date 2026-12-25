// Makes web/vendor: only what the page uses of Cesium, three.js and milsymbol, each in one file, and the font.
//   cd tools/vendor && npm ci && npm run build
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '..', '..', 'web', 'vendor'), from = join(here, 'node_modules');
const version = name => JSON.parse(readFileSync(join(from, name, 'package.json'))).version;

const COMMON = {
    bundle: true, minify: true, format: 'esm', legalComments: 'none', write: false, logLevel: 'error', charset: 'utf8',
    absWorkingDir: here, external: ['fs', 'path', 'url', 'zlib', 'http', 'https', 'module', 'node:*'],
};
const pack = async (contents, plugins = []) => (await build({ ...COMMON, stdin: { contents, resolveDir: here }, plugins })).outputFiles[0].text;

rmSync(join(out, 'cesium'), { recursive: true, force: true });
mkdirSync(join(out, 'cesium', 'Workers'), { recursive: true });
mkdirSync(join(out, 'cesium', 'ThirdParty'));

// ---- three.js: shapes, their places and sums with vectors. Cesium draws them. ----

const THREE = `BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, Line,
    LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, Points,
    PointsMaterial, Quaternion, Scene, SphereGeometry, Vector3`;
const three = await pack(`export { ${THREE} } from './node_modules/three/src/Three.Core.js';`);
writeFileSync(join(out, 'three.js'), `/* three.js ${version('three')}, parts of it. MIT, see three.LICENSE.txt */\n${three}`);
copyFileSync(join(from, 'three', 'LICENSE'), join(out, 'three.LICENSE.txt'));

// ---- milsymbol: the symbols for air, space, sea, below it, and a few vehicles. The icons for all of the land are most of it. ----

const LAND = ['TANK', 'ARMOURED FIGHTING VEHICLE', 'ARMOURED PERSONNEL CARRIER', 'HOWITZER', 'AIR DEFENCE GUN', 'UTILITY VEHICLE'];
const fewVehicles = {
    name: 'few-vehicles',
    setup(b) {
        b.onLoad({ filter: /iconparts[\\/]ground\.js$/ }, ({ path }) => {
            const text = readFileSync(path, 'utf8').replaceAll('\r', ''), start = text.indexOf('  icn["'), end = text.indexOf('  for (const key in icn)');
            const icons = LAND.map(name => {
                const from = text.indexOf(`  icn["GR.EQ.${name}"] = `);
                if (from < 0) throw new Error(`milsymbol has no ${name}`);
                return text.slice(from, text.indexOf(';\n', from) + 2);
            });
            return { contents: text.slice(0, start) + icons.join('') + text.slice(end), loader: 'js' };
        });
        b.onLoad({ filter: /sidc[\\/]landequipment\.js$/ }, ({ path }) => {
            const text = readFileSync(path, 'utf8').replaceAll('\r', ''), start = text.indexOf('      sId["'), wanted = LAND.map(name => `[icn["GR.EQ.${name}"]];`);
            const lines = text.split('\n').filter(line => /^      sId\["/.test(line) && wanted.some(w => line.endsWith(w)));
            if (lines.length < LAND.length) throw new Error('milsymbol has other codes for the vehicles now');
            return { contents: `${text.slice(0, start)}${lines.join('\n')}\n${text.slice(text.indexOf('      const equipmentBottom'))}`, loader: 'js' };
        });
    },
};
const milsymbol = await pack(`
    import { ms } from './node_modules/milsymbol/src/milsymbol.js';
    import { air, space, landequipment, sea, subsurface } from './node_modules/milsymbol/src/numbersidc.js';
    ms.addIcons([air, space, landequipment, sea, subsurface]);
    export const { Symbol } = ms;`, [fewVehicles]);
writeFileSync(join(out, 'milsymbol.js'), `/* milsymbol ${version('milsymbol')}, parts of it. MIT, see milsymbol.LICENSE.txt */\n${milsymbol}`);
copyFileSync(join(from, 'milsymbol', 'LICENSE'), join(out, 'milsymbol.LICENSE.txt'));

// ---- Manrope, the font of the page: the Latin letters, in all weights. ----

const manrope = join(from, '@fontsource-variable', 'manrope');
copyFileSync(join(manrope, 'files', 'manrope-latin-wght-normal.woff2'), join(out, 'manrope.woff2'));
copyFileSync(join(manrope, 'LICENSE'), join(out, 'manrope.LICENSE.txt'));

// ---- Cesium. Packed, because sen's web server needs over 100 bytes of memory for each byte while it starts. ----

const CORE = `BoundingSphere, Cartesian3, Cartographic, Color, ComponentDatatype, Event, IndexDatatype, JulianDate, Matrix4, OrthographicFrustum,
    PerspectiveFrustum, PrimitiveType`;
const ENGINE = `BlendingState, Buffer, BufferUsage, Cesium3DTileset, Credit, CustomHeightmapTerrainProvider, DirectionalLight, DrawCommand, Globe,
    ImageryLayer, Ion, IonImageryProvider, Pass, RenderState, Scene, ShaderProgram, SkyAtmosphere, VertexArray, WebMercatorTilingScheme, createWorldImageryAsync,
    createWorldTerrainAsync`;
const noSplats = {
    name: 'no-splats', // Gaussian splats bring a decoder of their own, and no ground is made of them
    setup(b) {
        b.onResolve({ filter: /^@spz-loader\/core$/ }, () => ({ path: 'none', namespace: 'none' }));
        b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const loadSpz = () => Promise.reject(new Error("not in this build"));' }));
    },
};
const cesium = await pack(`export { ${CORE} } from '@cesium/core'; export { ${ENGINE} } from '@cesium/engine';`, [noSplats]);
writeFileSync(join(out, 'cesium', 'cesium.js.gz'), gzipSync(cesium, { level: 9 }));
const workers = ['transferTypedArrayTest', 'createVerticesFromHeightmap', 'createVerticesFromQuantizedTerrainMesh', 'upsampleQuantizedTerrainMesh', 'decodeDraco', 'transcodeKTX2'];
const { outputFiles } = await build({
    ...COMMON, splitting: true, outdir: join(out, 'cesium', 'Workers'), chunkNames: 'shared-[hash]',
    entryPoints: workers.map(name => join(from, '@cesium', 'engine', 'Source', 'Workers', `${name}.js`)),
});
for (const { path, contents } of outputFiles) writeFileSync(path, contents);
for (const file of ['draco_decoder.wasm', 'basis_transcoder.wasm'])
    copyFileSync(join(from, '@cesium', 'engine', 'Build', 'ThirdParty', file), join(out, 'cesium', 'ThirdParty', file));
for (const [folder, file] of [['Images', 'ion-credit.png'], ['Textures', 'waterNormalsSmall.jpg']]) {
    mkdirSync(join(out, 'cesium', 'Assets', folder), { recursive: true });
    copyFileSync(join(from, '@cesium', 'engine', 'Build', 'Assets', folder, file), join(out, 'cesium', 'Assets', folder, file));
}
copyFileSync(join(from, '@cesium', 'engine', 'LICENSE.md'), join(out, 'cesium', 'LICENSE.md'));
writeFileSync(join(out, 'cesium', 'source.txt'), `Cesium, parts of @cesium/engine ${version('@cesium/engine')}, made by tools/vendor/build.js. Apache License 2.0, see LICENSE.md, which also
names the libraries inside it.\n`);
