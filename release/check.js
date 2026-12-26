// Checks that every library that the programs of a release need is in the release or part of the system:  node release/check.js <folder>
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = process.argv[2], missing = [];
if (process.platform === 'win32') {
    // The names of the needed DLLs are plain text in each file. Those of the compiler are the ones that Windows lacks.
    const system = join(process.env.SystemRoot, 'System32');
    for (const folder of ['bin', 'app', 'app/resources/app/node_modules/sherpa-onnx-win-x64']) {
        const bin = join(app, folder), files = readdirSync(bin), have = new Set(files.map(f => f.toLowerCase()));
        for (const file of files.filter(f => /\.(dll|exe|node)$/i.test(f))) {
            for (const [, name] of readFileSync(join(bin, file), 'latin1').matchAll(/\0([\w.-]+\.dll)\0/gi)) {
                const dll = name.toLowerCase();
                if (have.has(dll) || dll.startsWith('api-ms-win-')) continue;
                if (folder !== 'bin' && !/^(msvcp|vcruntime|concrt|vcomp)/.test(dll)) continue; // Electron names many that it can do without
                if (/^(msvcp|vcruntime|concrt|vcomp)/.test(dll) || !existsSync(join(system, dll))) missing.push(`${file}: ${name}`);
            }
        }
    }
} else {
    const system = /^(lib(c|m|dl|rt|pthread|resolv)\.so|ld-linux|linux-vdso)/;
    // The window takes what every desktop has, such as GTK, from the system. The rest may only need the C library.
    const desktop = execFileSync('ldd', [join(app, 'app', 'talos')], { encoding: 'utf8' });
    for (const line of desktop.split('\n').filter(l => l.includes('not found'))) missing.push(`app/talos: ${line.trim()}`);
    for (const folder of ['bin', 'lib', 'app/resources/app/node_modules/sherpa-onnx-linux-x64']) {
        for (const file of readdirSync(join(app, folder)).filter(f => !/\.(js|json|md)$/.test(f))) {
            const output = execFileSync('ldd', [join(app, folder, file)], { encoding: 'utf8', env: { ...process.env, LD_LIBRARY_PATH: join(app, 'lib') } });
            for (const line of output.split('\n').map(l => l.trim()).filter(l => l.includes('.so'))) {
                if (!line.includes(app) && !system.test(line.split('/').at(line.startsWith('/') ? -1 : 0))) missing.push(`${file}: ${line}`);
            }
        }
    }
}
for (const line of missing) console.log('missing:', line);
console.log(missing.length ? 'The release is not complete.' : 'Every library is there.');
process.exitCode = missing.length ? 1 : 0;
