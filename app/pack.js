// Makes the folder build/app of a release: Electron with our files, under our name.  node pack.js <version>
// Before it: npm ci
import { packager } from '@electron/packager';
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), build = join(here, '..', 'build'), windows = process.platform === 'win32';
const ours = /^\/(package\.json|(main|simulation|start|ears|mouth)\.js|preload\.cjs|starting\.html|icon\.png|node_modules(\/sherpa-onnx-.*)?)$/;
const [made] = await packager({
    dir: here, out: join(build, 'packed'), overwrite: true, platform: process.platform, arch: 'x64', asar: false, prune: false,
    name: 'Fleet', executableName: windows ? 'Fleet' : 'fleet', icon: join(here, 'icon'), appVersion: process.argv[2],
    ignore: path => path !== '' && !ours.test(path),
    win32metadata: { FileDescription: 'Fleet', ProductName: 'Fleet', CompanyName: 'sen-jsbsim' },
});
const app = join(build, 'app');
rmSync(app, { recursive: true, force: true });
cpSync(made, app, { recursive: true, verbatimSymlinks: true });
rmSync(join(build, 'packed'), { recursive: true });
// The texts of the window are those of our page, so only English is needed of the 220 files with those of Chromium.
for (const file of readdirSync(join(app, 'locales'))) if (!/^en-US/.test(file)) rmSync(join(app, 'locales', file));
if (!existsSync(join(app, 'resources', 'app', 'node_modules', `sherpa-onnx-${windows ? 'win' : 'linux'}-x64`))) throw new Error('sherpa-onnx is missing');
