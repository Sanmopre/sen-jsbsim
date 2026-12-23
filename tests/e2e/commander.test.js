// The whole way of an order: commandManager on sen, the commander program with the real client library, and back.
// Only the Claude API itself is played by a stand-in, a local web server.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { root, startSen } from './harness.js';

let sen, fleet, api, commander, output = '';
const requests = [];

const replies = [
    { stop_reason: 'tool_use', content: [
        { type: 'text', text: 'On it.' },
        { type: 'tool_use', id: 'toolu_1', name: 'fly', input: { aircraft: ['viper1'], heading_deg: 200, altitude_ft: 15000 } },
        { type: 'tool_use', id: 'toolu_2', name: 'fly_figure', input: { aircraft: ['herky'], figures: ['loop'] } },
    ] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Viper1 turns south; herky cannot loop.' }] },
];

before(async () => {
    api = createServer((request, response) => {
        let body = '';
        request.on('data', d => { body += d; });
        request.on('end', () => {
            requests.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
            const reply = replies.shift() ?? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Nothing more.' }] };
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'stand-in', usage: { input_tokens: 1, output_tokens: 1 }, ...reply }));
        });
    });
    await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
    sen = await startSen();
    fleet = await sen.connect();
    await fleet.until(() => fleet.aircraft.size === 5);
});
after(async () => {
    commander?.kill();
    fleet?.close();
    await sen?.stop();
    api?.close();
});

test('without a commander an order is answered at once', async () => {
    await fleet.giveOrder('hello?');
    await fleet.until(() => fleet.conversation.some(l => l.finished));
    assert.match(fleet.conversation.at(-1).text, /Start the commander/);
});

test('with a commander an order reaches the aircraft', async () => {
    commander = spawn(process.execPath, [join(root, 'commander', 'main.js'), '--sen', sen.socket], {
        env: { ...process.env, ANTHROPIC_API_KEY: 'stand-in', ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`, NO_PROXY: '127.0.0.1' },
    });
    commander.stdout.on('data', d => { output += d; });
    commander.stderr.on('data', d => { output += d; });
    await fleet.until(() => fleet.online, 20).catch(() => assert.fail(output));
    assert.equal(fleet.commander, 'claude-opus-5-6');
    const order = await fleet.giveOrder('viper1 to the south at fifteen thousand, and a loop for herky');
    await fleet.until(() => fleet.conversation.some(l => l.order === order && l.finished), 20).catch(() => assert.fail(output));
    assert.equal(fleet.conversation.at(-1).text, 'Viper1 turns south; herky cannot loop.');
    const { mission } = fleet.aircraft.get('viper1');
    assert.ok(Math.abs(mission.targetHeadingDeg - 200) < 0.5 && Math.abs(mission.targetAltitudeFt - 15000) < 1);

    assert.match(requests[0].url, /^\/v1\/messages/);
    assert.match(requests[0].headers['anthropic-beta'], /server-side-fallback/);
    const [first, second] = requests[1].body.messages.at(-1).content;
    assert.match(first.content, /viper1: /);
    assert.match(second.content, /REFUSED/);
});
