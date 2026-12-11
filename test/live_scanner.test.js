import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { installLiveScannerRoutes, markScannerEventSaved, scannerEventKey, shouldSaveScannerEvent } from '../backend/services/liveScanner.js';
import { addScannerMovement } from '../frontend/src/utils/scannerMovement.js';

test('live movement needs a clear shift and one unambiguous animal per species', () => {
  const tiger = { label: 'animal', species: 'Tiger', bbox: { x: 10, y: 10, width: 25, height: 20 } };
  const shifted = { ...tiger, bbox: { ...tiger.bbox, x: 16 } };
  const farAway = { ...tiger, bbox: { ...tiger.bbox, x: 60 } };
  assert.equal(addScannerMovement([shifted], [tiger])[0].shiftedInFrame, true);
  assert.equal(addScannerMovement([tiger], [tiger])[0].shiftedInFrame, undefined);
  assert.equal(addScannerMovement([farAway], [tiger])[0].shiftedInFrame, undefined);
  assert.equal(addScannerMovement([shifted, farAway], [tiger])[0].shiftedInFrame, undefined);
});

test('a scanner reconnect replaces the old camera and lets the viewer pair again', async () => {
  const app = express();
  app.use(express.json());
  installLiveScannerRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const room = randomBytes(12).toString('hex');
  const url = `http://127.0.0.1:${server.address().port}/api/scanner/${room}/signals`;
  const signal = AbortSignal.timeout(5_000);

  async function connect(role) {
    const response = await fetch(`${url}?role=${role}`, { signal });
    assert.equal(response.status, 200);
    return response.body.pipeThrough(new TextDecoderStream()).getReader();
  }

  async function readUntil(reader, expected) {
    let buffer = '';
    while (!buffer.includes(expected)) {
      const { done, value } = await reader.read();
      assert.equal(done, false, `Signal stream closed before receiving ${expected}`);
      buffer += value;
    }
  }

  try {
    const viewer = await connect('viewer');
    const firstCamera = await connect('camera');
    const nextCamera = await connect('camera');

    await readUntil(firstCamera, '"type":"replaced"');
    await readUntil(viewer, '"type":"left"');

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'ready' }),
      signal
    });
    assert.equal(response.status, 204);
    await readUntil(viewer, '"type":"ready"');

    await nextCamera.cancel();
    await readUntil(viewer, '"type":"left"');
    await viewer.cancel();
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('live scanner cooldown suppresses GPS jitter and allows a detection at a new location', () => {
  const key = scannerEventKey(randomBytes(12).toString('hex'), 'Phone GPS', [{ label: 'animal', species: 'Tiger' }]);
  const first = { lat: 12.9716, lng: 77.5946, source: 'device_gps' };
  markScannerEventSaved(key, null);
  assert.equal(shouldSaveScannerEvent(key, null), false);
  assert.equal(shouldSaveScannerEvent(key, first), true);

  markScannerEventSaved(key, first);
  assert.equal(shouldSaveScannerEvent(key, { ...first, lat: 12.9717 }), false);
  const next = { ...first, lat: 12.9816 };
  assert.equal(shouldSaveScannerEvent(key, next), true);
  markScannerEventSaved(key, next);
  assert.equal(shouldSaveScannerEvent(key, next), false);
  assert.equal(shouldSaveScannerEvent(key, first), false);
});
