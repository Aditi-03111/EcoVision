import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  WEIGHTS_DIR,
  DEFAULT_BASELINE_WEIGHTS,
  resolveYoloWeightsPath,
  getModelConfig,
  updateModelConfig,
  resetModelConfig
} from '../backend/config/models.js';

describe('Configurable YOLO Model Weights Resolution', () => {
  const originalEnv = process.env.ECOVISION_YOLO_WEIGHTS;

  afterEach(() => {
    resetModelConfig();
    if (originalEnv === undefined) {
      delete process.env.ECOVISION_YOLO_WEIGHTS;
    } else {
      process.env.ECOVISION_YOLO_WEIGHTS = originalEnv;
    }
  });

  test('resolves baseline yolov8n.pt in backend/ml/weights when no override is set', () => {
    delete process.env.ECOVISION_YOLO_WEIGHTS;
    const cfg = getModelConfig();
    assert.equal(cfg.weightsDir, WEIGHTS_DIR);
    assert.equal(cfg.yoloWeightsExists, true);
    assert.ok(cfg.availableWeights.includes('yolov8n.pt'));
  });

  test('respects ECOVISION_YOLO_WEIGHTS environment variable', () => {
    process.env.ECOVISION_YOLO_WEIGHTS = 'yolov8n.pt';
    const resolved = resolveYoloWeightsPath();
    assert.equal(resolved, DEFAULT_BASELINE_WEIGHTS);
    assert.equal(getModelConfig().source, 'env');
  });

  test('supports runtime override and reset via updateModelConfig', () => {
    const updated = updateModelConfig({ yoloWeightsPath: 'yolov8n.pt' });
    assert.equal(updated.source, 'runtime');
    assert.equal(updated.yoloWeightsPath, path.join(WEIGHTS_DIR, 'yolov8n.pt'));

    const reset = resetModelConfig();
    assert.notEqual(reset.source, 'runtime');
  });

  test('rejects non-existent weights path unless requireExists is false', () => {
    assert.throws(
      () => updateModelConfig({ yoloWeightsPath: 'nonexistent_weights_123.pt' }),
      /YOLO weights file not found/
    );
  });
});
