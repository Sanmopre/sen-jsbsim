// Starts sen with the real configuration on a free port, for the end-to-end tests.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fleet } from '../../web/js/fleet.js';

const windows = process.platform === 'win32';

export const repository = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Set APP to the folder of a release to test that one instead of the build.
export const root = process.env.APP ?? repository;
// The programs of tests/guests are never in a release. To test one with them, set GUESTS to the folder of their library.
export const withoutGuests = !!process.env.APP && !process.env.GUESTS;
const program = process.env.APP ? join(root, 'bin', windows ? 'sen.exe' : 'sen') : process.env.SEN ?? 'sen';

// Ends a program and those that it started: sen runs the fleet in a second process on Windows.
export const end = child => (windows ? spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { encoding: 'utf8' }) : child.kill());

// Ends what taskkill now and then leaves behind on Windows: the second process, which has lost its parent by then.
function endRest(pid) {
    const find = `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | ForEach-Object { $_.Name; Stop-Process -Force -Id $_.ProcessId }`;
    return spawnSync('powershell', ['-NoProfile', '-Command', find], { encoding: 'utf8', timeout: 30000 });
}

export const freePort = () => new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

export const sleep = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

// Where sen looks for the packages: next to itself, and among the guests for the programs that are one.
function surroundings(text) {
    if (!process.env.GUESTS || !/imports:.*\bguests\b/.test(text)) return process.env;
    const [name, separator] = windows ? ['PATH', ';'] : ['LD_LIBRARY_PATH', ':'];
    // Windows does not mind how PATH is written, but an object does.
    const key = Object.keys(process.env).find(k => k.toUpperCase() === name) ?? name;
    const libraries = [process.env.GUESTS, ...(process.env.APP ? [join(root, windows ? 'bin' : 'lib')] : []), process.env[key]];
    return { ...process.env, [key]: libraries.filter(Boolean).join(separator) };
}

// Between two aircraft, from their instruments.
export const metres = (a, b) => {
    const x = (b.longitudeDeg - a.longitudeDeg) * 111320 * Math.cos((a.latitudeDeg * Math.PI) / 180), y = (b.latitudeDeg - a.latitudeDeg) * 111320;
    return Math.hypot(x, y, (b.altitudeFt - a.altitudeFt) * 0.3048);
};

// Starts several programs that have to find each other. On Windows sen 0.7.2 loses some of what they tell each other in about
// one of 25 starts, for good: one program then never sees the objects of another, although others do. It is not the network, as
// it also happens without multicast. Then this starts them once more, and says so. `setUp` has to wait until they all see each other.
export async function startTogether(setUp, tearDown) {
    try {
        await setUp();
    } catch (error) {
        if (!/^(waited in vain|sen does not answer)/.test(error.message)) throw error;
        console.log('the programs did not find each other; starting them once more');
        await tearDown();
        await setUp();
    }
}

// Shows that a camera gets from the fleet to the program of Iris. `views` is what has arrived there.
export async function tryCamera(fleet, views) {
    const name = 'trial', level = { position: { x: 0, y: 0, z: 0 }, orientation: { yaw: 0, pitch: 0, roll: 0 } };
    await fleet.setCamera({ name, fov: null, clip: null, mirror: 'none', sensorObject: '', kind: { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation: level } } });
    await fleet.until(() => views.has(name) && fleet.feedback.has(name), 10);
    await fleet.removeCamera(name);
    await fleet.until(() => !views.has(name) && !fleet.feedback.has(name), 10);
}

// What is still running when a test file is done is ended, and does not keep the file from ending. That happens when one of two
// programs that start together fails: the test never gets hold of the other one.
const running = new Set();
process.on('exit', () => running.forEach(end));
const wait = (child, on) => { for (const it of [child, child.stdout, child.stderr]) it[on ? 'ref' : 'unref']?.(); };

// Needs APP, or SEN, the path of the sen program, with the packages of this repository on the library path.
// `online` lets it see other programs, and them see it. `edit` changes the text of the configuration.
// On Windows sen has once stood still while it started, before any of our packages said a word. Then this starts it once more, and says so.
export async function startSen(config = 'config/fleet.yaml', options = {}) {
    try {
        return await startOnce(config, options);
    } catch (error) {
        if (!/^sen does not serve the page/.test(error.message)) throw error;
        console.log(`${error.message}\nstarting it once more`);
        return startOnce(config, options);
    }
}

async function startOnce(config, { online = false, edit = text => text }) {
    const folder = mkdtempSync(join(tmpdir(), 'fleet-')), port = await freePort();
    const file = join(folder, basename(config)); // sen names the program after it
    let text = readFileSync(existsSync(resolve(root, config)) ? resolve(root, config) : resolve(repository, config), 'utf8').replace(/port: \d+/, `port: ${port}`);
    if (online && !/# - name: ether/.test(text)) throw new Error(`${config} has no ether to switch on`);
    if (online) text = text.replace(/# (- name: ether)\r?\n  # (  group: 5)/, '$1\n  $2');
    text = edit(text);
    writeFileSync(file, text);
    const sen = spawn(program, ['run', file], { cwd: root, env: surroundings(text), stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', ended = false;
    running.add(sen);
    wait(sen, false);
    sen.stdout.on('data', d => { output += d; });
    sen.stderr.on('data', d => { output += d; });
    const gone = new Promise(resolve => {
        sen.on('exit', () => { ended = true; running.delete(sen); resolve(); });
        sen.on('error', error => { output += error.message; ended = true; running.delete(sen); resolve(); });
    });
    // Only when the output is closed too, all its processes have ended. Until then the test file would never end either.
    const closed = new Promise(resolve => { sen.on('close', resolve); sen.on('error', resolve); });
    const it = {
        pid: sen.pid,
        port,
        socket: `ws://127.0.0.1:${port}`,
        page: `http://127.0.0.1:${port}/fleet/`,
        get output() { return output; },
        get running() { return !ended; },
        connect: options => Promise.race([
            new Fleet(it.socket, options).connect(),
            new Promise((_, reject) => { setTimeout(() => reject(new Error(`sen does not answer:\n${output}`)), 60000).unref(); }),
        ]),
        async stop() {
            wait(sen, true);
            // A test that waits in vain does not know why. This often does.
            for (const line of output.match(/^.*\[error\].*$/gm) ?? []) console.log(`${basename(config)}: ${line}`);
            const said = end(sen);
            await Promise.race([gone, sleep(5)]);
            if (!ended) sen.kill('SIGKILL');
            await gone;
            if (windows && !await Promise.race([closed.then(() => true), sleep(5)])) {
                const { stdout, stderr } = endRest(sen.pid);
                console.log(`${basename(config)}: a process was left behind (taskkill said: ${said.stdout} ${said.stderr}); ended it: ${stdout} ${stderr}`);
                sen.stdout.destroy();
                sen.stderr.destroy();
            }
            rmSync(folder, { recursive: true, force: true });
        },
    };
    let last;
    for (let i = 0; i < 100; ++i) {
        if (ended) throw new Error(`sen stopped:\n${output}`);
        try {
            const answer = await fetch(it.page, { signal: AbortSignal.timeout(5000) });
            await answer.text();
            last = answer.status;
            if (answer.ok || !text.includes('WebFolderImpl')) return it; // not everybody has a page
        } catch (error) {
            last = error.message; // not there yet
        }
        await sleep(0.2);
    }
    await it.stop();
    throw new Error(`sen does not serve the page (${last}):\n${output}`);
}
