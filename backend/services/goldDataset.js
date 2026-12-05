import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');

export const GOLD_CLASSES = ['tiger', 'elephant', 'rhino', 'leopard', 'deer', 'human', 'vehicle'];
export const CLASS_TO_ID = Object.fromEntries(GOLD_CLASSES.map((name, idx) => [name, idx]));

export function mapDetectionToGoldClassId(detection) {
  const species = (detection?.species || '').toLowerCase();
  const raw = (detection?.rawLabel || '').toLowerCase();
  const label = (detection?.label || '').toLowerCase();

  if (label === 'human' || raw === 'person' || species.includes('homo')) return CLASS_TO_ID.human;
  if (label === 'vehicle' || ['car', 'truck', 'bus', 'motorcycle', 'bicycle', 'boat'].includes(raw)) return CLASS_TO_ID.vehicle;
  if (species.includes('tiger') || raw === 'cat') return CLASS_TO_ID.tiger;
  if (species.includes('elephant') || raw === 'elephant') return CLASS_TO_ID.elephant;
  if (species.includes('rhino') || raw === 'cow') return CLASS_TO_ID.rhino;
  if (species.includes('leopard')) return CLASS_TO_ID.leopard;
  if (species.includes('deer') || raw === 'horse' || raw === 'sheep') return CLASS_TO_ID.deer;

  return null;
}

export function bboxPercentToYoloLine(classId, bbox) {
  if (classId === null || classId === undefined || !bbox) return null;
  const x = Math.max(0, Math.min(100, Number(bbox.x ?? 0)));
  const y = Math.max(0, Math.min(100, Number(bbox.y ?? 0)));
  const w = Math.max(0.1, Math.min(100 - x, Number(bbox.width ?? 0)));
  const h = Math.max(0.1, Math.min(100 - y, Number(bbox.height ?? 0)));

  const xc = ((x + w / 2) / 100).toFixed(6);
  const yc = ((y + h / 2) / 100).toFixed(6);
  const nw = (w / 100).toFixed(6);
  const nh = (h / 100).toFixed(6);
  return `${classId} ${xc} ${yc} ${nw} ${nh}`;
}

