import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';
import { validateEvent, formatEventDocument, EVENT_SCHEMA_VERSION, VALID_REVIEW_STATUSES, VALID_TRIAGE_STATUSES } from '../schemas/event.js';
import { validateAnimal, formatAnimalDocument, ANIMAL_SCHEMA_VERSION, VALID_PROFILE_STATUSES } from '../schemas/animal.js';
import { averageAndNormalizeEmbeddings, speciesPrefix } from '../services/reid.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultDataDir = path.resolve(__dirname, '../../data');

export async function createStore(customDataDir = null) {
  if (process.env.MONGODB_URI) {
    return createMongoStore();
  }
  return createJsonStore(customDataDir || defaultDataDir);
}

export async function createMongoStore(mongoUri = process.env.MONGODB_URI, dbName = process.env.MONGODB_DB || 'ecovision') {
  const client = new MongoClient(mongoUri);
  await client.connect();
  const db = client.db(dbName);
  const events = db.collection('events');
  const animals = db.collection('animals');
  await events.createIndex({ timestamp: -1 });
  await animals.createIndex({ identity: 1 }, { unique: true });

  return {
    type: 'mongodb',
    async listEvents(filter = {}) {
      const query = {};
      if (filter.reviewStatus) query.reviewStatus = filter.reviewStatus;
      if (filter.threatLevel) query.threatLevel = filter.threatLevel;
      return events.find(query).sort({ timestamp: -1 }).toArray();
    },
    async createEvent(eventData) {
      const formatted = formatEventDocument(eventData);
      validateEvent(formatted);
      const result = await events.insertOne(formatted);
      return { ...formatted, _id: result.insertedId.toString() };
    },
    async getEventById(id) {
      try {
        const _id = new ObjectId(id);
        return await events.findOne({ _id });
      } catch {
        return null;
      }
    },
    async updateReviewStatus(id, reviewStatus) {
      try {
        const _id = new ObjectId(id);
        const allowed = VALID_REVIEW_STATUSES;
        if (!allowed.includes(reviewStatus)) {
          throw new Error(`Invalid reviewStatus: ${reviewStatus}`);
        }
        await events.updateOne({ _id }, { $set: { reviewStatus, updatedAt: new Date().toISOString() } });
        return await events.findOne({ _id });
      } catch (err) {
        if (err.message.startsWith('Invalid reviewStatus')) throw err;
        return null;
      }
    },
    async updateTriageStatus(id, triageStatus, note = null) {
      if (!VALID_TRIAGE_STATUSES.includes(triageStatus)) {
        throw new Error(`Invalid triageStatus: ${triageStatus}`);
      }
      try {
        const _id = new ObjectId(id);
        const existing = await events.findOne({ _id });
        if (!existing) return null;
        const notes = note ? [...(existing.notes || []), note] : existing.notes || [];
        await events.updateOne(
          { _id },
          { $set: { triageStatus, notes, updatedAt: new Date().toISOString() } }
        );
        return await events.findOne({ _id });
      } catch {
        return null;
      }
    },
    async recordAlertDispatch(id, dispatchRecord) {
      try {
        const _id = new ObjectId(id);
        await events.updateOne(
          { _id },
          {
            $push: { alertDispatches: dispatchRecord },
            $set: { updatedAt: new Date().toISOString() }
          }
        );
        return await events.findOne({ _id });
      } catch {
        return null;
      }
    },
    async deleteEvent(id) {
      try {
        const _id = new ObjectId(id);
        const result = await events.deleteOne({ _id });
        return result.deletedCount > 0;
      } catch {
        return false;
      }
    },
    async listAnimals(filter = {}) {
      const query = {};
      if (filter.species) query.species = new RegExp(`^${filter.species}$`, 'i');
      if (filter.profileStatus) {
        query.profileStatus = filter.profileStatus;
      } else if (!filter.includeMerged) {
        query.profileStatus = { $ne: 'merged' };
      }
      return animals.find(query).sort({ lastSeen: -1 }).toArray();
    },
    async getAnimalByIdentity(identity) {
      return animals.findOne({ identity });
    },
    async upsertAnimal(record) {
      const formatted = formatAnimalDocument(record);
      validateAnimal(formatted);
      const existing = await animals.findOne({ identity: formatted.identity });
      if (existing) {
        const nextCount = (existing.sightingCount || 1) + 1;
        await animals.updateOne(
          { identity: formatted.identity },
          {
            $set: {
              ...formatted,
              createdAt: existing.createdAt || formatted.createdAt,
              sightingCount: nextCount
            }
          }
        );
      } else {
        await animals.insertOne(formatted);
      }
      return animals.findOne({ identity: formatted.identity });
    },
    async updateAnimalProfile(identity, updates = {}) {
      const existing = await animals.findOne({ identity });
      if (!existing) return null;
      const next = { ...existing, ...updates, updatedAt: new Date().toISOString() };
      if (updates.profileStatus && !VALID_PROFILE_STATUSES.includes(updates.profileStatus)) {
        throw new Error(`Invalid profileStatus: ${updates.profileStatus}`);
      }
      validateAnimal(next);
      await animals.updateOne({ identity }, { $set: next });
      if (updates.profileStatus === 'confirmed') {
        const linked = await events.find({
          $or: [
            { 'animalIdentity.identity': identity },
            { 'detections.reid.identity': identity }
          ]
        }).toArray();
        const now = new Date().toISOString();
        for (const ev of linked) {
          const nextDets = (ev.detections || []).map((d) =>
            d.reid && d.reid.identity === identity
              ? { ...d, reid: { ...d.reid, status: 'known', profileStatus: 'confirmed' } }
              : d
          );
          const nextPrimary = ev.animalIdentity && ev.animalIdentity.identity === identity
            ? { ...ev.animalIdentity, status: 'known', profileStatus: 'confirmed' }
            : ev.animalIdentity;
          await events.updateOne(
            { _id: ev._id },
            {
              $set: {
                detections: nextDets,
                animalIdentity: nextPrimary,
                identityStatus: nextPrimary ? 'known' : ev.identityStatus,
                updatedAt: now
              }
            }
          );
        }
      }
      return animals.findOne({ identity });
    },
    async mergeAnimals({ sourceIdentities, targetIdentity, force = false }) {
      const sources = [...new Set((sourceIdentities || []).filter((id) => id && id !== targetIdentity))];
      if (sources.length === 0) {
        throw new Error('At least one sourceIdentity distinct from targetIdentity is required.');
      }
      const target = await animals.findOne({ identity: targetIdentity });
      if (!target || target.profileStatus === 'merged') {
        throw new Error(`Target animal profile "${targetIdentity}" not found.`);
      }
      const sourceDocs = await animals.find({ identity: { $in: sources } }).toArray();
      if (sourceDocs.length !== sources.length) {
        throw new Error('One or more source animal profiles were not found.');
      }
      for (const src of sourceDocs) {
        if (!force && src.species.toLowerCase() !== target.species.toLowerCase()) {
          throw new Error(`Cannot merge different species (${src.species} into ${target.species}) without force.`);
        }
      }

      const combinedEmbeddings = averageAndNormalizeEmbeddings([
        target.embedding,
        ...sourceDocs.map((s) => s.embedding)
      ]);
      const addedSightings = sourceDocs.reduce((sum, s) => sum + (s.sightingCount || 1), 0);
      const latestSeen = [target.lastSeen, ...sourceDocs.map((s) => s.lastSeen)]
        .filter(Boolean)
        .sort()
        .at(-1) || target.lastSeen;
      const mergeNote = `Merged profiles [${sources.join(', ')}] into ${targetIdentity} on ${new Date().toISOString()}.`;
      const now = new Date().toISOString();

      await animals.updateOne(
        { identity: targetIdentity },
        {
          $set: {
            profileStatus: 'confirmed',
            embedding: combinedEmbeddings.length ? combinedEmbeddings : target.embedding,
            embeddingDim: combinedEmbeddings.length || target.embedding?.length || 0,
            lastSeen: latestSeen,
            sightingCount: (target.sightingCount || 1) + addedSightings,
            notes: [...(target.notes || []), mergeNote],
            updatedAt: now
          }
        }
      );

      for (const src of sourceDocs) {
        await animals.updateOne(
          { identity: src.identity },
          {
            $set: {
              profileStatus: 'merged',
              mergedInto: targetIdentity,
              updatedAt: now
            }
          }
        );
      }

      const sourceSet = new Set(sources);
      const affectedEvents = await events.find({
        $or: [
          { 'animalIdentity.identity': { $in: sources } },
          { 'detections.reid.identity': { $in: sources } }
        ]
      }).toArray();

      let updatedEventsCount = 0;
      for (const ev of affectedEvents) {
        const updatedDets = (ev.detections || []).map((det) => {
          if (det.reid && sourceSet.has(det.reid.identity)) {
            return {
              ...det,
              reid: {
                ...det.reid,
                identity: targetIdentity,
                status: 'known',
                profileStatus: 'confirmed',
                mergedFrom: det.reid.identity
              }
            };
          }
          return det;
        });
        const nextPrimary = ev.animalIdentity && sourceSet.has(ev.animalIdentity.identity)
          ? {
              ...ev.animalIdentity,
              identity: targetIdentity,
              status: 'known',
              profileStatus: 'confirmed',
              mergedFrom: ev.animalIdentity.identity
            }
          : ev.animalIdentity;
        await events.updateOne(
          { _id: ev._id },
          {
            $set: {
              detections: updatedDets,
              animalIdentity: nextPrimary,
              identityStatus: nextPrimary ? 'known' : ev.identityStatus,
              updatedAt: now
            }
          }
        );
        updatedEventsCount += 1;
      }

      return {
        targetAnimal: await animals.findOne({ identity: targetIdentity }),
        mergedSources: sources,
        updatedEventsCount
      };
    },
    async splitAnimal({ sourceIdentity, eventIds, newIdentity = null, species = null, notes = [] }) {
      if (!Array.isArray(eventIds) || eventIds.length === 0) {
        throw new Error('At least one eventId is required to split an animal profile.');
      }
      const source = await animals.findOne({ identity: sourceIdentity });
      if (!source) {
        throw new Error(`Source animal profile "${sourceIdentity}" not found.`);
      }
      const allAnimals = await animals.find({}).toArray();
      const targetSpecies = species || source.species;
      const generatedId = newIdentity?.trim() || generateSplitIdentity(targetSpecies, allAnimals);
      if (allAnimals.some((a) => a.identity === generatedId)) {
        throw new Error(`Target identity "${generatedId}" already exists.`);
      }

      const now = new Date().toISOString();
      const idSet = new Set(eventIds.map(String));
      const allEvents = await events.find({}).toArray();
      const matchedEvents = allEvents.filter((ev) => idSet.has(String(ev._id)));
      if (matchedEvents.length === 0) {
        throw new Error('None of the specified eventIds matched existing events.');
      }

      for (const ev of matchedEvents) {
        const updatedDets = (ev.detections || []).map((det) => {
          if (det.reid && det.reid.identity === sourceIdentity) {
            return {
              ...det,
              species: targetSpecies,
              reid: {
                ...det.reid,
                identity: generatedId,
                species: targetSpecies,
                status: 'known',
                profileStatus: 'confirmed',
                splitFrom: sourceIdentity
              }
            };
          }
          return det;
        });
        const nextPrimary = ev.animalIdentity && ev.animalIdentity.identity === sourceIdentity
          ? {
              ...ev.animalIdentity,
              identity: generatedId,
              species: targetSpecies,
              status: 'known',
              profileStatus: 'confirmed',
              splitFrom: sourceIdentity
            }
          : ev.animalIdentity;
        await events.updateOne(
          { _id: ev._id },
          {
            $set: {
              detections: updatedDets,
              animalIdentity: nextPrimary,
              identityStatus: 'known',
              updatedAt: now
            }
          }
        );
      }

      const latestMoved = matchedEvents.map((e) => e.timestamp).sort().at(-1) || now;
      const newDoc = formatAnimalDocument({
        identity: generatedId,
        species: targetSpecies,
        profileStatus: 'confirmed',
        embedding: source.embedding || [],
        embeddingDim: source.embeddingDim || (source.embedding ? source.embedding.length : 0),
        embeddingModel: source.embeddingModel,
        splitFrom: sourceIdentity,
        lastSeen: latestMoved,
        sightingCount: matchedEvents.length,
        notes: [
          ...(Array.isArray(notes) ? notes : notes ? [notes] : []),
          `Split from ${sourceIdentity} across ${matchedEvents.length} event(s).`
        ]
      });
      validateAnimal(newDoc);
      await animals.insertOne(newDoc);

      const remainingCount = Math.max(1, (source.sightingCount || 1) - matchedEvents.length);
      await animals.updateOne(
        { identity: sourceIdentity },
        {
          $set: {
            sightingCount: remainingCount,
            notes: [...(source.notes || []), `Split ${matchedEvents.length} event(s) into ${generatedId} on ${now}.`],
            updatedAt: now
          }
        }
      );

      return {
        sourceAnimal: await animals.findOne({ identity: sourceIdentity }),
        newAnimal: await animals.findOne({ identity: generatedId }),
        movedEventsCount: matchedEvents.length
      };
    },
    async close() {
      await client.close();
    }
  };
}

