// Cesium, which draws the earth and everything on it. Packed, because sen's web server needs much memory for each byte of a file.
const HOME = new URL('../vendor/cesium/', import.meta.url);
globalThis.CESIUM_BASE_URL = HOME.href; // for its workers

const answer = await fetch(new URL('cesium.js.gz', HOME));
if (!answer.ok) throw new Error(`Cesium is missing: ${answer.status}`);
const code = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).text();
const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
export const Cesium = await import(url);
URL.revokeObjectURL(url);
