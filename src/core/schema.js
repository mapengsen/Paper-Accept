/**
 * Paper Accept — Domain constants, editorial stages, defaults, and allowlists.
 */

export const STORAGE_KEYS = Object.freeze({
  MANUSCRIPTS: 'ap_manuscripts_v1',
  SNAPP_LEGACY_ARTIFACTS: 'ap_snapp_legacy_artifacts_v1',
  PORTAL_ACCOUNTS: 'ap_portal_accounts_v1',
  CUSTOM_WATCHES: 'ap_custom_watches_v1',
  DIRECT_TRACKERS: 'ap_direct_trackers_v1',
  PREFERENCES: 'ap_preferences_v1',
  SYNC_STATE: 'ap_sync_state_v1',
  SYNC_LOG: 'ap_sync_log_v1',
  LLM_PROFILES: 'ap_llm_profiles_v1',
  ADVISOR_HISTORY: 'ap_advisor_history_v1',
  VENUE_WISHLIST: 'ap_venue_wishlist_v1',
  UNREAD_CHANGES: 'ap_unread_changes_v1',
  ONBOARDING_SEEN: 'ap_onboarding_seen_v1',
});

export const ALARM_NAMES = Object.freeze({
  PERIODIC_SYNC: 'ap-periodic-sync',
});

/**
 * Canonical editorial workflow stages in logical progression order.
 */
export const EDITORIAL_STAGES = Object.freeze({
  DRAFT: 'draft',
  PROCESSING: 'processing',
  ON_HOLD: 'on_hold',
  QUEUED: 'queued',
  SUBMITTED: 'submitted',
  PREPRINT: 'preprint',
  EDITORIAL: 'editorial',
  CONSIDERATION: 'consideration',
  REVIEW: 'review',
  DECISION: 'decision',
  REVISION: 'revision',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
  UNKNOWN: 'unknown',
});

export const TERMINAL_STAGES = new Set([
  EDITORIAL_STAGES.ACCEPTED,
  EDITORIAL_STAGES.REJECTED,
  EDITORIAL_STAGES.WITHDRAWN,
]);

export const STAGE_ORDER = Object.freeze([
  EDITORIAL_STAGES.REVISION,
  EDITORIAL_STAGES.DECISION,
  EDITORIAL_STAGES.REVIEW,
  EDITORIAL_STAGES.CONSIDERATION,
  EDITORIAL_STAGES.EDITORIAL,
  EDITORIAL_STAGES.ON_HOLD,
  EDITORIAL_STAGES.DRAFT,
  EDITORIAL_STAGES.SUBMITTED,
  EDITORIAL_STAGES.PROCESSING,
  EDITORIAL_STAGES.QUEUED,
  EDITORIAL_STAGES.PREPRINT,
  EDITORIAL_STAGES.UNKNOWN,
  EDITORIAL_STAGES.ACCEPTED,
  EDITORIAL_STAGES.REJECTED,
  EDITORIAL_STAGES.WITHDRAWN,
]);

export const DEFAULT_PREFERENCES = Object.freeze({
  language: 'auto', // 'auto' | 'zh-CN' | 'en'
  theme: 'system', // 'system' | 'light' | 'dark'
  pollIntervalHours: 24, // 0 (manual) | 1 | 4 | 12 | 24
  notificationsEnabled: true,
  recentAlertWindowDays: 30,
  scholarOneCooldownMinutes: 10,
  dashboardGroupBy: 'journal', // 'journal' | 'stage'
  showArchived: false,
});

/**
 * Strict domain allowlist: credentials for a portal may ONLY be sent to its
 * verified authentication origins.
 */
export const PORTAL_CREDENTIAL_ORIGINS = Object.freeze({
  scholarone: [
    /^https:\/\/[a-z0-9-]+\.manuscriptcentral\.com$/i,
    /^https:\/\/orcid\.org$/i,
  ],
  ieee_rex: [
    /^https:\/\/ieee\.submission\.researchexchange\.com$/i,
    /^https:\/\/ieee-rex\.scienceconnect\.io$/i,
    /^https:\/\/www\.ieee\.org$/i,
    /^https:\/\/services10\.ieee\.org$/i,
  ],
  papercept: [
    /^https:\/\/[a-z0-9-]+\.papercept\.net$/i,
  ],
  paperplaza: [
    /^https:\/\/[a-z0-9-]+\.paperplaza\.net$/i,
    /^https:\/\/ifac-sms\.org$/i,
  ],
  tcct: [
    /^https:\/\/cms\.amss\.ac\.cn$/i,
  ],
  editorial_manager: [
    /^https:\/\/[a-z0-9-]+\.editorialmanager\.com$/i,
  ],
  springer_snapp: [
    /^https:\/\/[a-z0-9-]+\.springernature\.com$/i,
    /^https:\/\/[a-z0-9-]+\.nature\.com$/i,
  ],
  mdpi: [
    /^https:\/\/susy\.mdpi\.com$/i,
    /^https:\/\/auth\.mdpi\.com$/i,
  ],
  wiley: [
    /^https:\/\/authors\.wiley\.com$/i,
    /^https:\/\/wiley\.scienceconnect\.io$/i,
  ],
  aip: [
    /^https:\/\/[a-z0-9-]+\.peerx-press\.org$/i,
  ],
  siam: [
    /^https:\/\/[a-z0-9-]+\.siam\.org$/i,
  ],
  agu: [
    /^https:\/\/[a-z0-9-]+\.msubmit\.net$/i,
  ],
});

/**
 * Built-in LLM provider presets for the AI Venue Advisor & Guidelines Extractor.
 */
export const LLM_PROVIDER_PRESETS = Object.freeze([
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    suggestedModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow (硅基流动)',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    suggestedModels: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    docsUrl: 'https://cloud.siliconflow.cn/account/ak',
  },
  {
    id: 'dashscope',
    label: 'Alibaba Qwen (通义千问)',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    suggestedModels: ['qwen-max', 'qwen-plus', 'qwen-turbo'],
    docsUrl: 'https://bailian.console.aliyun.com/',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    suggestedModels: ['moonshot-v1-8k', 'moonshot-v1-32k'],
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
  },
  {
    id: 'zhipu',
    label: 'Zhipu GLM (智谱)',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    suggestedModels: ['glm-4-plus', 'glm-4-flash'],
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'deepseek/deepseek-chat'],
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-Compatible / Ollama',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
    suggestedModels: ['qwen2.5:14b', 'llama3.1:8b'],
    docsUrl: '',
  },
]);

export function makeId(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}_${rand}`;
}

export function normalizeTitleFingerprint(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212-]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeJournalKey(journal) {
  return String(journal || '')
    .toLowerCase()
    .replace(/\b(the|journal of|transactions on)\b/g, (m) => m)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