export async function createJsonStore(targetDataDir = defaultDataDir) {
  await fs.mkdir(targetDataDir, { recursive: true });
  const eventsFile = path.join(targetDataDir, 'events.json');
  const animalsFile = path.join(targetDataDir, 'animals.json');

  await ensureJson(eventsFile, getSeededEvents);
  await ensureJson(animalsFile, getSeededAnimals);

  return {
    type: 'json',
    async listEvents(filter = {}) {
      const events = await readJson(eventsFile);
      let filtered = events;
      if (filter.reviewStatus) filtered = filtered.filter(e => e.reviewStatus === filter.reviewStatus);
      if (filter.threatLevel) filtered = filtered.filter(e => e.threatLevel === filter.threatLevel);
      return filtered.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    },
    async createEvent(eventData) {
      const formatted = formatEventDocument(eventData);
      validateEvent(formatted);
      const events = await readJson(eventsFile);
      const saved = { ...formatted, _id: crypto.randomUUID() };
      events.unshift(saved);
      await writeJson(eventsFile, events);
      return saved;
    },
    async getEventById(id) {
      const events = await readJson(eventsFile);
      return events.find((event) => event._id === id) || null;
    },
    async updateReviewStatus(id, reviewStatus) {
      const allowed = VALID_REVIEW_STATUSES;
      if (!allowed.includes(reviewStatus)) {
        throw new Error(`Invalid reviewStatus: ${reviewStatus}`);
      }
      const events = await readJson(eventsFile);
      const index = events.findIndex((event) => event._id === id);
      if (index === -1) return null;
      events[index] = {
        ...events[index],
        reviewStatus,
        updatedAt: new Date().toISOString()
      };
      await writeJson(eventsFile, events);
      return events[index];
    },
    async updateTriageStatus(id, triageStatus, note = null) {
      if (!VALID_TRIAGE_STATUSES.includes(triageStatus)) {
        throw new Error(`Invalid triageStatus: ${triageStatus}`);
      }
      const events = await readJson(eventsFile);
      const index = events.findIndex((event) => event._id === id);
      if (index === -1) return null;
      const notes = note ? [...(events[index].notes || []), note] : (events[index].notes || []);
      events[index] = {
        ...events[index],
        triageStatus,
        notes,
        updatedAt: new Date().toISOString()
      };
      await writeJson(eventsFile, events);
      return events[index];
    },
    async recordAlertDispatch(id, dispatchRecord) {
      const events = await readJson(eventsFile);
      const index = events.findIndex((event) => event._id === id);
      if (index === -1) return null;
      events[index] = {
        ...events[index],
        alertDispatches: [...(events[index].alertDispatches || []), dispatchRecord],
        updatedAt: new Date().toISOString()
      };
      await writeJson(eventsFile, events);
      return events[index];
    },
    async deleteEvent(id) {
      const events = await readJson(eventsFile);
      const index = events.findIndex((event) => event._id === id);
      if (index === -1) return false;
      events.splice(index, 1);
      await writeJson(eventsFile, events);
      return true;
    },
    async listAnimals(filter = {}) {
      const animals = await readJson(animalsFile);
      return animals
        .filter((a) => {
          if (filter.species && a.species?.toLowerCase() !== filter.species.toLowerCase()) return false;
          if (filter.profileStatus) {
            return (a.profileStatus || 'confirmed') === filter.profileStatus;
          }
          if (!filter.includeMerged && a.profileStatus === 'merged') return false;
          return true;
        })
        .sort((a, b) => new Date(b.lastSeen || 0) - new Date(a.lastSeen || 0));
    },
    async getAnimalByIdentity(identity) {
      const animals = await readJson(animalsFile);
      return animals.find((a) => a.identity === identity) || null;
    },
    async upsertAnimal(record) {
      const formatted = formatAnimalDocument(record);
      validateAnimal(formatted);
      const animals = await readJson(animalsFile);
      const index = animals.findIndex((animal) => animal.identity === formatted.identity);
      let result;
      if (index >= 0) {
        animals[index] = {
          ...animals[index],
          ...formatted,
          createdAt: animals[index].createdAt || formatted.createdAt,
          sightingCount: (animals[index].sightingCount || 1) + 1
        };
        result = animals[index];
      } else {
        animals.push(formatted);
        result = formatted;
      }
      await writeJson(animalsFile, animals);
      return result;
    },
    async updateAnimalProfile(identity, updates = {}) {
      const animals = await readJson(animalsFile);
      const index = animals.findIndex((a) => a.identity === identity);
      if (index === -1) return null;
      if (updates.profileStatus && !VALID_PROFILE_STATUSES.includes(updates.profileStatus)) {
        throw new Error(`Invalid profileStatus: ${updates.profileStatus}`);
      }
      const merged = {
        ...animals[index],
        ...updates,
        updatedAt: new Date().toISOString()
      };
      validateAnimal(merged);
      animals[index] = merged;
      await writeJson(animalsFile, animals);
      if (updates.profileStatus === 'confirmed') {
        const events = await readJson(eventsFile);
        const now = new Date().toISOString();
        let changed = false;
        const nextEvents = events.map((ev) => {
          const matchesPrimary = ev.animalIdentity?.identity === identity;
          const matchesDet = (ev.detections || []).some((d) => d.reid?.identity === identity);
          if (!matchesPrimary && !matchesDet) return ev;
          changed = true;
          const nextDets = (ev.detections || []).map((d) =>
            d.reid && d.reid.identity === identity
              ? { ...d, reid: { ...d.reid, status: 'known', profileStatus: 'confirmed' } }
              : d
          );
          const nextPrimary = matchesPrimary
            ? { ...ev.animalIdentity, status: 'known', profileStatus: 'confirmed' }
            : ev.animalIdentity;
          return {
            ...ev,
            detections: nextDets,
            animalIdentity: nextPrimary,
            identityStatus: nextPrimary ? 'known' : ev.identityStatus,
            updatedAt: now
          };
        });
        if (changed) {
          await writeJson(eventsFile, nextEvents);
        }
      }
      return merged;
    },
    async mergeAnimals({ sourceIdentities, targetIdentity, force = false }) {
      const sources = [...new Set((sourceIdentities || []).filter((id) => id && id !== targetIdentity))];
      if (sources.length === 0) {
        throw new Error('At least one sourceIdentity distinct from targetIdentity is required.');
      }
      const animals = await readJson(animalsFile);
      const targetIdx = animals.findIndex((a) => a.identity === targetIdentity && a.profileStatus !== 'merged');
      if (targetIdx === -1) {
        throw new Error(`Target animal profile "${targetIdentity}" not found.`);
      }
      const target = animals[targetIdx];
      const sourceIdxs = sources.map((id) => animals.findIndex((a) => a.identity === id));
      if (sourceIdxs.some((i) => i === -1)) {
        throw new Error('One or more source animal profiles were not found.');
      }
      for (const idx of sourceIdxs) {
        const src = animals[idx];
        if (!force && src.species.toLowerCase() !== target.species.toLowerCase()) {
          throw new Error(`Cannot merge different species (${src.species} into ${target.species}) without force.`);
        }
      }

      const sourceDocs = sourceIdxs.map((i) => animals[i]);
      const combinedEmbeddings = averageAndNormalizeEmbeddings([
        target.embedding,
        ...sourceDocs.map((s) => s.embedding)
      ]);
      const addedSightings = sourceDocs.reduce((sum, s) => sum + (s.sightingCount || 1), 0);
      const latestSeen = [target.lastSeen, ...sourceDocs.map((s) => s.lastSeen)]
        .filter(Boolean)
        .sort()
        .at(-1) || target.lastSeen;
      const now = new Date().toISOString();
      const mergeNote = `Merged profiles [${sources.join(', ')}] into ${targetIdentity} on ${now}.`;

      animals[targetIdx] = {
        ...target,
        profileStatus: 'confirmed',
        embedding: combinedEmbeddings.length ? combinedEmbeddings : target.embedding,
        embeddingDim: combinedEmbeddings.length || target.embedding?.length || 0,
        lastSeen: latestSeen,
        sightingCount: (target.sightingCount || 1) + addedSightings,
        notes: [...(target.notes || []), mergeNote],
        updatedAt: now
      };

      for (const idx of sourceIdxs) {
        animals[idx] = {
          ...animals[idx],
          profileStatus: 'merged',
          mergedInto: targetIdentity,
          updatedAt: now
        };
      }
      await writeJson(animalsFile, animals);

      const sourceSet = new Set(sources);
      const events = await readJson(eventsFile);
      let updatedEventsCount = 0;
      const updatedEvents = events.map((ev) => {
        let changed = false;
        const updatedDets = (ev.detections || []).map((det) => {
          if (det.reid && sourceSet.has(det.reid.identity)) {
            changed = true;
            return {
              ...det,
              reid: {
                ...det.reid,
                identity: targetIdentity,
                status: 'known',
                profileStatus: 'confirmed',
                mergedFrom: det.reid.identity
              }
            };
          }
          return det;
        });
        let nextPrimary = ev.animalIdentity;
        if (ev.animalIdentity && sourceSet.has(ev.animalIdentity.identity)) {
          changed = true;
          nextPrimary = {
            ...ev.animalIdentity,
            identity: targetIdentity,
            status: 'known',
            profileStatus: 'confirmed',
            mergedFrom: ev.animalIdentity.identity
          };
        }
        if (!changed) return ev;
        updatedEventsCount += 1;
        return {
          ...ev,
          detections: updatedDets,
          animalIdentity: nextPrimary,
          identityStatus: nextPrimary ? 'known' : ev.identityStatus,
          updatedAt: now
        };
      });
      await writeJson(eventsFile, updatedEvents);

      return {
        targetAnimal: animals[targetIdx],
        mergedSources: sources,
        updatedEventsCount
      };
    },
    async splitAnimal({ sourceIdentity, eventIds, newIdentity = null, species = null, notes = [] }) {
      if (!Array.isArray(eventIds) || eventIds.length === 0) {
        throw new Error('At least one eventId is required to split an animal profile.');
      }
      const animals = await readJson(animalsFile);
      const srcIdx = animals.findIndex((a) => a.identity === sourceIdentity);
      if (srcIdx === -1) {
        throw new Error(`Source animal profile "${sourceIdentity}" not found.`);
      }
      const source = animals[srcIdx];
      const targetSpecies = species || source.species;
      const generatedId = newIdentity?.trim() || generateSplitIdentity(targetSpecies, animals);
      if (animals.some((a) => a.identity === generatedId)) {
        throw new Error(`Target identity "${generatedId}" already exists.`);
      }

      const idSet = new Set(eventIds.map(String));
      const events = await readJson(eventsFile);
      const now = new Date().toISOString();
      const matchedEvents = [];

      const updatedEvents = events.map((ev) => {
        if (!idSet.has(String(ev._id))) return ev;
        matchedEvents.push(ev);
        const updatedDets = (ev.detections || []).map((det) => {
          if (det.reid && det.reid.identity === sourceIdentity) {
            return {
              ...det,
              species: targetSpecies,
              reid: {
                ...det.reid,
                identity: generatedId,
                species: targetSpecies,
                status: 'known',
                profileStatus: 'confirmed',
                splitFrom: sourceIdentity
              }
            };
          }
          return det;
        });
        const nextPrimary = ev.animalIdentity && ev.animalIdentity.identity === sourceIdentity
          ? {
              ...ev.animalIdentity,
              identity: generatedId,
              species: targetSpecies,
              status: 'known',
              profileStatus: 'confirmed',
              splitFrom: sourceIdentity
            }
          : ev.animalIdentity;
        return {
          ...ev,
          detections: updatedDets,
          animalIdentity: nextPrimary,
          identityStatus: 'known',
          updatedAt: now
        };
      });

      if (matchedEvents.length === 0) {
        throw new Error('None of the specified eventIds matched existing events.');
      }
      await writeJson(eventsFile, updatedEvents);

      const latestMoved = matchedEvents.map((e) => e.timestamp).sort().at(-1) || now;
      const newDoc = formatAnimalDocument({
        identity: generatedId,
        species: targetSpecies,
        profileStatus: 'confirmed',
        embedding: source.embedding || [],
        embeddingDim: source.embeddingDim || (source.embedding ? source.embedding.length : 0),
        embeddingModel: source.embeddingModel,
        splitFrom: sourceIdentity,
        lastSeen: latestMoved,
        sightingCount: matchedEvents.length,
        notes: [
          ...(Array.isArray(notes) ? notes : notes ? [notes] : []),
          `Split from ${sourceIdentity} across ${matchedEvents.length} event(s).`
        ]
      });
      validateAnimal(newDoc);
      animals.push(newDoc);

      animals[srcIdx] = {
        ...source,
        sightingCount: Math.max(1, (source.sightingCount || 1) - matchedEvents.length),
        notes: [...(source.notes || []), `Split ${matchedEvents.length} event(s) into ${generatedId} on ${now}.`],
        updatedAt: now
      };
      await writeJson(animalsFile, animals);

      return {
        sourceAnimal: animals[srcIdx],
        newAnimal: newDoc,
        movedEventsCount: matchedEvents.length
      };
    },
    async resetSeedData() {
      await writeJson(eventsFile, getSeededEvents());
      await writeJson(animalsFile, getSeededAnimals());
    }
  };
}

