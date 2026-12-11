import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJsonStore } from '../backend/db/store.js';
import { identifyAnimals } from '../backend/services/reid.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

describe('Step 2: Trained ResNet-50 ReID, Candidate Flow, Merge & Split', () => {
  test('ml/reid model, triplet/siamese losses, Rank-1/Rank-5/mAP eval, and pipeline --action embed', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecovision-reid-py-'));
    try {
      const weightsOut = path.join(tmpDir, 'reid_resnet50.pt');
      const dataDir = path.join(tmpDir, 'atrw_demo');
      const reportOut = path.join(tmpDir, 'eval_report.json');

      const pythonCode = `
import json, sys
from pathlib import Path
import numpy as np
import torch

sys.path.insert(0, ${JSON.stringify(path.join(repoRoot, 'ml', 'reid'))})
from model import WildlifeReIDNet, EMBEDDING_DIM
from dataset import create_demo_atrw_dataset
from train_reid import batch_hard_triplet_loss, siamese_cosine_loss, train_reid_model
from evaluate_reid import compute_reid_metrics

# 1. Model outputs L2-normalized 512-dim embeddings
net = WildlifeReIDNet(embedding_dim=EMBEDDING_DIM, pretrained=False)
net.eval()
x = torch.randn(4, 3, 256, 128)
emb = net(x)
assert emb.shape == (4, 512)
norms = torch.norm(emb, p=2, dim=1)
assert torch.allclose(norms, torch.ones(4), atol=1e-5)

# 2. Losses return valid scalar tensors
labels = torch.tensor([0, 0, 1, 1])
l_tri = batch_hard_triplet_loss(emb, labels, margin=0.3)
l_sia = siamese_cosine_loss(emb, labels, margin=0.4)
assert l_tri.ndim == 0 and l_sia.ndim == 0

# 3. Rank-1 / Rank-5 / mAP metric computation
q = np.array([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])
g = np.array([[0.99, 0.1, 0.0], [0.0, 0.99, 0.1], [0.0, 0.0, 1.0]])
m = compute_reid_metrics(q, ["T1", "T2"], g, ["T1", "T2", "T3"])
assert m["rank1"] == 1.0
assert m["rank5"] == 1.0
assert m["mAP"] == 1.0

# 4. End-to-end demo training (1 epoch, offline pretrained=False)
create_demo_atrw_dataset(Path(${JSON.stringify(repoRoot)}), Path(${JSON.stringify(dataDir)}))
summary = train_reid_model(
    data_dir=Path(${JSON.stringify(dataDir)}),
    weights_out=Path(${JSON.stringify(weightsOut)}),
    epochs=1,
    batch_size=8,
    pretrained=False,
    device="cpu"
)
assert summary["ok"] is True
assert summary["embeddingDim"] == 512
assert Path(${JSON.stringify(weightsOut)}).exists()
assert "rank1" in summary["evalMetrics"] and "rank5" in summary["evalMetrics"] and "mAP" in summary["evalMetrics"]
print("PYTHON_REID_OK")
`;
      const out = execFileSync('python3', ['-c', pythonCode], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 60000
      });
      assert.match(out, /PYTHON_REID_OK/);

      // 5. Evaluate script CLI
      execFileSync(
        'python3',
        [
          path.join(repoRoot, 'ml/reid/evaluate_reid.py'),
          '--data-dir', dataDir,
          '--weights', weightsOut,
          '--report-out', reportOut
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 60000 }
      );
      const evalReport = JSON.parse(fs.readFileSync(reportOut, 'utf8'));
      assert.equal(evalReport.embeddingDim, 512);
      assert.equal(typeof evalReport.rank1, 'number');
      assert.equal(typeof evalReport.rank5, 'number');
      assert.equal(typeof evalReport.mAP, 'number');

      // 6. pipeline.py --action embed extracts 512-dim embedding when weights exist, and reports missing cleanly when absent
      const sampleImg = path.join(repoRoot, 'sample_images/tiger_portrait.jpg');
      const embedOut = execFileSync(
        'python3',
        [
          path.join(repoRoot, 'backend/ml/pipeline.py'),
          '--action', 'embed',
          '--image', sampleImg,
          '--reid-model', weightsOut,
          '--bbox', JSON.stringify({ x: 10, y: 10, width: 80, height: 80 })
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 60000 }
      );
      const embedJson = JSON.parse(embedOut.trim());
      assert.equal(embedJson.available, true);
      assert.equal(embedJson.embeddingDim, 512);
      assert.equal(embedJson.embedding.length, 512);

      const missingOut = execFileSync(
        'python3',
        [
          path.join(repoRoot, 'backend/ml/pipeline.py'),
          '--action', 'embed',
          '--image', sampleImg,
          '--reid-model', path.join(tmpDir, 'does_not_exist.pt')
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 30000 }
      );
      const missingJson = JSON.parse(missingOut.trim());
      assert.equal(missingJson.available, false);
      assert.equal(missingJson.reason, 'weights_missing');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('reid.js falls back when weights missing, and uses trained 512-d embeddings + candidate flow when weights exist', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ecovision-reid-js-'));
    try {
      const store = await createJsonStore(tmpDir);
      const sampleImg = path.join(repoRoot, 'sample_images/tiger_portrait.jpg');

      // Untrained matching keeps distinct tiger sightings separate and groups exact repeats.
      const detection = { id: 'animal-1', label: 'animal', species: 'Tiger', confidence: 0.9, bbox: { x: 10, y: 10, width: 50, height: 50 } };
      const fallback = (imagePath, originalName, sighting = detection) => identifyAnimals({
        detections: [sighting],
        image: { path: imagePath, originalName, timestamp: new Date().toISOString() },
        store,
        reidWeightsPath: path.join(tmpDir, 'missing_reid.pt')
      });
      const fallbackRes = await fallback(sampleImg, 'tiger-a.jpg');
      assert.equal(fallbackRes.detections[0].reid.fallback, true);
      assert.equal(fallbackRes.detections[0].reid.embeddingModel, 'Exact media match');
      assert.match(fallbackRes.primaryIdentity.identity, /^TGR-CAND-/);
      const secondTiger = await fallback(path.join(repoRoot, 'sample_videos/siberian_tiger_clip.mp4'), 'tiger-a.jpg');
      assert.match(secondTiger.primaryIdentity.identity, /^TGR-CAND-/);
      assert.notEqual(secondTiger.primaryIdentity.identity, fallbackRes.primaryIdentity.identity);
      const repeat = await fallback(sampleImg, 'different-filename.jpg');
      assert.equal(repeat.primaryIdentity.identity, fallbackRes.primaryIdentity.identity);
      assert.equal(repeat.primaryIdentity.status, 'uncertain');
      assert.equal(repeat.primaryIdentity.similarity, null);
      const panda = await fallback(sampleImg, 'tiger.jpg', { ...detection, species: 'Red panda' });
      assert.equal(panda.primaryIdentity.species, 'Red panda');

      // 2. Create a minimal 512-dim ResNet-50 checkpoint in tmpDir
      const weightsOut = path.join(tmpDir, 'reid_resnet50.pt');
      execFileSync(
        'python3',
        [
          '-c',
          `import sys; from pathlib import Path; sys.path.insert(0, ${JSON.stringify(path.join(repoRoot, 'ml', 'reid'))}); from model import WildlifeReIDNet, save_reid_checkpoint; save_reid_checkpoint(WildlifeReIDNet(pretrained=False), Path(${JSON.stringify(weightsOut)}))`
        ],
        { cwd: repoRoot, timeout: 30000 }
      );

      // First sighting with 512-dim weights: no 512-dim Tiger in gallery yet => creates candidate profile pending review
      const candRes = await identifyAnimals({
        detections: [{ id: 'animal-1', label: 'animal', species: 'Tiger', confidence: 0.93, bbox: { x: 10, y: 10, width: 60, height: 60 } }],
        image: { path: sampleImg, originalName: 'new_tiger_cam01.jpg', timestamp: '2026-12-01T10:00:00.000Z' },
        store,
        reidWeightsPath: weightsOut
      });
      assert.equal(candRes.detections[0].reid.fallback, false);
      assert.equal(candRes.detections[0].reid.embeddingDim, 512);
      assert.equal(candRes.detections[0].reid.embeddingModel, 'ResNet50-ReID-512d');
      assert.equal(candRes.primaryIdentity.status, 'uncertain');
      assert.equal(candRes.primaryIdentity.profileStatus, 'candidate');

      const candidateId = candRes.primaryIdentity.identity;
      const savedCand = await store.getAnimalByIdentity(candidateId);
      assert.equal(savedCand.profileStatus, 'candidate');
      assert.equal(savedCand.embedding.length, 512);

      // Second sighting of same image & bbox => cosine similarity ~ 1.0 => matches candidate/known profile!
      const repeatRes = await identifyAnimals({
        detections: [{ id: 'animal-1', label: 'animal', species: 'Tiger', confidence: 0.94, bbox: { x: 10, y: 10, width: 60, height: 60 } }],
        image: { path: sampleImg, originalName: 'new_tiger_cam02.jpg', timestamp: '2026-12-02T10:00:00.000Z' },
        store,
        reidWeightsPath: weightsOut
      });
      assert.equal(repeatRes.primaryIdentity.identity, candidateId);
      assert.equal(repeatRes.primaryIdentity.status, 'known');
      assert.ok(repeatRes.primaryIdentity.similarity >= 0.99);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('store confirm candidate, mergeAnimals, and splitAnimal update profiles and linked events', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ecovision-merge-split-'));
    try {
      const store = await createJsonStore(tmpDir);

      // Create two candidate profiles + events
      await store.upsertAnimal({
        identity: 'TGR-CAND-001',
        species: 'Tiger',
        profileStatus: 'candidate',
        embedding: [0.9, 0.4, 0.2, 0.7, 0.3, 0.6],
        sightingCount: 1,
        lastSeen: '2026-12-01T10:00:00.000Z'
      });

      const ev1 = await store.createEvent({
        imagePath: '/uploads/t1.jpg',
        originalName: 't1.jpg',
        location: 'Cam 01',
        timestamp: '2026-12-01T10:00:00.000Z',
        detections: [{
          id: 'animal-1',
          label: 'animal',
          species: 'Tiger',
          confidence: 0.92,
          bbox: { x: 10, y: 10, width: 40, height: 40 },
          reid: { identity: 'TGR-CAND-001', species: 'Tiger', status: 'uncertain', profileStatus: 'candidate', similarity: 0.7 }
        }],
        animalIdentity: { identity: 'TGR-CAND-001', species: 'Tiger', status: 'uncertain', profileStatus: 'candidate', similarity: 0.7 },
        identityStatus: 'uncertain'
      });

      // Confirm candidate
      const confirmed = await store.updateAnimalProfile('TGR-CAND-001', { profileStatus: 'confirmed' });
      assert.equal(confirmed.profileStatus, 'confirmed');
      const ev1AfterConfirm = await store.getEventById(ev1._id);
      assert.equal(ev1AfterConfirm.identityStatus, 'known');

      // Merge TGR-CAND-001 into seeded TGR-014
      const mergeRes = await store.mergeAnimals({
        sourceIdentities: ['TGR-CAND-001'],
        targetIdentity: 'TGR-014'
      });
      assert.equal(mergeRes.updatedEventsCount, 1);
      assert.equal(mergeRes.targetAnimal.sightingCount, 15);
      const mergedSrc = await store.getAnimalByIdentity('TGR-CAND-001');
      assert.equal(mergedSrc.profileStatus, 'merged');
      assert.equal(mergedSrc.mergedInto, 'TGR-014');

      const ev1AfterMerge = await store.getEventById(ev1._id);
      assert.equal(ev1AfterMerge.animalIdentity.identity, 'TGR-014');

      // Split ev1 out of TGR-014 into a new individual TGR-SPLIT-99
      const splitRes = await store.splitAnimal({
        sourceIdentity: 'TGR-014',
        eventIds: [ev1._id],
        newIdentity: 'TGR-SPLIT-99'
      });
      assert.equal(splitRes.movedEventsCount, 1);
      assert.equal(splitRes.newAnimal.identity, 'TGR-SPLIT-99');
      assert.equal(splitRes.newAnimal.splitFrom, 'TGR-014');
      assert.equal(splitRes.sourceAnimal.sightingCount, 14);

      const ev1AfterSplit = await store.getEventById(ev1._id);
      assert.equal(ev1AfterSplit.animalIdentity.identity, 'TGR-SPLIT-99');
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
