import net from 'node:net';
import tls from 'node:tls';
import { loadAlertsConfig } from '../config/alerts.js';

const recentAlertHistory = [];

export function getRecentAlertLog(limit = 50) {
  return recentAlertHistory.slice(0, limit);
}

export function clearAlertLog() {
  recentAlertHistory.length = 0;
}

export function formatAlertPayload(event) {
  const person = event.detections?.find((detection) => detection.label === 'human');
  const wildlife = event.animalIdentity?.species || event.detections?.find((detection) => detection.label === 'animal')?.species;
  const identity = event.animalIdentity?.identity;
  const location = (event.location || 'Unknown location').replace(/[\r\n]+/g, ' ');
  const threat = (event.threatLevel || 'high').toUpperCase();
  const title = event.threatReasons?.[0]?.label || (person ? 'Possible intruder' : `${threat} threat`);
  const detSummary = (event.detections || [])
    .map((detection) => {
      const name = detection.label === 'human' ? 'Person' : detection.species || detection.label;
      return Number.isFinite(detection.confidence) ? `${name} (${Math.round(detection.confidence * 100)}%)` : name;
    })
    .join(', ') || 'No bounding boxes';
  const gpsStr = event.gps ? `${event.gps.lat}, ${event.gps.lng}` : 'Unknown GPS';

  const text = [
    `[ECOVISION — ${title.toUpperCase()}]`,
    ...(person ? [`A person was detected. Review the event to confirm. Priority: ${threat}.`] : []),
    `Location: ${location} (GPS: ${gpsStr})`,
    `Time: ${event.timestamp}`,
    ...(event.threatReasons || []).map(({ summary }) => summary),
    ...(wildlife ? [`Wildlife: ${wildlife}${identity ? ` [${identity}]` : ''}`] : []),
    `Detections: ${detSummary}`,
    `Event ID: ${event._id || 'pending'}`
  ].join('\n');

  return {
    subject: `EcoVision: ${title} @ ${location}`,
    text,
    html: `<pre>${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</pre>`
  };
}

