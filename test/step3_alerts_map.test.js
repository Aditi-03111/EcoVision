import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  resolveLocationGps,
  validateGpsCoordinates,
  getTimeOfDayBucket,
  sortEventsForTriage
} from '../backend/config/locations.js';
import {
  getPublicAlertsConfig,
  updateAlertsConfig,
  resetAlertsConfig
} from '../backend/config/alerts.js';
import {
  dispatchWithRetry,
  sendTelegramAlert,
  sendEmailAlert,
  dispatchThreatAlerts,
  clearAlertLog
} from '../backend/services/alerting.js';
import { createJsonStore } from '../backend/db/store.js';

describe('Step 3: Alerting, Retry Handling, GPS Metadata & Triage Sorting', () => {
  test('resolveLocationGps resolves registry sectors, explicit coords, and rejects invalid GPS', () => {
    const sectorGps = resolveLocationGps('East Gate Camera 02');
    assert.equal(sectorGps.source, 'sector_registry');
    assert.equal(typeof sectorGps.lat, 'number');
    assert.equal(typeof sectorGps.lng, 'number');

    const explicit = resolveLocationGps('Custom Ridge', '29.51234', '78.80123');
    assert.equal(explicit.source, 'explicit');
    assert.equal(explicit.lat, 29.51234);
    assert.equal(explicit.lng, 78.80123);

    assert.throws(() => validateGpsCoordinates(95, 78), /Invalid latitude/);
    assert.throws(() => validateGpsCoordinates(29, -190), /Invalid longitude/);
    assert.throws(() => resolveLocationGps('Cam 1', '29.5', null), /Both lat and lng/);
    assert.deepEqual(resolveLocationGps('Phone GPS', '12.971598', '77.594566', { source: 'device_gps', accuracy: '8.5' }), {
      lat: 12.971598, lng: 77.594566, sector: 'Phone GPS', source: 'device_gps', accuracy: 9
    });
    assert.equal(resolveLocationGps('Live phone scan', undefined, undefined, { source: 'unavailable' }), null);
    assert.throws(() => resolveLocationGps('Phone GPS', '12.9', '77.5', { source: 'device_gps', accuracy: '-2' }), /accuracy/);
  });

  test('getTimeOfDayBucket and sortEventsForTriage prioritize threat level then recency', () => {
    assert.equal(getTimeOfDayBucket('2026-10-01T06:30:00.000Z'), 'dawn');
    assert.equal(getTimeOfDayBucket('2026-10-01T12:30:00.000Z'), 'day');
    assert.equal(getTimeOfDayBucket('2026-10-01T18:30:00.000Z'), 'dusk');
    assert.equal(getTimeOfDayBucket('2026-10-01T23:30:00.000Z'), 'night');

    const sorted = sortEventsForTriage([
      { _id: '1', threatLevel: 'low', triageStatus: 'open', timestamp: '2026-10-05T10:00:00.000Z' },
      { _id: '2', threatLevel: 'high', triageStatus: 'open', timestamp: '2026-10-01T10:00:00.000Z' },
      { _id: '3', threatLevel: 'high', triageStatus: 'open', timestamp: '2026-10-04T10:00:00.000Z' },
      { _id: '4', threatLevel: 'medium', triageStatus: 'open', timestamp: '2026-10-06T10:00:00.000Z' },
      { _id: '5', threatLevel: 'high', triageStatus: 'resolved', timestamp: '2026-10-07T10:00:00.000Z' }
    ]);

    assert.deepEqual(
      sorted.map((e) => e._id),
      ['3', '2', '5', '4', '1']
    );
  });

  test('dispatchWithRetry retries transient failures and reports exhaustion', async () => {
    let calls = 0;
    const recovered = await dispatchWithRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('Temporary 503');
        return { sent: true };
      },
      { maxRetries: 3, initialDelayMs: 0, sleepFn: async () => {} }
    );
    assert.equal(recovered.ok, true);
    assert.equal(recovered.attempts, 3);

    const failed = await dispatchWithRetry(
      async () => {
        throw new Error('Permanent outage');
      },
      { maxRetries: 2, initialDelayMs: 0, sleepFn: async () => {} }
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.attempts, 3);
    assert.match(failed.error, /Permanent outage/);
  });

  test('sendTelegramAlert & sendEmailAlert support mock mode and live mode retries', async () => {
    const sampleEvent = {
      _id: 'evt-high-1',
      location: 'East Gate Camera 02',
      gps: { lat: 29.5412, lng: 78.7985 },
      timestamp: '2026-10-12T22:15:00.000Z',
      threatLevel: 'high',
      animalIdentity: { identity: 'TGR-014', species: 'Tiger' },
      detections: [{ label: 'human', species: 'Homo sapiens', confidence: 0.91 }]
    };

    // Mock mode
    const mockCfg = {
      mockMode: true,
      triggerOnThreatLevels: ['high'],
      retry: { maxRetries: 2, initialDelayMs: 0 },
      telegram: { enabled: true },
      email: { enabled: true, to: ['ranger@sanctuary.local'] }
    };
    const tgMock = await sendTelegramAlert(sampleEvent, mockCfg);
    const emMock = await sendEmailAlert(sampleEvent, mockCfg);
    assert.equal(tgMock.ok, true);
    assert.equal(tgMock.mode, 'mock');
    assert.equal(emMock.ok, true);
    assert.equal(emMock.mode, 'mock');

    // Live mode with transient failure then success
    let tgAttempts = 0;
    let emAttempts = 0;
    const liveCfg = {
      mockMode: false,
      triggerOnThreatLevels: ['high'],
      retry: { maxRetries: 2, initialDelayMs: 0 },
      telegram: { enabled: true, botToken: 'test-token', chatId: '12345' },
      email: { enabled: true, smtpHost: 'smtp.test', smtpPort: 587, from: 'a@b.c', to: ['r@b.c'] }
    };
    const tgLive = await sendTelegramAlert(sampleEvent, liveCfg, {
      sleepFn: async () => {},
      fetchImpl: async () => {
        tgAttempts += 1;
        if (tgAttempts === 1) return { ok: false, status: 502, statusText: 'Bad Gateway', text: async () => 'err' };
        return { ok: true, json: async () => ({ ok: true }) };
      }
    });
    assert.equal(tgLive.ok, true);
    assert.equal(tgLive.mode, 'live');
    assert.equal(tgLive.attempts, 2);

    const emLive = await sendEmailAlert(sampleEvent, liveCfg, {
      sleepFn: async () => {},
      transportImpl: async () => {
        emAttempts += 1;
        if (emAttempts === 1) throw new Error('SMTP busy');
        return { accepted: ['r@b.c'] };
      }
    });
    assert.equal(emLive.ok, true);
    assert.equal(emLive.mode, 'live');
    assert.equal(emLive.attempts, 2);
  });

  test('alerts for a person at medium threat and saves the dispatch audit', async () => {
    clearAlertLog();
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ecovision-alerts-'));
    try {
      const store = await createJsonStore(tmpDir);
      const lowEvent = await store.createEvent({
        imagePath: '/uploads/low.jpg',
        originalName: 'low.jpg',
        location: 'North Waterhole 04',
        timestamp: '2026-10-12T10:00:00.000Z',
        threatLevel: 'low',
        detections: []
      });
      const skipped = await dispatchThreatAlerts(lowEvent, { store });
      assert.equal(skipped.triggered, false);

      const mediumEvent = await store.createEvent({
        imagePath: '/uploads/medium.jpg',
        originalName: 'medium.jpg',
        location: 'East Gate Camera 02',
        timestamp: '2026-10-12T18:00:00.000Z',
        threatLevel: 'medium',
        detections: [{ id: 'human-1', label: 'human', species: 'Homo sapiens', confidence: 0.92, bbox: { x: 10, y: 15, width: 30, height: 40 } }]
      });
      const intruder = await dispatchThreatAlerts(mediumEvent, { store });
      assert.equal(intruder.triggered, true);
      assert.equal(intruder.dispatches.length, 2);
      assert.match(intruder.dispatches[0].preview, /POSSIBLE INTRUDER/);
      assert.match(intruder.dispatches[0].preview, /Priority: MEDIUM/);
      assert.equal((await store.getEventById(mediumEvent._id)).alertDispatches.length, 1);

      const vehicleOnly = await dispatchThreatAlerts({ ...mediumEvent, detections: [{ label: 'vehicle' }] });
      assert.equal(vehicleOnly.triggered, false);

      const highEvent = await store.createEvent({
        imagePath: '/uploads/high.jpg',
        originalName: 'high.jpg',
        location: 'Restricted Zone B Camera 07',
        timestamp: '2026-10-12T22:00:00.000Z',
        threatLevel: 'high',
        detections: []
      });
      const sent = await dispatchThreatAlerts(highEvent, { store });
      assert.equal(sent.triggered, true);
      assert.equal(sent.dispatches.length, 2);

      const updated = await store.getEventById(highEvent._id);
      assert.equal(updated.alertDispatches.length, 1);

      const triaged = await store.updateTriageStatus(highEvent._id, 'dispatched', 'Patrol unit 2 dispatched');
      assert.equal(triaged.triageStatus, 'dispatched');
      assert.ok(triaged.notes.includes('Patrol unit 2 dispatched'));

      const pubCfg = getPublicAlertsConfig();
      assert.equal(pubCfg.mockMode, true);
      updateAlertsConfig({ mockMode: false });
      assert.equal(getPublicAlertsConfig().mockMode, false);
      resetAlertsConfig();
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
