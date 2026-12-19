# CrypticGen: a second listen for the lyrics

December 17, 2026 · Design for review

The goal is a song with the writer's phrasing and more to say. A sound can suggest
the next thought. A line can run past the bar or stop for a two-word aside.
Keep those choices when the meaning gets stronger. Don't make every song a
tongue twister, a comedy routine or a story about the Syndicate.

## Approaches

- **Four turns with stronger examples.** Cheaper and faster. Still leaves the
  first draft as the only version allowed to change sung words.
- **Four agents, five turns (chosen).** Teach the voice through original
  examples and give the lyricist one more turn to hear the draft in context.
  The user accepted the extra generation for the chance to improve the writing.
  It adds time and may spend OpenRouter credits. No automatic retries.

The details below are proposed implementation choices. This change is for
CrypticGen only. No model training, new service, private archive upload, changes
to CrypticPrompt, or deployment.

## What the writer should hear

Original illustration, not a line to reuse or a required structure. First draft:

> I make a decent living teaching people how to breathe.

One possible revision:

> I make a decent living teaching people how to breathe.\
> Decent? I mean, the lease gets paid.\
> His niece left a message, said he's been deceased since May.\
> I'm staring at his last three payments.\
> It's August.

The revision should do something with the sound. Here the repeated *ee* and
*s* sounds carry "decent" from money to morality. The last two words let the
listener do the math. If the first draft already has a better turn,
leave it alone.

## Voice and controls

In `dist/references.js` add a small bank of newly written examples with the
sound links and the change of meaning marked separately. Cover at least three
different subjects and moods, including a tender passage without a punchline.
Demonstrate stressed consonants, multisyllable echoes across word boundaries,
overlapping internal chains, elastic breath lengths and spoken interruptions.
Use no passages from the supplied files. Don't guess authorship or split
duplicates into training pairs. Keep examples out of the final lyrics.

In `dist/engine.js`, replace the generic style advice with a shared voice brief
and a short job for each turn. Preserve manual defaults, numeric locks (including
zero), Auto and the current length budget. Paradoxic sees the locked style or
the range of choices for Auto; all later turns use the resolved values.

- **Writing style 0:** no personal brief, cards or examples; revision still
  checks substance, the user's brief and the agents' chosen voice.
- **1–49:** one example as an occasional influence. **50–79:** two contrasting
  examples applied in verse passages. **80–100:** three examples; use the
  voice throughout the verses. Keep the exact influence ratio within each band.
  Both writing turns receive the same selection. Existing technique cards can
  add variety but cannot remove or contradict the core direction.
- **Rhymes** governs frequency independently. High style with low rhyme
  preserves phrasing, sound pivots and asides with room between them. High
  values on both call for linked multisyllabic runs and alliteration inside
  and across lines, with deliberate breaks for meaning. A sparse hook is fine.
  Explicit creative constraints in the prompt outrank house conventions:
  e.g. no forced chorus for a single-verse brief.

Two proposed rules for conflicts, applied across all five turns:

- A specific written instruction wins over a general slider preference where
  they conflict. "No rhyme in the intro" with Rhymes at 100 leaves the intro
  unrhymed and the verses dense. Keep the locked number in the controls and
  session, even when a constraint covers the entire song. Style 0 still sends
  no personal examples. Format, safety and field limits remain mandatory.
- Ask Brayne to honor wording the user calls out. For a check the app can
  actually enforce, protect any full sung line from the draft also present
  as a standalone line in the prompt (compare trimmed text, case and punctuation
  intact). Reject revision edits touching those lines. Other free-form requests
  to preserve words are model instructions, not guaranteed verbatim matching.
  MR. E can still adjust punctuation and breath breaks, never the sung words.

## The five turns

1. **Paradoxic** identifies a tension inside the brief, what the speaker
   believes and what they do that complicates it. Leave the conclusion open.
2. **Chrononaut** plans a pocket that fits the voice: where a run can spill
   over the beat and where the backing should leave a phrase exposed.
3. **Brayne** writes the complete first draft using the brief, sound plan,
   controls and examples. Validate it before continuing.
4. **Brayne revisits** the draft using the same model override, context and
   examples. Look for interchangeable lines, decorative rhymes, missed sound
   connections and insights explained instead of experienced. Preserve strong
   chains, intentional fragments and user-specified words. Return a short
   public craft note and either keep the draft or replace selected passages.
   No obligation to edit a strong song.
5. **MR. E** receives only the chosen lyrics as the draft. Preserve sung words
   and order. Place cues around breath groups, not inside a word split. Keep
   the existing word comparison and bounded fallback against the **chosen**
   version, not necessarily the first draft.

## Guardrails and feedback

Number the draft lines for the revision request only. Request JSON: `note`
and `edits` (empty means keep). Each edit gives inclusive one-based `start`,
`end` and a nonempty `replacement` string. Apply edits against original line
numbers, never against a moving target. Preserve untouched lines verbatim.
Reject the entire edit set for bad ranges, overlaps, changed section headers,
or a result failing lyric validation. Check both versions for stock phrases
and copying, including examples, using the existing eight-word overlap check.
Keep the 5,000-character lyric and 1,000-character style caps. Musical quality
is a listening judgment, not something the overlap check can guarantee.

Use one extra OpenRouter request after a valid draft. A malformed or failed
revision keeps the valid first draft and reports the fallback; cancellation
always stops the run. Other turn failures retain existing behavior. Keep the
four model selectors, profiles and wake notes; don't overwrite the writer's
wake note with the revision. Show "Revising lyrics" on Brayne's progress step
and disclose the five requests before generation.

Save revision status (revised, kept, or unavailable) and the note with the
local session. When changed, make the first draft readable in a collapsed
section in Session notes. Old sessions without revision data still open.
Copy and download use only the finished track. No extra call to compare.

## How to judge it

- Exercise `runTrack` offline with fixture replies. Verify turn order and
  model routing, Auto and locked settings, style bands and low-rhyme contrast,
  unchanged text outside edits, keep, invalid edits, copying, provider failure,
  cancellation, and MR. E trying to change a revised line. Check progress,
  session history and export in the studio. Update the README.
- For a listening check, compare first and final verses on a comic premise,
  a quiet personal one and a single-verse brief. Read aloud: can you hear
  linked stresses across a line break? Does a sound unlock a second meaning?
  Does the speaker reveal something the first draft missed? Did a strong
  phrase disappear? The user's ear decides whether the added turn helps.
  Offline tests alone cannot establish that. No paid runs as part of design.

Leave exact examples, selection logic within each band, internal helper names
and styling of the existing progress and notes areas to the builder.
