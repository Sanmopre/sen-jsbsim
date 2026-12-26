# Talos, the voice of the room

Talos watches the aircraft, answers your questions, does what you ask on the page, passes your orders on to the pilots, and tells you when
something happens. It has a calm British voice and a sign at the bottom right. It answers to **Talos** and to **Jarvis**, and you can give it another
name.

![Talos has been asked for a status report and answers above its sign](images/assistant.jpg)

Hold the key `T`, **Hold to talk** or the sign itself, speak, and let go. Or write to it in the field of the radio. No language model is needed for
anything on this page, except where it says so.

## Whom you talk to

| You say | Who answers |
|---|---|
| "Talos, ..." | Talos. If it is an order for a pilot, Talos passes it on, and the pilot answers as well |
| "Viper one, ..." | The pilot, [by radio](web-page.md#talking-to-the-pilots) |
| Neither | The pilots who are picked, if it is an order for them. Otherwise Talos |

## What it understands

| Say | For example |
|---|---|
| Overview | "status report", "what's going on", "any damage?", "what happened?", "how is the weather" |
| Who | "who is lowest on fuel", "who is the fastest", "how many blue aircraft are there", "any contacts?", "who is closest to viper one" |
| One of them | "where is viper two", "what is toro one doing", "how high is herky", "how much fuel does it have left", "tell me about viper one" |
| Look | "show me viper two", "show me the blue team", "show me everybody", "follow herky", "2D map", "take the tour" |
| Effects | "hologram of viper one", "take it apart", "camera on viper two", "show me the whole earth", "effects off" |
| Do | "start the Huelva scenario", "start the air show", "stop the scenario", "record this", "add two F-16s to the red team", "remove herky" |
| Weather | "set the wind to 270 at 30 knots", "make a storm", "calm the wind" |
| Failures | "engine fire on viper two", "cut viper one's engine", "repair everything" |
| Fly | "let me fly viper one", "you have control" |
| To a pilot | "tell viper one to climb to 25,000 feet", "have the blue team turn north" |
| Between you | "help", "say that again", "be quiet", "keep me informed", "call me captain", "thank you" |

- "It" and "them" are whoever you talked about last: "who is lowest on fuel?", then "show it".
- Before it removes several aircraft it asks, and waits for a "yes".
- It speaks and understands English. With a [commander](commander.md), everything that is not in this table goes to the language model, also in other
  languages. The model speaks as Talos, knows what happened in the last minutes, and can use the page as well: "show me whoever is in trouble, and
  send the nearest one to help". Without a commander Talos says that it does not know that.

## What it tells by itself

![An engine burns, and Talos says so](images/assistant-alarm.jpg)

- **Trouble**, always: somebody is lost, something breaks, the fuel is gone.
- **What matters**, but not each time in a big fight: missiles and what they reach, somebody on the tail of a rival, low fuel, contacts of other
  programs that come and go.
- **While you fly**, whatever comes at you: "Missile inbound. It is meant for you."

"Be quiet" ends that, and "keep me informed" brings it back.

## Its settings

They are under **Settings** at the bottom left, and this browser remembers them.

![The settings of the radio and the assistant](images/radio-settings.jpg)

| Setting | What |
|---|---|
| Its voice | Whether it speaks. Without it, the answers are only written |
| It tells by itself | What matters, only trouble, or nothing |
| Its name | It always answers to Talos and Jarvis too |
| It calls you | "boss" to begin with. Leave it empty if you do not like to be called anything |

## The voice

The window of a release brings its own: George of [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), which speaks on your computer without internet.
On a computer without voices, as many with Linux, the pilots get theirs from there too. The first answer takes a few seconds longer, as the
voice has to be loaded. In a browser Talos takes a British voice of the system if there is one, or any other English one.

## In other programs

Everything goes through [`commandManager`](bus.md#commanding-it). A commander of your own can ask the page for the things in the table with `askPage`.
In the code, `web/js/requests.js` has what Talos understands, `web/js/assistant.js` what it says, and `web/js/happenings.js` what happens.
