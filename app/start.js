// The fleet without its window: starts it, opens its page in the browser, and stops it all again. tools/browser.bat (Windows) and
// tools/browser.sh (Linux) run this, with the Node inside Electron.
// Options: --no-browser, and --commander to start the commander also without a key (after `ant auth login`).
import { spawn } from 'node:child_process';
import { startFleet } from './simulation.js';

const fleet = await startFleet({ say: text => process.stdout.write(text), commander: process.argv.includes('--commander') });
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stopping = true; fleet.stop(); });
fleet.ended.then(code => {
    if (!stopping) console.error('The fleet has stopped. The reason should be in the lines above.');
    process.exit(stopping ? 0 : code || 1);
});

const page = await fleet.page;
if (page) {
    console.log(fleet.ours ? `\n  The fleet is flying: ${page}\n  Close this window, or press Ctrl+C, to stop it.\n` : `The fleet is already running at ${page}`);
    if (!process.argv.includes('--no-browser')) {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE; // the browser may be made with Electron too
        const [program, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', page]] : ['xdg-open', [page]];
        spawn(program, args, { env, stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
    if (!fleet.ours) process.exit(0);
}
