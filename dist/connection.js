import { isFreeModel, testProvider, verifyFreeReply, verifyKey } from "./engine.js";
import { PROVIDERS, PROVIDER_ORDER, cleanBase, composeModel, routeOf } from "./providers.js";

const router = "https://openrouter.ai";
const keysStorage = "crypticgen.encrypted-keys.v2";
const legacyKeyStorage = "crypticgen.encrypted-openrouter-key.v1";
const modelStorage = "crypticgen.openrouter-models.v1";
const authorizationStorage = "crypticgen.openrouter-authorization.v1";
const authMarker = "crypticgen_openrouter";
const cryptoIterations = 600_000;
const encoder = new TextEncoder();

const encode = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value) => Uint8Array.from(
  atob(value.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0),
);

function readStorage(storage, name) {
  try {
    return JSON.parse(window[storage].getItem(name) ?? "null");
  } catch {
    return null;
  }
}

function request(path, options = {}) {
  const timeout = AbortSignal.timeout(18_000);
  return fetch(`${router}/api/v1/${path}`, {
    ...options,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
}

async function encryptionKey(passphrase, salt) {
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: cryptoIterations, salt },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

function validSavedKey(value) {
  return value && typeof value.salt === "string" && value.salt.length === 22
    && typeof value.iv === "string" && value.iv.length === 16
    && typeof value.data === "string" && value.data.length >= 22 && value.data.length < 12_000;
}

async function openRecord(record, passphrase) {
  const secret = await encryptionKey(passphrase, decode(record.salt));
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(record.iv) }, secret, decode(record.data));
  return new TextDecoder().decode(data);
}

function cleanModel(value) {
  return typeof value === "string" && /^[A-Za-z0-9._~:/-]{1,200}$/.test(value.trim())
    ? value.trim() : "";
}

async function availableModels(key, signal) {
  try {
    const response = await request("models/user", { headers: { Authorization: `Bearer ${key}` }, signal });
    if (!response.ok) return null;
    const { data } = await response.json();
    return Array.isArray(data) ? new Set(data.flatMap(model => [model.id, model.canonical_slug]).filter(Boolean)) : null;
  } catch {
    return null;
  }
}

// OpenRouter models get a catalog-aware check; every other provider gets a tiny real reply.
async function checkOpenRouterModel(key, model, accountModels, signal) {
  if (isFreeModel(model)) {
    await verifyFreeReply(key, model, signal);
    return { state: "ready", text: "Replied in a free chat test." };
  }

  if (model === "openrouter/auto") {
    const catalog = await accountModels;
    if (catalog && !catalog.has(model)) return { state: "warning", text: "This router is missing from your account’s model list." };
    return { state: "info", text: "Chooses a route when you generate. Reply test skipped because the route can charge." };
  }

  const parts = model.match(/^([\w][\w.-]*)\/([\w][\w.:-]*)$/);
  if (!parts) return { state: "warning", text: "Use a full model ID, such as openrouter/free." };
  const path = `models/${encodeURIComponent(parts[1])}/${encodeURIComponent(parts[2])}/endpoints`;
  const response = await request(path, { headers: { Authorization: `Bearer ${key}` }, signal });
  const unavailable = { state: "warning", text: "No chat endpoint confirmed. Check the model ID or choose a different model." };
  if (response.status === 404) return unavailable;
  if (!response.ok) return { state: "warning", text: `Endpoint lookup failed (${response.status}). Try checking again.` };
  const { data } = await response.json();
  const { input_modalities: input, output_modalities: output } = data?.architecture ?? {};
  if ((Array.isArray(input) && !input.includes("text")) || (Array.isArray(output) && !output.includes("text"))) {
    return { state: "warning", text: "This model does not support text chat." };
  }
  if (!data?.endpoints?.length) return unavailable;
  const catalog = await accountModels;
  if (catalog && ![model, data.id, data.canonical_slug].some(id => catalog.has(id))) {
    return { state: "warning", text: "OpenRouter lists an endpoint, but this model is missing from your account’s model list." };
  }
  return { state: "info", text: "Chat endpoint listed. Paid reply test skipped." };
}

