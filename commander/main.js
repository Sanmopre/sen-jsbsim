// Connects the commander to a running fleet:  node main.js [--sen ws://127.0.0.1:8080] [--page http://127.0.0.1:8080/fleet/] [--model id] [--effort low|medium|high]
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { Fleet } from '../web/js/fleet.js';
import { Commander } from './commander.js';

const { values: options } = parseArgs({
    options: {
        sen: { type: 'string', default: 'ws://127.0.0.1:8080' },
        page: { type: 'string' }, // only needed if the page is not at /fleet/
        model: { type: 'string', default: 'claude-opus-5-6' },
        effort: { type: 'string', default: 'medium' },
    },
});

const client = new Anthropic();
for (;;) {
    const fleet = new Fleet(options.sen, { rateHz: 2, page: options.page });
    try {
        await fleet.connect();
    } catch (error) {
        console.log(`${error.message}; trying again`);
        await new Promise(resolve => setTimeout(resolve, 3000));
        continue;
    }
    console.log(`connected to ${options.sen}, using ${options.model}`);
    new Commander(fleet, client, { ...options, log: console.log });
    const report = () => fleet.report(options.model).catch(() => {});
    report();
    const timer = setInterval(report, 5000);
    await new Promise(resolve => fleet.addEventListener('disconnected', resolve, { once: true }));
    clearInterval(timer);
    console.log('the connection is gone; trying again');
}
