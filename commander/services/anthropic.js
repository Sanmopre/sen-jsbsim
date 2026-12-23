// Claude, through the Claude API. See ../services.js for what a service has to offer.
import Anthropic from '@anthropic-ai/sdk';
import { Trouble } from '../services.js';

export class AnthropicService {
    longest = 150000; // tokens after which a new conversation begins

    // client: only for the tests
    constructor({ model = 'claude-opus-5-6', effort = 'medium', key }, client = new Anthropic(key ? { apiKey: key } : {})) {
        Object.assign(this, { model, effort, client });
    }

    begin(system, tools) {
        const messages = [];
        return {
            say: text => messages.push({ role: 'user', content: text }),
            results: list => messages.push({ role: 'user', content: list.map(({ id, text, wrong }) => ({ type: 'tool_result', tool_use_id: id, content: text, ...(wrong && { is_error: true }) })) }),
            next: async () => {
                for (;;) {
                    const response = await this.#ask(system, tools, messages);
                    if (response.stop_reason === 'refusal') throw new Trouble('The model declined this order.');
                    if (response.stop_reason === 'max_tokens') throw new Trouble('The answer got too long. Please give the order in smaller pieces.');
                    messages.push({ role: 'assistant', content: response.content });
                    if (response.stop_reason === 'pause_turn') continue;
                    const { input_tokens, cache_read_input_tokens, cache_creation_input_tokens } = response.usage ?? {};
                    return {
                        text: response.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim(),
                        calls: response.stop_reason === 'tool_use' ? response.content.filter(b => b.type === 'tool_use').map(({ id, name, input }) => ({ id, name, input })) : [],
                        tokens: (input_tokens ?? 0) + (cache_read_input_tokens ?? 0) + (cache_creation_input_tokens ?? 0),
                    };
                }
            },
        };
    }

    async #ask(system, tools, messages) {
        try {
            return await this.client.beta.messages.create({
                model: this.model,
                max_tokens: 16000,
                output_config: { effort: this.effort },
                cache_control: { type: 'ephemeral' },
                // If the safety checks stop a harmless order, another model answers it.
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                system, tools, messages,
            });
        } catch (error) {
            if (error.status === 401 || /authentication|credentials|api key/i.test(error.message)) throw new Trouble('I cannot sign in to the Claude API. See the commander in the README.');
            if (error.status === 429) throw new Trouble('The Claude API is busy or the limit of this account is reached. Please try again in a minute.');
            throw error;
        }
    }
}
