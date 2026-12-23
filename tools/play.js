// Plays a scenario on a running fleet without the web page:
//   node tools/play.js [huelva or display] [ws://127.0.0.1:8080] [seconds of the fight over Huelva]
import { Fleet } from '../web/js/fleet.js';
import * as display from '../web/scenarios/display.js';
import * as huelva from '../web/scenarios/huelva.js';

const scenarios = { huelva, display }, args = process.argv.slice(2);
const scenario = scenarios[args[0]] ?? huelva;
if (scenarios[args[0]]) args.shift();
const fleet = await new Fleet(args[0] ?? 'ws://127.0.0.1:8080', { rateHz: 2 }).connect();
const clock = () => new Date().toLocaleTimeString([], { hour12: false });
fleet.addEventListener('news', ({ detail: { name, text } }) => console.log(clock(), `${name}: ${text}`));
await fleet.until(() => fleet.models.length > 0);
const refused = await scenario.play(fleet, text => console.log(clock(), `*** ${text}`), s => new Promise(r => setTimeout(r, s * 1000)), { fightSeconds: Number(args[1] ?? 200) });
for (const text of refused) console.log('refused:', text);
fleet.close();
