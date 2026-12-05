const eventClients = new Set();
const signalClients = new Map();
const activeScans = new Set();
const recentDetections = new Map();
const cooldownMs = 30_000;

export function isScannerRoom(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);
}

function subscribe(res, clients, onClose) {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  res.write(': connected\n\n');
  clients.add(res);
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
    onClose?.();
  });
}

function publish(clients, name, data) {
  const message = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    if (client.writableNeedDrain) client.destroy();
    else client.write(message);
  }
}

export function publishEventChange(event) {
  publish(eventClients, 'event-change', { id: event._id });
}

export function installLiveScannerRoutes(app) {
  app.get('/api/events/stream', (_req, res) => subscribe(res, eventClients));

  app.get('/api/scanner/:room/signals', (req, res) => {
    const { room } = req.params;
    const { role } = req.query;
    if (!isScannerRoom(room) || !['camera', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid scanner session.' });
    }
    const key = `${room}:${role}`;
    const clients = signalClients.get(key) ?? new Set();
    if (clients.size) {
      return res.status(409).json({ error: 'This scanner session already has a connection for that role.' });
    }
    signalClients.set(key, clients);
    subscribe(res, clients, () => {
      signalClients.delete(key);
      const otherRole = role === 'camera' ? 'viewer' : 'camera';
      publish(signalClients.get(`${room}:${otherRole}`) ?? [], 'signal', { type: 'left' });
    });
  });

  app.post('/api/scanner/:room/signals', (req, res) => {
    const { room } = req.params;
    const { type, sdp } = req.body ?? {};
    const sender = { ready: 'camera', watch: 'viewer', offer: 'camera', answer: 'viewer' };
    if (!isScannerRoom(room) || !Object.hasOwn(sender, type) ||
        (['offer', 'answer'].includes(type) && (typeof sdp !== 'string' || sdp.length > 30_000))) {
      return res.status(400).json({ error: 'Invalid scanner signal.' });
    }
    if (!signalClients.get(`${room}:${sender[type]}`)?.size) return res.sendStatus(409);
    const receiver = sender[type] === 'camera' ? 'viewer' : 'camera';
    publish(signalClients.get(`${room}:${receiver}`) ?? [], 'signal', { type, sdp });
    res.sendStatus(204);
  });
}

export function beginScannerFrame(room) {
  if (activeScans.has(room)) return false;
  activeScans.add(room);
  return true;
}

export function endScannerFrame(room) {
  activeScans.delete(room);
}

export function scannerEventKey(room, location, detections) {
  const now = Date.now();
  for (const [key, expiresAt] of recentDetections) {
    if (expiresAt <= now) recentDetections.delete(key);
  }
  const labels = [...new Set(detections.map(({ label, species }) => species || label))].sort();
  return JSON.stringify([room, location.toLowerCase(), labels]);
}

export function shouldSaveScannerEvent(key) {
  return !recentDetections.has(key);
}

export function markScannerEventSaved(key) {
  recentDetections.set(key, Date.now() + cooldownMs);
}
