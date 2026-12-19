// Offline UI check: serves dist/ on localhost, intercepts every provider call, blocks all other network.
// Run with: node tests/studio-smoke.mjs   (needs a locally available Playwright and Chromium)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { DEFAULTS, DRAFT } from './helpers.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  try {
    const body = await readFile(join(root, path.endsWith('/') ? path + 'index.html' : path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

const REVISED_LINE = 'I borrow the hush, the hush returns me thin';
const FIRST_LINE = 'I borrow the quiet, the quiet lends me thin';
const mode = { revision: 'revised', gate: null, providerCalls: 0, blocked: [], routes: { relay: 0, router: 0 }, relayBodies: [] };

function reply(system) {
  const stage = system.includes('As Paradoxic') ? 'paradoxic'
    : system.includes('As the Chrononaut') ? 'chrononaut'
    : system.includes('make a selective revision') ? 'revision'
    : system.includes('As MR. E') ? 'mr_e' : 'brayne_snax';
  return { stage, content: {
    paradoxic: { title: 'Low Tap', paradox_collision: 'Holding on is how the speaker lets go.', anchor_glyph: 'a kettle',
      arc_trajectory: 'Grip to release.', experiment: 'Quieter hook.', resolved: { ...DEFAULTS }, scratchpad_note: 'p' },
    chrononaut: { style_prompt: 'dusty trip-hop', bpm_pocket: '84 BPM', arrangement_tags: ['[Verse 1: close mic]'], scratchpad_note: 'c' },
    brayne_snax: { raw_lyrics: DRAFT, rhyme_chain_map: 'tin / thin', scratchpad_note: 'b' },
    revision: mode.revision === 'revised' ? { note: 'Sharpened line three.', edits: [{ start: 3, end: 3, replacement: REVISED_LINE }] }
      : mode.revision === 'kept' ? { note: 'Left alone.', edits: [] } : 'this is not json',
    mr_e: { final_style_box: 'dusty trip-hop', final_lyrics_box: null, session_summary: 'A quiet release.', scratchpad_note: 'e' },
  }[stage] };
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin === origin) return route.continue();
  const relay = url.href === 'https://ru.cheapvibecode.ru/v1/chat/completions';
  if (relay || (url.origin === 'https://openrouter.ai' && url.pathname === '/api/v1/chat/completions')) {
    mode.providerCalls++;
    (mode.routes[relay ? 'relay' : 'router'])++;
    if (relay) mode.relayBodies.push(route.request().postDataJSON());
    const { messages } = route.request().postDataJSON();
    const { stage, content } = reply(messages[0].content);
    if (stage === 'revision' && mode.gate) await mode.gate;
    let body = content;
    if (stage === 'mr_e') body = { ...content, final_lyrics_box: JSON.parse(messages[1].content).lyric_draft.lyrics };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: typeof body === 'string' ? body : JSON.stringify(body) } }] }) });
  }
  mode.blocked.push(url.href);
  return route.abort();
});

const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.goto(origin + '/');

// Disclosure and structure.
assert.match(await page.locator('#request-notice').innerText(), /five requests/);
assert.equal(await page.locator('#stages .stage').count(), 4);
assert.equal(await page.locator('#agent-profiles .agent-profile').count(), 4);

// Connect with a dummy key held only in this tab.
await page.click('#connection-trigger');
await page.fill('#connection-key', 'sk-or-v1-dummy');
await page.keyboard.press('Escape');

async function generate(seed) {
  await page.fill('#seed', seed);
  mode.providerCalls = 0;
  await page.click('#generate');
}
const done = () => page.waitForFunction(() => /Track complete/.test(document.querySelector('#compose-status').textContent), null, { timeout: 15000 });

