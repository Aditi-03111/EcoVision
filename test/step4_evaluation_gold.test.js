import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  exportGoldDataset,
  bboxPercentToYoloLine,
  mapDetectionToGoldClassId,
  CLASS_TO_ID
} from '../backend/services/goldDataset.js';
import {
  computeCameraFalsePositives,
  buildLiveReviewConfusionMatrix,
  buildEvaluationSummary
} from '../backend/services/evaluation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

describe('Step 4: Evaluation Metrics, Confusion Matrix & Gold Dataset Export', () => {
  test('bboxPercentToYoloLine and mapDetectionToGoldClassId convert EcoVision detections to 7-class YOLO format', () => {
    assert.equal(mapDetectionToGoldClassId({ label: 'animal', species: 'Tiger' }), CLASS_TO_ID.tiger);
    assert.equal(mapDetectionToGoldClassId({ label: 'animal', species: 'Leopard' }), CLASS_TO_ID.leopard);
    assert.equal(mapDetectionToGoldClassId({ label: 'human', species: 'Homo sapiens' }), CLASS_TO_ID.human);
    assert.equal(mapDetectionToGoldClassId({ label: 'vehicle', species: 'Truck' }), CLASS_TO_ID.vehicle);

    const line = bboxPercentToYoloLine(0, { x: 20, y: 10, width: 40, height: 60 });
    assert.equal(line, '0 0.400000 0.400000 0.400000 0.600000');
  });

  test('exportGoldDataset produces YOLO labels, hard-negative empties, and real ReID crops', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ecovision-gold-'));
    try {
      const sampleEvents = [
        {
          _id: 'evt-conf-1',
          reviewStatus: 'confirmed',
          location: 'East Gate Camera 02',
          originalName: '01_tiger_reid_TGR014.jpg',
          imagePath: '/sample_images/01_tiger_reid_TGR014.jpg',
          animalIdentity: { identity: 'TGR-014', species: 'Tiger' },
          detections: [
            {
              id: 'animal-1',
              label: 'animal',
              species: 'Tiger',
              confidence: 0.95,
              bbox: { x: 15, y: 20, width: 50, height: 55 },
              reid: { identity: 'TGR-014', species: 'Tiger' }
            }
          ]
        },
        {
          _id: 'evt-rej-1',
          reviewStatus: 'rejected',
          location: 'Perimeter Road Track 05',
          originalName: '03_vehicle_intrusion.jpg',
          imagePath: '/sample_images/03_vehicle_intrusion.jpg',
          detections: [
            {
              id: 'vehicle-1',
              label: 'vehicle',
              species: 'Car',
              confidence: 0.42,
              bbox: { x: 10, y: 10, width: 30, height: 30 }
            }
          ]
        },
        {
          _id: 'evt-pend-1',
          reviewStatus: 'pending',
          location: 'North Ridge Camera 04',
          originalName: 'pending.jpg',
          imagePath: '/uploads/missing.jpg',
          detections: []
        }
      ];

      const manifest = await exportGoldDataset(sampleEvents, {
        outputDir: tmpDir,
        cropImages: true
      });

      assert.equal(manifest.summary.totalEligibleEvents, 2);
      assert.equal(manifest.summary.confirmedEvents, 1);
      assert.equal(manifest.summary.rejectedEvents, 1);
      assert.equal(manifest.summary.totalYoloBoxes, 1);
      assert.equal(manifest.summary.reidCropsSavedOnDisk, 1);

      const confLabel = fs.readFileSync(path.join(tmpDir, 'yolo/labels/train/confirmed_evt-conf-1.txt'), 'utf8').trim();
      assert.match(confLabel, /^0 0\.400000 0\.475000 0\.500000 0\.550000$/);

      const rejLabel = fs.readFileSync(path.join(tmpDir, 'yolo/labels/train/rejected_evt-rej-1.txt'), 'utf8');
      assert.equal(rejLabel, '');

      const cropPath = path.join(tmpDir, 'reid_crops/TGR-014/evt-conf-1_animal-1.jpg');
      assert.equal(fs.existsSync(cropPath), true);
      assert.equal(fs.existsSync(path.join(tmpDir, 'yolo/data.yaml')), true);
      assert.equal(fs.existsSync(path.join(tmpDir, 'gold_manifest.json')), true);

      const demoOnly = await exportGoldDataset([
        {
          ...sampleEvents[0],
          _id: 'evt-demo-1',
          inferenceMetadata: { inferenceMode: 'demo_augmented', evaluationEligible: false }
        }
      ], {
        outputDir: path.join(tmpDir, 'demo-excluded'),
        cropImages: false
      });
      assert.equal(demoOnly.summary.totalEligibleEvents, 0);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('computeCameraFalsePositives, confusion matrix, and benchmark loading', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ecovision-eval-'));
    try {
      const events = [
        {
          _id: '1',
          location: 'Cam A',
          reviewStatus: 'confirmed',
          detections: [{ label: 'animal', species: 'Tiger' }]
        },
        {
          _id: '2',
          location: 'Cam A',
          reviewStatus: 'rejected',
          detections: [{ label: 'vehicle', species: 'Car' }]
        },
        {
          _id: '3',
          location: 'Cam B',
          reviewStatus: 'confirmed',
          detections: [{ label: 'human', species: 'Homo sapiens' }]
        }
      ];

      const camStats = computeCameraFalsePositives(events);
      const camA = camStats.find((c) => c.camera === 'Cam A');
      assert.equal(camA.rejected, 1);
      assert.equal(camA.falsePositiveRate, 0.5);

      const cm = buildLiveReviewConfusionMatrix(events);
      assert.equal(cm.labels.length, 8); // 7 classes + background
      assert.equal(cm.matrix[CLASS_TO_ID.tiger][CLASS_TO_ID.tiger], 1);
      assert.equal(cm.matrix[7][CLASS_TO_ID.vehicle], 1);

      const yoloReportPath = path.join(tmpDir, 'yolo_eval.json');
      const reidReportPath = path.join(tmpDir, 'reid_eval.json');
      fs.writeFileSync(yoloReportPath, JSON.stringify({
        baseline: { precision: 0.6, recall: 0.5, mAP50: 0.55, mAP50_95: 0.31, perClass: {} },
        finetuned: { precision: 0.88, recall: 0.84, mAP50: 0.86, mAP50_95: 0.62, perClass: { tiger: { precision: 0.9, recall: 0.85, mAP50: 0.89, mAP50_95: 0.65, predictions: 20 } }, confusionMatrix: cm }
      }));
      fs.writeFileSync(reidReportPath, JSON.stringify({ rank1: 0.91, rank5: 0.98, mAP: 0.87 }));

      const summary = buildEvaluationSummary(events, { yoloReportPath, reidReportPath });
      assert.equal(summary.sources.yoloBenchmarkLoaded, true);
      assert.equal(summary.sources.reidBenchmarkLoaded, true);
      assert.equal(summary.detectorComparison.finetuned.mAP50, 0.86);
      assert.equal(summary.reidMetrics.rank1, 0.91);

      // Verify Python compute_confusion_matrix in evaluate_yolo.py
      const pyOut = execFileSync(
        'python3',
        [
          '-c',
          `import sys; sys.path.insert(0, ${JSON.stringify(path.join(repoRoot, 'ml/training'))}); from evaluate_yolo import evaluate_predictions; r = evaluate_predictions([{'image_id':'i1','class_id':0,'bbox':[0,0,50,50]}], [{'image_id':'i1','class_id':0,'confidence':0.9,'bbox':[0,0,50,50]}]); assert r['confusionMatrix']['matrix'][0][0] == 1; print('CM_OK')`
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 15000 }
      );
      assert.match(pyOut, /CM_OK/);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
