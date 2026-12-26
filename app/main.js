// The program with a window of its own: starts the fleet, shows its page, and stops all of it when the window closes.
import { app, BrowserWindow, ipcMain, screen, session, shell, utilityProcess } from 'electron';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { released, root, startFleet } from './simulation.js';

const here = dirname(fileURLToPath(import.meta.url)), speech = join(root, released ? 'speech' : '.speech');
let window, starting, fleet, over = false;

// What the programs say goes to the terminal, if there is one, and to a file. The last of it is shown when the fleet stops by itself.
mkdirSync(app.getPath('userData'), { recursive: true });
const logFile = join(app.getPath('userData'), 'fleet.log');
let log, lately = '';
process.stdout.on('error', () => {}); // the terminal may be gone
function say(text) {
    process.stdout.write(text);
    log?.write(text);
    lately = (lately + text).slice(-6000);
}

// ---- the window ----

const placeFile = join(app.getPath('userData'), 'window.json');

function lastPlace() {
    try {
        const { x, y, width, height, maximized } = JSON.parse(readFileSync(placeFile, 'utf8'));
        const seen = screen.getAllDisplays().some(({ workArea: a }) => x + width > a.x + 80 && x < a.x + a.width - 80 && y >= a.y - 10 && y < a.y + a.height - 80);
        if (seen && width >= 400 && height >= 300) return { x, y, width, height, maximized };
    } catch { /* the first time */ }
    return { width: 1440, height: 900, maximized: true };
}

function openWindow() {
    const { maximized, ...place } = lastPlace();
    window = new BrowserWindow({
        ...place, minWidth: 480, minHeight: 360, show: false, title: 'Fleet', icon: join(here, 'icon.png'), backgroundColor: '#111a22', autoHideMenuBar: true,
        // A scenario is flown by the page, so it goes on while the window is behind another one.
        webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
    });
    window.removeMenu();
    if (maximized) window.maximize();
    window.once('ready-to-show', () => window.show());
    window.on('close', () => {
        try { writeFileSync(placeFile, JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() })); } catch { /* then it opens in the usual place */ }
    });
    window.on('page-title-updated', event => event.preventDefault());

    const { webContents } = window;
    webContents.on('before-input-event', (event, { type, key, control, shift }) => {
        if (type !== 'keyDown') return;
        if (key === 'F11') window.setFullScreen(!window.isFullScreen());
        else if (key === 'F5' && fleet) webContents.reload();
        else if (key === 'F12' || (control && shift && key.toLowerCase() === 'i')) webContents.toggleDevTools();
        else return;
        event.preventDefault();
    });
    // Links, such as those of the makers of the maps, open in the browser. The window only ever shows the page.
    const outside = url => { if (/^https?:/.test(url)) shell.openExternal(url); };
    webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
    webContents.on('will-navigate', event => {
        if (event.url.startsWith('http://127.0.0.1:')) return;
        event.preventDefault();
        outside(event.url);
    });
    webContents.on('render-process-gone', (_, { reason }) => {
        say(`The page has crashed (${reason}).\n`);
        if (!over && reason !== 'clean-exit') webContents.reload();
    });
}

// ---- speech ----

// Understanding and speaking have a process each, so that neither the window nor the other one waits. They start when they are needed first.
function helper(file, folder, serviceName) {
    const asked = new Map();
    let child, number = 0;
    const wake = () => {
        if (child) return;
        child = utilityProcess.fork(join(here, file), [folder], { stdio: 'pipe', serviceName });
        for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', say);
        // Somebody waits for its few seconds of work. Without this it gets next to nothing on a Windows computer that draws without a graphics card.
        child.on('spawn', () => { try { setPriority(child.pid, constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* Linux only lets root do so, and shares better */ } });
        child.on('message', ({ id, ...answer }) => {
            asked.get(id)?.(answer);
            asked.delete(id);
        });
        child.on('exit', () => {
            child = null;
            for (const answer of asked.values()) answer({ error: 'it stopped' });
            asked.clear();
        });
    };
    return {
        there: existsSync(folder), wake,
        ask: question => new Promise(resolve => {
            wake();
            asked.set(++number, resolve);
            child.postMessage({ id: number, ...question });
        }),
        end: () => child?.kill(),
    };
}
const ears = helper('ears.js', speech, 'Fleet speech'), mouth = helper('mouth.js', join(speech, 'voice'), 'Fleet voice');

// Each gets ready at a time of its own: loading both while somebody speaks takes the microphone its first words on a slow computer.
ipcMain.handle('wake', (_, which) => { const it = { ears, mouth }[which]; if (it?.there) it.wake(); });
ipcMain.handle('understand', (_, samples, language) =>
    (samples instanceof Float32Array && ears.there ? ears.ask({ samples, language }) : { error: 'the model for speech is missing' }));
ipcMain.handle('speak', (_, text, speaker, speed) =>
    (typeof text === 'string' && text.length < 2000 && mouth.there ? mouth.ask({ text, speaker: Number(speaker), speed: Number(speed) }) : { error: 'the voices are missing' }));

// ---- from start to end ----

function quit() {
    if (over) return;
    over = true;
    if (window && !window.isDestroyed()) window.destroy();
    ears.end();
    mouth.end();
    Promise.resolve(starting).then(it => it?.stop()).catch(() => {}).finally(() => app.exit(0)); // it may still be starting
}

if (!app.requestSingleInstanceLock()) {
    app.quit(); // the one that runs shows its window
} else {
    app.setAppUserModelId('sen-jsbsim.Fleet');
    // Computers without a graphics card draw the view in software. Slow, but everything is there.
    app.commandLine.appendSwitch('enable-unsafe-swiftshader');
    app.commandLine.appendSwitch('enable-speech-dispatcher'); // the voices of Linux
    app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // the pilots may talk first
    log = createWriteStream(logFile).on('error', () => { log = null; });
    app.on('second-instance', () => {
        if (window?.isMinimized()) window.restore();
        window?.focus();
    });
    app.on('window-all-closed', quit);
    app.on('before-quit', event => { event.preventDefault(); quit(); });
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, quit);
    app.whenReady().then(run);
}

async function run() {
    const allowed = ['media', 'fullscreen', 'pointerLock', 'clipboard-sanitized-write'], own = url => url?.startsWith('http://127.0.0.1:');
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer, details) =>
        answer(own(contents.getURL()) && allowed.includes(permission) && !details.mediaTypes?.includes('video')));
    session.defaultSession.setPermissionCheckHandler((_, permission, origin) => own(origin) && allowed.includes(permission));

    session.defaultSession.setSpellCheckerEnabled(false); // it would download a dictionary
    session.defaultSession.setSpellCheckerLanguages([]);
    openWindow();
    await window.loadFile(join(here, 'starting.html'));
    if (over) return;
    fleet = await (starting = startFleet({ say, commander: process.argv.includes('--commander') }));
    fleet.ended.then(async () => {
        if (over) return;
        await window.loadFile(join(here, 'starting.html'));
        await window.webContents.executeJavaScript(`stopped(${JSON.stringify(lately.trim())}, ${JSON.stringify(logFile)})`);
    });
    const page = await fleet.page;
    if (page && !over) await window.loadURL(page);
}
