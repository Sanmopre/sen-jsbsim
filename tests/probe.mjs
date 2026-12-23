import { sleep, startSen } from './e2e/harness.js';
const [sen, guests] = await Promise.all([startSen('config/fleet.yaml', { online: true }), startSen('tests/guests/guests.yaml')]);
const fleet = await sen.connect();
await fleet.until(() => fleet.contacts.size === 6, 15).catch(() => {});
console.log(`PROBE ${process.argv[2]}: ${fleet.contacts.size} contacts`);
console.log(sen.output.slice(-1500), '\n--- guests\n', guests.output.slice(-1500));
fleet.close(); await sen.stop(); await guests.stop();
