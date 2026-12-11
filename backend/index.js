import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createStore } from './db/store.js';
import { preprocessImage } from './services/preprocess.js';
import { detectObjects } from './services/detection.js';
import { identifyAnimals } from './services/reid.js';
import { VALID_REVIEW_STATUSES, VALID_CAMERA_TYPES, VALID_TRIAGE_STATUSES } from './schemas/event.js';
import { getAllThresholds, updateThresholds, resetThresholds } from './config/thresholds.js';
import { getModelConfig, updateModelConfig, resetModelConfig } from './config/models.js';
import { resolveLocationGps, sortEventsForTriage, getTimeOfDayBucket } from './config/locations.js';
import { getPublicAlertsConfig, updateAlertsConfig, resetAlertsConfig } from './config/alerts.js';
import { dispatchThreatAlerts, getRecentAlertLog } from './services/alerting.js';
import { exportGoldDataset } from './services/goldDataset.js';
import { buildEvaluationSummary } from './services/evaluation.js';
import { findTemporalOverlap, TEMPORAL_WINDOW_MS } from './services/fieldRisk.js';
import { observeRestrictedZone } from './services/restrictedZone.js';
import {
  installLiveScannerRoutes, publishEventChange, isScannerRoom, beginScannerFrame,
  endScannerFrame, scannerEventKey, shouldSaveScannerEvent, markScannerEventSaved, getRestrictedZone, closeScannerStreams
} from './services/liveScanner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const uploadsDir = path.join(rootDir, 'uploads');

await fs.mkdir(uploadsDir, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/avi',
  'video/mpeg'
]);

const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB for video & photo captures

const upload = multer({
  dest: uploadsDir,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype) || file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      const err = new Error('Invalid file format. Allowed formats: JPEG, PNG, WebP, BMP, TIFF, MP4, WebM, MOV, AVI.');
      err.code = 'INVALID_FILE_TYPE';
      cb(err);
    }
  }
});
const scannerUpload = multer({
  dest: uploadsDir,
  limits: { fileSize: 1024 * 1024, fields: 6, fieldSize: 512 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'image/jpeg')
});

const sampleVideosDir = path.join(rootDir, 'sample_videos');

export const app = express();
export const store = await createStore(process.env.ECOVISION_DATA_DIR || null);

let pendingObservation = Promise.resolve();
function saveObservation(event, modelGenerated) {
  const saved = pendingObservation.then(async () => {
    const timestamp = Date.parse(event.timestamp);
    if (modelGenerated && event.detections.some(({ label }) => ['animal', 'human', 'vehicle'].includes(label))) {
      const nearbyEvents = await store.listEvents({
        from: new Date(timestamp - TEMPORAL_WINDOW_MS).toISOString(),
        to: new Date(timestamp + TEMPORAL_WINDOW_MS).toISOString()
      });
      const overlap = findTemporalOverlap(event, nearbyEvents);
      if (overlap) event.threatReasons.push(overlap);
    }
    if (event.threatReasons.length) event.threatLevel = 'high';
    return store.createEvent(event);
  });
  pendingObservation = saved.catch(() => {});
  return saved;
}

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));
app.use('/sample_videos', express.static(sampleVideosDir));
app.use('/sample_images', express.static(path.join(rootDir, 'sample_images')));
installLiveScannerRoutes(app);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'EcoVision API',
    schemaVersion: '1.0.0',
    storeType: store.type
  });
});

app.get('/api/events', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) filter.reviewStatus = req.query.status;
    if (req.query.threat) filter.threatLevel = req.query.threat;
    const events = await store.listEvents(filter);
    res.json(events);
  } catch (err) {
    next(err);
  }
});

app.get('/api/events/:id', async (req, res, next) => {
  try {
    const event = await store.getEventById(req.params.id);
    if (!event) {
      res.status(404).json({ error: 'Detection event not found.' });
      return;
    }
    res.json(event);
  } catch (err) {
    next(err);
  }
});

