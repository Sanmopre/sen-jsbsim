// Every model behind an API like the chat completions of OpenAI. That is what the programs that run a model on this computer
// speak (Ollama, LM Studio, llama.cpp, vLLM), and many services on the internet. See ../services.js.
import { request as overHttp } from 'node:http';
import { request as overHttps } from 'node:https';
import { Trouble } from '../services.js';

const PATIENCE = 900; // s for one answer: a model on a computer without a graphics card takes minutes to read the first order

export class OpenAiService {
    // url: up to and including /v1. context: how many tokens the model can keep in mind, as set in its server.
    constructor({ url, model, effort, key, context = 32768 }) {
        if (!url || !model) throw new Trouble('This service needs a url and a model.');
        Object.assign(this, { url: url.replace(/\/+$/, ''), model, effort, key });
        this.longest = context * 0.6;
    }

    begin(system, tools) {
        const messages = [{ role: 'system', content: system }];
        const functions = tools.map(({ name, description, input_schema }) => ({ type: 'function', function: { name, description, parameters: input_schema } }));
        return {
            say: text => messages.push({ role: 'user', content: text }),
            results: list => { for (const { id, text, wrong } of list) messages.push({ role: 'tool', tool_call_id: id, content: wrong ? `Error: ${text}` : text }); },
            next: async () => {
                const { choices, usage } = await this.#ask({ model: this.model, messages, tools: functions, ...(this.effort && { reasoning_effort: this.effort }) });
                const { message, finish_reason } = choices?.[0] ?? {};
                if (!message) throw new Trouble(`${this.model} sent an empty answer.`);
                if (finish_reason === 'length') throw new Trouble('The answer got too long. Please give the order in smaller pieces, or give the model a larger context.');
                const wanted = (message.tool_calls ?? []).map((call, i) => ({ ...call, id: call.id || `call_${messages.length}_${i}` }));
                // The thoughts of a model are not sent back.
                messages.push({ role: 'assistant', content: message.content ?? '', ...(wanted.length && { tool_calls: wanted }) });
                return {
                    text: (message.content ?? '').replace(/<think>[^]*?<\/think>/g, '').trim(),
                    calls: wanted.map(({ id, function: { name, arguments: input } }) => ({ id, name, input: read(input) })),
                    tokens: usage?.prompt_tokens ?? 0,
                };
            },
        };
    }

    async #ask(body) {
        let status, text;
        try {
            ({ status, text } = await post(`${this.url}/chat/completions`, JSON.stringify(body), { 'content-type': 'application/json', ...(this.key && { authorization: `Bearer ${this.key}` }) }));
        } catch (error) {
            if (error.name === 'TimeoutError') throw new Trouble(`${this.model} took longer than ${PATIENCE / 60} minutes. A smaller model may do better.`);
            throw new Trouble(`I cannot reach the model at ${this.url}. Is it running?`);
        }
        if (status === 200) {
            try { return JSON.parse(text); } catch { throw new Trouble(`What ${this.url} answers is not from a model. Does the url end in /v1?`); }
        }
        let reason = text;
        try { reason = JSON.parse(text).error?.message ?? text; } catch { /* not JSON */ }
        if (status === 401 || status === 403) throw new Trouble(`${this.url} does not accept the key.`);
        if (status === 429) throw new Trouble(`${this.url} is busy or the limit is reached. Please try again in a minute.`);
        throw new Trouble(`${this.model} at ${this.url} says: ${reason.slice(0, 300)}`);
    }
}

// Like fetch(), which gives up after five minutes without an answer.
function post(url, body, headers) {
    return new Promise((resolve, reject) => {
        const signal = AbortSignal.timeout(PATIENCE * 1000), request = url.startsWith('https:') ? overHttps : overHttp;
        request(url, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, signal }, answer => {
            let text = '';
            answer.setEncoding('utf8');
            answer.on('data', part => { text += part; });
            answer.on('end', () => resolve({ status: answer.statusCode, text }));
            answer.on('error', reject);
        }).on('error', error => reject(signal.aborted ? signal.reason : error)).end(body);
    });
}

// The input of a tool comes as text. If that is not JSON, the tool says so and the model can try again.
function read(input) {
    if (typeof input !== 'string') return input ?? {};
    try { return JSON.parse(input || '{}'); } catch { return input; }
}