// Revised run: hold the revision reply and watch progress.
let release;
mode.gate = new Promise(resolve => { release = resolve; });
mode.revision = 'revised';
await generate('kettle and tap');
await page.waitForFunction(() => document.querySelector('#stages .stage:nth-child(3)').textContent.includes('Revising lyrics'), null, { timeout: 15000 });
assert.match(await page.locator('#compose-status').innerText(), /revisiting the draft/);
assert.equal(await page.locator('#stages .stage[data-state="active"]').count(), 1);
release(); mode.gate = null;
await done();
assert.equal(mode.providerCalls, 5);
assert.equal(await page.locator('#stages .stage[data-state="done"]').count(), 4);

const lyrics = await page.locator('#lyrics').innerText();
assert.ok(lyrics.includes(REVISED_LINE) && !lyrics.includes(FIRST_LINE));

async function openNotes() { await page.click('#tab-notes'); }
await openNotes();
const comparison = page.locator('details.first-draft');
assert.equal(await comparison.count(), 1);
assert.equal(await comparison.evaluate(node => node.open), false, 'comparison starts closed');
await page.click('details.first-draft summary');
const firstDraft = await page.locator('details.first-draft .track-text').innerText();
assert.ok(firstDraft.includes(FIRST_LINE) && firstDraft.split('\n').length >= 6, 'line breaks preserved');
assert.match(await page.locator('.revision-note').innerText(), /Revised\. Sharpened line three\./);

// Reload: the comparison survives, closed.
await page.reload();
await openNotes();
assert.equal(await page.locator('details.first-draft').count(), 1);
assert.equal(await page.locator('details.first-draft').evaluate(node => node.open), false);

// Copy and download carry only the finished track.
await page.click('#tab-lyrics');
await page.click('[data-copy="lyrics"]');
const clip = await page.evaluate(() => navigator.clipboard.readText());
assert.ok(clip.includes(REVISED_LINE) && !clip.includes(FIRST_LINE) && !/first draft/i.test(clip));
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
const text = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
assert.ok(text.includes('LYRICS') && text.includes(REVISED_LINE) && !text.includes(FIRST_LINE) && !/first draft/i.test(text));

// Legacy session opened after a revised one clears the comparison.
await page.evaluate(() => localStorage.setItem('crypticgen.track.v1.legacy', JSON.stringify({
  id: 'legacy', title: 'Old Song', style: 'old style', lyrics: 'old lyrics', createdAt: '2020-01-01T00:00:00.000Z',
})));
await page.reload();
assert.equal(await page.locator('#track-title').innerText(), 'Low Tap');
await page.click('#history-trigger');
await page.locator('.history-track', { hasText: 'Old Song' }).click();
await openNotes();
assert.equal(await page.locator('details.first-draft').count(), 0);
assert.equal(await page.locator('.revision-note').count(), 0);
await page.click('#tab-lyrics');
await page.click('[data-copy="lyrics"]');
assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'old lyrics');

// Kept and unavailable states (key is per tab, so enter it again after the reload).
for (const [state, label] of [['kept', /Kept as written\. Left alone\./], ['unavailable', /Revision unavailable, first draft kept/]]) {
  await page.click('#connection-trigger');
  await page.fill('#connection-key', 'sk-or-v1-dummy');
  await page.keyboard.press('Escape');
  mode.revision = state;
  await generate('kettle and tap ' + state);
  await done();
  assert.equal(mode.providerCalls, 5, state);
  await openNotes();
  assert.match(await page.locator('.revision-note').innerText(), label);
  assert.equal(await page.locator('details.first-draft').count(), 0, state);
  assert.ok((await (async () => { await page.click('#tab-lyrics'); return page.locator('#lyrics').innerText(); })()).includes(FIRST_LINE), state);
}

// Mobile width: no horizontal overflow, even with the comparison open.
mode.revision = 'revised';
await page.click('#connection-trigger');
await page.fill('#connection-key', 'sk-or-v1-dummy');
await page.keyboard.press('Escape');
await generate('mobile check');
await done();
await page.setViewportSize({ width: 375, height: 800 });
await openNotes();
await page.click('details.first-draft summary');
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
assert.ok(overflow <= 0, 'horizontal overflow: ' + overflow);

