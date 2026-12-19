import test from 'node:test';
import assert from 'node:assert/strict';
import { runTrack } from '../dist/engine.js';
import { RELAY_CHAT_URL, RELAY_MODELS, isRelayModel } from '../dist/providers.js';
import { DEFAULTS, DRAFT } from './helpers.mjs';

function stubFetch() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, body });
    const system = body.messages[0].content;
    const reply = system.includes('As Paradoxic') ? { title: 'T', paradox_collision: 'c', anchor_glyph: 'g', arc_trajectory: 'a',
        experiment: 'e', resolved: { ...DEFAULTS }, scratchpad_note: 'n' }
      : system.includes('As the Chrononaut') ? { style_prompt: 's', bpm_pocket: 'p', arrangement_tags: ['[Verse 1: close]'], scratchpad_note: 'n' }
      : system.includes('selective revision') ? { note: 'Left alone.', edits: [] }
      : system.includes('As MR. E') ? { final_style_box: 's', final_lyrics_box: DRAFT, session_summary: 'x', scratchpad_note: 'n' }
      : { raw_lyrics: DRAFT, rhyme_chain_map: 'r', scratchpad_note: 'n' };
    // The relay may wrap JSON in a fence; the engine must still read it.
    const content = url === RELAY_CHAT_URL ? '```json\n' + JSON.stringify(reply) + '\n```' : JSON.stringify(reply);
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const base = { steering: 'manual', controls: { ...DEFAULTS } };

test('the model list is the relay roster and the prefix picks the route', () => {
  assert.ok(RELAY_MODELS.length >= 50);
  assert.equal(new Set(RELAY_MODELS).size, RELAY_MODELS.length);
  assert.ok(isRelayModel('relayai/glm-5.3') && !isRelayModel('openai/gpt-5'));
});

test('relay models go to the relay with the relay key, bare name and no routing fields', async () => {
  const stub = stubFetch();
  try {
    await runTrack({ ...base, key: 'or-key', relayKey: 'relay-key',
      models: { default: 'relayai/glm-5.3', mr_e: 'openrouter/free' } });
    const relay = stub.calls.filter(call => call.url === RELAY_CHAT_URL);
    const router = stub.calls.filter(call => call.url.startsWith('https://openrouter.ai/'));
    assert.equal(relay.length, 4);
    assert.equal(router.length, 1);
    for (const call of relay) {
      assert.equal(call.auth, 'Bearer relay-key');
      assert.equal(call.body.model, 'glm-5.3');
      assert.ok(call.body.max_completion_tokens > 0);
      for (const field of ['max_tokens', 'response_format', 'provider']) assert.equal(call.body[field], undefined, field);
    }
    assert.equal(router[0].auth, 'Bearer or-key');
    assert.equal(router[0].body.model, 'openrouter/free');
    assert.deepEqual(router[0].body.response_format, { type: 'json_object' });
  } finally { stub.restore(); }
});

test('each route needs its own key and a missing one sends nothing', async () => {
  const stub = stubFetch();
  try {
    await assert.rejects(runTrack({ ...base, key: 'or-key', models: { default: 'relayai/glm-5.3' } }), /Enter a Relay AI API key/);
    await assert.rejects(runTrack({ ...base, relayKey: 'relay-key', models: { default: 'relayai/glm-5.3', mr_e: 'openrouter/free' } }), /Enter an OpenRouter API key/);
    await assert.rejects(runTrack({ ...base, models: { default: 'openrouter/free' } }), /Enter an OpenRouter API key/);
    assert.equal(stub.calls.length, 0);
  } finally { stub.restore(); }
});

test('a relay refusal names Relay AI, not OpenRouter', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  try {
    await assert.rejects(runTrack({ ...base, relayKey: 'bad', models: { default: 'relayai/glm-5.3' } }), /Relay AI did not accept this key/);
  } finally { globalThis.fetch = original; }
});

import { PROVIDERS, cleanBase, composeModel, routeOf } from '../dist/providers.js';
import { testProvider } from '../dist/engine.js';

test('route prefixes round-trip and never collide with OpenRouter vendor IDs', () => {
  for (const id of ['relayai', 'gemini', 'claude', 'custom']) {
    assert.deepEqual(routeOf(composeModel(id, 'm-1')), { provider: id, bare: 'm-1' });
  }
  assert.deepEqual(routeOf('anthropic/claude-haiku-4.5'), { provider: 'openrouter', bare: 'anthropic/claude-haiku-4.5' });
  assert.deepEqual(routeOf('google/gemini-2.5-flash'), { provider: 'openrouter', bare: 'google/gemini-2.5-flash' });
});

test('custom addresses must be https hosts, with plain http only for localhost', () => {
  assert.equal(cleanBase('https://api.groq.com/openai/v1/'), 'https://api.groq.com/openai/v1');
  assert.equal(cleanBase('http://localhost:8080/v1'), 'http://localhost:8080/v1');
  for (const bad of ['', 'http://example.com/v1', 'https:///evil.com', 'https://user:pw@example.com', 'https://example.com/v1?x=1', 'ftp://example.com', 'example.com']) {
    assert.equal(cleanBase(bad), '', bad);
  }
});

function captureFetch(respond) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return respond(url, calls.at(-1)); };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const chat = text => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: text } }] }), { status: 200 });

