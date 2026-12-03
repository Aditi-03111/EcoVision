import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
export const WEIGHTS_DIR = path.resolve(__dirname, '../ml/weights');
export const DEFAULT_FINETUNED_WEIGHTS = path.join(WEIGHTS_DIR, 'yolov8_wildlife.pt');
export const DEFAULT_BASELINE_WEIGHTS = path.join(WEIGHTS_DIR, 'yolov8n.pt');
export const DEFAULT_REID_WEIGHTS = path.join(WEIGHTS_DIR, 'reid_resnet50.pt');
export const DEFAULT_REID_THRESHOLD = 0.78;

let runtimeYoloOverride = null;
let runtimeReIDOverride = null;
let runtimeReIDThreshold = null;

/**
 * Resolves a weights specification (filename in backend/ml/weights or absolute/relative path)
 * to an absolute filesystem path.
 */
export function normalizeWeightsPath(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') {
    throw new Error('Model weights path must be a non-empty string.');
  }
  const trimmed = inputPath.trim();
  if (!trimmed) {
    throw new Error('Model weights path must be a non-empty string.');
  }

  if (path.isAbsolute(trimmed)) {
    return trimmed;
  }

  const inWeightsDir = path.resolve(WEIGHTS_DIR, trimmed);
  if (fs.existsSync(inWeightsDir)) {
    return inWeightsDir;
  }

  return path.resolve(rootDir, trimmed);
}

/**
 * Resolves the active YOLOv8 weights path using precedence:
 * 1. Explicit call override
 * 2. Runtime override (PATCH /api/config/model)
 * 3. Environment variable (ECOVISION_YOLO_WEIGHTS or YOLO_MODEL_PATH)
 * 4. Fine-tuned wildlife weights (backend/ml/weights/yolov8_wildlife.pt) if present
 * 5. Baseline COCO weights (backend/ml/weights/yolov8n.pt)
 */
export function resolveYoloWeightsPath(explicitOverride = null) {
  if (explicitOverride) {
    return normalizeWeightsPath(explicitOverride);
  }
  if (runtimeYoloOverride) {
    return runtimeYoloOverride;
  }
  const envPath = process.env.ECOVISION_YOLO_WEIGHTS || process.env.YOLO_MODEL_PATH;
  if (envPath) {
    return normalizeWeightsPath(envPath);
  }
  if (fs.existsSync(DEFAULT_FINETUNED_WEIGHTS)) {
    return DEFAULT_FINETUNED_WEIGHTS;
  }
  return DEFAULT_BASELINE_WEIGHTS;
}

/**
 * Resolves the ReID ResNet-50 checkpoint path using precedence:
 * 1. Explicit call override
 * 2. Runtime override
 * 3. Environment variable (ECOVISION_REID_WEIGHTS)
 * 4. Default (backend/ml/weights/reid_resnet50.pt)
 */
export function resolveReIDWeightsPath(explicitOverride = null) {
  if (explicitOverride) {
    return normalizeWeightsPath(explicitOverride);
  }
  if (runtimeReIDOverride) {
    return runtimeReIDOverride;
  }
  const envPath = process.env.ECOVISION_REID_WEIGHTS;
  if (envPath) {
    return normalizeWeightsPath(envPath);
  }
  return DEFAULT_REID_WEIGHTS;
}

export function getReIDMatchThreshold(explicitOverride = null) {
  if (typeof explicitOverride === 'number' && !Number.isNaN(explicitOverride)) {
    return Number(explicitOverride.toFixed(2));
  }
  if (runtimeReIDThreshold !== null) {
    return runtimeReIDThreshold;
  }
  if (process.env.ECOVISION_REID_THRESHOLD) {
    const parsed = parseFloat(process.env.ECOVISION_REID_THRESHOLD);
    if (!Number.isNaN(parsed) && parsed >= 0.1 && parsed <= 0.99) {
      return Number(parsed.toFixed(2));
    }
  }
  return DEFAULT_REID_THRESHOLD;
}

export function getModelConfig() {
  const activePath = resolveYoloWeightsPath();
  const reidPath = resolveReIDWeightsPath();
  const availableWeights = fs.existsSync(WEIGHTS_DIR)
    ? fs.readdirSync(WEIGHTS_DIR).filter((name) => name.endsWith('.pt') || name.endsWith('.onnx')).sort()
    : [];

  return {
    weightsDir: WEIGHTS_DIR,
    yoloWeightsPath: activePath,
    yoloWeightsName: path.basename(activePath),
    yoloWeightsExists: fs.existsSync(activePath),
    isFinetunedActive: path.basename(activePath) !== 'yolov8n.pt',
    reidWeightsPath: reidPath,
    reidWeightsName: path.basename(reidPath),
    reidWeightsExists: fs.existsSync(reidPath),
    reidMatchThreshold: getReIDMatchThreshold(),
    source: runtimeYoloOverride
      ? 'runtime'
      : (process.env.ECOVISION_YOLO_WEIGHTS || process.env.YOLO_MODEL_PATH)
      ? 'env'
      : fs.existsSync(DEFAULT_FINETUNED_WEIGHTS)
      ? 'auto_finetuned'
      : 'default_baseline',
    availableWeights
  };
}

export function updateModelConfig(updates = {}) {
  if (!updates || typeof updates !== 'object') {
    throw new Error('Model config updates must be an object.');
  }

  if ('yoloWeightsPath' in updates) {
    if (updates.yoloWeightsPath === null || updates.yoloWeightsPath === 'auto') {
      runtimeYoloOverride = null;
    } else {
      const candidate = normalizeWeightsPath(updates.yoloWeightsPath);
      if (updates.requireExists !== false && !fs.existsSync(candidate)) {
        throw new Error(`YOLO weights file not found at: ${candidate}`);
      }
      runtimeYoloOverride = candidate;
    }
  }

  if ('reidWeightsPath' in updates) {
    if (updates.reidWeightsPath === null || updates.reidWeightsPath === 'auto') {
      runtimeReIDOverride = null;
    } else {
      const candidate = normalizeWeightsPath(updates.reidWeightsPath);
      if (updates.requireExists !== false && !fs.existsSync(candidate)) {
        throw new Error(`ReID weights file not found at: ${candidate}`);
      }
      runtimeReIDOverride = candidate;
    }
  }

  if ('reidMatchThreshold' in updates) {
    const val = Number(updates.reidMatchThreshold);
    if (Number.isNaN(val) || val < 0.1 || val > 0.99) {
      throw new Error('reidMatchThreshold must be a number between 0.10 and 0.99.');
    }
    runtimeReIDThreshold = Number(val.toFixed(2));
  }

  return getModelConfig();
}

export function resetModelConfig() {
  runtimeYoloOverride = null;
  runtimeReIDOverride = null;
  runtimeReIDThreshold = null;
  return getModelConfig();
}
