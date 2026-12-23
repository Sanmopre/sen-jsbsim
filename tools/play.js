// Plays a scenario on a running fleet without the web page:  node tools/play.js [ws://127.0.0.1:8080] [seconds of the fight]
import { Fleet } from '../web/js/fleet.js';
import * as scenario from '../web/scenarios/huelva.js';

const fleet = await new Fleet(process.argv[2] ?? 'ws://127.0.0.1:8080', { rateHz: 2 }).connect();
const clock = () => new Date().toLocaleTimeString([], { hour12: false });
fleet.addEventListener('news', ({ detail: { name, text } }) => console.log(clock(), `${name}: ${text}`));
await fleet.until(() => fleet.models.length > 0);
const refused = await scenario.play(fleet, text => console.log(clock(), `*** ${text}`), s => new Promise(r => setTimeout(r, s * 1000)), { fightSeconds: Number(process.argv[3] ?? 200) });
for (const text of refused) console.log('refused:', text);
fleet.close();
