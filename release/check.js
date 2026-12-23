// Checks that every library that the programs of a release need is in the release or part of the system:  node release/check.js <folder>
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = process.argv[2], missing = [];
if (process.platform === 'win32') {
    // The names of the needed DLLs are plain text in each file. Those of the compiler are the ones that Windows lacks.
    const bin = join(app, 'bin'), files = readdirSync(bin), have = new Set(files.map(f => f.toLowerCase()));
    const system = join(process.env.SystemRoot, 'System32');
    for (const file of files.filter(f => /\.(dll|exe)$/i.test(f) && f !== 'node.exe')) {
        for (const [, name] of readFileSync(join(bin, file), 'latin1').matchAll(/\0([\w.-]+\.dll)\0/gi)) {
            const dll = name.toLowerCase();
            if (have.has(dll) || dll.startsWith('api-ms-win-')) continue;
            if (/^(msvcp|vcruntime|concrt|vcomp)/.test(dll) || !existsSync(join(system, dll))) missing.push(`${file}: ${name}`);
        }
    }
} else {
    const system = /^(lib(c|m|dl|rt|pthread|resolv)\.so|ld-linux|linux-vdso)/;
    for (const folder of ['bin', 'lib']) {
        for (const file of readdirSync(join(app, folder))) {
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
