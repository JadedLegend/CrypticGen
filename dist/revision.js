// Applies a model's line edits to a draft without letting it rewrite the song.
// Pure functions: the engine stays responsible for lyric content validation.

const HEADER = /^\s*\[[^\]\r\n]*\]\s*$/;
const BRACKET_CUE = /\[[^\]\r\n]*\]/;
const NOTE_LIMIT = 360;

export function prepareRevision(lyrics, seed = '') {
  const sungInSeed = new Set(String(seed).split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean));
  return String(lyrics).split(/\r\n|\r|\n/).map((text, index) => ({
    number: index + 1,
    text,
    protected: HEADER.test(text) || (text.trim() !== '' && sungInSeed.has(text.trim())),
  }));
}

function reject(reason) {
  throw new Error('Revision rejected: ' + reason);
}

export function applyRevision(lines, output) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) reject('the reply was not an object.');
  const note = typeof output.note === 'string' ? output.note.trim().slice(0, NOTE_LIMIT) : '';
  if (!note) reject('no craft note.');
  if (!Array.isArray(output.edits)) reject('edits must be a list.');

  const edits = output.edits.map(edit => {
    if (!edit || typeof edit !== 'object' || Array.isArray(edit)) reject('malformed edit.');
    const { start, end, replacement } = edit;
    if (!Number.isInteger(start) || !Number.isInteger(end)) reject('line numbers must be whole numbers.');
    if (start < 1 || end < start || end > lines.length) reject(`lines ${start}–${end} are out of range.`);
    if (typeof replacement !== 'string') reject('replacement must be text.');
    const text = replacement.replace(/\r\n|\r/g, '\n').replace(/^\n+|\n+$/g, '');
    if (!text.trim()) reject('replacement is empty.');
    if (BRACKET_CUE.test(text)) reject('replacements cannot add bracketed cues.');
    for (let n = start; n <= end; n++) {
      if (lines[n - 1].protected) reject(`line ${n} is protected.`);
    }
    return { start, end, text };
  }).sort((a, b) => a.start - b.start);

  for (let i = 1; i < edits.length; i++) {
    if (edits[i].start <= edits[i - 1].end) reject('edits overlap.');
  }

  // Walk the original once, in order, so earlier edits never shift later targets.
  const result = [];
  let next = 0;
  for (const edit of edits) {
    for (; next < edit.start - 1; next++) result.push(lines[next].text);
    result.push(...edit.text.split('\n'));
    next = edit.end;
  }
  for (; next < lines.length; next++) result.push(lines[next].text);
  return { lyrics: result.join('\n'), note };
}