function resolveEventImageOnDisk(event) {
  const candidates = [];
  if (event.imagePath) {
    const cleanRel = event.imagePath.replace(/^\/+/, '');
    candidates.push(path.join(repoRoot, cleanRel));
    candidates.push(path.join(repoRoot, 'uploads', path.basename(event.imagePath)));
  }
  if (event.originalName) {
    candidates.push(path.join(repoRoot, 'sample_images', event.originalName));
    candidates.push(path.join(repoRoot, 'sample_videos', event.originalName));
  }
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function cropImageWithOpenCV(srcImagePath, dstCropPath, bbox) {
  const py = `
import cv2, sys
src, dst = sys.argv[1], sys.argv[2]
x, y, w, h = map(float, sys.argv[3:7])
img = cv2.imread(src)
if img is None:
    sys.exit(2)
ih, iw = img.shape[:2]
x1 = max(0, int((x / 100.0) * iw))
y1 = max(0, int((y / 100.0) * ih))
x2 = min(iw, int(((x + w) / 100.0) * iw))
y2 = min(ih, int(((y + h) / 100.0) * ih))
if x2 <= x1 + 2 or y2 <= y1 + 2:
    crop = img
else:
    crop = img[y1:y2, x1:x2]
cv2.imwrite(dst, crop)
`;
  await execFileAsync(
    'python3',
    [
      '-c',
      py,
      srcImagePath,
      dstCropPath,
      String(bbox?.x ?? 0),
      String(bbox?.y ?? 0),
      String(bbox?.width ?? 100),
      String(bbox?.height ?? 100)
    ],
    { timeout: 15000 }
  );
}

export async function exportGoldDataset(events, {
  outputDir = path.join(repoRoot, 'exports', 'gold_dataset'),
  cropImages = true
} = {}) {
  const eligible = (events || []).filter(
    (e) =>
      (e.reviewStatus === 'confirmed' || e.reviewStatus === 'rejected') &&
      e.inferenceMetadata?.evaluationEligible !== false
  );

  const imagesDir = path.join(outputDir, 'yolo', 'images', 'train');
  const labelsDir = path.join(outputDir, 'yolo', 'labels', 'train');
  const reidDir = path.join(outputDir, 'reid_crops');

  await fsp.mkdir(imagesDir, { recursive: true });
  await fsp.mkdir(labelsDir, { recursive: true });
  await fsp.mkdir(reidDir, { recursive: true });

  const yoloItems = [];
  const reidCrops = [];
  let confirmedCount = 0;
  let rejectedCount = 0;
  let totalYoloBoxes = 0;

  for (const ev of eligible) {
    const isConfirmed = ev.reviewStatus === 'confirmed';
    if (isConfirmed) confirmedCount += 1;
    else rejectedCount += 1;

    const safeId = String(ev._id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const srcImage = resolveEventImageOnDisk(ev);
    const ext = srcImage ? path.extname(srcImage) || '.jpg' : '.jpg';
    const stem = `${ev.reviewStatus}_${safeId}`;

    let copiedImagePath = null;
    if (srcImage) {
      copiedImagePath = path.join(imagesDir, `${stem}${ext}`);
      await fsp.copyFile(srcImage, copiedImagePath);
    }

    // Confirmed events get YOLO bounding boxes; rejected events get empty label files (hard negatives)
    const lines = [];
    if (isConfirmed) {
      for (const det of ev.detections || []) {
        const clsId = mapDetectionToGoldClassId(det);
        const line = bboxPercentToYoloLine(clsId, det.bbox);
        if (line) {
          lines.push(line);
          totalYoloBoxes += 1;
        }
      }
    }

    const labelPath = path.join(labelsDir, `${stem}.txt`);
    await fsp.writeFile(labelPath, lines.length ? `${lines.join('\n')}\n` : '', 'utf8');

    yoloItems.push({
      eventId: ev._id,
      reviewStatus: ev.reviewStatus,
      location: ev.location,
      imageCopied: Boolean(copiedImagePath),
      labelPath: path.relative(outputDir, labelPath),
      boxCount: lines.length
    });

    // Export ReID crops for confirmed animal detections
    if (isConfirmed) {
      for (const det of ev.detections || []) {
        if (det.label !== 'animal') continue;
        const identity = det.reid?.identity || ev.animalIdentity?.identity || `UNASSIGNED_${safeId}`;
        const species = det.species || ev.animalIdentity?.species || 'Wildlife';
        const safeIdentity = String(identity).replace(/[^a-zA-Z0-9_-]/g, '_');
        const idDir = path.join(reidDir, safeIdentity);
        await fsp.mkdir(idDir, { recursive: true });
        const cropFile = path.join(idDir, `${safeId}_${det.id || 'animal'}.jpg`);

        let cropSaved = false;
        if (cropImages && srcImage) {
          try {
            await cropImageWithOpenCV(srcImage, cropFile, det.bbox);
            cropSaved = fs.existsSync(cropFile);
          } catch {
            cropSaved = false;
          }
        }

        reidCrops.push({
          eventId: ev._id,
          identity,
          species,
          bbox: det.bbox,
          cropSaved,
          cropPath: cropSaved ? path.relative(outputDir, cropFile) : null
        });
      }
    }
  }

  const namesBlock = GOLD_CLASSES.map((name, idx) => `  ${idx}: ${name}`).join('\n');
  const dataYaml = [
    `path: ${path.resolve(outputDir, 'yolo')}`,
    `train: images/train`,
    `val: images/train`,
    ``,
    `nc: ${GOLD_CLASSES.length}`,
    `names:`,
    namesBlock,
    ``
  ].join('\n');
  await fsp.writeFile(path.join(outputDir, 'yolo', 'data.yaml'), dataYaml, 'utf8');

  const manifest = {
    exportedAt: new Date().toISOString(),
    outputDir,
    summary: {
      totalEligibleEvents: eligible.length,
      confirmedEvents: confirmedCount,
      rejectedEvents: rejectedCount,
      yoloLabelFiles: yoloItems.length,
      totalYoloBoxes,
      reidCropsTotal: reidCrops.length,
      reidCropsSavedOnDisk: reidCrops.filter((c) => c.cropSaved).length
    },
    yoloItems,
    reidCrops
  };

  await fsp.writeFile(path.join(outputDir, 'gold_manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await fsp.writeFile(path.join(outputDir, 'reid_manifest.json'), `${JSON.stringify(reidCrops, null, 2)}\n`, 'utf8');

  return manifest;
}
