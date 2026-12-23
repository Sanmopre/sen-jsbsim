// What Play.bat (Windows) and play (Linux) run: starts the fleet, opens its page in the browser, and stops it all again.
// Options: --no-browser, and --commander to start the commander also without a key (after `ant auth login`).
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = join(root, 'config', 'fleet.yaml');
const text = readFileSync(config, 'utf8');
const wanted = Number(/^\s*port: (\d+)/m.exec(text)[1]);
const pageAt = port => `http://127.0.0.1:${port}/fleet/`;

const isFree = port => new Promise(resolve => {
    const server = createServer().once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});
const isFleet = async port => {
    try {
        const answer = await fetch(pageAt(port), { signal: AbortSignal.timeout(2000) });
        return answer.ok && (await answer.text()).includes('<title>Fleet</title>');
    } catch {
        return false;
    }
};

function openBrowser(url) {
    if (process.argv.includes('--no-browser')) return;
    const env = { ...process.env };
    delete env.LD_LIBRARY_PATH; // it is for our own programs
    const [program, args] = windows ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
    spawn(program, args, { env, stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

if (await isFleet(wanted)) {
    console.log(`The fleet is already running at ${pageAt(wanted)}`);
    openBrowser(pageAt(wanted));
    process.exit(0);
}

// If another program has the port, the fleet takes the next free one.
let port = wanted, file = config, folder;
while (!await isFree(port)) ++port;
if (port !== wanted) {
    folder = mkdtempSync(join(tmpdir(), 'fleet-'));
    file = join(folder, 'fleet.yaml'); // sen names the program after it
    writeFileSync(file, text.replace(/^(\s*port: )\d+/m, `$1${port}`));
}

const sen = spawn(join(root, 'bin', windows ? 'sen.exe' : 'sen'), ['run', file], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
let commander, ended = false, stopping = false;

function stop() {
    commander?.kill();
    if (ended) return;
    if (windows) spawnSync('taskkill', ['/pid', String(sen.pid), '/t', '/f'], { stdio: 'ignore' }); // sen runs the fleet in a second process
    else sen.kill();
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stopping = true; stop(); });

const finish = code => {
    ended = true;
    commander?.kill();
    if (folder) rmSync(folder, { recursive: true, force: true });
    if (!stopping) console.error('The fleet has stopped. The reason should be in the lines above.');
    process.exit(stopping ? 0 : code || 1);
};
sen.on('error', error => { console.error(error.message); finish(1); });
sen.on('exit', finish);

while (!await isFleet(port)) await new Promise(resolve => setTimeout(resolve, 200));
console.log(`\n  The fleet is flying: ${pageAt(port)}\n  Close this window, or press Ctrl+C, to stop it.\n`);
openBrowser(pageAt(port));

// The commander starts when its model needs no key, as those on this computer, or when the key is there.
const { use, services } = JSON.parse(readFileSync(join(root, 'config', 'commander.json'), 'utf8')), { keyVariable } = services[use] ?? {};
if (!keyVariable || process.env[keyVariable] || process.argv.includes('--commander')) {
    commander = spawn(process.execPath, [join(root, 'commander', 'main.js'), '--sen', `ws://127.0.0.1:${port}`], { stdio: ['ignore', 'inherit', 'inherit'] });
}
