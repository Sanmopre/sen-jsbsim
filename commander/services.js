// The language models that can be the commander. Which one it is stands in config/commander.json.
//
// A service has `model` (its name), `longest` (the tokens after which a new conversation begins) and begin(system, tools), which
// starts a conversation:
//   say(text)        adds what the person says
//   results(list)    adds what the tools gave: { id, text, wrong }, one for each call
//   next()           resolves to { text, calls: [{ id, name, input }], tokens }; without calls, the text is the answer
// The tools are written as { name, description, input_schema }, with JSON Schema.
import { readFile } from 'node:fs/promises';

// Trouble that is told to the person in these words.
export class Trouble extends Error {}

const APIS = {
    anthropic: async options => new (await import('./services/anthropic.js')).AnthropicService(options),
    openai: async options => new (await import('./services/openai.js')).OpenAiService(options),
};

// The settings of the service in use. What is given in `options` (use, api, url, model, effort, context) comes before the file.
export async function readSettings(file, options = {}, env = process.env) {
    const all = JSON.parse(await readFile(file, 'utf8'));
    const given = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
    const use = given.use ?? all.use, settings = all.services?.[use];
    if (!settings) throw new Trouble(`${use} is not among the services of the commander: ${Object.keys(all.services ?? {}).join(', ')}`);
    const { keyVariable, ...rest } = { ...settings, ...given, use };
    return { ...rest, keyVariable, key: keyVariable ? env[keyVariable] : undefined };
}

export async function openService(settings) {
    const open = APIS[settings.api];
    if (!open) throw new Trouble(`"${settings.api}" is no api that the commander knows. It can be ${Object.keys(APIS).join(' or ')}.`);
    return open(settings);
}
