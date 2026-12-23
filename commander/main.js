// Connects the commander to a running fleet. The language model behind it is the one that config/commander.json says:
//   node main.js [--use service] [--model id] [--url address] [--effort low|medium|high] [--context tokens]
//                [--sen ws://127.0.0.1:8080] [--page http://127.0.0.1:8080/fleet/] [--config file]
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Fleet } from '../web/js/fleet.js';
import { Commander } from './commander.js';
import { openService, readSettings } from './services.js';

const text = { type: 'string' };
const { values: { sen, page, config, context, ...given } } = parseArgs({
    options: {
        sen: { ...text, default: 'ws://127.0.0.1:8080' },
        page: text, // only needed if the page is not at /fleet/
        config: { ...text, default: fileURLToPath(new URL('../config/commander.json', import.meta.url)) },
        use: text, api: text, url: text, model: text, effort: text, context: text,
    },
});

const settings = await readSettings(config, { ...given, context: context && Number(context) });
const service = await openService(settings);
for (;;) {
    const fleet = new Fleet(sen, { rateHz: 2, page });
    try {
        await fleet.connect();
    } catch (error) {
        console.log(`${error.message}; trying again`);
        await new Promise(resolve => setTimeout(resolve, 3000));
        continue;
    }
    console.log(`connected to ${sen}, using ${service.model} (${settings.use})`);
    new Commander(fleet, service, { log: console.log });
    const report = () => fleet.report(service.model).catch(() => {});
    report();
    const timer = setInterval(report, 5000);
    await new Promise(resolve => fleet.addEventListener('disconnected', resolve, { once: true }));
    clearInterval(timer);
    console.log('the connection is gone; trying again');
}
