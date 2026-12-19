import { LEVERS, LYRIC_LENGTH, PROMPT_LIMIT, STAGES, runTrack } from './engine.js';
import { mountConnection } from './connection.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#composer');
const seed = $('#seed');
const steering = $('#steering');
const status = $('#compose-status');
const historyDialog = $('#history');
const tabs = [...document.querySelectorAll('[role="tab"]')];
const storage = { draft: 'crypticgen.draft.v1', trackPrefix: 'crypticgen.track.v1.' };
const leverElements = new Map();
const stageElements = new Map();
let tracks = readTracks();
let selected = null;
let currentRun = null;

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function readTracks() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(storage.trackPrefix))
      .map((key) => read(key, null))
      .filter((track) => typeof track?.title === 'string' && typeof track.lyrics === 'string' && typeof track.style === 'string')
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  } catch { return []; }
}

window.addEventListener('storage', (event) => {
  if (event.key?.startsWith(storage.trackPrefix)) {
    tracks = readTracks();
    updateHistoryCount();
  }
});

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function message(text, kind = '') {
  status.textContent = text;
  status.dataset.kind = kind;
}

function saveDraft() {
  write(storage.draft, {
    seed: seed.value,
    engine: steering.checked,
    controls: controls(),
  });
}

function controls() {
  return Object.fromEntries([...leverElements].map(([id, { range, locked }]) => [id, locked ? Number(range.value) : null]));
}

function updateRangeLevel(range) {
  const minimum = Number(range.min);
  const level = (range.valueAsNumber - minimum) / (Number(range.max) - minimum) * 100;
  range.style.setProperty('--level', `${level}%`);
}

function updatePromptCount() {
  $('#prompt-count').textContent = `${seed.value.length.toLocaleString()} / ${PROMPT_LIMIT.toLocaleString()} characters`;
}

function toggleLevers() {
  for (const row of leverElements.values()) {
    const { lever, locked } = row;
    const automatic = steering.checked && !locked;
    updateRangeLevel(row.range);
    row.hold.classList.toggle('locked', locked);
    row.hold.setAttribute('aria-pressed', String(locked));
    row.hold.setAttribute('aria-label', `${locked ? 'Release' : 'Lock'} ${lever.label}`);
    row.hold.textContent = locked ? 'Locked' : automatic ? 'Auto' : 'Default';
    row.shell.classList.toggle('is-auto', automatic);
    if (lever.id === 'lyric_length') {
      const amount = `${row.range.valueAsNumber.toLocaleString()} characters`;
      row.value.textContent = automatic ? 'Paradoxic chooses' : `Target ${amount}`;
      row.range.setAttribute('aria-valuetext', automatic ? 'Auto. Move the slider to set a target.' : amount);
    } else {
      row.value.textContent = automatic ? '—' : row.range.value;
    }
  }
}

const draft = read(storage.draft, {});
seed.maxLength = PROMPT_LIMIT;
seed.value = typeof draft.seed === 'string' ? draft.seed.slice(0, PROMPT_LIMIT) : '';
steering.checked = draft.engine === true;
updatePromptCount();

for (const lever of LEVERS) {
  const isLength = lever.id === 'lyric_length';
  const shell = make('div', 'lever');
  const label = make('label', 'lever-name', lever.label);
  const range = make('input', 'lever-range');
  range.type = 'range';
  range.id = isLength ? 'lyric-length' : `lever-${lever.id}`;
  range.min = lever.min ?? 0;
  range.max = lever.max ?? 100;
  range.step = lever.step ?? 1;
  const initial = isLength && !Object.hasOwn(draft.controls ?? {}, lever.id)
    ? draft.lyricLength : draft.controls?.[lever.id];
  const locked = Number.isInteger(initial) && initial >= Number(range.min) && initial <= Number(range.max);
  range.value = locked ? initial : lever.defaultValue;
  label.htmlFor = range.id;
  const hint = make('p', 'lever-hint', lever.hint);
  hint.id = `${range.id}-hint`;
  const endpoints = make('div', 'lever-endpoints');
  endpoints.id = `${range.id}-endpoints`;
  endpoints.append(make('span', '', lever.low), make('span', '', lever.high));
  range.setAttribute('aria-describedby', `${hint.id} ${endpoints.id}`);
  const value = make('output', 'lever-value');
  value.htmlFor = range.id;
  if (isLength) {
    value.id = 'lyric-length-value';
    value.setAttribute('aria-live', 'off');
  }
  const hold = make('button', 'lever-lock');
  hold.type = 'button';
  const row = { lever, shell, range, value, hold, locked };
  hold.addEventListener('click', () => {
    row.locked = !row.locked;
    if (!row.locked) range.value = lever.defaultValue;
    toggleLevers();
    saveDraft();
  });
  range.addEventListener('input', () => {
    row.locked = true;
    toggleLevers();
    saveDraft();
  });
  shell.append(label, value, hint, range, hold, endpoints);
  $(isLength ? '#length-lever' : '#levers').append(shell);
  leverElements.set(lever.id, row);
}

