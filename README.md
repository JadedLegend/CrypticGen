# CrypticGen

CrypticGen is a four-agent songwriting studio set in the Cryptic Syndicate world. Give the agents a line, a scene, or a full brief, or leave the prompt blank and let them choose a starting tension. The studio produces original lyrics with performance cues, a separate Suno style prompt, and session notes. You can copy the Suno fields individually or download them together as text.

[Open the live studio](https://crypticgen.noisyfudge4.chatgpt.site/#track-studio)

## Run it locally

From the repository root, serve the `dist/` directory with Python 3 and open [localhost:4177](http://127.0.0.1:4177/) in a modern browser.

```sh
python -m http.server 4177 --bind 127.0.0.1 --directory dist
```

`dist/` is the editable source. The studio loads plain HTML, CSS, and JavaScript modules directly. Use localhost or HTTPS for authorization, key encryption, and clipboard access. Node.js is useful for syntax checks and mocked engine runs.

In the studio, **Connect OpenRouter** is where you supply a key and choose models. An agent inherits the default model unless it has an override. The built-in default is `openrouter/free`.

## Architecture and backend

Cloudflare serves the static files. The browser runs the interface, coordinates the four turns, and sends HTTPS requests directly to OpenRouter using the visitor’s key. OpenRouter routes each turn to its selected model. The project has no application server or database. The browser saves the draft and finished tracks locally, and the user takes the lyrics and style text into Suno.

| File | Responsibility |
| --- | --- |
| [`dist/index.html`](dist/index.html) | Studio page, composer, output tabs, agent guide, and dialogs. |
| [`dist/studio.js`](dist/studio.js) | Input state, Auto and locks, run and cancel actions, progress, browser history, copy, and download. |
| [`dist/engine.js`](dist/engine.js) | Agent prompts and profiles, slider definitions, OpenRouter requests, turn order, and output validation. |
| [`dist/references.js`](dist/references.js) | Syndicate canon, unseeded story tensions, the voice brief and original voice examples, and selection of optional writing techniques. |
| [`dist/revision.js`](dist/revision.js) | Numbered draft lines, protected lines, and all-or-nothing application of Brayne’s line edits. |
| [`tests/`](tests/) | Offline checks. Kept outside `dist/` so they are never served. |
| [`dist/connection.js`](dist/connection.js) | The provider dialog: a provider menu with a check on providers that have a key, one key field, per-agent provider and model pickers, OpenRouter authorization, one encrypted save for every key, and connection tests. |
| [`dist/providers.js`](dist/providers.js) | The provider list (Relay AI, OpenRouter, Google Gemini, Claude, any OpenAI-compatible service), route prefixes, known Relay AI models, and custom-address validation. |
| [`dist/studio.css`](dist/studio.css), [`dist/brand.tokens.css`](dist/brand.tokens.css), [`dist/assets/`](dist/assets/) | Studio layout, shared brand tokens, and artwork from the supplied brand reference. |
| [`wrangler.jsonc`](wrangler.jsonc) | Cloudflare Worker name, static asset directory, and preview support. |
| [`.openai/hosting.json`](.openai/hosting.json) | Legacy Sites project identity, no longer used for deployment. |

## How a track is made

[`runTrack`](dist/engine.js) is the generation entry point. Each turn makes one OpenRouter chat completion with `response_format` set to `json_object`. The engine validates the reply and passes the usable result forward before starting the next turn.

1. **Paradoxic** (`paradoxic`) finds the central contradiction, title, concrete anchor image, and emotional arc. With **Let Paradoxic steer** enabled, he assigns the sliders left on Auto. Those values govern the real run and appear in **Session notes**.
2. **The Chrononaut Technician** (`chrononaut`) creates the Suno style draft, tempo and rhythmic feel, and bracketed arrangement cues, including where a run of words can spill over the beat.
3. **Brayne Snax** (`brayne_snax`) writes the first draft from the brief, the production plan, the voice brief, and the voice examples.
4. **Brayne Snax revises** (request id `revision`, same model, context, and examples) reads the numbered draft and returns a craft note plus line edits, or no edits. Edits use original line numbers, may not touch section labels or any full line that also appears on its own line in your prompt, and are applied all or nothing. Brayne’s progress step shows “Revising lyrics”.
5. **MR. E** (`mr_e`) prepares the final lyrics and style fields from the chosen lyrics only. He can change pacing, punctuation, and cues while preserving the sung words and their order. If his version exceeds the cap or changes the words, the engine keeps the chosen lyrics and fits in the Chrononaut’s cues where it can.

**Cost:** a completed track makes **five** OpenRouter requests, shown beside Generate. There are no automatic retries.

**Revision outcomes** are saved with the session as `track.revision`: `revised` (the first draft is kept for comparison in a collapsed block in Session notes), `kept` (no edits or identical text), or `unavailable` (invalid JSON, timeout, rejected edits, copied examples, stock phrases, or over 5,000 characters; the first draft stands). Only cancellation stops the run. Copy and download always use the finished track alone. Older sessions without revision data still open.

The four roles share one orchestrator. For continuity, each stage can receive its own short wake note from the most recent completed track. Paradoxic also sees the previous title and concept to help vary the next track. A failed turn stops the run and identifies the agent and model in the error.

### Providers

A model ID picks the provider, and the dialog adds the prefix for you. Choose a provider from the menu beside each model: **Relay AI** (`relayai/`, the OpenAI-compatible relay at `ru.cheapvibecode.ru`, with its known models offered), **OpenRouter** (IDs as written), **Google Gemini** (`gemini/`), **Claude** (`claude/`, Anthropic's API with its browser-access header, so it needs an API key, not a chat subscription), or **Other (OpenAI-compatible)** (`custom/`, for services such as Groq, with an https address you enter; plain http is accepted only for localhost). Every agent can use a different provider, so one track can mix routes. Each provider needs its own key, and a missing key or address stops the run before any request is sent. Only OpenRouter requests carry `response_format` and routing fields; the others send the bare model name, the prompts ask for one JSON object, and a fenced reply is still read. **Test connection** sends one tiny reply request to the selected provider (OpenRouter free models can use part of the free request limit). Services that block browser requests report that in the test. Usage is billed by each provider, so the studio cannot show non-OpenRouter cost. Keys go only to their own provider.

### Controls and creative direction

- The prompt takes up to **5,000 characters** and reaches all four turns. A supplied brief governs the song’s subject and setting. A blank brief starts from one of six Syndicate tensions and skips the previous tension when that history is available.
- A numeric slider setting is a lock, including zero. With steering on, `null` means Auto. With steering off, untouched sliders use their defaults. Paradoxic’s resolved settings go into `creative_directive` for the other three turns. The resolved length also sets their `lyric_budget`.
- **Lyrics length** is a target from **1,700 to 5,000**, with a default of **3,300** and 100-character slider steps. The engine budgets some space for cues. Finished lyrics have a hard **5,000-character** cap including cues, spaces, and line breaks. The separate style field has a **1,000-character** cap.
- **Writing style** (`style_blend`) runs from the agents’ style at 0 to the user’s style at 100. At 0, Brayne gets no writing reference cards. Above 0, every later turn gets the same voice brief and the writing turns get original example verses (1 at 1–49, 2 at 50–79, 3 at 80–100). The brief says how far the voice reaches, from an occasional influence to the whole verse. At 0 no brief, examples, or technique cards are sent. **Rhymes** independently sets how often echoes land: spaced below 35, interlocked at 70 or more, alternating between. The two existing technique cards are optional extras and skip cards that contradict the Rhymes setting. An explicit instruction in your prompt outranks a slider in the passage it covers, though locked numbers stay as set.

`references.js` holds the Syndicate canon, writing cards, and newly written voice examples; none are passages from the writer’s private archive. The character profiles inform the live system prompts in `engine.js`. `STAGES` in that file supplies the visible role labels, bios, and progress messages for **Meet the agents** and the progress rail. To grant an agent a new capability, trace the value from its prompt and validated reply to the point where the app or next agent uses it.

## OpenRouter and browser data

- **Keys** can be pasted or obtained through OpenRouter authorization with PKCE. A key stays in the current tab by default. **Save on this device** encrypts it with a passphrase before saving to local storage. A saved key must be unlocked in a new tab or after reload. The OAuth verifier and state live in same-tab session storage during the exchange.
- **Check connection** verifies the key and checks each distinct model assigned to the agents. `openrouter/free` and `:free` selections get a small JSON reply probe with zero price caps. Other selections get an endpoint lookup and, when available, a check against the account’s model list. `openrouter/auto` is checked against the model list because it selects a route at generation time. Full generations use the selected models and may spend credits on the visitor’s OpenRouter account.
- **History** and draft settings are scoped to the browser and site origin. `crypticgen.draft.v1` holds the prompt and controls, `crypticgen.track.v1.<id>` holds each completed session, `crypticgen.openrouter-models.v1` holds model preferences, and the optional encrypted keys are in `crypticgen.encrypted-keys.v2` (one passphrase for all providers; an older `crypticgen.encrypted-openrouter-key.v1` record still unlocks and is replaced on the next save). Localhost and the live site have separate storage. The text export contains the title, style, and lyrics.
- **Compatibility** matters when changing controls. Drafts from before the lyrics-length Auto switch can have `draft.lyricLength`. `studio.js` restores that as a lock when `controls.lyric_length` is absent. An explicit `null` in the newer field preserves Auto.

## Validate and deploy changes

Use the local studio for desktop and mobile checks. Run syntax checks on the JavaScript you change.

```sh
node --test
node tests/studio-smoke.mjs
node --check dist/engine.js
node --check dist/revision.js
node --check dist/references.js
node --check dist/connection.js
node --check dist/studio.js
git diff --check
```

`node --test` runs the engine, revision and provider-route checks. `tests/studio-smoke.mjs` serves `dist/` on localhost with Playwright, intercepts every provider call, and blocks other network. These prove ordering, routing, guards, fallbacks and UI states; they cannot show whether the writing is better. Judge that by listening, comparing first and final verses on a comic premise, a quiet personal one, and a single verse without a chorus.

For a generation change, call `runTrack` with a dummy key, a `models.default` value, and an injected `request` function that returns fixture replies for the five request IDs (`paradoxic`, `chrononaut`, `brayne_snax`, `revision`, `mr_e`). The stub receives `{ key, model, messages, signal, maxTokens, stage }`. Inspect the JSON context in `messages` to verify that manual locks, Paradoxic’s Auto choices, and the character budget reach the next turn. `onStage(id, state, detail)` exposes progress for a UI smoke test. Use mocked replies to exercise generation without spending OpenRouter credits.

The GitHub remote is [JadedLegend/CrypticGen](https://github.com/JadedLegend/CrypticGen). The site is the Cloudflare Worker `crypticgen`, built by Workers Builds from that repository.

- **Config:** [`wrangler.jsonc`](wrangler.jsonc) serves `dist/` as static assets and has the empty `previews` block that `wrangler preview` requires. There is no build command; `dist/` is the source.
- **Production:** a push to `main` runs `npx wrangler deploy`.
- **Previews:** a push to any other branch runs `npx wrangler preview`. Without the `previews` block that build fails.
- **Keys:** visitor OpenRouter keys stay in the browser. Keep Cloudflare tokens out of source and logs.