const options = (values, label = (value) => value) => values.map((value) => {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label(value);
  return option;
});

export function mountConnection({ root, trigger, onChange, stages, defaultModel }) {
  root.classList.add("connection-dialog");
  root.setAttribute("aria-labelledby", "connection-heading");
  root.innerHTML = `
    <div class="connection-content">
      <header class="connection-header">
        <h2 id="connection-heading">Connect AI providers</h2>
        <button type="button" class="connection-close" data-connection="close" aria-label="Close connection settings">×</button>
      </header>
      <div class="connection-section">
        <p class="connection-help">Each key goes only to its own provider. Connect as many as you like, then choose a provider for each agent below.</p>
        <label for="connection-provider">Provider</label>
        <select id="connection-provider" data-connection="provider"></select>
        <p class="connection-help" data-connection="provider-note"></p>
        <div class="connection-field" data-connection="base-box" hidden>
          <label for="connection-base">Service address</label>
          <input id="connection-base" data-connection="base" type="url" maxlength="300" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1">
        </div>
        <label for="connection-key">API key</label>
        <div class="connection-keyrow">
          <input id="connection-key" data-connection="key" type="password" maxlength="1024" autocomplete="off" spellcheck="false" aria-describedby="connection-key-help">
          <button type="button" data-connection="show" aria-pressed="false">Show</button>
        </div>
        <div class="connection-actions">
          <button type="button" class="connection-authorize" data-connection="authorize" hidden>Connect with OpenRouter ↗</button>
          <a data-connection="key-link" href="#" target="_blank" rel="noopener noreferrer" hidden>Get a key ↗</a>
        </div>
        <div class="connection-actions">
          <button type="button" data-connection="check" aria-describedby="connection-check-help">Test connection</button>
          <button type="button" data-connection="save">Save keys on this device</button>
          <button type="button" data-connection="unlock" hidden>Unlock saved keys</button>
          <button type="button" data-connection="remove" hidden>Remove key</button>
          <button type="button" data-connection="forget" hidden>Forget saved keys</button>
        </div>
        <p class="connection-help" id="connection-check-help">Sends a very small reply test to this provider using one of the models you chose below. OpenRouter free models can use part of your free request limit.</p>
        <div class="connection-passphrase" data-connection="passphrase-box" hidden>
          <label for="connection-passphrase" data-connection="passphrase-label">Passphrase</label>
          <input id="connection-passphrase" data-connection="passphrase" type="password" autocomplete="off" maxlength="256">
          <div class="connection-actions">
            <button type="button" data-connection="confirm-passphrase">Continue</button>
            <button type="button" data-connection="cancel-passphrase">Cancel</button>
          </div>
        </div>
        <p class="connection-help" id="connection-key-help">Keys stay in this tab unless you save them with a passphrase. One passphrase protects every key you save.</p>
        <p class="connection-status" data-connection="status" role="status"></p>
        <ul class="connection-model-results" data-connection="model-results" aria-label="Test results" hidden></ul>
      </div>
      <div class="connection-section">
        <label for="connection-default-provider">Default model</label>
        <div class="connection-slot" data-connection="default-slot">
          <select id="connection-default-provider" data-connection="default-provider" aria-label="Default model provider"></select>
          <input id="connection-default-model" data-connection="default-model" maxlength="200" autocomplete="off" spellcheck="false" aria-label="Default model" aria-describedby="connection-model-help">
        </div>
        <p class="connection-help" id="connection-model-help">Pick from the list or type a model name. A draft uses credits on whichever provider each model belongs to.</p>
        <div class="connection-actions">
          <button type="button" data-connection="refresh">Refresh OpenRouter models</button>
          <span class="connection-status" data-connection="catalog-status" role="status"></span>
        </div>
        <details class="connection-overrides">
          <summary>Models by agent</summary>
          <p class="connection-help">An agent set to the default provider with a blank model uses the default model.</p>
          <div class="connection-agent-models" data-connection="agent-models"></div>
        </details>
      </div>
      <div data-connection="lists" hidden></div>
    </div>`;

  const field = (name) => root.querySelector(`[data-connection="${name}"]`);
  const providerSelect = field("provider");
  const keyInput = field("key");
  const baseInput = field("base");
  const status = field("status");
  const catalogStatus = field("catalog-status");
  const modelResults = field("model-results");
  const passphraseBox = field("passphrase-box");
  const passphraseInput = field("passphrase");
  const slots = new Map();
  const keys = Object.fromEntries(PROVIDER_ORDER.map((id) => [id, ""]));
  const storedModels = readStorage("localStorage", modelStorage);
  let savedRecord = readStorage("localStorage", keysStorage);
  let legacyRecord = readStorage("localStorage", legacyKeyStorage);
  let current = "openrouter";
  let customBase = "";
  let savedKeyIsOpen = false;
  let verified = false;
  let loadedCatalog = false;
  let passphraseAction = "";
  let modelCheck;
  let keyBusy = false;
  let authorizationBusy = false;

  // One suggestion list per provider; the model box points at the list for its provider.
  for (const id of PROVIDER_ORDER) {
    const list = document.createElement("datalist");
    list.id = `connection-models-${id}`;
    list.append(...options(PROVIDERS[id].models));
    field("lists").append(list);
  }

  function slotValue({ provider, input }) {
    if (provider.value === "default") return "";
    const bare = cleanModel(input.value);
    return bare ? composeModel(provider.value, bare) : "";
  }

  function modelSelections() {
    return {
      default: slotValue(slots.get("default")) || defaultModel,
      ...Object.fromEntries(stages.map(({ id }) => [id, slotValue(slots.get(id))])),
    };
  }

  function getModels() {
    const selections = modelSelections();
    for (const { id } of stages) selections[id] ||= selections.default;
    return selections;
  }

  function persistModels() {
    try {
      localStorage.setItem(modelStorage, JSON.stringify(modelSelections()));
    } catch {
      catalogStatus.textContent = "This browser can use your models for this tab.";
    }
  }

  function pointSlot(slot) {
    const id = slot.provider.value;
    slot.input.hidden = id === "default";
    slot.input.setAttribute("list", `connection-models-${id}`);
    slot.input.placeholder = id === "default" ? "" : PROVIDERS[id]?.modelHint ?? "";
  }

  function buildSlot(id, name, stored, isDefault) {
    const wrap = isDefault ? field("default-slot") : document.createElement("div");
    const provider = isDefault ? field("default-provider") : document.createElement("select");
    const input = isDefault ? field("default-model") : document.createElement("input");
    const route = routeOf(stored);
    provider.replaceChildren(
      ...(isDefault ? [] : options(["default"], () => "Same as default")),
      ...options(PROVIDER_ORDER, (value) => PROVIDERS[value].name),
    );
    provider.value = stored ? route.provider : isDefault ? "openrouter" : "default";
    input.value = stored ? route.bare : isDefault ? defaultModel : "";
    if (!isDefault) {
      wrap.className = "connection-slot";
      provider.setAttribute("aria-label", `${name} provider`);
      input.maxLength = 200;
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("aria-label", `${name} model`);
      const label = document.createElement("span");
      label.className = "connection-slot-name";
      label.textContent = name;
      const group = document.createElement("div");
      group.className = "connection-slot-pair";
      group.append(provider, input);
      wrap.append(label, group);
      field("agent-models").append(wrap);
    }
    const slot = { provider, input };
    slots.set(id, slot);
    pointSlot(slot);
    provider.addEventListener("change", () => {
      pointSlot(slot);
      const value = provider.value;
      input.value = value === "default" ? "" : PROVIDERS[value].models[0] ?? "";
      clearResults("Model settings changed. Test the connection again to see results.");
      persistModels();
    });
    input.addEventListener("input", () => clearResults("Model settings changed. Test the connection again to see results."));
    input.addEventListener("change", () => {
      input.value = cleanModel(input.value) || (isDefault ? PROVIDERS[provider.value].models[0] ?? "" : "");
      persistModels();
    });
  }

  buildSlot("default", "Default", cleanModel(storedModels?.default) || defaultModel, true);
  for (const stage of stages) buildSlot(stage.id, stage.name, cleanModel(storedModels?.[stage.id]), false);
  current = routeOf(getModels().default).provider;

  function clearResults(message) {
    if (!modelResults.hidden || modelCheck) {
      clearModelCheck();
      status.textContent = message;
      updateKeyControls();
    }
  }

  function getKey() {
    return keys.openrouter;
  }

  function getProviders() {
    return Object.fromEntries(PROVIDER_ORDER.filter((id) => keys[id])
      .map((id) => [id, id === "custom" ? { key: keys[id], base: cleanBase(customBase) } : { key: keys[id] }]));
  }

  function storeCurrent() {
    keys[current] = keyInput.value.trim();
    if (current === "custom") customBase = baseInput.value.trim();
  }

  function renderProvider() {
    const meta = PROVIDERS[current];
    providerSelect.replaceChildren(...PROVIDER_ORDER.map((id) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = PROVIDERS[id].name + (keys[id] ? " ✓" : "");
      return option;
    }));
    providerSelect.value = current;
    field("provider-note").textContent = meta.note;
    keyInput.placeholder = meta.keyHint;
    keyInput.value = keys[current];
    field("base-box").hidden = current !== "custom";
    baseInput.value = customBase;
    const link = field("key-link");
    link.hidden = !meta.keyUrl;
    if (meta.keyUrl) link.href = meta.keyUrl;
    field("authorize").hidden = current !== "openrouter";
  }

  providerSelect.addEventListener("change", () => {
    storeCurrent();
    current = providerSelect.value;
    clearPassphrase();
    clearModelCheck();
    status.textContent = "";
    renderProvider();
    updateKeyControls();
  });

  field("show").addEventListener("click", () => {
    const show = keyInput.type === "password";
    keyInput.type = show ? "text" : "password";
    field("show").textContent = show ? "Hide" : "Show";
    field("show").setAttribute("aria-pressed", String(show));
  });

  function updateKeyControls() {
    const typed = keyInput.value.trim();
    const anyKey = Boolean(typed || PROVIDER_ORDER.some((id) => id !== current && keys[id]));
    const hasSaved = Boolean(validSavedKey(savedRecord) || validSavedKey(legacyRecord));
    const busy = authorizationBusy || keyBusy;
    keyInput.disabled = busy;
    baseInput.disabled = busy;
    providerSelect.disabled = busy;
    field("save").disabled = busy || !anyKey || savedKeyIsOpen;
    field("unlock").disabled = busy;
    field("unlock").hidden = !hasSaved || savedKeyIsOpen;
    field("remove").hidden = !typed;
    field("remove").disabled = busy;
    field("forget").hidden = !hasSaved;
    field("forget").disabled = busy;
    field("authorize").disabled = busy;
    field("check").disabled = busy || !typed || Boolean(modelCheck);
    for (const option of providerSelect.options) {
      const id = option.value;
      const has = id === current ? Boolean(typed) : Boolean(keys[id]);
      option.textContent = PROVIDERS[id].name + (has ? " ✓" : "");
    }
    storeCurrent();
    onChange({
      connected: PROVIDER_ORDER.some((id) => keys[id]), verified,
      providers: PROVIDER_ORDER.filter((id) => keys[id]).map((id) => PROVIDERS[id].name),
    });
  }

  function keyChanged({ accepted = false, fromSaved = false } = {}) {
    clearModelCheck();
    verified = accepted;
    savedKeyIsOpen = fromSaved;
    updateKeyControls();
  }

  function clearModelCheck() {
    modelCheck?.abort();
    modelCheck = undefined;
    modelResults.hidden = true;
    modelResults.replaceChildren();
  }

  function clearPassphrase() {
    passphraseAction = "";
    passphraseInput.value = "";
    passphraseBox.hidden = true;
  }

  function showPassphrase(action) {
    passphraseAction = action;
    passphraseInput.value = "";
    field("passphrase-label").textContent = action === "save"
      ? "Set a passphrase of at least 10 characters" : "Saved keys passphrase";
    field("confirm-passphrase").textContent = action === "save" ? "Save encrypted keys" : "Unlock keys";
    passphraseBox.hidden = false;
    passphraseInput.focus();
  }

  async function applyPassphrase() {
    const action = passphraseAction;
    const passphrase = passphraseInput.value;
    if (!action || keyBusy) return;
    if (!passphrase || (action === "save" && passphrase.length < 10)) {
      status.textContent = action === "save" ? "Use at least 10 characters for your passphrase." : "Enter your saved keys passphrase.";
      return;
    }
    keyBusy = true;
    updateKeyControls();
    field("confirm-passphrase").disabled = true;
    field("cancel-passphrase").disabled = true;
    try {
      if (action === "save") {
        storeCurrent();
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const secret = await encryptionKey(passphrase, salt);
        const plain = JSON.stringify({ keys: Object.fromEntries(PROVIDER_ORDER.filter((id) => keys[id]).map((id) => [id, keys[id]])), customBase });
        const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, secret, encoder.encode(plain));
        const record = { salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(data)) };
        localStorage.setItem(keysStorage, JSON.stringify(record));
        localStorage.removeItem(legacyKeyStorage);
        savedRecord = record;
        legacyRecord = null;
        savedKeyIsOpen = true;
        status.textContent = "Encrypted keys saved. Use your passphrase to unlock them next time.";
      } else {
        // A saved record from before several providers existed held only the OpenRouter key.
        if (validSavedKey(savedRecord)) {
          const saved = JSON.parse(await openRecord(savedRecord, passphrase));
          for (const id of PROVIDER_ORDER) if (typeof saved.keys?.[id] === "string") keys[id] = saved.keys[id];
          if (typeof saved.customBase === "string") customBase = saved.customBase;
        } else {
          keys.openrouter = await openRecord(legacyRecord, passphrase);
        }
        renderProvider();
        keyChanged({ fromSaved: true });
        status.textContent = "Saved keys unlocked for this tab.";
      }
      clearPassphrase();
    } catch {
      status.textContent = action === "save"
        ? "Couldn’t save the keys in this browser. You can keep using them in this tab."
        : "Couldn’t unlock the saved keys with that passphrase.";
    } finally {
      keyBusy = false;
      field("confirm-passphrase").disabled = false;
      field("cancel-passphrase").disabled = false;
      updateKeyControls();
    }
  }

  async function loadCatalog() {
    const refresh = field("refresh");
    if (refresh.disabled) return;
    refresh.disabled = true;
    catalogStatus.textContent = "Loading models…";
    try {
      const response = await request("models");
      if (!response.ok) throw new Error("Catalog unavailable");
      const { data } = await response.json();
      const ids = new Set(PROVIDERS.openrouter.models);
      for (const model of data) {
        const id = cleanModel(model.id);
        if (id) ids.add(id);
      }
      if (ids.size <= PROVIDERS.openrouter.models.length) throw new Error("Catalog empty");
      document.getElementById("connection-models-openrouter")?.replaceChildren(...options([...ids]));
      loadedCatalog = true;
      catalogStatus.textContent = `${ids.size} OpenRouter models available`;
    } catch {
      catalogStatus.textContent = loadedCatalog ? "Refresh failed. The previous list is available." : "The OpenRouter list is unavailable. You can still enter a model ID.";
    } finally {
      refresh.disabled = false;
    }
  }

  function open() {
    if (!root.open) root.showModal();
    if (!loadedCatalog) void loadCatalog();
  }

  function addResult(title, detail) {
    const row = document.createElement("li");
    const name = document.createElement("strong");
    const where = document.createElement("span");
    const outcome = document.createElement("span");
    name.textContent = title;
    where.textContent = detail;
    outcome.textContent = "Checking…";
    row.append(name, where, outcome);
    modelResults.append(row);
    return outcome;
  }

  async function checkConnection() {
    storeCurrent();
    const key = keys[current];
    if (!key || modelCheck) return;
    clearModelCheck();
    const check = new AbortController();
    modelCheck = check;
    const { signal } = check;
    const meta = PROVIDERS[current];
    const selections = getModels();
    // Test the models this provider will actually run, or its first suggestion when none is assigned.
    const assigned = new Map();
    for (const { id, name } of stages) {
      const model = selections[id];
      if (routeOf(model).provider !== current) continue;
      if (!assigned.has(model)) assigned.set(model, []);
      assigned.get(model).push(name);
    }
    if (!assigned.size && meta.models[0]) assigned.set(composeModel(current, meta.models[0]), ["Suggested model"]);
    const base = current === "custom" ? cleanBase(customBase) : "";
    if (current === "custom" && !base) {
      status.textContent = "Enter a service address that starts with https://.";
      modelCheck = undefined;
      updateKeyControls();
      return;
    }
    updateKeyControls();

    if (current === "openrouter") {
      status.textContent = "Checking your OpenRouter key…";
      try {
        await verifyKey(key, signal);
        signal.throwIfAborted();
      } catch (error) {
        if (signal.aborted) return;
        verified = false;
        status.textContent = error.message;
        modelCheck = undefined;
        updateKeyControls();
        return;
      }
      verified = true;
    }
    status.textContent = `Testing ${meta.name}…`;
    modelResults.hidden = false;
    const accountModels = current === "openrouter" && [...assigned.keys()].some((model) => !isFreeModel(model))
      ? availableModels(key, signal) : Promise.resolve(null);

    const states = await Promise.all([...assigned].map(async ([model, agents]) => {
      const outcome = addResult(routeOf(model).bare, agents.join(", "));
      let result;
      try {
        if (current === "openrouter") {
          result = await checkOpenRouterModel(key, model, accountModels, signal);
        } else {
          await testProvider({ model, key, base, signal });
          result = { state: "ready", text: "Replied to a short test." };
        }
      } catch (error) {
        const text = error.name === "TimeoutError" ? `${meta.name} did not reply in time. Try testing again.`
          : error.name === "TypeError" ? `Couldn’t reach ${meta.name} from this browser.` : error.message;
        result = { state: "warning", text };
      }
      if (!signal.aborted) {
        outcome.dataset.state = result.state;
        outcome.textContent = result.text;
      }
      return result.state;
    }));
    if (signal.aborted) return;
    const warnings = states.filter((state) => state === "warning").length;
    status.textContent = warnings
      ? `${warnings} ${warnings === 1 ? "model needs" : "models need"} attention.`
      : `${meta.name} is connected.`;
    modelCheck = undefined;
    updateKeyControls();
  }

  async function authorize() {
    authorizationBusy = true;
    updateKeyControls();
    try {
      const callback = new URL(window.location.pathname, window.location.origin);
      if (callback.origin !== window.location.origin || !window.isSecureContext) {
        throw new Error("Use HTTPS or localhost");
      }
      const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
      const state = encode(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
      const authorization = new URL("/auth", router);
      callback.searchParams.set(authMarker, "1");
      authorization.search = new URLSearchParams({
        callback_url: callback.href,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        key_label: "CrypticGen",
      });
      sessionStorage.setItem(authorizationStorage, JSON.stringify({ verifier, state, started: Date.now() }));
      window.location.assign(authorization.href);
    } catch {
      authorizationBusy = false;
      updateKeyControls();
      status.textContent = "Couldn’t open OpenRouter authorization here. Paste a key or try again from the site over HTTPS.";
    }
  }

  async function finishAuthorization() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(authMarker)) return;
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const pending = readStorage("sessionStorage", authorizationStorage);
    current = "openrouter";
    renderProvider();
    try {
      sessionStorage.removeItem(authorizationStorage);
      for (const name of [authMarker, "code", "state", "error", "error_description"]) url.searchParams.delete(name);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      open();
      status.textContent = "Couldn’t finish OpenRouter authorization in this browser. Paste your key to connect.";
      return;
    }
    open();
    const age = Date.now() - pending?.started;
    if (!code && pending) {
      status.textContent = "OpenRouter authorization was canceled. You can reconnect or paste a key.";
      return;
    }
    if (!code || !state || state !== pending?.state || !/^[A-Za-z0-9_-]{43}$/.test(pending.verifier)
      || !Number.isFinite(age) || age < 0 || age > 10 * 60 * 1000) {
      status.textContent = "OpenRouter authorization expired or came from a different tab. Connect again or paste a key.";
      return;
    }
    authorizationBusy = true;
    updateKeyControls();
    status.textContent = "Finishing OpenRouter connection…";
    try {
      const response = await request("auth/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, code_verifier: pending.verifier, code_challenge_method: "S256" }),
      });
      if (!response.ok) throw new Error("Authorization failed");
      const { key } = await response.json();
      if (typeof key !== "string" || !/^sk-or-[A-Za-z0-9_-]{8,500}$/.test(key)) throw new Error("Unexpected credential format");
      keyInput.value = key;
      keyChanged({ accepted: true });
      status.textContent = "OpenRouter connected for this tab.";
    } catch {
      status.textContent = "Couldn’t finish OpenRouter authorization. Connect again or paste a key.";
    } finally {
      authorizationBusy = false;
      updateKeyControls();
    }
  }

  trigger.addEventListener("click", open);
  field("close").addEventListener("click", () => root.close());
  root.addEventListener("close", clearPassphrase);
  for (const input of [keyInput, baseInput]) {
    input.addEventListener("input", () => {
      clearPassphrase();
      keyChanged();
      status.textContent = keyInput.value.trim() ? `${PROVIDERS[current].name} key available for this tab.` : "";
    });
  }
  field("check").addEventListener("click", checkConnection);
  field("authorize").addEventListener("click", authorize);
  field("refresh").addEventListener("click", loadCatalog);
  field("save").addEventListener("click", () => showPassphrase("save"));
  field("unlock").addEventListener("click", () => showPassphrase("unlock"));
  field("cancel-passphrase").addEventListener("click", clearPassphrase);
  field("confirm-passphrase").addEventListener("click", applyPassphrase);
  passphraseInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void applyPassphrase();
    }
  });
  field("remove").addEventListener("click", () => {
    keyInput.value = "";
    keys[current] = "";
    keyChanged();
    status.textContent = `${PROVIDERS[current].name} key removed from this tab. Save again to update the saved copy.`;
  });
  field("forget").addEventListener("click", () => {
    try {
      localStorage.removeItem(keysStorage);
      localStorage.removeItem(legacyKeyStorage);
      savedRecord = null;
      legacyRecord = null;
      for (const id of PROVIDER_ORDER) keys[id] = "";
      customBase = "";
      renderProvider();
      keyChanged();
      clearPassphrase();
      status.textContent = "Keys removed from this browser.";
    } catch {
      status.textContent = "Couldn’t remove the saved keys from this browser.";
    }
  });

  renderProvider();
  if (validSavedKey(savedRecord) || validSavedKey(legacyRecord)) status.textContent = "Unlock your saved keys or paste a key for this tab.";
  updateKeyControls();
  void finishAuthorization();
  return { open, getKey, getProviders, getModels };
}