test('Claude uses the Anthropic format with browser access and the system prompt split out', async () => {
  const stub = captureFetch(() => new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn' }), { status: 200 }));
  try {
    await testProvider({ model: 'claude/claude-haiku-5-5', key: 'sk-ant-x' });
    const [call] = stub.calls;
    assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(call.headers['x-api-key'], 'sk-ant-x');
    assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.body.model, 'claude-haiku-5-5');
    assert.match(call.body.system, /connection test/);
    assert.deepEqual(call.body.messages.map(m => m.role), ['user']);
  } finally { stub.restore(); }
});

test('Gemini and custom services use the OpenAI format at their own address', async () => {
  const stub = captureFetch(() => chat('OK'));
  try {
    await testProvider({ model: 'gemini/gemini-2.5-flash', key: 'AIza-x' });
    await testProvider({ model: 'custom/llama-3', key: 'gsk-x', base: 'https://api.groq.com/openai/v1' });
    assert.equal(stub.calls[0].url, PROVIDERS.gemini.base + '/chat/completions');
    assert.equal(stub.calls[0].body.model, 'gemini-2.5-flash');
    assert.equal(stub.calls[1].url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(stub.calls[1].headers.Authorization, 'Bearer gsk-x');
    for (const call of stub.calls) assert.equal(call.body.response_format, undefined);
  } finally { stub.restore(); }
});

test('a test that cannot reach a provider says browsers may be blocked, and a short reply still passes', async () => {
  let stub = captureFetch(() => { throw new TypeError('Failed to fetch'); });
  try {
    await assert.rejects(testProvider({ model: 'custom/x', key: 'k', base: 'https://example.com/v1' }), /does not allow requests from a web page/);
  } finally { stub.restore(); }
  stub = captureFetch(() => new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: 'O' } }] }), { status: 200 }));
  try { await testProvider({ model: 'relayai/glm-5.3', key: 'k' }); } finally { stub.restore(); }
});

test('a custom route needs a key and a valid address before anything is sent', async () => {
  const stub = captureFetch(() => chat('{}'));
  try {
    const options = { ...base, models: { default: 'custom/llama-3' } };
    await assert.rejects(runTrack({ ...options, providers: { custom: { base: 'https://example.com/v1' } } }), /Enter a Other \(OpenAI-compatible\) API key/);
    await assert.rejects(runTrack({ ...options, providers: { custom: { key: 'k', base: 'http://example.com' } } }), /Enter an https address/);
    assert.equal(stub.calls.length, 0);
  } finally { stub.restore(); }
});

import { runTrack as runForJson } from '../dist/engine.js';

test('OpenRouter models without JSON mode are retried without it', async () => {
  const stub = captureFetch((url, call) => call.body.response_format
    ? new Response('{}', { status: 404 })
    : chat('{"ok":true}'));
  try {
    await testProvider({ model: 'vendor/plain-model', key: 'k' });
    assert.equal(stub.calls.length, 2);
    assert.deepEqual(stub.calls[0].body.response_format, { type: 'json_object' });
    assert.equal(stub.calls[1].body.response_format, undefined);
  } finally { stub.restore(); }
});

test('a real failure on an OpenRouter model is not retried', async () => {
  const stub = captureFetch(() => new Response('{}', { status: 401 }));
  try {
    await assert.rejects(testProvider({ model: 'vendor/m', key: 'k' }), /did not accept this key/);
    assert.equal(stub.calls.length, 1);
  } finally { stub.restore(); }
});

test('replies with reasoning tags, prose, or a fence around the JSON are still read', async () => {
  const fence = '`'.repeat(3);
  const replies = [
    '<think>Let me { think } about it</think>{"ok":true}',
    'Sure! Here is the result:\n{"ok": true}\nHope that helps.',
    `Here you go:\n${fence}json\n{"ok":true}\n${fence}\nDone.`,
    'Note {not json} first. {"ok":true,"note":"has } brace"}',
  ];
  for (const text of replies) {
    const stub = captureFetch(() => chat(text));
    try { await testProvider({ model: 'custom/x', key: 'k', base: 'https://example.com/v1' }); }
    finally { stub.restore(); }
  }
});

test('stage budgets leave room for hidden reasoning, and a spent budget is explained', async () => {
  const stub = captureFetch(() => new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] }), { status: 200 }));
  try {
    await assert.rejects(
      runTrack({ ...base, models: { default: 'relayai/gpt-6.2-sol' }, providers: { relayai: { key: 'k' } } }),
      /used its whole output limit/,
    );
    assert.equal(stub.calls[0].body.max_completion_tokens, 64000);
  } finally { stub.restore(); }
});

test('a model that refuses the largest output limit is asked again with a smaller one', async () => {
  const stub = captureFetch((url, call) => (call.body.max_completion_tokens ?? 0) > 16_000
    ? new Response('{}', { status: 400 })
    : new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] }), { status: 200 }));
  try {
    await assert.rejects(runTrack({ ...base, models: { default: 'relayai/m' }, providers: { relayai: { key: 'k' } } }), /used its whole output limit/);
    assert.deepEqual(stub.calls.map(c => c.body.max_completion_tokens), [64000, 32000, 16000]);
  } finally { stub.restore(); }
});
