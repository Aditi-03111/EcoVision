import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';

const annotations = JSON.parse(readFileSync(new URL('../ml/samples/annotations.json', import.meta.url), 'utf8'));
const byDigest = new Map();
const byFile = new Map();
const sampleSizes = new Set();
for (const { assets, ...annotation } of annotations) {
  for (const { file, bytes, sha256 } of assets) {
    sampleSizes.add(bytes);
    byDigest.set(sha256, annotation);
    byFile.set(file, annotation);
  }
}

export function getSampleAnnotation(file) {
  return byFile.get(file) ?? null;
}

export function formatSampleDetections(annotation, videoTimestamp) {
  return annotation.objects.map((object, index) => ({
    ...object,
    id: `${object.label}-${index + 1}`,
    confidence: null,
    model: 'Verified sample annotation',
    ...(Number.isFinite(videoTimestamp) && { videoTimestamp })
  }));
}

export async function lookupSampleAnnotation(filePath) {
  const { size } = await stat(filePath);
  if (!sampleSizes.has(size)) return null;

  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return byDigest.get(hash.digest('hex')) ?? null;
}