export async function dispatchWithRetry(fn, {
  maxRetries = 3,
  initialDelayMs = 250,
  backoffFactor = 2,
  sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  let attempts = 0;
  let lastError = null;
  const maxAttempts = Math.max(1, Number(maxRetries) + 1);

  while (attempts < maxAttempts) {
    attempts += 1;
    try {
      const result = await fn(attempts);
      return { ok: true, attempts, result };
    } catch (err) {
      lastError = err;
      if (attempts < maxAttempts) {
        const delay = Math.round(initialDelayMs * (backoffFactor ** (attempts - 1)));
        if (delay > 0) await sleepFn(delay);
      }
    }
  }

  return {
    ok: false,
    attempts,
    error: lastError?.message || 'Unknown alert delivery error'
  };
}

export async function sendTelegramAlert(event, config = loadAlertsConfig(), { fetchImpl = fetch, sleepFn } = {}) {
  if (!config.telegram?.enabled) {
    return { channel: 'telegram', skipped: true, reason: 'disabled' };
  }

  const payload = formatAlertPayload(event);

  if (config.mockMode) {
    return {
      channel: 'telegram',
      ok: true,
      mode: 'mock',
      attempts: 1,
      preview: payload.text,
      timestamp: new Date().toISOString()
    };
  }

  if (!config.telegram.botToken || !config.telegram.chatId) {
    return {
      channel: 'telegram',
      ok: false,
      mode: 'live',
      attempts: 0,
      error: 'Missing Telegram botToken or chatId.'
    };
  }

  const url = `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`;
  const delivery = await dispatchWithRetry(
    async () => {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.telegram.chatId,
          text: payload.text
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Telegram API ${res.status}: ${body || res.statusText}`);
      }
      return res.json().catch(() => ({ ok: true }));
    },
    { ...(config.retry || {}), sleepFn }
  );

  return {
    channel: 'telegram',
    mode: 'live',
    timestamp: new Date().toISOString(),
    ...delivery
  };
}

/**
 * Lightweight zero-dependency SMTP sender for live email alerts (supports plain or TLS).
 */
export async function sendRawSmtpEmail({ smtpHost, smtpPort = 587, secure = false, user, pass, from, to, subject, text }) {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host: smtpHost, port: smtpPort, timeout: 8000 })
      : net.connect({ host: smtpHost, port: smtpPort, timeout: 8000 });

    const recipients = Array.isArray(to) ? to : [to];
    const commands = [
      `HELO ecovision.local`,
      ...(user && pass ? [`AUTH LOGIN`, Buffer.from(user).toString('base64'), Buffer.from(pass).toString('base64')] : []),
      `MAIL FROM:<${from}>`,
      ...recipients.map((r) => `RCPT TO:<${r}>`),
      `DATA`,
      `From: ${from}\r\nTo: ${recipients.join(', ')}\r\nSubject: ${subject}\r\n\r\n${text}\r\n.`,
      `QUIT`
    ];

    let step = -1;
    let buffer = '';

    socket.setEncoding('utf8');
    socket.on('error', (err) => reject(err));
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('SMTP connection timed out'));
    });

    socket.on('data', (chunk) => {
      buffer += chunk;
      if (!buffer.endsWith('\n')) return;
      const code = parseInt(buffer.slice(0, 3), 10);
      const lastLine = buffer.trim();
      buffer = '';
      if (code >= 400) {
        socket.destroy();
        reject(new Error(`SMTP error: ${lastLine}`));
        return;
      }
      step += 1;
      if (step < commands.length) {
        socket.write(`${commands[step]}\r\n`);
      } else {
        socket.end();
        resolve({ accepted: recipients, response: lastLine });
      }
    });
  });
}

export async function sendEmailAlert(event, config = loadAlertsConfig(), { transportImpl = sendRawSmtpEmail, sleepFn } = {}) {
  if (!config.email?.enabled) {
    return { channel: 'email', skipped: true, reason: 'disabled' };
  }

  const payload = formatAlertPayload(event);

  if (config.mockMode) {
    return {
      channel: 'email',
      ok: true,
      mode: 'mock',
      attempts: 1,
      to: config.email.to,
      subject: payload.subject,
      preview: payload.text,
      timestamp: new Date().toISOString()
    };
  }

  if (!config.email.smtpHost || !config.email.to?.length) {
    return {
      channel: 'email',
      ok: false,
      mode: 'live',
      attempts: 0,
      error: 'Missing SMTP host or recipient email address.'
    };
  }

  const delivery = await dispatchWithRetry(
    async () => transportImpl({
      smtpHost: config.email.smtpHost,
      smtpPort: config.email.smtpPort,
      secure: config.email.secure,
      user: config.email.user,
      pass: config.email.pass,
      from: config.email.from,
      to: config.email.to,
      subject: payload.subject,
      text: payload.text
    }),
    { ...(config.retry || {}), sleepFn }
  );

  return {
    channel: 'email',
    mode: 'live',
    to: config.email.to,
    subject: payload.subject,
    timestamp: new Date().toISOString(),
    ...delivery
  };
}

export async function dispatchThreatAlerts(event, options = {}) {
  const config = options.config || loadAlertsConfig();
  const triggerLevels = config.triggerOnThreatLevels || ['high'];

  const personDetected = event?.detections?.some(({ label }) => label === 'human');
  if (!options.force && !personDetected && !triggerLevels.includes(event?.threatLevel)) {
    return { triggered: false, reason: `threatLevel "${event?.threatLevel}" not in trigger list`, dispatches: [] };
  }

  const [telegramResult, emailResult] = await Promise.all([
    sendTelegramAlert(event, config, options),
    sendEmailAlert(event, config, options)
  ]);

  const dispatches = [telegramResult, emailResult].filter((d) => !d.skipped);
  const entry = {
    eventId: event._id || null,
    location: event.location,
    threatLevel: event.threatLevel,
    mode: config.mockMode ? 'mock' : 'live',
    timestamp: new Date().toISOString(),
    dispatches
  };

  recentAlertHistory.unshift(entry);
  if (recentAlertHistory.length > 100) recentAlertHistory.length = 100;

  if (options.store && event._id && typeof options.store.recordAlertDispatch === 'function') {
    await options.store.recordAlertDispatch(event._id, entry);
  }

  return {
    triggered: true,
    ...entry
  };
}