app.get('/api/summary', async (_req, res, next) => {
  try {
    const events = await store.listEvents();
    const summary = events.reduce(
      (acc, event) => {
        acc.total += 1;
        if (event.threatLevel === 'high') acc.highThreat += 1;
        if (event.threatLevel === 'medium') acc.mediumThreat += 1;
        if (event.reviewStatus === 'pending') acc.pending += 1;
        if (event.identityStatus === 'known') acc.knownAnimals += 1;
        return acc;
      },
      { total: 0, highThreat: 0, mediumThreat: 0, pending: 0, knownAnimals: 0 }
    );
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

app.post(['/api/upload', '/api/scanner/:room/frame'], (req, res, next) => {
  const { room } = req.params;
  if (room && !isScannerRoom(room)) return res.status(400).json({ error: 'Invalid scanner session.' });
  const uploader = room ? scannerUpload : upload;
  uploader.single('image')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: room ? 'Scan frame exceeds 1 MB.' : 'File size exceeds maximum limit of 100MB.' });
        return;
      }
      res.status(400).json({ error: err.message || 'File upload error.' });
      return;
    }
    next();
  });
}, async (req, res, next) => {
  const { room } = req.params;
  let scanning = false;
  let keepFrame = false;
  let finalPath;
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Image file is required.' });
      return;
    }
    if (room) {
      scanning = beginScannerFrame(room);
      if (!scanning) return res.status(429).json({ error: 'A scan is already running.' });
    }

    const location = (req.body.location?.trim()) || 'Unspecified camera trap';
    let timestamp = req.body.timestamp;
    if (timestamp) {
      const isoRegex = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;
      const parsed = new Date(timestamp);
      if (isNaN(parsed.getTime()) || !isoRegex.test(timestamp)) {
        res.status(400).json({ error: 'Invalid timestamp format. Must be a valid ISO date/time string.' });
        return;
      }
      timestamp = parsed.toISOString();
    } else {
      timestamp = new Date().toISOString();
    }

    const cameraType = (req.body.cameraType?.trim().toLowerCase()) || 'standard';
    if (!VALID_CAMERA_TYPES.includes(cameraType)) {
      res.status(400).json({
        error: `Invalid cameraType: "${cameraType}". Allowed: ${VALID_CAMERA_TYPES.join(', ')}`
      });
      return;
    }

    let thresholdOverride = null;
    if (req.body.threshold) {
      const t = parseFloat(req.body.threshold);
      if (isNaN(t) || t < 0.05 || t > 0.95) {
        res.status(400).json({ error: 'Threshold override must be a number between 0.05 and 0.95.' });
        return;
      }
      thresholdOverride = t;
    }

    let gps;
    try {
      gps = resolveLocationGps(location, req.body.lat, req.body.lng, {
        source: req.body.gpsSource,
        accuracy: req.body.gpsAccuracy
      });
    } catch (gpsErr) {
      res.status(400).json({ error: gpsErr.message });
      return;
    }

    const originalName = room ? 'live-frame.jpg' : req.file.originalname;
    const ext = path.extname(originalName) || '.jpg';
    const finalName = `${req.file.filename}${ext}`;
    const mediaPath = path.join(uploadsDir, finalName);
    await fs.rename(req.file.path, mediaPath);
    finalPath = mediaPath;

    const input = {
      path: finalPath,
      publicPath: `/uploads/${finalName}`,
      originalName,
      location,
      timestamp,
      cameraType
    };

    // 1. Real OpenCV CLAHE Preprocessing
    const preprocessing = await preprocessImage(input);

    // 2. Real YOLOv8 Object Detection with normalized geometry and configurable thresholds
    const detectionResult = await detectObjects({
      ...input,
      preprocessing,
      cameraType,
      thresholdOverride,
      useSampleAnnotations: !room && req.body.runModel !== 'true'
    });

    let scannerKey;
    let zone;
    let zoneReason;
    if (room) {
      if (res.destroyed) return;
      if (detectionResult.inferenceMode !== 'model') {
        return res.status(503).json({ error: 'Live inference is unavailable. Check the Python detector and model weights.' });
      }
      const detections = detectionResult.detections.filter(({ label }) =>
        ['animal', 'human', 'vehicle'].includes(label));
      detectionResult.detections = detections;
      zone = getRestrictedZone(room);
      zoneReason = observeRestrictedZone(zone, detections);
      scannerKey = scannerEventKey(room, location, detections);
      if (!detections.length || (!zoneReason && !shouldSaveScannerEvent(scannerKey, gps))) {
        return res.json({ detections, eventId: null });
      }
    }

    // 3. Animal Re-Identification and Taxonomy matching
    const modelGenerated = detectionResult.inferenceMode === 'model';
    const reid = modelGenerated ? await identifyAnimals({
      detections: detectionResult.detections,
      image: { ...input, preprocessing, keyframePath: detectionResult.keyframePath },
      store
    }) : { detections: detectionResult.detections, primaryIdentity: null };
    if (room && res.destroyed) return;

    const threatLevel = classifyThreat(reid.detections);

    const isVideo = detectionResult.mediaType === 'video';
    const keyframeUrl = detectionResult.keyframePath
      ? `/uploads/${path.basename(detectionResult.keyframePath)}`
      : input.publicPath;
    if (isVideo && detectionResult.keyframePath) {
      try {
        preprocessing.keyframe = await preprocessImage({ path: detectionResult.keyframePath });
      } catch (error) {
        console.warn('[EcoVision] Keyframe contrast preview unavailable:', error.message);
      }
    }

    // 4. Persist structured event with versioned schema & metadata
    let event = await saveObservation({
      imagePath: keyframeUrl,
      videoPath: isVideo ? input.publicPath : null,
      mediaType: isVideo ? 'video' : 'image',
      mediaDuration: detectionResult.duration || null,
      originalName,
      location,
      cameraId: room ? createHash('sha256').update(room).digest('hex') : null,
      gps,
      timestamp,
      cameraType,
      preprocessing,
      detections: reid.detections,
      animalIdentity: reid.primaryIdentity,
      identityStatus: reid.primaryIdentity?.status || 'not_applicable',
      threatLevel,
      threatReasons: zoneReason ? [zoneReason] : [],
      reviewStatus: 'pending',
      triageStatus: 'open',
      inferenceMetadata: {
        modelVersion: detectionResult.modelVersion,
        confidenceThreshold: detectionResult.confidenceThreshold,
        processingTimeMs: detectionResult.processingTimeMs,
        device: detectionResult.device,
        inferenceMode: detectionResult.inferenceMode || 'model',
        evaluationEligible: detectionResult.evaluationEligible !== false
      },
      rawInference: detectionResult.rawInference,
      notes: detectionResult.notes ?? []
    }, modelGenerated);

    keepFrame = true;
    if (zoneReason && zone?.track) zone.track.sent = true;
    if (scannerKey) markScannerEventSaved(scannerKey, gps);
    publishEventChange(event, { notifyIntruder: modelGenerated || detectionResult.inferenceMode === 'sample_annotation' });
    if (modelGenerated) {
      try {
        const result = await dispatchThreatAlerts(event, { store });
        if (result.triggered) {
          event = (await store.getEventById(event._id)) || event;
          publishEventChange(event);
        }
      } catch (error) {
        console.error('[EcoVision] Alert dispatch audit failed:', error);
      }
    }

    res.status(201).json(room ? { detections: event.detections, eventId: event._id } : event);
  } catch (error) {
    next(error);
  } finally {
    if (room && req.file && !keepFrame) {
      const files = finalPath
        ? [finalPath, path.join(uploadsDir, `clahe_${path.basename(finalPath)}`)]
        : [req.file.path];
      await Promise.allSettled(files.map((file) => fs.rm(file, { force: true })));
    }
    if (scanning) endScannerFrame(room);
  }
});

