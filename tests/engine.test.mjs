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

const edit = (replacement, line = 3) => ({ note: 'Sharpened the second line.', edits: [{ start: line, end: line, replacement }] });
const REVISE_LINE = 'I borrow the hush, the hush returns me thin';

test('five turns: order, routing, shared context, progress and handoff', async () => {
  const { promise, calls, events } = run(runTrack, {
    seed: 'kettle and tap', controls: { ...DEFAULTS, style_blend: 100, lyric_length: 2000 },
    models: { default: 'fixture/model', brayne_snax: 'fixture/writer' },
    previous: { memory: { brayne_snax: 'old writer wake note' } },
  }, { overrides: { revision: () => edit(REVISE_LINE) } });
  const track = await promise;
  assert.deepEqual(calls.map(call => call.stage), ['paradoxic', 'chrononaut', 'brayne_snax', 'revision', 'mr_e']);
  const [, , writer, revision, mre] = calls;
  assert.equal(writer.model, 'fixture/writer');
  assert.equal(revision.model, 'fixture/writer');
  for (const key of ['user_seed', 'voice_brief', 'voice_examples', 'supporting_techniques', 'influence_ratio',
    'creative_directive', 'lyric_budget', 'sonic_plan', 'last_wake_note']) {
    assert.deepEqual(revision.context[key], writer.context[key], key);
  }
  assert.equal(revision.context.last_wake_note, 'old writer wake note');
  assert.equal(revision.context.numbered_lines[1], '2: Kettle talks to the cold tap, the tap talks back in tin');
  assert.ok(revision.context.protected_lines.includes(1) && revision.context.protected_lines.includes(5));
  const handoff = JSON.stringify(mre.context);
  assert.ok(handoff.includes(REVISE_LINE));
  assert.ok(!handoff.includes('I borrow the quiet'), 'MR. E must not see the first draft');
  assert.equal(mre.context.voice_examples, undefined);

  const brayne = events.filter(([id]) => id === 'brayne_snax');
  assert.deepEqual(brayne.map(([, state]) => state), ['active', 'active', 'done']);
  assert.equal(brayne[1][2], 'Revising lyrics');
  assert.equal(brayne.filter(([, state]) => state === 'done').length, 1);
  assert.equal(track.memory.brayne_snax, 'brayne note', 'revision must not overwrite the writer wake note');
  assert.equal(track.revision.status, 'revised');
  assert.equal(track.revision.firstDraft, DRAFT);
  assert.ok(track.lyrics.includes(REVISE_LINE) && !track.lyrics.includes('I borrow the quiet'));
});

test('MR. E reverting a revised line falls back to the revised words, not the first draft', async () => {
  const { promise } = run(runTrack, {}, { overrides: {
    revision: () => edit(REVISE_LINE),
    mr_e: () => ({ final_style_box: 's', final_lyrics_box: DRAFT, session_summary: 'x', scratchpad_note: 'n' }),
  } });
  const track = await promise;
  assert.ok(track.lyrics.includes(REVISE_LINE));
  assert.ok(!track.lyrics.includes('I borrow the quiet'));
  assert.match(track.lyrics, /\[Verse 1: close mic\]/);
});

test('keep or recover: bounded fallbacks that never lose the draft', async () => {
  const cases = {
    'no edits': [() => ({ note: 'Left alone.', edits: [] }), 'kept'],
    'identical text': [() => edit('I borrow the quiet, the quiet lends me thin'), 'kept'],
    'invalid json': [() => 'not json at all', 'unavailable'],
    'timeout': [() => { throw new Error('OpenRouter did not respond in time.'); }, 'unavailable'],
    'invalid edits': [() => edit('x', 99), 'unavailable'],
    'protected edit': [() => edit('x', 1), 'unavailable'],
    'stock phrase': [() => edit('I borrow the neon lights again'), 'unavailable'],
    'too long': [() => edit('long '.repeat(1100)), 'unavailable'],
    'copied example': [() => edit(VOICE_EXAMPLES[0].text), 'unavailable'],
  };
  for (const [name, [reply, status]] of Object.entries(cases)) {
    const { promise, calls, events } = run(runTrack, { controls: { ...DEFAULTS, style_blend: 100 } }, { overrides: { revision: reply } });
    const track = await promise;
    assert.equal(track.revision.status, status, name);
    assert.equal(track.revision.firstDraft, undefined, name);
    assert.ok(track.lyrics.includes('I borrow the quiet'), name + ' keeps the draft');
    assert.equal(calls.length, 5, name + ' makes no retry');
    assert.equal(events.filter(([, state]) => state === 'failed').length, 0, name);
  }
});

test('cancellation during revision rejects without starting MR. E', async () => {
  const controller = new AbortController();
  const { promise, calls } = run(runTrack, { signal: controller.signal }, { overrides: {
    revision: () => { controller.abort(); throw new Error('Could not connect to OpenRouter.'); },
  } });
  await assert.rejects(promise, error => error.name === 'AbortError');
  assert.deepEqual(calls.map(call => call.stage), ['paradoxic', 'chrononaut', 'brayne_snax', 'revision']);
});

test('other turn failures still stop the run', async () => {
  const { promise, calls } = run(runTrack, {}, { overrides: { chrononaut: () => ({ style_prompt: 'x' }) } });
  await assert.rejects(promise, /Chrononaut/);
  assert.equal(calls.length, 2);
});
