import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

describe('Step 1: Wildlife Detector Training, Dataset Prep & Evaluation', () => {
  test('site-stratified 80/10/10 split, augmentations, eval metrics, and pipeline taxonomy mapping', () => {
    const pythonCode = `
import json, os, sys, tempfile, unittest
from pathlib import Path
import numpy as np

sys.path.insert(0, ${JSON.stringify(path.join(repoRoot, 'ml', 'training'))})
sys.path.insert(0, ${JSON.stringify(path.join(repoRoot, 'backend', 'ml'))})

from config import WILDLIFE_CLASSES, CLASS_TO_ID
from prepare_dataset import (
    site_stratified_split,
    augment_brightness_and_grayscale,
    create_mosaic_sample,
    prepare_dataset,
    write_yolo_labels,
)
from train_yolo import build_train_kwargs
from evaluate_yolo import evaluate_predictions, format_comparison_table
from pipeline import resolve_model_path, map_raw_label_to_taxonomy

assert WILDLIFE_CLASSES == ['tiger', 'elephant', 'rhino', 'leopard', 'deer', 'human', 'vehicle']

# 1. Site-stratified split: zero site leakage across splits
records = []
for s_idx in range(10):
    site = f"cam_site_{s_idx:02d}"
    cls_id = s_idx % len(WILDLIFE_CLASSES)
    for img_i in range(4):
        records.append({
            "image_path": Path(f"{site}_{img_i}.jpg"),
            "label_path": None,
            "boxes": [(cls_id, 0.5, 0.5, 0.4, 0.4)],
            "classes": [cls_id],
            "site": site,
        })

splits = site_stratified_split(records, seed=7)
train_sites = {r["site"] for r in splits["train"]}
val_sites = {r["site"] for r in splits["val"]}
test_sites = {r["site"] for r in splits["test"]}

assert len(train_sites) > 0 and len(val_sites) > 0 and len(test_sites) > 0
assert train_sites.isdisjoint(val_sites)
assert train_sites.isdisjoint(test_sites)
assert val_sites.isdisjoint(test_sites)
assert len(splits["train"]) + len(splits["val"]) + len(splits["test"]) == len(records)

# 2. Augmentations: brightness, grayscale, and 2x2 mosaic
dummy = np.full((120, 160, 3), 120, dtype=np.uint8)
boxes = [(CLASS_TO_ID["tiger"], 0.5, 0.5, 0.4, 0.4)]
aug_img, aug_boxes, tag = augment_brightness_and_grayscale(dummy, boxes, grayscale_prob=1.0)
assert aug_img.shape == dummy.shape
assert "gray" in tag
assert np.array_equal(aug_img[:, :, 0], aug_img[:, :, 1])

m_img, m_boxes = create_mosaic_sample([(dummy, boxes)] * 4, img_size=320)
assert m_img.shape == (320, 320, 3)
assert len(m_boxes) == 4
for cid, xc, yc, w, h in m_boxes:
    assert 0.0 <= xc <= 1.0 and 0.0 <= yc <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0

# 3. Train kwargs contain mosaic & brightness (hsv_v)
kwargs = build_train_kwargs(Path("data.yaml"), epochs=10)
assert kwargs["mosaic"] == 1.0
assert kwargs["hsv_v"] > 0

# 4. Evaluation metrics math (perfect match => 1.0 across P, R, mAP50, mAP50_95)
gts = [
    {"image_id": "img1.jpg", "class_id": 0, "bbox": [10, 10, 100, 100]},
    {"image_id": "img2.jpg", "class_id": 5, "bbox": [20, 20, 80, 120]},
]
preds = [
    {"image_id": "img1.jpg", "class_id": 0, "confidence": 0.95, "bbox": [10, 10, 100, 100]},
    {"image_id": "img2.jpg", "class_id": 5, "confidence": 0.90, "bbox": [20, 20, 80, 120]},
]
metrics = evaluate_predictions(gts, preds)
assert metrics["precision"] == 1.0
assert metrics["recall"] == 1.0
assert metrics["mAP50"] == 1.0
assert metrics["mAP50_95"] == 1.0

table = format_comparison_table({"split": "test", "numImages": 2, "numGroundTruths": 2, "baseline": metrics, "finetuned": metrics})
assert "Baseline" in table and "Fine-tuned" in table

# 5. pipeline.py configurable weights & 7-class mapping
assert os.path.basename(resolve_model_path("auto")) in ("yolov8_wildlife.pt", "yolov8n.pt")
assert os.path.basename(resolve_model_path("yolov8n.pt")) == "yolov8n.pt"
for cls_name in ("tiger", "elephant", "rhino", "leopard", "deer"):
    lbl, sp = map_raw_label_to_taxonomy(cls_name)
    assert lbl == "animal" and sp == cls_name.capitalize()
assert map_raw_label_to_taxonomy("human")[0] == "human"
assert map_raw_label_to_taxonomy("vehicle")[0] == "vehicle"
print("PYTHON_STEP1_OK")
`;

    const out = execFileSync('python3', ['-c', pythonCode], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30000
    });
    assert.match(out, /PYTHON_STEP1_OK/);
  });

  test('prepare_dataset.py --create-demo and evaluate_yolo.py run end-to-end on sample images', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecovision-step1-'));
    try {
      const prepOut = execFileSync(
        'python3',
        [
          path.join(repoRoot, 'ml/training/prepare_dataset.py'),
          '--create-demo',
          '--output-dir', tmpDir,
          '--mosaic-count', '1'
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 30000 }
      );
      const prepJson = JSON.parse(prepOut.trim());
      assert.equal(prepJson.ok, true);
      assert.equal(fs.existsSync(path.join(tmpDir, 'data.yaml')), true);
      assert.equal(fs.existsSync(path.join(tmpDir, 'split_summary.json')), true);
      const labels = ['train', 'val', 'test'].flatMap((split) =>
        fs.readdirSync(path.join(tmpDir, 'labels', split)).map((name) => path.join(tmpDir, 'labels', split, name)));
      const rhinoLabel = labels.find((filename) => path.basename(filename).endsWith('__greater_one_horned_rhino.txt'));
      assert.ok(rhinoLabel);
      const [classId, xCenter, yCenter] = fs.readFileSync(rhinoLabel, 'utf8').trim().split(/\s+/).map(Number);
      assert.equal(classId, 2);
      assert.ok(Math.abs(xCenter - 0.3425) < 0.00001 && Math.abs(yCenter - 0.776) < 0.00001);
      assert.ok(labels.every((filename) => !filename.includes('lion_and_cub')));

      const yamlText = fs.readFileSync(path.join(tmpDir, 'data.yaml'), 'utf8');
      for (const clsName of ['tiger', 'elephant', 'rhino', 'leopard', 'deer', 'human', 'vehicle']) {
        assert.match(yamlText, new RegExp(clsName));
      }

      const reportOut = path.join(tmpDir, 'eval_report.json');
      execFileSync(
        'python3',
        [
          path.join(repoRoot, 'ml/training/evaluate_yolo.py'),
          '--dataset-dir', tmpDir,
          '--split', 'test',
          '--baseline', path.join(repoRoot, 'backend/ml/weights/yolov8n.pt'),
          '--finetuned', path.join(tmpDir, 'nonexistent_ft.pt'),
          '--report-out', reportOut
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 60000 }
      );
      assert.equal(fs.existsSync(reportOut), true);
      const report = JSON.parse(fs.readFileSync(reportOut, 'utf8'));
      assert.equal(typeof report.baseline.precision, 'number');
      assert.equal(typeof report.baseline.recall, 'number');
      assert.equal(typeof report.baseline.mAP50, 'number');
      assert.equal(typeof report.baseline.mAP50_95, 'number');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
