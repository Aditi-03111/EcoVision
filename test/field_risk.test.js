import test from 'node:test';
import assert from 'node:assert/strict';
import { findTemporalOverlap } from '../backend/services/fieldRisk.js';
import { observeRestrictedZone, validPolygon } from '../backend/services/restrictedZone.js';
import { corridorWarnings, movementCorridors } from '../frontend/src/utils/movementCorridors.js';

const tiger = { label: 'animal', species: 'Tiger' };
const person = { label: 'human' };
const makeEvent = (id, minute, detections, overrides = {}) => ({
  _id: id, timestamp: new Date(Date.UTC(2026, 11, 11, 4, minute)).toISOString(),
  location: 'Waterhole Camera', gps: { lat: 29, lng: 78, source: 'explicit' },
  imagePath: `/uploads/${id}.jpg`, inferenceMetadata: { inferenceMode: 'model' }, detections, ...overrides
});

test('temporal overlap links distinct captures in either time order, respects camera distance and deduplicates evidence', () => {
  const wildlife = makeEvent('tiger', 20, [tiger]);
  const access = makeEvent('person', 0, [person]);
  const nearby = { ...access, location: 'Trail Camera', gps: { ...access.gps, lng: 78.002 } };
  const reason = findTemporalOverlap(wildlife, [nearby]);
  assert.equal(reason.kind, 'temporal_overlap');
  assert.equal(reason.related.id, 'person');
  assert.equal(findTemporalOverlap(access, [wildlife]).related.id, 'tiger');
  assert.equal(findTemporalOverlap(makeEvent('late', 31, [tiger]), [access]), null);
  assert.equal(findTemporalOverlap(wildlife, [{ ...access, gps: { ...access.gps, lat: 30 } }]), null);
  assert.equal(findTemporalOverlap(wildlife, [{ ...nearby, gps: { ...nearby.gps, source: 'inferred' } }]), null);
  assert.equal(findTemporalOverlap(wildlife, [{ ...access, inferenceMetadata: { inferenceMode: 'sample_annotation' } }]), null);
  assert.equal(findTemporalOverlap(wildlife, [{ ...access, reviewStatus: 'rejected' }]), null);
  assert.equal(findTemporalOverlap(wildlife, [nearby, { ...wildlife, threatReasons: [reason] }]), null);
});

test('restricted-zone crossing triggers once and a continuous 10-second dwell triggers without a crossing', () => {
  const points = [[30, 30], [75, 30], [75, 90], [30, 90]];
  assert.equal(validPolygon(points), true);
  assert.equal(validPolygon([[1, 1], [2, 2], [3, 3]]), false);
  const detection = x => [{ label: 'human', bbox: { x, y: 35, width: 10, height: 20 } }];
  const zone = { points };
  assert.equal(observeRestrictedZone(zone, detection(22), 0), null);
  assert.equal(observeRestrictedZone(zone, detection(28), 2_000).kind, 'zone_entry');
  zone.track.sent = true;
  assert.equal(observeRestrictedZone(zone, detection(28), 4_000), null);
  assert.equal(observeRestrictedZone(zone, [], 5_000), null);
  assert.equal(observeRestrictedZone(zone, detection(35), 7_000), null);
  assert.equal(observeRestrictedZone(zone, detection(35), 12_000), null);
  assert.equal(observeRestrictedZone(zone, detection(35), 17_000).kind, 'zone_dwell');
  assert.equal(observeRestrictedZone(zone, detection(35), 27_000), null);
});

test('corridors connect confirmed records in chronological order and warn on nearby timely access', () => {
  const profile = { identity: 'TGR-014', profileStatus: 'confirmed', species: 'Tiger' };
  const first = makeEvent('first', 10, [tiger], { animalIdentity: profile });
  const second = makeEvent('second', 25, [tiger], { animalIdentity: profile, gps: { ...first.gps, lng: 78.02 } });
  const access = makeEvent('access', 15, [person], { gps: { ...first.gps, lat: 29.002, lng: 78.01 } });
  const [corridor] = movementCorridors([second, first], [profile]);
  assert.deepEqual(corridor.points.map(({ _id }) => _id), ['first', 'second']);
  const [warning] = corridorWarnings(corridor, [access, makeEvent('late', 90, [person])]);
  assert.equal(warning.event._id, 'access');
  assert.equal(warning.priority, true);
  assert.ok(warning.meters > 200 && warning.meters < 250);
  assert.equal(corridorWarnings(corridor, [{ ...access, reviewStatus: 'rejected' }]).length, 0);
  assert.deepEqual(movementCorridors([second, first], [{ ...profile, profileStatus: 'candidate' }]), []);
});
