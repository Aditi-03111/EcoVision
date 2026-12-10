import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app, store } from '../backend/index.js';

describe('EcoVision API Integration Endpoints', () => {
  let server;
  let baseUrl;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('GET /api/health returns ok status and schema version', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.schemaVersion, '1.0.0');
    assert.ok(data.storeType);
  });

  test('GET /api/events returns list of events with valid schema', async () => {
    const res = await fetch(`${baseUrl}/api/events`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(Array.isArray(data), true);
    assert.equal(data.length > 0, true);
    assert.ok(data[0].schemaVersion);
    assert.ok(data[0].inferenceMetadata);
    assert.ok(['model', 'demo_augmented', 'fallback', 'sample_annotation'].includes(data[0].inferenceMetadata.inferenceMode || 'model'));
  });

  test('GET /api/summary returns event statistics breakdown', async () => {
    const res = await fetch(`${baseUrl}/api/summary`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(typeof data.total, 'number');
    assert.equal(typeof data.highThreat, 'number');
    assert.equal(typeof data.pending, 'number');
    assert.equal(typeof data.knownAnimals, 'number');
  });

  test('POST /api/upload returns 400 when image file is missing', async () => {
    const formData = new FormData();
    formData.append('location', 'Camera 01');

    const res = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      body: formData
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /Image file is required/i);
  });

  test('POST /api/upload returns 400 when cameraType is invalid', async () => {
    const formData = new FormData();
    const fakeBlob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' });
    formData.append('image', fakeBlob, 'test.jpg');
    formData.append('cameraType', 'non_existent_camera_type');

    const res = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      body: formData
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /Invalid cameraType/i);
  });

  test('POST /api/upload returns 400 when timestamp is invalid', async () => {
    const formData = new FormData();
    const fakeBlob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' });
    formData.append('image', fakeBlob, 'test.jpg');
    formData.append('timestamp', 'invalid-date-string-1234');

    const res = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      body: formData
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /Invalid timestamp format/i);
  });

  test('PATCH /api/events/:id/review updates review status', async () => {
    const events = await store.listEvents();
    const target = events[0];

    const res = await fetch(`${baseUrl}/api/events/${target._id}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewStatus: 'reviewed' })
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.reviewStatus, 'reviewed');
  });

  test('PATCH /api/events/:id/review rejects invalid status', async () => {
    const events = await store.listEvents();
    const target = events[0];

    const res = await fetch(`${baseUrl}/api/events/${target._id}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewStatus: 'unknown_status' })
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /reviewStatus must be one of/i);
  });

  test('PATCH /api/events/:id/review returns 404 for unknown event ID', async () => {
    const res = await fetch(`${baseUrl}/api/events/does-not-exist-9999/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewStatus: 'confirmed' })
    });

    assert.equal(res.status, 404);
  });

  test('GET & PATCH /api/config/thresholds', async () => {
    const getRes = await fetch(`${baseUrl}/api/config/thresholds`);
    assert.equal(getRes.status, 200);
    const original = await getRes.json();
    assert.ok(original.cameraTypes);
    assert.ok(original.species);

    const patchRes = await fetch(`${baseUrl}/api/config/thresholds`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ global: 0.33 })
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.global, 0.33);
  });

  test('GET /api/config/model returns active YOLO weights config', async () => {
    const res = await fetch(`${baseUrl}/api/config/model`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(typeof data.yoloWeightsPath, 'string');
    assert.equal(data.yoloWeightsExists, true);
    assert.ok(Array.isArray(data.availableWeights));
  });

  test('GET /api/animals, PATCH /api/animals/:identity, POST /api/animals/merge & /split', async () => {
    const candId = `TGR-CAND-TEST-${Date.now()}`;
    await store.upsertAnimal({
      identity: candId,
      species: 'Tiger',
      profileStatus: 'candidate',
      embedding: [0.9, 0.4, 0.2, 0.7, 0.3, 0.6],
      sightingCount: 1,
      lastSeen: new Date().toISOString()
    });
    const ev = await store.createEvent({
      imagePath: '/uploads/test_reid_api.jpg',
      originalName: 'test_reid_api.jpg',
      location: 'Cam 99',
      timestamp: new Date().toISOString(),
      detections: [{
        id: 'animal-1',
        label: 'animal',
        species: 'Tiger',
        confidence: 0.9,
        bbox: { x: 10, y: 10, width: 40, height: 40 },
        reid: { identity: candId, species: 'Tiger', status: 'uncertain', profileStatus: 'candidate', similarity: 0.65 }
      }],
      animalIdentity: { identity: candId, species: 'Tiger', status: 'uncertain', profileStatus: 'candidate', similarity: 0.65 },
      identityStatus: 'uncertain'
    });

    const listRes = await fetch(`${baseUrl}/api/animals?status=candidate`);
    assert.equal(listRes.status, 200);
    const candidates = await listRes.json();
    assert.ok(candidates.some((a) => a.identity === candId));

    const confirmRes = await fetch(`${baseUrl}/api/animals/${encodeURIComponent(candId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileStatus: 'confirmed' })
    });
    assert.equal(confirmRes.status, 200);
    const confirmed = await confirmRes.json();
    assert.equal(confirmed.profileStatus, 'confirmed');

    const mergeRes = await fetch(`${baseUrl}/api/animals/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIdentity: candId, targetIdentity: 'TGR-014' })
    });
    assert.equal(mergeRes.status, 200);
    const merged = await mergeRes.json();
    assert.equal(merged.ok, true);
    assert.equal(merged.updatedEventsCount >= 1, true);

    const splitId = `TGR-SPLIT-${Date.now()}`;
    const splitRes = await fetch(`${baseUrl}/api/animals/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIdentity: 'TGR-014', eventIds: [ev._id], newIdentity: splitId })
    });
    assert.equal(splitRes.status, 200);
    const split = await splitRes.json();
    assert.equal(split.ok, true);
    assert.equal(split.newAnimal.identity, splitId);

    await store.deleteEvent(ev._id);
  });

  test('GET /api/triage, PATCH /api/events/:id/triage, alerts config & test alert', async () => {
    const triageRes = await fetch(`${baseUrl}/api/triage`);
    assert.equal(triageRes.status, 200);
    const queue = await triageRes.json();
    assert.ok(Array.isArray(queue));
    if (queue.length >= 2) {
      const weight = { high: 3, medium: 2, low: 1 };
      assert.ok((weight[queue[0].threatLevel] || 0) >= (weight[queue[1].threatLevel] || 0));
    }

    const target = queue[0];
    if (target) {
      const patchTriage = await fetch(`${baseUrl}/api/events/${target._id}/triage`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triageStatus: 'acknowledged' })
      });
      assert.equal(patchTriage.status, 200);
      const updated = await patchTriage.json();
      assert.equal(updated.triageStatus, 'acknowledged');

      const badTriage = await fetch(`${baseUrl}/api/events/${target._id}/triage`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triageStatus: 'invalid_triage_state' })
      });
      assert.equal(badTriage.status, 400);
    }

    const alertsCfgRes = await fetch(`${baseUrl}/api/config/alerts`);
    assert.equal(alertsCfgRes.status, 200);
    const alertsCfg = await alertsCfgRes.json();
    assert.equal(alertsCfg.mockMode, true);

    const testAlertRes = await fetch(`${baseUrl}/api/alerts/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location: 'East Gate Camera 02' })
    });
    assert.equal(testAlertRes.status, 200);
    const testAlertData = await testAlertRes.json();
    assert.equal(testAlertData.triggered, true);
    assert.equal(testAlertData.mode, 'mock');
  });

  test('POST /api/upload returns 400 when GPS coordinates are out of range', async () => {
    const formData = new FormData();
    const fakeBlob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' });
    formData.append('image', fakeBlob, 'gps_test.jpg');
    formData.append('lat', '120');
    formData.append('lng', '78.5');

    const res = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      body: formData
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /Invalid latitude/i);
  });

  test('GET /api/evaluation and POST /api/export/gold-dataset return metrics and gold export', async () => {
    const evalRes = await fetch(`${baseUrl}/api/evaluation`);
    assert.equal(evalRes.status, 200);
    const evalData = await evalRes.json();
    assert.ok(evalData.confusionMatrix);
    assert.ok(Array.isArray(evalData.falsePositivesPerCamera));
    assert.ok(evalData.perClass);

    const exportDir = `exports/gold_dataset_test_${Date.now()}`;
    const exportRes = await fetch(`${baseUrl}/api/export/gold-dataset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outputDir: exportDir, cropImages: false })
    });
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.equal(exported.ok, true);
    assert.equal(typeof exported.summary.totalEligibleEvents, 'number');

    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    await fs.rm(path.resolve(process.cwd(), exportDir), { recursive: true, force: true });
  });

  test('DELETE /api/events/:id removes event and returns 404 for missing', async () => {
    const listRes = await fetch(`${baseUrl}/api/events`);
    const events = await listRes.json();
    const targetId = events[0]._id;

    const deleteRes = await fetch(`${baseUrl}/api/events/${targetId}`, { method: 'DELETE' });
    assert.equal(deleteRes.status, 200);
    const deleteData = await deleteRes.json();
    assert.equal(deleteData.ok, true);

    const checkRes = await fetch(`${baseUrl}/api/events/${targetId}`);
    assert.equal(checkRes.status, 404);

    const deleteAgain = await fetch(`${baseUrl}/api/events/${targetId}`, { method: 'DELETE' });
    assert.equal(deleteAgain.status, 404);
  });
});
