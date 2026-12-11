import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { normalizeBbox } from '../utils/geometry.js';
import { getDetectionThreshold, getAllThresholds } from '../config/thresholds.js';
import { resolveYoloWeightsPath } from '../config/models.js';
import { formatSampleDetections, lookupSampleAnnotation } from './sampleAnnotations.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pythonScriptPath = path.resolve(__dirname, '../ml/pipeline.py');

/**
 * Run real YOLOv8 object detection on an image.
 * Uses configurable thresholds by species and camera type.
 * Normalizes all bounding boxes to safe [0, 100]% coordinates.
 */
export async function detectObjects({
  path: imagePath,
  originalName,
  preprocessing,
  cameraType = 'standard',
  thresholdOverride = null,
  modelPath = null,
  useSampleAnnotations = true
}) {
  const activeThreshold = getDetectionThreshold({
    cameraType,
    override: thresholdOverride
  });
  const allThresholds = getAllThresholds();
  const overridesJson = JSON.stringify(allThresholds.species);
  const resolvedModelPath = resolveYoloWeightsPath(modelPath);

  const isVideo = /\.(mp4|mov|avi|webm|mkv|m4v)$/i.test(originalName || imagePath);
  const action = isVideo ? 'video' : 'detect';
  const keyframePath = isVideo
    ? path.join(path.dirname(imagePath), `keyframe_${path.basename(imagePath, path.extname(imagePath))}.jpg`)
    : null;

  const sample = useSampleAnnotations ? await lookupSampleAnnotation(imagePath) : null;
  if (sample) {
    const isSampleClip = Number.isFinite(sample.keyframeSeconds);
    const sampleKeyframe = isSampleClip
      ? path.join(path.dirname(imagePath), `keyframe_${path.basename(imagePath, path.extname(imagePath))}.jpg`)
      : null;
    let clip = null;
    if (isSampleClip) {
      const { stdout } = await execFileAsync('python3', [
        pythonScriptPath, '--action', 'keyframe', '--image', imagePath,
        '--enhanced-output', sampleKeyframe, '--at-second', String(sample.keyframeSeconds)
      ], { timeout: 15_000 });
      clip = JSON.parse(stdout.trim());
    }
    return {
      mediaType: isSampleClip ? 'video' : 'image',
      keyframePath: sampleKeyframe,
      duration: clip?.duration ?? null,
      detections: formatSampleDetections(sample, clip?.timestamp),
      modelVersion: 'Verified sample annotation',
      inferenceMode: 'sample_annotation',
      evaluationEligible: false,
      notes: sample.note ? [sample.note] : []
    };
  }

  // Keep natural contrast in daylight. Use CLAHE to recover detail in dark frames.
  let inferenceImagePath = imagePath;
  if (!isVideo && preprocessing?.mode === 'night_infrared_normalized' && preprocessing.enhancedPath) {
    const candidateEnhanced = path.join(path.dirname(imagePath), path.basename(preprocessing.enhancedPath));
    if (fs.existsSync(candidateEnhanced)) {
      inferenceImagePath = candidateEnhanced;
    }
  }

  try {
    const args = [
      pythonScriptPath,
      '--action', action,
      '--image', inferenceImagePath,
      '--model', resolvedModelPath,
      '--threshold', String(activeThreshold),
      '--overrides', overridesJson
    ];

    if (keyframePath) {
      args.push('--enhanced-output', keyframePath);
    } else if (inferenceImagePath !== imagePath) {
      args.push('--species-image', imagePath);
    }

    const { stdout } = await execFileAsync(
      'python3',
      args,
      { timeout: 60000 }
    );

    const result = JSON.parse(stdout.trim());
    const detections = (result.detections || []).map((det) => {
      const normalized = normalizeBbox(det.bbox, result.imageDims);
      return {
        ...det,
        bbox: normalized
      };
    });

    return {
      mediaType: isVideo ? 'video' : 'image',
      keyframePath: result.keyframePath || keyframePath,
      duration: result.duration || null,
      detections,
      rawInference: result.rawInference || [],
      modelVersion: result.modelVersion || 'yolov8n',
      confidenceThreshold: activeThreshold,
      processingTimeMs: result.processingTimeMs || 0,
      device: 'CPU',
      inferenceMode: 'model',
      evaluationEligible: true
    };
  } catch (err) {
    console.warn('[detectObjects] YOLOv8 service execution fallback:', err.message);
    return {
      mediaType: isVideo ? 'video' : 'image',
      detections: [],
      rawInference: [],
      modelVersion: 'Unavailable',
      confidenceThreshold: activeThreshold,
      fallback: true,
      inferenceMode: 'fallback',
      evaluationEligible: false
    };
  }
}
