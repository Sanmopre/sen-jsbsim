// Starts the fleet, waits for its page, and ends all of it again. For the window (main.js) and for the browser (start.js).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const here = dirname(fileURLToPath(import.meta.url));
// In a release this is <root>/app/resources/app, in the repository <root>/app.
export const released = existsSync(join(here, '..', '..', '..', 'bin', windows ? 'sen.exe' : 'sen'));
export const root = released ? join(here, '..', '..', '..') : join(here, '..');

// Where sen is, and what it needs around it. LD_LIBRARY_PATH is for sen only: Electron must not get the libraries of sen.
function senProgram() {
    if (windows) return [join(root, 'bin', 'sen.exe'), process.env];
    const sen = released ? root : process.env.SEN_DIR ?? join(root, '.sen', readdirSync(join(root, '.sen')).find(f => f.startsWith('sen-')));
    const libraries = [join(sen, 'lib'), ...(released ? [] : [join(root, 'build', 'lib'), ...(process.env.LD_LIBRARY_PATH ?? '').split(':')])];
    return [join(sen, 'bin', 'sen'), { ...process.env, LD_LIBRARY_PATH: libraries.filter(Boolean).join(':') }];
}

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

// Answers with
//   page: a promise of its address, or of nothing if the fleet stopped before
//   ours: whether it was started here. A fleet that runs already is used, and not stopped.
//   ended: a promise of the exit code
//   stop(): ends it, and is done when it is gone
// say(text): what the programs write.   commander: start it also without a key (after `ant auth login`).
export async function startFleet({ say, commander: always = false }) {
    const config = join(root, 'config', 'fleet.yaml'), text = readFileSync(config, 'utf8');
    const wanted = Number(/^\s*port: (\d+)/m.exec(text)[1]);
    if (await isFleet(wanted)) return { page: Promise.resolve(pageAt(wanted)), ours: false, ended: new Promise(() => {}), stop: async () => {} };

    // If another program has the port, the fleet takes the next free one.
    let port = wanted, file = config, folder;
    while (!await isFree(port)) ++port;
    if (port !== wanted) {
        folder = mkdtempSync(join(tmpdir(), 'fleet-'));
        file = join(folder, 'fleet.yaml'); // sen names the program after it
        writeFileSync(file, text.replace(/^(\s*port: )\d+/m, `$1${port}`));
    }

    const run = (program, args, env = process.env) => {
        // The launcher of a release ends them when we are gone, see app/launcher.cpp.
        const [first, ...rest] = [...(released ? [join(root, windows ? 'Fleet.exe' : 'fleet'), '--keep', String(process.pid)] : []), program, ...args];
        const child = spawn(first, rest, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', say);
        return child;
    };
    const [program, env] = senProgram(), sen = run(program, ['run', file], env);
    let commander, over = false;
    const ended = new Promise(resolve => {
        const end = code => {
            over = true;
            commander?.kill();
            if (folder) rmSync(folder, { recursive: true, force: true });
            resolve(code ?? 1);
        };
        sen.on('error', error => { say(`${error.message}\n`); end(1); });
        sen.on('exit', end);
    });

    const page = (async () => {
        while (!over && !await isFleet(port)) await new Promise(resolve => setTimeout(resolve, 200));
        if (over) return null;
        // The commander starts when its model needs no key, as those on this computer, or when the key is there.
        const { use, services } = JSON.parse(readFileSync(join(root, 'config', 'commander.json'), 'utf8')), { keyVariable } = services[use] ?? {};
        if (!keyVariable || process.env[keyVariable] || always) {
            commander = run(process.execPath, [join(root, 'commander', 'main.js'), '--sen', `ws://127.0.0.1:${port}`], { ...process.env, ELECTRON_RUN_AS_NODE: '1' });
            commander.on('error', error => say(`${error.message}\n`));
        }
        return pageAt(port);
    })();

    const stop = async () => {
        commander?.kill();
        if (over) return;
        sen.kill();
        const hard = setTimeout(() => sen.kill('SIGKILL'), 5000);
        await ended;
        clearTimeout(hard);
    };
    return { page, ours: true, ended, stop };
}
