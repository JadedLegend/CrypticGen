import { LEVERS } from '../dist/engine.js';

export const DEFAULTS = Object.fromEntries(LEVERS.map(l => [l.id, l.defaultValue]));

export const DRAFT = [
  '[Verse 1]',
  'Kettle talks to the cold tap, the tap talks back in tin',
  'I borrow the quiet, the quiet lends me thin',
  '',
  '[Chorus]',
  'Hold the line, hold the lie, hold the light a little low',
  'Hold what holds you, let it go',
].join('\n');

// A fixture request that answers each turn by request id. Overrides replace or wrap a reply.
export function fixture({ overrides = {}, onCall } = {}) {
  const calls = [];
  const replies = {
    paradoxic: () => ({
      title: 'Low Tap', paradox_collision: 'Holding on is how the speaker lets go.',
      anchor_glyph: 'a kettle whistling in an empty kitchen', arc_trajectory: 'From grip to release.',
      experiment: 'Try a quieter hook.', resolved: { ...DEFAULTS }, scratchpad_note: 'paradoxic note',
    }),
    chrononaut: () => ({
      style_prompt: 'dusty trip-hop, close vocal', bpm_pocket: '84 BPM half-time',
      arrangement_tags: ['[Verse 1: close mic]', '[Chorus: widen]'], scratchpad_note: 'chrononaut note',
    }),
    brayne_snax: () => ({ raw_lyrics: DRAFT, rhyme_chain_map: 'tin / thin / low / go', scratchpad_note: 'brayne note' }),
    revision: () => ({ note: 'Kept the chains; nothing earned a change.', edits: [] }),
    mr_e: ({ messages }) => {
      const handoff = JSON.parse(messages[1].content).lyric_draft;
      return { final_style_box: 'dusty trip-hop, close vocal', final_lyrics_box: handoff.lyrics,
        session_summary: 'A quiet release.', scratchpad_note: 'mr e note' };
    },
    ...overrides,
  };
  async function request(args) {
    const parsed = { ...args, system: args.messages[0].content, context: JSON.parse(args.messages[1].content) };
    calls.push(parsed);
    onCall?.(parsed);
    const reply = replies[args.stage];
    if (!reply) throw new Error('No fixture reply for ' + args.stage);
    return typeof reply === 'function' ? reply(args) : reply;
  }
  return { request, calls };
}

export function run(runTrack, options = {}, extra = {}) {
  const { request, calls } = fixture(extra);
  const events = [];
  const promise = runTrack({
    key: 'dummy', models: { default: 'fixture/model' }, steering: 'manual', request,
    onStage: (...args) => events.push(args), ...options,
  });
  return { promise, calls, events };
}
