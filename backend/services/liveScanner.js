import { validPolygon } from './restrictedZone.js';

const eventClients = new Set();
const signalClients = new Map();
const activeScans = new Set();
const recentDetections = new Map();
const restrictedZones = new Map();
const cooldownMs = 30_000;

export function getRestrictedZone(room) {
  return restrictedZones.get(room);
}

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
    if (client.writableEnded) continue;
    if (client.writableNeedDrain) client.destroy();
    else client.write(message);
  }
}

export function closeScannerStreams() {
  for (const clients of [eventClients, ...signalClients.values()]) {
    for (const client of clients) client.end();
  }
}

export function publishEventChange(event, { notifyIntruder = false } = {}) {
  const person = notifyIntruder && event.detections?.find(({ label }) => label === 'human');
  const reason = event.threatReasons?.[0];
  const notification = person || (notifyIntruder && reason) ? {
    id: event._id,
    intruder: true,
    preview: event.inferenceMetadata?.inferenceMode === 'sample_annotation',
    threat: event.threatLevel,
    location: event.location,
    timestamp: event.timestamp,
    mediaType: event.mediaType,
    videoTimestamp: person?.videoTimestamp,
    reason: reason?.label
  } : undefined;
  publish(eventClients, 'event-change', { id: event._id, notification });
}

export function installLiveScannerRoutes(app) {
  app.get('/api/events/stream', (_req, res) => subscribe(res, eventClients));

  app.get('/api/scanner/:room/zone', (req, res) => {
    if (!isScannerRoom(req.params.room)) return res.sendStatus(400);
    res.json({ points: getRestrictedZone(req.params.room)?.points ?? [] });
  });

  app.put('/api/scanner/:room/zone', (req, res) => {
    const { room } = req.params;
    const { points } = req.body ?? {};
    const clearing = Array.isArray(points) && points.length === 0;
    if (!isScannerRoom(room) || (!clearing && !validPolygon(points))) {
      return res.status(400).json({ error: 'Mark a polygon with 3–12 distinct points.' });
    }
    if (!points.length) restrictedZones.delete(room);
    else {
      restrictedZones.delete(room);
      restrictedZones.set(room, { points, track: null });
      if (restrictedZones.size > 256) restrictedZones.delete(restrictedZones.keys().next().value);
    }
    res.json({ points });
  });

  app.get('/api/scanner/:room/signals', (req, res) => {
    const { room } = req.params;
    const { role } = req.query;
    if (!isScannerRoom(room) || !['camera', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid scanner session.' });
    }
    const key = `${room}:${role}`;
    const otherRole = role === 'camera' ? 'viewer' : 'camera';
    const otherKey = `${room}:${otherRole}`;
    const previous = signalClients.get(key);
    if (role === 'camera' && getRestrictedZone(room)) getRestrictedZone(room).track = null;
    const clients = new Set();
    signalClients.set(key, clients);
    if (previous?.size) {
      publish(signalClients.get(otherKey) ?? [], 'signal', { type: 'left' });
      publish(previous, 'signal', { type: 'replaced' });
      for (const client of previous) client.end();
    }
    subscribe(res, clients, () => {
      if (signalClients.get(key) !== clients) return;
      signalClients.delete(key);
      publish(signalClients.get(otherKey) ?? [], 'signal', { type: 'left' });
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
  const labels = [...new Set(detections.map(({ label, species }) => species || label))].sort();
  return JSON.stringify([room, location.toLowerCase(), labels]);
}

function sameLocation(first, second) {
  if (!first || !second) return !first && !second;
  if (first.source !== 'device_gps' && second.source !== 'device_gps') {
    return first.lat === second.lat && first.lng === second.lng;
  }
  const longitudeDelta = ((first.lng - second.lng + 540) % 360) - 180;
  const scaledLongitude = longitudeDelta * Math.cos((first.lat + second.lat) * Math.PI / 360);
  return Math.hypot(first.lat - second.lat, scaledLongitude) * 111195 <= 25;
}

export function shouldSaveScannerEvent(key, gps) {
  const now = Date.now();
  for (const [savedKey, entries] of recentDetections) {
    const current = entries.filter(({ expiresAt }) => expiresAt > now);
    if (current.length) recentDetections.set(savedKey, current);
    else recentDetections.delete(savedKey);
  }
  return !(recentDetections.get(key) ?? []).some(({ coordinates }) => sameLocation(coordinates, gps));
}

export function markScannerEventSaved(key, coordinates) {
  const entries = recentDetections.get(key) ?? [];
  entries.push({ coordinates, expiresAt: Date.now() + cooldownMs });
  recentDetections.set(key, entries);
}