async function ensureJson(file, fallbackFn) {
  try {
    await fs.access(file);
    const content = await fs.readFile(file, 'utf8');
    if (!content.trim()) throw new Error('Empty file');
    JSON.parse(content);
  } catch {
    await writeJson(file, fallbackFn());
  }
}

async function readJson(file) {
  const content = await fs.readFile(file, 'utf8');
  return JSON.parse(content);
}

async function writeJson(file, value) {
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

function generateSplitIdentity(species, animals) {
  const prefix = speciesPrefix(species);
  const existing = new Set((animals || []).map((a) => a.identity));
  let idx = (animals || []).filter((a) => a.species?.toLowerCase() === species?.toLowerCase()).length + 1;
  let candidate = `${prefix}-${String(idx).padStart(3, '0')}`;
  while (existing.has(candidate)) {
    idx += 1;
    candidate = `${prefix}-${String(idx).padStart(3, '0')}`;
  }
  return candidate;
}

export function getSeededAnimals() {
  return [
    {
      schemaVersion: ANIMAL_SCHEMA_VERSION,
      identity: 'TGR-014',
      species: 'Tiger',
      embedding: [0.92, 0.42, 0.19, 0.74, 0.34, 0.61],
      lastSeen: '2026-08-18T21:44:00.000Z',
      sightingCount: 14,
      notes: ['Identified by distinct right flank stripe pattern.'],
      createdAt: '2026-08-01T10:00:00.000Z',
      updatedAt: '2026-08-18T21:44:00.000Z'
    },
    {
      schemaVersion: ANIMAL_SCHEMA_VERSION,
      identity: 'ELP-003',
      species: 'Elephant',
      embedding: [0.22, 0.82, 0.54, 0.41, 0.77, 0.28],
      lastSeen: '2026-07-30T02:14:00.000Z',
      sightingCount: 8,
      notes: ['Mature bull elephant with asymmetric left tusk.'],
      createdAt: '2026-07-15T08:30:00.000Z',
      updatedAt: '2026-07-30T02:14:00.000Z'
    },
    {
      schemaVersion: ANIMAL_SCHEMA_VERSION,
      identity: 'RNO-021',
      species: 'Rhino',
      embedding: [0.57, 0.31, 0.88, 0.15, 0.66, 0.47],
      lastSeen: '2026-09-02T17:20:00.000Z',
      sightingCount: 5,
      notes: ['One-horned rhino tagged in Sanctuary Sector 3.'],
      createdAt: '2026-08-10T12:00:00.000Z',
      updatedAt: '2026-09-02T17:20:00.000Z'
    }
  ];
}

export function getSeededEvents() {
  return [
    {
      schemaVersion: EVENT_SCHEMA_VERSION,
      _id: 'seed-event-001',
      imagePath: '/uploads/ecovision-tiger-poach-sample.jpg',
      originalName: 'tiger-perimeter-check.jpg',
      location: 'East Gate Camera 02',
      gps: { lat: 29.5412, lng: 78.7985, sector: 'East Gate Perimeter', source: 'sector_registry' },
      timestamp: '2026-09-24T18:45:00.000Z',
      cameraType: 'infrared',
      preprocessing: {
        method: 'OpenCV-CLAHE',
        mode: 'night_infrared_normalized',
        clipLimit: 2.0,
        tileGridSize: [8, 8],
        contrastScore: 0.82,
        meanLuminance: 46.2,
        imageHash: 'a79eb19a5ca1bd283f74fff104dd749cdb2364e447a5e0c2369338a8ae76107e'
      },
      detections: [
        {
          id: 'human-1',
          label: 'human',
          species: 'Homo sapiens',
          confidence: 0.88,
          bbox: { x: 18.0, y: 19.0, width: 25.0, height: 48.0 },
          model: 'YOLOv8n-8.4.172'
        },
        {
          id: 'animal-1',
          label: 'animal',
          species: 'Tiger',
          confidence: 0.94,
          bbox: { x: 52.0, y: 35.0, width: 38.0, height: 50.0 },
          model: 'YOLOv8n-8.4.172',
          reid: {
            identity: 'TGR-014',
            species: 'Tiger',
            status: 'known',
            similarity: 0.95,
            embeddingModel: 'SiameseNet-adapter'
          }
        }
      ],
      animalIdentity: {
        identity: 'TGR-014',
        species: 'Tiger',
        status: 'known',
        similarity: 0.95
      },
      identityStatus: 'known',
      threatLevel: 'high',
      reviewStatus: 'pending',
      inferenceMetadata: {
        modelVersion: 'yolov8n-8.4.172',
        confidenceThreshold: 0.20,
        processingTimeMs: 142.5,
        device: 'CPU'
      },
      rawInference: [
        { rawLabel: 'person', confidence: 0.88, bbox: { x: 18.0, y: 19.0, width: 25.0, height: 48.0 } },
        { rawLabel: 'cat', confidence: 0.94, bbox: { x: 52.0, y: 35.0, width: 38.0, height: 50.0 } }
      ],
      notes: [],
      createdAt: '2026-09-24T18:45:10.000Z',
      updatedAt: '2026-09-24T18:45:10.000Z'
    },
    {
      schemaVersion: EVENT_SCHEMA_VERSION,
      _id: 'seed-event-002',
      imagePath: '/uploads/elephant-waterhole-sample.jpg',
      originalName: 'elephant-waterhole-04.jpg',
      location: 'North Waterhole 04',
      gps: { lat: 29.5568, lng: 78.7690, sector: 'North Waterhole', source: 'sector_registry' },
      timestamp: '2026-09-23T14:15:00.000Z',
      cameraType: 'daylight',
      preprocessing: {
        method: 'OpenCV-CLAHE',
        mode: 'daylight_normalized',
        clipLimit: 2.0,
        tileGridSize: [8, 8],
        contrastScore: 0.65,
        meanLuminance: 142.8,
        imageHash: 'f482d8c392aa0c4627d28716b5e02874bc29a8a7164b4c73919e8cf1b3d5402a'
      },
      detections: [
        {
          id: 'animal-1',
          label: 'animal',
          species: 'Elephant',
          confidence: 0.96,
          bbox: { x: 22.0, y: 25.0, width: 55.0, height: 60.0 },
          model: 'YOLOv8n-8.4.172',
          reid: {
            identity: 'ELP-003',
            species: 'Elephant',
            status: 'known',
            similarity: 0.98,
            embeddingModel: 'SiameseNet-adapter'
          }
        }
      ],
      animalIdentity: {
        identity: 'ELP-003',
        species: 'Elephant',
        status: 'known',
        similarity: 0.98
      },
      identityStatus: 'known',
      threatLevel: 'low',
      reviewStatus: 'confirmed',
      inferenceMetadata: {
        modelVersion: 'yolov8n-8.4.172',
        confidenceThreshold: 0.30,
        processingTimeMs: 128.0,
        device: 'CPU'
      },
      rawInference: [
        { rawLabel: 'elephant', confidence: 0.96, bbox: { x: 22.0, y: 25.0, width: 55.0, height: 60.0 } }
      ],
      notes: ['Confirmed as resident herd patriarch ELP-003.'],
      createdAt: '2026-09-23T14:15:15.000Z',
      updatedAt: '2026-09-23T14:30:00.000Z'
    }
  ];
}
