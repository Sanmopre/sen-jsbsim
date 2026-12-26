# The commander, and its language model

The commander is a program next to the fleet that turns orders in plain language into commands. It takes what the
[short orders by radio](web-page.md#talking-to-the-pilots) cannot: several steps, places by name, questions, other languages. The
thinking is done by a language model, and which one is a setting. It can run on your own computer.

![An order that needs a language model, carried out by Qwen 3.5 4B on the same computer: both aircraft at their altitude, turning towards Innsbruck](images/commander.jpg)

The commander speaks as [Talos](assistant.md), the voice of the room, which does the simpler things by itself.

The line beside **Radio** shows the model that is listening, or **short orders only** when there is no commander. The order above went
like this:

1. The page did not understand "circle over Innsbruck", so it passed the order on.
2. The model got the order with the picture of the moment: all aircraft, where they are and what they do.
3. It gave the commands for climbing and circling. It knows by itself where Innsbruck is.
4. The circle was too small for the speed, and the pilots said so by radio. The model tried again with a larger one.
5. In the end the commander said what was done: "Blue team climbing to 25,000 ft and now circling over Innsbruck with a 10 km radius."

Two aircraft over the same point get altitudes 1000 ft apart.

The model can also use the page on which the order was given: show an aircraft, start a scenario, record. And with each order it gets what happened in the
last five minutes, so that it can answer questions about it.

The model only gives orders. Flying is up to the pilots, and if the model is slow or gone, they go on with their last command.

## Choosing the model

Write one of these as `use` in [config/commander.json](../config/commander.json):

| `use` | Model | Needs |
|---|---|---|
| `claude` | Claude Opus 5.6 through the Claude API. The default | `ANTHROPIC_API_KEY` |
| `ollama` | One on your computer, in [Ollama](https://ollama.com) | Nothing else |
| `lmstudio` | One on your computer, in [LM Studio](https://lmstudio.ai) | Nothing else |
| `other` | Any with an API like the chat completions of OpenAI: llama.cpp, vLLM, or a service on the internet | Its `url` and `model` |

In a [release](../README.md#download-and-play), `Fleet.exe` or `./fleet` then starts the commander too, as long as the key is there if one is
needed. In the repository start it yourself, next to the fleet:

```sh
cd commander
npm install        # only for Claude
node main.js
```

Each service has these settings. `--use`, `--url`, `--model`, `--effort` and `--context` on the command line come before the file.

| Setting | What |
|---|---|
| `api` | `anthropic` or `openai`: how to talk to it |
| `url` | Where it is, up to and including `/v1` |
| `model` | The name of the model, as its server knows it |
| `context` | How many tokens the model can keep in mind, as set in its server. A new conversation begins before it is full |
| `effort` | How long the model may think, where it knows that setting. `none`, as set for Ollama, answers fastest |
| `keyVariable` | The environment variable with the key, if it needs one. Never write the key itself in the file |

### A model on your computer, with Ollama

1. Install [Ollama](https://ollama.com) and get a model that can call tools: `ollama pull qwen3.5:9b`.
2. Give it a larger memory than it takes by default, in its settings or with `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`. **Do not skip
   this:** each order comes with all commands and all aircraft, about 9,000 tokens for five aircraft. With less room, the beginning is
   cut off without a word, and the model does not know what to do.
3. Write `"use": "ollama"` in `config/commander.json`, and the name of your model if it is another one.

Without a graphics card the first order takes minutes, and the next ones about one. The pictures here are made that way, with Qwen 3.5 4B.
Models this small do best with one thing at a time.

LM Studio works the same way: load a model with a context of 32,000 tokens, start its server, and copy its name. LM Studio itself has not been
tried yet. The server of llama.cpp wants port 8080 like the fleet, so give it another one.

### Claude

Set `ANTHROPIC_API_KEY`, or sign in with `ant auth login`
([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) and start the release with `--commander`. Opus 5.6 needs an
account with 30-day data retention. Orders are billed to your account.

## What goes where

With each order the model gets the names, positions and tasks of all aircraft and contacts, the weather, what happened lately, who is picked on the page, and how
Talos calls you. With a model on your computer that
stays there. Your voice never goes to the model, only the text: see [the settings of the radio](web-page.md#the-settings-of-the-radio).

## When it does not work

| The commander says | Then |
|---|---|
| That one is beyond me without a language model | No commander is running, or it has no model |
| I cannot reach the model at ... | Start the server of the model, and check `url` |
| ... says: model not found | `model` has to be written as the server knows it: `ollama list` shows the names |
| ... does not accept the key, I cannot sign in | The key is missing or wrong |
| This order took too many steps | The model went in circles. Say it in smaller pieces, or take a larger model |

It answers, but no aircraft does anything: the model cannot call tools, or its context is too small. The window of the commander shows every
command that the model gives.

## Another kind of API

[commander/services.js](../commander/services.js) says what a service has to offer: a conversation to which text and results are added, and which
gives answers and calls. Add a file in `commander/services/` and its name to the list there. A commander in another language
connects through sen: see [`commandManager`](bus.md#commanding-it).
