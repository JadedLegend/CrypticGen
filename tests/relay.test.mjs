import test from 'node:test';
import assert from 'node:assert/strict';
import { runTrack } from '../dist/engine.js';
import { RELAY_CHAT_URL, RELAY_MODELS, isRelayModel } from '../dist/relay.js';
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
    await assert.rejects(runTrack({ ...base, key: 'or-key', models: { default: 'relayai/glm-5.3' } }), /Enter a RelayAI API key/);
    await assert.rejects(runTrack({ ...base, relayKey: 'relay-key', models: { default: 'relayai/glm-5.3', mr_e: 'openrouter/free' } }), /Enter an OpenRouter API key/);
    await assert.rejects(runTrack({ ...base, models: { default: 'openrouter/free' } }), /Enter an OpenRouter API key/);
    assert.equal(stub.calls.length, 0);
  } finally { stub.restore(); }
});

test('a relay refusal names RelayAI, not OpenRouter', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  try {
    await assert.rejects(runTrack({ ...base, relayKey: 'bad', models: { default: 'relayai/glm-5.3' } }), /RelayAI did not accept this key/);
  } finally { globalThis.fetch = original; }
});
