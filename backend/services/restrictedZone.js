const frameGapMs = 8_000;
const dwellMs = 10_000;

export function validPolygon(points) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 12 ||
      !points.every(point => Array.isArray(point) && point.length === 2 &&
        point.every(n => Number.isFinite(n) && n >= 0 && n <= 100))) return false;
  const area = points.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    return sum + x * nextY - nextX * y;
  }, 0);
  return new Set(points.map(point => point.join(','))).size === points.length && Math.abs(area) >= 20;
}

function pointInside(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i], [c, d] = points[j];
    if ((b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b)) inside = !inside;
  }
  return inside;
}

export function observeRestrictedZone(zone, detections, now = Date.now()) {
  if (!zone) return null;
  const people = detections.filter(({ label, bbox }) => label === 'human' && bbox);
  const previous = zone.track;
  if (people.length !== 1) {
    zone.track = null;
    return null;
  }
  const { x, y, width, height } = people[0].bbox;
  const foot = [x + width / 2, y + height];
  const inside = pointInside(...foot, zone.points);
  const continuous = previous && now - previous.lastSeen <= frameGapMs &&
    Math.hypot(foot[0] - previous.foot[0], foot[1] - previous.foot[1]) <= Math.max(12, width, height / 2);
  const entered = inside && continuous && !previous.inside;
  const since = inside ? (continuous && previous.inside ? previous.since : now) : null;
  const sent = Boolean(inside && continuous && previous.inside && previous.sent);
  const entryPending = Boolean(entered || (inside && continuous && previous.entryPending));
  zone.track = { inside, since, lastSeen: now, foot, sent, entryPending };
  if (!inside || sent) return null;
  if (entryPending) return { kind: 'zone_entry', label: 'Restricted-zone entry', summary: 'A person crossed into the marked area. Review the capture.' };
  if (now - since >= dwellMs) return { kind: 'zone_dwell', label: 'Restricted-zone dwell', summary: 'A person remained in the marked area for at least 10 seconds. Review the capture.' };
  return null;
}