toggleLevers();
seed.addEventListener('input', () => { updatePromptCount(); saveDraft(); });
steering.addEventListener('change', () => { toggleLevers(); saveDraft(); });
$('#reset').addEventListener('click', () => {
  for (const row of leverElements.values()) {
    row.locked = false;
    row.range.value = row.lever.defaultValue;
  }
  toggleLevers();
  saveDraft();
  message('Sliders reset.');
});

STAGES.forEach((stage, index) => {
  const node = make('div', 'stage');
  const marker = make('span', 'stage-marker', String(index + 1));
  marker.setAttribute('aria-hidden', 'true');
  const label = make('span', 'stage-label', stage.name);
  const role = make('span', 'stage-role', stage.role);
  const detail = make('span', 'stage-detail', stage.turn);
  if (stage.role) node.title = stage.role;
  node.append(marker, label, role, detail);
  $('#stages').append(node);
  stageElements.set(stage.id, { node, marker, detail, index, info: stage });

  const profile = make('article', 'agent-profile');
  profile.append(make('h3', '', stage.name), make('p', 'agent-profile-role', stage.role), make('p', 'agent-profile-copy', stage.profile));
  $('#agent-profiles').append(profile);
});

let connected = false;
const connection = mountConnection({
  root: $('#connection'), trigger: $('#connection-trigger'), stages: STAGES, defaultModel: 'openrouter/free',
  onChange(next) {
    connected = next.connected;
    $('#connection-trigger').dataset.connected = String(connected);
    $('#connection-label').textContent = connected ? next.providers.join(' + ') : 'Connect a provider';
    if (!currentRun && (!selected || !connected)) {
      message(connected ? 'Ready to generate.' : 'Connect an OpenRouter or RelayAI key to start a run.');
    }
  },
});

function setStage(id, state = '', detail) {
  const stage = stageElements.get(id);
  if (!stage) return;
  stage.node.dataset.state = state;
  stage.marker.textContent = state === 'done' ? '✓' : state === 'failed' ? '!' : String(stage.index + 1);
  const revising = state === 'active' && detail === 'Revising lyrics';
  stage.detail.textContent = revising ? 'Now · Revising lyrics'
    : state === 'active' ? `Now · ${stage.info.turn}`
    : state === 'done' ? 'Complete' : state === 'failed' ? 'Needs attention' : stage.info.turn;
  if (state === 'active') {
    stage.node.setAttribute('aria-current', 'step');
    message(revising && stage.info.revising ? stage.info.revising : stage.info.working);
  } else {
    stage.node.removeAttribute('aria-current');
  }
  if (typeof detail === 'string' && detail && !revising) stage.node.title = detail;
  else stage.node.title = stage.info.role;
}

function setBusy(busy) {
  $('#generate').disabled = busy;
  $('#cancel').hidden = !busy;
  $('#cancel').disabled = false;
  $('#history-trigger').disabled = busy;
  $('#connection-trigger').disabled = busy;
  $('#reset').disabled = busy;
  $('#lever-fieldset').disabled = busy;
  seed.readOnly = busy;
  form.setAttribute('aria-busy', String(busy));
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (currentRun) return;
  const key = connection.getKey();
  const relayKey = connection.getRelayKey();
  if (!key && !relayKey) {
    message('Add an OpenRouter or RelayAI key to generate a track.');
    connection.open();
    return;
  }
  currentRun = new AbortController();
  setBusy(true);
  const signal = currentRun.signal;
  for (const stage of STAGES) setStage(stage.id);
  $('#output-placeholder-title').textContent = 'Track in progress';
  $('#output-placeholder-body').textContent = 'Follow the agents above as they pass the draft through each stage.';
  try {
    const result = await runTrack({
      seed: seed.value.trim(),
      steering: steering.checked ? 'engine' : 'manual', controls: controls(),
      models: connection.getModels(), key, relayKey, previous: tracks.at(-1), signal, onStage: setStage,
    });
    if (signal.aborted) return;
    const track = { ...result, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    tracks.push(track);
    const saved = write(storage.trackPrefix + track.id, track);
    updateHistoryCount();
    showTrack(track);
    message(saved ? 'Track complete and saved in Sessions.' : 'Track complete. Browser storage is unavailable. Download to keep a copy.', saved ? '' : 'warning');
  } catch (error) {
    if (!signal.aborted) message(error instanceof Error ? error.message : 'The run failed. Try again.', 'error');
  } finally {
    if (signal.aborted) {
      for (const stage of STAGES) {
        if (stageElements.get(stage.id).node.dataset.state !== 'done') setStage(stage.id);
      }
      message('Run canceled.');
    }
    currentRun = null;
    setBusy(false);
    $('#output-placeholder-title').textContent = 'Your track starts here';
    $('#output-placeholder-body').textContent = 'Run the four agents to build lyrics, a production brief, and a Suno-ready arrangement.';
  }
});