app.patch('/api/events/:id/review', async (req, res, next) => {
  try {
    const { reviewStatus } = req.body;
    if (!VALID_REVIEW_STATUSES.includes(reviewStatus)) {
      res.status(400).json({
        error: `reviewStatus must be one of: ${VALID_REVIEW_STATUSES.join(', ')}.`
      });
      return;
    }

    const event = await store.updateReviewStatus(req.params.id, reviewStatus);
    if (!event) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    res.json(event);
  } catch (err) {
    next(err);
  }
});

// Ranger Triage Queue & Alerting Endpoints
app.get('/api/triage', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.threat) filter.threatLevel = req.query.threat;
    let events = await store.listEvents(filter);
    if (req.query.triageStatus) {
      events = events.filter((e) => (e.triageStatus || 'open') === req.query.triageStatus);
    }
    if (req.query.timeOfDay && req.query.timeOfDay !== 'all') {
      events = events.filter((e) => getTimeOfDayBucket(e.timestamp) === req.query.timeOfDay);
    }
    res.json(sortEventsForTriage(events));
  } catch (err) {
    next(err);
  }
});

app.patch('/api/events/:id/triage', async (req, res, next) => {
  try {
    const { triageStatus, note } = req.body || {};
    if (!VALID_TRIAGE_STATUSES.includes(triageStatus)) {
      res.status(400).json({
        error: `triageStatus must be one of: ${VALID_TRIAGE_STATUSES.join(', ')}.`
      });
      return;
    }
    const updated = await store.updateTriageStatus(req.params.id, triageStatus, note || null);
    if (!updated) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.get('/api/config/alerts', (_req, res) => {
  res.json(getPublicAlertsConfig());
});

app.patch('/api/config/alerts', (req, res) => {
  try {
    res.json(updateAlertsConfig(req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/config/alerts/reset', (_req, res) => {
  res.json(resetAlertsConfig());
});

app.get('/api/alerts/log', (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '30', 10) || 30));
  res.json(getRecentAlertLog(limit));
});

app.post('/api/alerts/test', async (req, res, next) => {
  try {
    const targetEvent = req.body?.eventId
      ? await store.getEventById(req.body.eventId)
      : {
          _id: 'demo-alert-test',
          location: req.body?.location || 'East Gate Camera 02',
          gps: resolveLocationGps(req.body?.location || 'East Gate Camera 02', req.body?.lat, req.body?.lng),
          timestamp: new Date().toISOString(),
          threatLevel: 'high',
          animalIdentity: { identity: 'TGR-014', species: 'Tiger' },
          detections: [
            { label: 'human', species: 'Homo sapiens', confidence: 0.91 },
            { label: 'animal', species: 'Tiger', confidence: 0.95 }
          ]
        };

    if (!targetEvent) {
      res.status(404).json({ error: 'Event not found for test alert.' });
      return;
    }

    const result = await dispatchThreatAlerts(targetEvent, { force: true, store });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Evaluation Metrics & Gold Dataset Feedback Loop Endpoints
app.get('/api/evaluation', async (_req, res, next) => {
  try {
    const events = await store.listEvents();
    const summary = buildEvaluationSummary(events);
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

app.post('/api/export/gold-dataset', async (req, res, next) => {
  try {
    const events = await store.listEvents();
    const cropImages = req.body?.cropImages !== false;
    const outputDir = req.body?.outputDir
      ? path.resolve(rootDir, req.body.outputDir)
      : path.join(rootDir, 'exports', 'gold_dataset');

    if (!outputDir.startsWith(rootDir)) {
      res.status(400).json({ error: 'outputDir must remain inside project workspace.' });
      return;
    }

    const manifest = await exportGoldDataset(events, { outputDir, cropImages });
    res.json({ ok: true, ...manifest });
  } catch (err) {
    next(err);
  }
});

app.get('/api/export/gold-dataset', async (_req, res, next) => {
  try {
    const manifestPath = path.join(rootDir, 'exports', 'gold_dataset', 'gold_manifest.json');
    try {
      const content = await fs.readFile(manifestPath, 'utf8');
      res.json(JSON.parse(content));
    } catch {
      const eligible = (await store.listEvents()).filter((event) => event.inferenceMetadata?.evaluationEligible !== false);
      const confirmedEvents = eligible.filter((e) => e.reviewStatus === 'confirmed').length;
      const rejectedEvents = eligible.filter((e) => e.reviewStatus === 'rejected').length;
      res.json({
        exported: false,
        eligibleCounts: {
          confirmedEvents,
          rejectedEvents,
          totalEligibleEvents: confirmedEvents + rejectedEvents
        }
      });
    }
  } catch (err) {
    next(err);
  }
});

app.delete('/api/events/:id', async (req, res, next) => {
  try {
    const deleted = await store.deleteEvent(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Event not found or already deleted.' });
      return;
    }
    res.json({ ok: true, deletedId: req.params.id });
  } catch (err) {
    next(err);
  }
});

// Configurable detection threshold endpoints
app.get('/api/config/thresholds', (_req, res) => {
  res.json(getAllThresholds());
});

app.patch('/api/config/thresholds', (req, res, next) => {
  try {
    const updated = updateThresholds(req.body);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/config/thresholds/reset', (_req, res) => {
  res.json(resetThresholds());
});

// Configurable ML model weights endpoints
app.get('/api/config/model', (_req, res) => {
  res.json(getModelConfig());
});

app.patch('/api/config/model', (req, res) => {
  try {
    const updated = updateModelConfig(req.body);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/config/model/reset', (_req, res) => {
  res.json(resetModelConfig());
});

// Animal ReID Profile Management (Candidate confirmation, Merge, Split)
app.get('/api/animals', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) filter.profileStatus = req.query.status;
    if (req.query.species) filter.species = req.query.species;
    if (req.query.includeMerged === 'true') filter.includeMerged = true;
    const animals = await store.listAnimals(filter);
    res.json(animals);
  } catch (err) {
    next(err);
  }
});

app.get('/api/animals/:identity', async (req, res, next) => {
  try {
    const animal = await store.getAnimalByIdentity(req.params.identity);
    if (!animal) {
      res.status(404).json({ error: 'Animal profile not found.' });
      return;
    }
    const allEvents = await store.listEvents();
    const linkedEvents = allEvents.filter(
      (ev) =>
        ev.animalIdentity?.identity === animal.identity ||
        (ev.detections || []).some((d) => d.reid?.identity === animal.identity)
    );
    res.json({ animal, events: linkedEvents });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/animals/:identity', async (req, res, next) => {
  try {
    const { profileStatus, species, notes } = req.body || {};
    const updates = {};
    if (profileStatus !== undefined) updates.profileStatus = profileStatus;
    if (species !== undefined) updates.species = species;
    if (notes !== undefined) updates.notes = Array.isArray(notes) ? notes : [String(notes)];

    const updated = await store.updateAnimalProfile(req.params.identity, updates);
    if (!updated) {
      res.status(404).json({ error: 'Animal profile not found.' });
      return;
    }

    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/animals/merge', async (req, res) => {
  try {
    const { sourceIdentity, sourceIdentities, targetIdentity, force } = req.body || {};
    const sources = Array.isArray(sourceIdentities)
      ? sourceIdentities
      : sourceIdentity
      ? [sourceIdentity]
      : [];
    const result = await store.mergeAnimals({
      sourceIdentities: sources,
      targetIdentity,
      force: Boolean(force)
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/animals/split', async (req, res) => {
  try {
    const { sourceIdentity, eventIds, newIdentity, species, notes } = req.body || {};
    const result = await store.splitAnimal({
      sourceIdentity,
      eventIds,
      newIdentity,
      species,
      notes
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Global error handler
app.use((error, _req, res, _next) => {
  console.error('[EcoVision API Error]', error);
  const status = error.status || error.statusCode || (error.message?.includes('validation') ? 422 : 500);
  res.status(status).json({
    error: error.message || 'Unexpected EcoVision server error.',
    status
  });
});

export function classifyThreat(detections) {
  if (!Array.isArray(detections) || detections.length === 0) return 'low';
  const hasHuman = detections.some((detection) => detection.label === 'human');
  const hasVehicle = detections.some((detection) => detection.label === 'vehicle');
  const hasAnimal = detections.some((detection) => detection.label === 'animal');

  if ((hasHuman || hasVehicle) && hasAnimal) return 'high';
  if (hasHuman || hasVehicle) return 'medium';
  return 'low';
}

const port = process.env.PORT || 4000;
const host = process.env.HOST || '0.0.0.0';

// Only start listener if invoked directly (not when imported in tests)
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun && process.env.NODE_ENV !== 'test') {
  const server = app.listen(port, host, () => {
    console.log(`EcoVision API listening on http://${host}:${port}`);
  });

  server.on('error', (error) => {
    console.error(`EcoVision API failed to listen on ${host}:${port}`, error);
    process.exitCode = 1;
  });

  process.on('SIGTERM', () => {
    closeScannerStreams();
    server.close();
  });
}
