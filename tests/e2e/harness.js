// Starts sen with the real configuration on a free port, for the end-to-end tests.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fleet } from '../../web/js/fleet.js';

const windows = process.platform === 'win32';

// Set APP to the folder of a release to test that one instead of the build.
export const root = process.env.APP ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const program = process.env.APP ? join(root, 'bin', windows ? 'sen.exe' : 'sen') : process.env.SEN ?? 'sen';

// Ends a program and those that it started: sen runs the fleet in a second process on Windows.
export const end = child => (windows ? spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']) : child.kill());

export const freePort = () => new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

export const sleep = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

// Between two aircraft, from their instruments.
export const metres = (a, b) => {
    const x = (b.longitudeDeg - a.longitudeDeg) * 111320 * Math.cos((a.latitudeDeg * Math.PI) / 180), y = (b.latitudeDeg - a.latitudeDeg) * 111320;
    return Math.hypot(x, y, (b.altitudeFt - a.altitudeFt) * 0.3048);
};

// Needs APP, or SEN, the path of the sen program, with the packages of this repository on the library path.
// `online` lets it see other programs, and them see it.
export async function startSen(config = 'config/fleet.yaml', { online = false } = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'fleet-')), port = await freePort();
    const file = join(folder, basename(config)); // sen names the program after it
    let text = readFileSync(join(root, config), 'utf8').replace(/port: \d+/, `port: ${port}`);
    if (online) text = text.replace(/# (- name: ether)\n  # (  group: 5)/, '$1\n  $2');
    writeFileSync(file, text);
    const sen = spawn(program, ['run', file], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', ended = false;
    sen.stdout.on('data', d => { output += d; });
    sen.stderr.on('data', d => { output += d; });
    const gone = new Promise(resolve => {
        sen.on('exit', () => { ended = true; resolve(); });
        sen.on('error', error => { output += error.message; ended = true; resolve(); });
    });
    const it = {
        port,
        socket: `ws://127.0.0.1:${port}`,
        page: `http://127.0.0.1:${port}/fleet/`,
        get output() { return output; },
        get running() { return !ended; },
        connect: options => new Fleet(it.socket, options).connect(),
        async stop() {
            end(sen);
            await Promise.race([gone, sleep(5)]);
            if (!ended) sen.kill('SIGKILL');
            await gone;
            rmSync(folder, { recursive: true, force: true });
        },
    };
    for (let i = 0; i < 100; ++i) {
        if (ended) throw new Error(`sen stopped:\n${output}`);
        try {
            const answer = await fetch(it.page);
            await answer.text();
            if (answer.ok || !text.includes('WebFolderImpl')) return it; // not everybody has a page
        } catch { /* not there yet */ }
        await sleep(0.2);
    }
    await it.stop();
    throw new Error(`sen does not serve the page:\n${output}`);
}
