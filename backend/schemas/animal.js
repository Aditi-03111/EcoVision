export const ANIMAL_SCHEMA_VERSION = '1.0.0';
export const REID_EXTENSION_VERSION = '1.1.0';
export const VALID_PROFILE_STATUSES = ['confirmed', 'candidate', 'merged'];

/**
 * Validates an animal document.
 * Throws an Error with descriptive message if validation fails.
 */
export function validateAnimal(animal) {
  if (!animal || typeof animal !== 'object') {
    throw new Error('Animal must be a valid object.');
  }

  if (!animal.identity || typeof animal.identity !== 'string') {
    throw new Error('Animal must have a valid string identity (e.g. TGR-014).');
  }

  if (!animal.species || typeof animal.species !== 'string') {
    throw new Error('Animal must have a valid string species.');
  }

  if (animal.embedding && !Array.isArray(animal.embedding)) {
    throw new Error('Animal embedding must be an array of numeric values.');
  }

  if (animal.profileStatus && !VALID_PROFILE_STATUSES.includes(animal.profileStatus)) {
    throw new Error(`Invalid profileStatus: "${animal.profileStatus}". Allowed: ${VALID_PROFILE_STATUSES.join(', ')}`);
  }

  if (animal.lastSeen) {
    const lastSeenDate = new Date(animal.lastSeen);
    if (isNaN(lastSeenDate.getTime())) {
      throw new Error('Animal lastSeen must be a valid ISO date string.');
    }
  }

  return true;
}

/**
 * Normalizes an animal document ensuring versioning and default attributes.
 */
export function formatAnimalDocument(animal) {
  const now = new Date().toISOString();
  const embedding = Array.isArray(animal.embedding) ? animal.embedding : [];
  return {
    schemaVersion: ANIMAL_SCHEMA_VERSION,
    reidSchemaVersion: REID_EXTENSION_VERSION,
    identity: animal.identity,
    species: animal.species,
    profileStatus: animal.profileStatus || 'confirmed',
    embedding,
    embeddingDim: animal.embeddingDim ?? embedding.length,
    embeddingModel: animal.embeddingModel || (embedding.length >= 128 ? 'ResNet50-ReID-512d' : 'SiameseNet-adapter'),
    mergedInto: animal.mergedInto || null,
    splitFrom: animal.splitFrom || null,
    candidateMatch: animal.candidateMatch || null,
    lastSeen: animal.lastSeen || now,
    sightingCount: typeof animal.sightingCount === 'number' ? animal.sightingCount : 1,
    notes: Array.isArray(animal.notes) ? animal.notes : [],
    createdAt: animal.createdAt || now,
    updatedAt: now
  };
}
