// Providers a model can run on. The model ID picks the route: OpenRouter IDs are used as written,
// and every other provider has a prefix (relayai/, gemini/, claude/, custom/) that the studio adds
// from the provider menu and the engine strips before sending.

export const RELAY_CHAT_URL = 'https://ru.cheapvibecode.ru/v1/chat/completions';

// Model IDs the relay offers (as listed in the sibling ParadoxTrader project). Any other
// relayai/<name> is still sent as typed; the connection check only warns about it.
export const RELAY_MODELS = [
  'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra',
  'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna',
  'claude-fable-5-2', 'claude-fable-5-1', 'claude-fable-5', 'claude-opus-5-5', 'claude-opus-5',
  'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6', 'claude-sonnet-5-5', 'claude-sonnet-5',
  'claude-sonnet-4-6', 'claude-haiku-5-5', 'claude-haiku-4-5',
  'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-3.1-pro',
  'glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'grok-4.7', 'grok-4.6', 'grok-4.5', 'composer-2.5-fast',
  'qwen3.8-max', 'qwen3.8-flash', 'kimi-k3.1-pro', 'kimi-k3', 'kimi-k2.8-preview', 'hy4', 'hy4-flash',
  'deepseek-v4-pro-0813', 'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017-abliterated',
  'deepseek-v4-flash-0731', 'nemotron-3-ultra', 'nemotron-3.5-super-vl', 'nemotron-3.5-lightning',
  'minimax-m4', 'minimax-m3.1-flash', 'step-5', 'mimo-v2.6-pro', 'mimo-v2.6-flash', 'muse-ember',
];


// kind: the request format. base: the API root. prefix: what the model ID starts with.
export const PROVIDERS = {
  openrouter: {
    name: 'OpenRouter', kind: 'openai', prefix: '', base: 'https://openrouter.ai/api/v1',
    keyHint: 'sk-or-v1-…', keyUrl: 'https://openrouter.ai/keys', modelHint: 'e.g. openrouter/free',
    models: ['openrouter/free', 'google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite', 'anthropic/claude-haiku-4.5', 'deepseek/deepseek-chat-v3.1'],
    note: 'Billed on your OpenRouter credit. Free models are included.',
  },
  relayai: {
    name: 'Relay AI', kind: 'openai', prefix: 'relayai/', base: 'https://ru.cheapvibecode.ru/v1',
    keyHint: 'Key from your Relay AI dashboard', modelHint: 'Model name from your Relay AI dashboard', models: RELAY_MODELS,
    note: 'Billed on your Relay AI allowance, which only its own dashboard shows.',
  },
  gemini: {
    name: 'Google Gemini', kind: 'openai', prefix: 'gemini/', base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyHint: 'AI Studio key (AIza…)', keyUrl: 'https://aistudio.google.com/apikey', modelHint: 'e.g. gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    note: 'Uses your Google AI Studio key. The free tier works.',
  },
  claude: {
    name: 'Claude', kind: 'anthropic', prefix: 'claude/', base: 'https://api.anthropic.com/v1',
    keyHint: 'Anthropic API key (sk-ant-…)', keyUrl: 'https://console.anthropic.com/settings/keys', modelHint: 'e.g. claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    note: 'Needs an Anthropic API key. A Claude chat subscription does not include one.',
  },
  custom: {
    name: 'Other (OpenAI-compatible)', kind: 'openai', prefix: 'custom/', base: '',
    keyHint: 'API key', modelHint: 'Model name', models: [],
    note: 'Any service that follows the OpenAI chat format and allows browser requests, such as OpenAI or Groq. The test says if a service blocks browsers.',
  },
};
export const PROVIDER_ORDER = ['relayai', 'openrouter', 'gemini', 'claude', 'custom'];

// Which provider a model ID belongs to, and the name that provider knows it by.
export function routeOf(model) {
  for (const id of PROVIDER_ORDER) {
    const { prefix } = PROVIDERS[id];
    if (prefix && typeof model === 'string' && model.startsWith(prefix)) return { provider: id, bare: model.slice(prefix.length) };
  }
  return { provider: 'openrouter', bare: model };
}

export const composeModel = (provider, bare) => PROVIDERS[provider].prefix + bare;
export const isRelayModel = (model) => routeOf(model).provider === 'relayai';
export const bareRelayModel = (model) => routeOf(model).bare;

// A custom base must be an https address with a real host. Plain http is allowed only for localhost.
export function cleanBase(value) {
  const text = typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
  let url;
  try { url = new URL(text); } catch { return ''; }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  const allowed = url.protocol === 'https:' || (local && url.protocol === 'http:');
  if (!allowed || !url.hostname || url.username || url.password || url.search || url.hash || /^https?:\/\/\//.test(text)) return '';
  return text;
}
