export const TEMPORAL_WINDOW_MS = 30 * 60_000;
export const NEARBY_CAMERA_METERS = 500;
const WILDLIFE_OF_INTEREST = new Set([
  'tiger', 'elephant', 'rhino', 'leopard', 'snow leopard', 'red panda', 'giant panda',
  'leatherback sea turtle', 'axolotl', 'cheetah', 'jaguar', 'lion'
]);

export function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function usableGps(gps) {
  return Number.isFinite(gps?.lat) && Math.abs(gps.lat) <= 90 &&
    Number.isFinite(gps?.lng) && Math.abs(gps.lng) <= 180 &&
    gps.source !== 'inferred' && (!Number.isFinite(gps.accuracy) || gps.accuracy <= 100);
}

function activities(event) {
  const detections = event.detections ?? [];
  return {
    wildlife: detections.find(d => d.label === 'animal' && WILDLIFE_OF_INTEREST.has(d.species?.toLowerCase())),
    access: detections.find(d => d.label === 'human' || d.label === 'vehicle')
  };
}

export function findTemporalOverlap(event, previousEvents) {
  const current = activities(event);
  if (Boolean(current.wildlife) === Boolean(current.access)) return null;
  const timestamp = Date.parse(event.timestamp);
  let nearest = null;
  for (const previous of previousEvents) {
    if (previous.reviewStatus === 'rejected' || previous.inferenceMetadata?.inferenceMode !== 'model' ||
        String(previous._id).startsWith('seed-event-')) continue;
    const earlier = activities(previous);
    if (Boolean(earlier.wildlife) === Boolean(earlier.access)) continue;
    if (!((current.wildlife && earlier.access) || (current.access && earlier.wildlife))) continue;
    const delta = Math.abs(timestamp - Date.parse(previous.timestamp));
    if (!Number.isFinite(delta) || delta > TEMPORAL_WINDOW_MS || (nearest && delta >= nearest.delta)) continue;

    const cameraMatches = event.cameraId && previous.cameraId
      ? event.cameraId === previous.cameraId
      : event.location && event.location === previous.location &&
        !['phone gps', 'live phone scan', 'current location', 'unspecified camera trap'].includes(event.location.toLowerCase());
    const distance = usableGps(event.gps) && usableGps(previous.gps) ? distanceMeters(event.gps, previous.gps) : null;
    const sameCamera = cameraMatches && (distance === null || distance <= NEARBY_CAMERA_METERS);
    if (!sameCamera && (distance === null || distance > NEARBY_CAMERA_METERS)) continue;
    // A paired sighting can trigger only one alert in this window.
    if (previous.threatReasons?.some(reason => reason.kind === 'temporal_overlap') ||
        previousEvents.some(item => item.threatReasons?.some(reason =>
          reason.kind === 'temporal_overlap' && reason.related?.id === String(previous._id)))) continue;

    nearest = { delta, reason: {
      kind: 'temporal_overlap',
      label: 'Wildlife and access overlap',
      summary: `${(current.wildlife || earlier.wildlife).species} and ${(current.access || earlier.access).label === 'human' ? 'a person' : 'a vehicle'} recorded ${Math.round(delta / 60_000)} min apart ${sameCamera ? 'at the same camera' : `at cameras ${Math.round(distance)} m apart`}. Review both captures.`,
      related: { id: String(previous._id), imagePath: previous.imagePath, timestamp: previous.timestamp, location: previous.location }
    } };
  }
  return nearest?.reason ?? null;
}
