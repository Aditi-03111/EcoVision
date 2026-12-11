import { distanceMeters, TEMPORAL_WINDOW_MS, usableGps } from '../../../backend/services/fieldRisk.js';

const dayMs = 24 * 60 * 60_000;
const maxReviewDistance = 1500;

export function movementCorridors(events, animals) {
  const profiles = new Map(animals.filter(profile => profile.profileStatus === 'confirmed' || !profile.profileStatus)
    .map(profile => [profile.identity, profile]));
  const tracks = new Map();
  for (const event of events) {
    if (event.reviewStatus === 'rejected' || !usableGps(event.gps) || !Number.isFinite(Date.parse(event.timestamp))) continue;
    const identities = new Map([event.animalIdentity, ...(event.detections ?? []).map(detection => detection.reid)]
      .filter(identity => identity?.identity).map(identity => [identity.identity, identity]));
    for (const [id, identity] of identities) {
      const profile = profiles.get(id);
      if (!profile || identity.profileStatus === 'candidate' || identity.status === 'uncertain') continue;
      if (!tracks.has(id)) tracks.set(id, { id, species: profile.species, points: [] });
      tracks.get(id).points.push(event);
    }
  }
  return [...tracks.values()].flatMap(track => {
    const points = track.points.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const segments = points.slice(1).flatMap((point, index) => {
      const previous = points[index];
      const distinctCameras = previous.cameraId && point.cameraId
        ? previous.cameraId !== point.cameraId
        : false;
      const minSeparation = distinctCameras ? 25 : Math.max(50, previous.gps.accuracy || 0, point.gps.accuracy || 0);
      const gap = Date.parse(point.timestamp) - Date.parse(previous.timestamp);
      return gap > 0 && gap <= dayMs && distanceMeters(previous.gps, point.gps) >= minSeparation
        ? [[previous, point]]
        : [];
    });
    return segments.length ? [{ ...track, segments }] : [];
  });
}

function distanceToSegment(point, start, end) {
  const longitudeScale = Math.cos(point.lat * Math.PI / 180);
  const x = (end.lng - start.lng) * longitudeScale;
  const y = end.lat - start.lat;
  const fraction = Math.max(0, Math.min(1,
    (((point.lng - start.lng) * longitudeScale * x) + ((point.lat - start.lat) * y)) / (x * x + y * y)));
  return distanceMeters(point, { lat: start.lat + (end.lat - start.lat) * fraction, lng: start.lng + (end.lng - start.lng) * fraction });
}

export function corridorWarnings(track, events) {
  if (!track) return [];
  const trackEvents = new Set(track.points.map(({ _id }) => _id));
  return events.flatMap(event => {
    if (trackEvents.has(event._id) || event.reviewStatus === 'rejected' || !usableGps(event.gps) ||
        event.inferenceMetadata?.inferenceMode === 'sample_annotation') return [];
    const access = event.detections?.find(({ label }) => label === 'human' || label === 'vehicle');
    if (!access) return [];
    const timestamp = Date.parse(event.timestamp);
    const overlaps = track.segments.flatMap(([start, end]) => {
      const minutes = Math.min(Math.abs(timestamp - Date.parse(start.timestamp)), Math.abs(timestamp - Date.parse(end.timestamp)));
      if (!Number.isFinite(minutes) || minutes > TEMPORAL_WINDOW_MS) return [];
      const meters = distanceToSegment(event.gps, start.gps, end.gps);
      return Number.isFinite(meters) && meters <= maxReviewDistance ? [{ meters, minutes: Math.round(minutes / 60_000) }] : [];
    }).sort((a, b) => a.meters - b.meters);
    return overlaps.length ? [{ event, access, ...overlaps[0], priority: overlaps[0].meters <= 500 }] : [];
  }).sort((a, b) => Number(b.priority) - Number(a.priority) || a.meters - b.meters);
}
