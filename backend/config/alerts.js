import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ALERTS_CONFIG_PATH = path.join(__dirname, 'alerts.json');

const FALLBACK_CONFIG = {
  mockMode: true,
  triggerOnThreatLevels: ['high'],
  retry: {
    maxRetries: 3,
    initialDelayMs: 250,
    backoffFactor: 2
  },
  telegram: {
    enabled: true,
    botToken: '',
    chatId: ''
  },
  email: {
    enabled: true,
    smtpHost: '',
    smtpPort: 587,
    secure: false,
    user: '',
    pass: '',
    from: 'ecovision-alerts@sanctuary.local',
    to: ['ranger-command@sanctuary.local']
  }
};

let runtimeOverrides = {};

export function loadAlertsConfig() {
  let fileCfg = {};
  if (fs.existsSync(ALERTS_CONFIG_PATH)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(ALERTS_CONFIG_PATH, 'utf8'));
    } catch {
      fileCfg = {};
    }
  }

  const merged = {
    mockMode: runtimeOverrides.mockMode ?? (process.env.ECOVISION_ALERTS_MOCK !== undefined
      ? process.env.ECOVISION_ALERTS_MOCK !== 'false'
      : fileCfg.mockMode ?? FALLBACK_CONFIG.mockMode),
    triggerOnThreatLevels: runtimeOverrides.triggerOnThreatLevels || fileCfg.triggerOnThreatLevels || FALLBACK_CONFIG.triggerOnThreatLevels,
    retry: {
      ...FALLBACK_CONFIG.retry,
      ...(fileCfg.retry || {}),
      ...(runtimeOverrides.retry || {})
    },
    telegram: {
      ...FALLBACK_CONFIG.telegram,
      ...(fileCfg.telegram || {}),
      ...(runtimeOverrides.telegram || {}),
      botToken: runtimeOverrides.telegram?.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? fileCfg.telegram?.botToken ?? '',
      chatId: runtimeOverrides.telegram?.chatId ?? process.env.TELEGRAM_CHAT_ID ?? fileCfg.telegram?.chatId ?? ''
    },
    email: {
      ...FALLBACK_CONFIG.email,
      ...(fileCfg.email || {}),
      ...(runtimeOverrides.email || {}),
      smtpHost: runtimeOverrides.email?.smtpHost ?? process.env.SMTP_HOST ?? fileCfg.email?.smtpHost ?? '',
      smtpPort: Number(runtimeOverrides.email?.smtpPort ?? process.env.SMTP_PORT ?? fileCfg.email?.smtpPort ?? 587),
      user: runtimeOverrides.email?.user ?? process.env.SMTP_USER ?? fileCfg.email?.user ?? '',
      pass: runtimeOverrides.email?.pass ?? process.env.SMTP_PASS ?? fileCfg.email?.pass ?? '',
      from: runtimeOverrides.email?.from ?? process.env.ALERT_EMAIL_FROM ?? fileCfg.email?.from ?? FALLBACK_CONFIG.email.from,
      to: runtimeOverrides.email?.to ?? (process.env.ALERT_EMAIL_TO ? process.env.ALERT_EMAIL_TO.split(',').map((s) => s.trim()).filter(Boolean) : fileCfg.email?.to ?? FALLBACK_CONFIG.email.to)
    }
  };

  return merged;
}

export function getPublicAlertsConfig() {
  const cfg = loadAlertsConfig();
  return {
    configPath: ALERTS_CONFIG_PATH,
    mockMode: cfg.mockMode,
    triggerOnThreatLevels: cfg.triggerOnThreatLevels,
    retry: cfg.retry,
    telegram: {
      enabled: cfg.telegram.enabled,
      configured: Boolean(cfg.telegram.botToken && cfg.telegram.chatId),
      chatId: cfg.telegram.chatId ? `***${String(cfg.telegram.chatId).slice(-4)}` : ''
    },
    email: {
      enabled: cfg.email.enabled,
      configured: Boolean(cfg.email.smtpHost && cfg.email.to?.length),
      smtpHost: cfg.email.smtpHost,
      smtpPort: cfg.email.smtpPort,
      from: cfg.email.from,
      to: cfg.email.to
    }
  };
}

export function updateAlertsConfig(updates = {}) {
  if (!updates || typeof updates !== 'object') {
    throw new Error('Alerts config updates must be an object.');
  }
  if ('mockMode' in updates) {
    runtimeOverrides.mockMode = Boolean(updates.mockMode);
  }
  if (updates.retry && typeof updates.retry === 'object') {
    runtimeOverrides.retry = { ...(runtimeOverrides.retry || {}), ...updates.retry };
  }
  if (updates.telegram && typeof updates.telegram === 'object') {
    runtimeOverrides.telegram = { ...(runtimeOverrides.telegram || {}), ...updates.telegram };
  }
  if (updates.email && typeof updates.email === 'object') {
    runtimeOverrides.email = { ...(runtimeOverrides.email || {}), ...updates.email };
  }
  return getPublicAlertsConfig();
}

export function resetAlertsConfig() {
  runtimeOverrides = {};
  return getPublicAlertsConfig();
}