$('#cancel').addEventListener('click', () => {
  currentRun?.abort();
  $('#cancel').disabled = true;
});

seed.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit();
  }
});

function selectTab(tab, focus = false) {
  for (const item of tabs) {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
  }
  if (focus) tab.focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    const within = (position) => (position + tabs.length) % tabs.length;
    const target = { ArrowRight: within(index + 1), ArrowLeft: within(index - 1), Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectTab(tabs[target], true);
  });
});

function showTrack(track) {
  selected = track;
  $('#output-empty').hidden = true;
  $('#track-output').hidden = false;
  $('#download').hidden = false;
  $('#track-title').textContent = track.title;
  for (const [field, limit] of [['lyrics', LYRIC_LENGTH.max], ['style', 1000]]) {
    const count = $(`#${field}-count`);
    count.textContent = `${track[field].length.toLocaleString()} / ${limit.toLocaleString()} characters`;
    $(`#${field}`).textContent = track[field];
  }
  const notes = $('#notes');
  notes.replaceChildren();
  const fields = [
    ['Syndicate tension', track.syndicateTension?.title],
    ['Concept', track.concept],
    ['Direction', track.direction],
    ['Engine experiment', track.experiment],
    ['Session summary', track.summary],
  ];
  if (track.references?.length) fields.push(['Craft references', track.references.map((reference) => reference.title).join(' · ')]);
  for (const [name, value] of fields) {
    if (typeof value !== 'string' || !value) continue;
    const section = make('section', 'note');
    section.append(make('h4', '', name), make('p', '', value));
    notes.append(section);
  }
  const revision = track.revision;
  if (revision && ['revised', 'kept', 'unavailable'].includes(revision.status)) {
    const label = { revised: 'Revised', kept: 'Kept as written', unavailable: 'Revision unavailable, first draft kept' }[revision.status];
    const section = make('section', 'note revision-note');
    section.append(make('h4', '', 'Lyric revision'), make('p', '', typeof revision.note === 'string' && revision.note ? `${label}. ${revision.note}` : `${label}.`));
    if (revision.status === 'revised' && typeof revision.firstDraft === 'string' && revision.firstDraft) {
      const draft = make('details', 'first-draft');
      draft.append(make('summary', '', 'Compare with the first draft'), make('div', 'track-text', revision.firstDraft));
      section.append(draft);
    }
    notes.append(section);
  }
  const resolved = make('section', 'note resolved');
  const values = make('dl', 'resolved-values');
  for (const lever of LEVERS) {
    const isLength = lever.id === 'lyric_length';
    const value = track.resolved?.[lever.id] ?? (isLength ? track.lyricLength : undefined);
    if (value == null) continue;
    const pair = make('div', isLength ? 'length-setting' : '');
    pair.append(make('dt', '', lever.label), make('dd', '', isLength ? `${value.toLocaleString()} characters` : value));
    values.append(pair);
  }
  resolved.append(make('h4', '', track.steering === 'engine' ? 'Engine settings' : 'Manual settings'), values);
  notes.append(resolved);
  selectTab(tabs[0]);
}

let copyTimer;
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    if (!selected) return;
    const label = `Copy ${button.dataset.copy}`;
    try {
      await navigator.clipboard.writeText(selected[button.dataset.copy]);
      clearTimeout(copyTimer);
      for (const control of document.querySelectorAll('[data-copy]')) control.textContent = `Copy ${control.dataset.copy}`;
      button.textContent = 'Copied';
      copyTimer = setTimeout(() => { button.textContent = label; }, 1800);
    } catch { message('Clipboard access is unavailable. Select the text to copy it.', 'warning'); }
  });
}

$('#download').addEventListener('click', () => {
  if (!selected) return;
  const output = new Blob([`${selected.title}\n\nSUNO STYLE\n${selected.style}\n\nLYRICS\n${selected.lyrics}\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(output);
  const link = document.createElement('a');
  link.download = `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'crypticgen-track'}.txt`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function updateHistoryCount() {
  const count = $('#history-count');
  count.hidden = !tracks.length;
  count.textContent = tracks.length;
}

$('#history-trigger').addEventListener('click', () => {
  const list = $('#history-list');
  list.replaceChildren();
  if (!tracks.length) list.append(make('p', 'muted', 'Finished tracks will appear here. Sessions are saved in this browser.'));
  for (const track of [...tracks].reverse()) {
    const button = make('button', 'history-track');
    const date = new Date(track.createdAt);
    const caption = Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    button.type = 'button';
    button.append(make('strong', '', track.title), make('span', '', caption));
    button.addEventListener('click', () => {
      showTrack(track);
      historyDialog.close();
      message('Session loaded.');
      $('#output-heading').scrollIntoView({ block: 'nearest' });
    });
    list.append(button);
  }
  historyDialog.showModal();
});
$('#close-history').addEventListener('click', () => historyDialog.close());

updateHistoryCount();
if (tracks.length) showTrack(tracks.at(-1));
