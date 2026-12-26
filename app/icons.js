// Draws icon.png and icon.ico from the logo: icon.svg, and for small sizes web/icon.svg, whose crest has fewer and wider parts.
// Before it: npm ci --prefix tests, and a Chromium for its Playwright.  node app/icons.js
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '../tests/node_modules/playwright/index.mjs';

const at = path => new URL(path, import.meta.url);
const browser = await chromium.launch(), page = await browser.newPage();

async function draw(size) {
    const svg = readFileSync(at(size > 32 ? 'icon.svg' : '../web/icon.svg'), 'utf8');
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>body { margin: 0; } svg { display: block; }</style>${svg}`);
    return page.screenshot({ omitBackground: true });
}

writeFileSync(at('icon.png'), await draw(256));

// An .ico is a table of pictures: size, colours, where each one starts. PNG is allowed since Windows Vista.
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], pictures = [];
for (const size of sizes) pictures.push(await draw(size));
const table = Buffer.alloc(6 + 16 * sizes.length);
table.writeUInt16LE(1, 2);
table.writeUInt16LE(sizes.length, 4);
let start = table.length;
sizes.forEach((size, i) => {
    const entry = 6 + 16 * i;
    table.writeUInt8(size % 256, entry); // 0 stands for 256
    table.writeUInt8(size % 256, entry + 1);
    table.writeUInt16LE(1, entry + 4);
    table.writeUInt16LE(32, entry + 6);
    table.writeUInt32LE(pictures[i].length, entry + 8);
    table.writeUInt32LE(start, entry + 12);
    start += pictures[i].length;
});
writeFileSync(at('icon.ico'), Buffer.concat([table, ...pictures]));
await browser.close();
