import test from 'node:test';
import assert from 'node:assert/strict';
import { runTrack } from '../dist/engine.js';
import { VOICE_EXAMPLES, chooseVoice } from '../dist/references.js';
import { DEFAULTS, DRAFT, run } from './helpers.mjs';

const byStage = (calls, stage) => calls.find(call => call.stage === stage);

test('style bands: example counts and exact ratios', async () => {
  const expected = [[0, 0], [1, 1], [49, 1], [50, 2], [79, 2], [80, 3], [100, 3]];
  for (const [style, count] of expected) {
    const { promise, calls } = run(runTrack, { controls: { ...DEFAULTS, style_blend: style } });
    await promise;
    const writer = byStage(calls, 'brayne_snax').context;
    assert.equal((writer.voice_examples ?? []).length, count, 'examples at style ' + style);
    assert.equal(writer.influence_ratio, style / 100);
    assert.equal(byStage(calls, 'chrononaut').context.influence_ratio, style / 100);
    if (count) assert.deepEqual(writer.voice_examples, chooseVoice(style, DEFAULTS.density).examples);
    for (const stage of ['chrononaut', 'mr_e']) {
      assert.equal(byStage(calls, stage).context.voice_examples, undefined, stage + ' must not get examples');
    }
  }
});

test('Auto zero: no personal material reaches any later turn', async () => {
  const resolved = { ...DEFAULTS, style_blend: 0 };
  const { promise, calls } = run(runTrack, { steering: 'engine', controls: {} }, {
    overrides: { paradoxic: () => ({
      title: 'Plain', paradox_collision: 'Two truths.', anchor_glyph: 'a door', arc_trajectory: 'Through it.',
      experiment: 'Be plain.', resolved, scratchpad_note: 'n' }) },
  });
  await promise;
  for (const stage of ['chrononaut', 'brayne_snax', 'mr_e']) {
    const { context, system } = byStage(calls, stage);
    const serialized = JSON.stringify(context);
    assert.equal(context.voice_brief, undefined, stage);
    assert.equal(context.voice_examples, undefined, stage);
    assert.equal(context.supporting_techniques, undefined, stage);
    for (const example of VOICE_EXAMPLES) assert.ok(!serialized.includes(example.sounds), stage);
    assert.match(system, /Do not imitate any outside writer/, stage + ' system prompt');
    assert.doesNotMatch(system, /for technique only/, stage + ' system prompt');
  }
});

test('sparse versus dense: density changes the direction at style 100', () => {
  const sparse = chooseVoice(100, 0);
  const dense = chooseVoice(100, 100);
  assert.notEqual(sparse.brief, dense.brief);
  assert.match(sparse.brief, /Space the echoes/);
  assert.match(dense.brief, /Interlock the echoes/);
  assert.match(sparse.brief, /Rhymes is set to 0\/100/);
  assert.equal(chooseVoice(100, null).brief.includes('Rhymes is set'), false, 'Auto density omits frequency advice');
  assert.equal(chooseVoice(0, 50), null);
});

test('copied demonstration: eight consecutive example words are rejected across line breaks', async () => {
  const [example] = VOICE_EXAMPLES;
  const words = example.text.split(/\s+/).slice(0, 8);
  const copied = DRAFT + '\n' + words.slice(0, 4).join(' ') + '\n' + words.slice(4).join(' ');
  const { promise } = run(runTrack, { controls: { ...DEFAULTS, style_blend: 100 } }, {
    overrides: { brayne_snax: () => ({ raw_lyrics: copied, rhyme_chain_map: 'x', scratchpad_note: 'n' }) },
  });
  await assert.rejects(promise, /echoed a reference phrase/);
});

test('seed and budget survive the new prompts', async () => {
  const { promise, calls } = run(runTrack, { seed: 'a single verse about tea', controls: { ...DEFAULTS, lyric_length: 2000 } });
  await promise;
  const writer = byStage(calls, 'brayne_snax').context;
  assert.equal(writer.user_seed, 'a single verse about tea');
  assert.equal(writer.lyric_budget.finished_target, 2000);
  assert.doesNotMatch(byStage(calls, 'brayne_snax').system, /verse, hook, and optional bridge/);
});