// Relay AI only: pick the provider from the menu, no OpenRouter key, default model on the relay route.
await page.reload();
await page.click('#connection-trigger');
await page.selectOption('#connection-provider', 'relayai');
await page.fill('#connection-key', 'relay-dummy');
assert.match(await page.locator('#connection-provider option[value="relayai"]').innerText(), /✓/);
await page.selectOption('#connection-default-provider', 'relayai');
assert.equal(await page.locator('#connection-models-relayai option[value="glm-5.3"]').count(), 1, 'relay models are offered');
await page.fill('#connection-default-model', 'glm-5.3');
await page.locator('#connection-default-model').dispatchEvent('change');
await page.keyboard.press('Escape');
assert.match(await page.locator('#connection-label').innerText(), /^Relay AI$/i);
mode.revision = 'revised';
mode.routes = { relay: 0, router: 0 };
await generate('relay check');
await done();
assert.deepEqual(mode.routes, { relay: 5, router: 0 });
assert.ok(mode.relayBodies.every(body => body.model === 'glm-5.3' && body.max_completion_tokens && !body.response_format));

// Test connection sends one small reply test to the selected provider.
await page.click('#connection-trigger');
mode.routes = { relay: 0, router: 0 };
await page.click('[data-connection="check"]');
await page.waitForFunction(() => /is connected/.test(document.querySelector('[data-connection="status"]').textContent));
assert.equal(mode.routes.relay > 0 && mode.routes.router === 0, true);

// Saving encrypts every provider key under one passphrase; unlocking restores all, and a wrong one restores none.
await page.selectOption('#connection-provider', 'openrouter');
await page.fill('#connection-key', 'or-dummy-key');
await page.click('[data-connection="save"]');
await page.fill('#connection-passphrase', 'correct horse battery');
await page.click('[data-connection="confirm-passphrase"]');
await page.waitForFunction(() => /Encrypted keys saved/.test(document.querySelector('[data-connection="status"]').textContent));
const stored = await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('encrypted')));
assert.deepEqual(stored, ['crypticgen.encrypted-keys.v2']);
const dump = await page.evaluate(() => JSON.stringify(localStorage));
assert.ok(!dump.includes('relay-dummy') && !dump.includes('or-dummy-key'));
await page.reload();
await page.click('#connection-trigger');
await page.click('[data-connection="unlock"]');
await page.fill('#connection-passphrase', 'wrong passphrase!!');
await page.click('[data-connection="confirm-passphrase"]');
await page.waitForFunction(() => /Couldn.t unlock/.test(document.querySelector('[data-connection="status"]').textContent));
assert.match(await page.locator('#connection-label').innerText(), /^Connect a provider$/i);
await page.fill('#connection-passphrase', 'correct horse battery');
await page.click('[data-connection="confirm-passphrase"]');
await page.waitForFunction(() => /unlocked/.test(document.querySelector('[data-connection="status"]').textContent));
assert.match(await page.locator('#connection-label').innerText(), /Relay AI \+ OpenRouter|OpenRouter \+ Relay AI/i);
await page.selectOption('#connection-provider', 'relayai');
assert.equal(await page.inputValue('#connection-key'), 'relay-dummy');
await page.selectOption('#connection-provider', 'openrouter');
assert.equal(await page.inputValue('#connection-key'), 'or-dummy-key');

assert.deepEqual(errors, []);
// Page fonts and the public model catalog are expected, and blocked; nothing else may leave localhost.
const unexpected = mode.blocked.filter(url => !/^https:\/\/(fonts\.googleapis\.com\/|fonts\.gstatic\.com\/|openrouter\.ai\/api\/v1\/models)/.test(url));
assert.deepEqual(unexpected, [], 'unexpected network: ' + unexpected.join(', '));
await browser.close();
server.close();
console.log('studio smoke: ok');
