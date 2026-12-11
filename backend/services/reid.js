import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { getReIDMatchThreshold, resolveReIDWeightsPath } from '../config/models.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pythonScriptPath = path.resolve(__dirname, '../ml/pipeline.py');
const FALLBACK_MODEL = 'Exact media match';

export async function extractEmbeddingFromImage({
  imagePath,
  bbox = null,
  reidWeightsPath = null
}) {
  const resolvedWeights = resolveReIDWeightsPath(reidWeightsPath);
  if (!imagePath || !fs.existsSync(imagePath) || !fs.existsSync(resolvedWeights)) {
    return {
      available: false,
      reason: !fs.existsSync(resolvedWeights) ? 'weights_missing' : 'image_missing',
      weightsPath: resolvedWeights
    };
  }

  try {
    const args = [
      pythonScriptPath,
      '--action', 'embed',
      '--image', imagePath,
      '--reid-model', resolvedWeights
    ];
    if (bbox) {
      args.push('--bbox', JSON.stringify(bbox));
    }
    const { stdout } = await execFileAsync('python3', args, { timeout: 60000 });
    const parsed = JSON.parse(stdout.trim());
    if (parsed && parsed.available && Array.isArray(parsed.embedding) && parsed.embedding.length > 0) {
      return parsed;
    }
    return { available: false, reason: parsed?.reason || 'embed_unavailable' };
  } catch (err) {
    console.warn('[reid] Trained ReID extraction fallback:', err.message);
    return { available: false, reason: err.message };
  }
}

export async function identifyAnimals({
  detections,
  image,
  store,
  reidWeightsPath = null,
  matchThresholdOverride = null
}) {
  const animals = await store.listAnimals();
  const activeAnimals = animals.filter((a) => a.profileStatus !== 'merged');
  const updatedDetections = [];
  let primaryIdentity = null;
  let imageHash = image.preprocessing?.imageHash || image.imageHash;

  for (const detection of detections) {
    if (detection.label !== 'animal') {
      updatedDetections.push(detection);
      continue;
    }

    const species = detection.species || 'Unidentified animal';
    const trainedResult = await extractEmbeddingFromImage({
      imagePath: image.keyframePath || image.path,
      bbox: detection.bbox,
      reidWeightsPath
    });
    const usingTrained = trainedResult.available === true;
    if (!usingTrained && !imageHash) {
      imageHash = await hashMedia(image.path);
    }
    const embedding = usingTrained
      ? trainedResult.embedding
      : mediaFingerprint(imageHash, detection);
    const embeddingModel = usingTrained ? trainedResult.embeddingModel : FALLBACK_MODEL;
    const activeThreshold = usingTrained
      ? (matchThresholdOverride ?? getReIDMatchThreshold())
      : null;

    const match = usingTrained
      ? bestMatchSameSpecies(embedding, activeAnimals, species)
      : null;
    const duplicate = usingTrained ? null : activeAnimals.find((animal) =>
      animal.species === species && animal.embeddingModel === FALLBACK_MODEL &&
      animal.embedding?.length === embedding.length &&
      animal.embedding.every((byte, index) => byte === embedding[index]));
    const matchedAnimal = duplicate || (match && match.score >= activeThreshold ? match.animal : null);

    let identity;
    if (matchedAnimal) {
      const profileStatus = matchedAnimal.profileStatus || 'confirmed';
      identity = {
        identity: matchedAnimal.identity,
        species: matchedAnimal.species,
        status: duplicate && profileStatus === 'candidate' ? 'uncertain' : 'known',
        profileStatus,
        similarity: duplicate ? null : match.score,
        threshold: activeThreshold
      };

      await store.upsertAnimal({
        ...matchedAnimal,
        lastSeen: image.timestamp
      });
    } else {
      const newCandidateId = generateCandidateIdentity(species, image.timestamp, animals);
      const candidateMatch = match
        ? { bestIdentity: match.animal.identity, similarity: match.score }
        : null;

      identity = {
        identity: newCandidateId,
        species,
        status: 'uncertain',
        profileStatus: 'candidate',
        similarity: match?.score ?? null,
        threshold: activeThreshold,
        candidateMatch
      };

      const savedCandidate = await store.upsertAnimal({
        identity: newCandidateId,
        species,
        profileStatus: 'candidate',
        embedding,
        embeddingDim: embedding.length,
        embeddingModel,
        candidateMatch,
        lastSeen: image.timestamp,
        sightingCount: 1,
        notes: [
          candidateMatch
            ? `Candidate profile pending review (below match threshold ${activeThreshold}; closest ${candidateMatch.bestIdentity} at ${Math.round(candidateMatch.similarity * 100)}%).`
            : 'New candidate profile created pending ranger review.'
        ]
      });
      animals.push(savedCandidate);
      activeAnimals.push(savedCandidate);
    }

    const enriched = {
      ...detection,
      species: identity.species,
      reid: {
        ...identity,
        embeddingModel,
        embeddingDim: embedding.length,
        fallback: !usingTrained
      }
    };
    updatedDetections.push(enriched);
    primaryIdentity ||= identity;
  }

  return { detections: updatedDetections, primaryIdentity };
}

