import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRevision, prepareRevision } from '../dist/revision.js';

const note = 'A craft note.';
const apply = (lyrics, edits, seed = '') => applyRevision(prepareRevision(lyrics, seed), { note, edits });

test('original coordinates: later targets never shift', () => {
  const song = '[Verse]\nA\n\nB\nC';
  const result = apply(song, [
    { start: 5, end: 5, replacement: 'F' },
    { start: 2, end: 2, replacement: 'D\nE' },
  ]);
  assert.equal(result.lyrics, '[Verse]\nD\nE\n\nB\nF');
  assert.equal(result.note, note);
});

test('empty edits keep the draft; CRLF is normalized and blanks survive', () => {
  const kept = apply('[Verse]\r\nA\r\n\r\nB', []);
  assert.equal(kept.lyrics, '[Verse]\nA\n\nB');
  assert.equal(prepareRevision('a\n\nb', '').length, 3);
  assert.equal(prepareRevision('a\n\nb', '')[1].text, '');
});

test('shorter and longer replacements keep untouched lines verbatim', () => {
  const song = 'one\ntwo\nthree\nfour\nfive';
  const result = apply(song, [
    { start: 2, end: 3, replacement: 'solo' },
    { start: 5, end: 5, replacement: 'a\nb\nc' },
  ]);
  assert.equal(result.lyrics, 'one\nsolo\nfour\na\nb\nc');
});

test('protected lines: headers and exact seed lines', () => {
  const song = '[Verse]\nKeep this line, exactly.\nkeep this line exactly\nfree';
  const lines = prepareRevision(song, '  Keep this line, exactly.  \nother');
  assert.deepEqual(lines.map(line => line.protected), [true, true, false, false]);
  assert.throws(() => apply(song, [{ start: 2, end: 2, replacement: 'x' }], 'Keep this line, exactly.'), /protected/);
  assert.equal(apply(song, [{ start: 3, end: 3, replacement: 'x' }], 'Keep this line, exactly.').lyrics.includes('\nx\n'), true);
});

test('an edit spanning a protected line fails even if its ends are unprotected', () => {
  const song = 'a\nSacred line\nb';
  assert.throws(() => apply(song, [{ start: 1, end: 3, replacement: 'x' }], 'Sacred line'), /protected/);
  assert.throws(() => apply('a\n[Chorus]\nb', [{ start: 1, end: 3, replacement: 'x' }]), /protected/);
});

test('invalid proposals throw and never return a partial edit', () => {
  const song = '[V]\na\nb\nc';
  const bad = [
    [{ start: 2, end: 3, replacement: 'x' }, { start: 3, end: 4, replacement: 'y' }], // overlap
    [{ start: 2.5, end: 3, replacement: 'x' }],
    [{ start: 3, end: 2, replacement: 'x' }],
    [{ start: 0, end: 2, replacement: 'x' }],
    [{ start: 2, end: 9, replacement: 'x' }],
    [{ start: 2, end: 2, replacement: '   ' }],
    [{ start: 2, end: 2 }],
    [{ start: 2, end: 2, replacement: 'x [whisper]' }],
    [{ start: 1, end: 1, replacement: '[Verse 2]' }],
    ['not an edit'],
    [{ start: 2, end: 2, replacement: 'good' }, { start: 4, end: 9, replacement: 'bad' }],
  ];
  for (const edits of bad) assert.throws(() => apply(song, edits), /Revision rejected/, JSON.stringify(edits));
  const lines = prepareRevision(song, '');
  assert.throws(() => applyRevision(lines, { edits: [] }), /note/);
  assert.throws(() => applyRevision(lines, { note: '  ', edits: [] }), /note/);
  assert.throws(() => applyRevision(lines, { note }), /edits/);
  assert.throws(() => applyRevision(lines, null), /Revision rejected/);
});