async function hashMedia(mediaPath) {
  if (!mediaPath) return randomBytes(32).toString('hex');
  const hash = createHash('sha256');
  try {
    for await (const chunk of fs.createReadStream(mediaPath)) {
      hash.update(chunk);
    }
    return hash.digest('hex');
  } catch {
    return randomBytes(32).toString('hex');
  }
}

function mediaFingerprint(imageHash, detection) {
  const { x, y, width, height } = detection.bbox || {};
  const detectionKey = [x, y, width, height, detection.videoTimestamp ?? null];
  return [...createHash('sha256').update(imageHash).update(JSON.stringify(detectionKey)).digest()];
}

export function speciesPrefix(species) {
  return species === 'Tiger' ? 'TGR' :
    species === 'Elephant' ? 'ELP' :
    species === 'Rhino' ? 'RNO' :
    species === 'Leopard' ? 'LPD' :
    species === 'Deer' ? 'DER' :
    species === 'Bear' ? 'BER' :
    species === 'Zebra' ? 'ZBR' : 'WLD';
}

export function generateCandidateIdentity(species, timestamp, animals) {
  const prefix = speciesPrefix(species);
  const dateStr = timestamp ? timestamp.slice(0, 10).replaceAll('-', '') : '20261203';
  const existing = new Set((animals || []).map((a) => a.identity));
  let seq = (animals || []).filter((a) => a.species === species).length + 1;
  let candidate = `${prefix}-CAND-${dateStr}-${String(seq).padStart(3, '0')}`;
  while (existing.has(candidate)) {
    seq += 1;
    candidate = `${prefix}-CAND-${dateStr}-${String(seq).padStart(3, '0')}`;
  }
  return candidate;
}

export function bestMatchSameSpecies(embedding, animals, species) {
  if (!animals || animals.length === 0) return null;
  const sameSpecies = animals.filter(
    (a) =>
      a.profileStatus !== 'merged' &&
      a.species &&
      a.species.toLowerCase() === species.toLowerCase() &&
      Array.isArray(a.embedding) &&
      a.embedding.length === embedding.length
  );
  if (sameSpecies.length === 0) return null;

  return sameSpecies
    .map((animal) => ({ animal, score: cosineSimilarity(embedding, animal.embedding) }))
    .sort((a, b) => b.score - a.score)[0];
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  const dot = a.reduce((sum, value, index) => sum + value * b[index], 0);
  const magA = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
  const magB = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
  return Number((dot / Math.max(magA * magB, 1e-8)).toFixed(4));
}

export function averageAndNormalizeEmbeddings(embeddings) {
  const valid = (embeddings || []).filter((e) => Array.isArray(e) && e.length > 0);
  if (valid.length === 0) return [];
  const dim = valid[0].length;
  const sameDim = valid.filter((e) => e.length === dim);
  const sum = new Array(dim).fill(0);
  for (const vec of sameDim) {
    for (let i = 0; i < dim; i += 1) {
      sum[i] += vec[i];
    }
  }
  const mag = Math.sqrt(sum.reduce((acc, v) => acc + v * v, 0));
  if (mag <= 1e-8) return sum;
  return sum.map((v) => Number((v / mag).toFixed(6)));
}
