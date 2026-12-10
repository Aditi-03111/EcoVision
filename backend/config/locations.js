/**
 * Camera-trap sector GPS registry and coordinate validation helpers.
 * Uses Terai Arc / Corbett reserve coordinates (~29.53°N, 78.77°E) as default park bounds.
 */

export const RESERVE_CENTER = { lat: 29.534, lng: 78.774 };

export const CAMERA_SECTOR_COORDS = {
  'east gate': { lat: 29.5412, lng: 78.7985, sector: 'East Gate Perimeter' },
  'north waterhole': { lat: 29.5568, lng: 78.7690, sector: 'North Waterhole' },
  'north ridge': { lat: 29.5615, lng: 78.7824, sector: 'North Ridge' },
  'restricted zone b': { lat: 29.5245, lng: 78.7580, sector: 'Restricted Zone B' },
  'perimeter road': { lat: 29.5170, lng: 78.7890, sector: 'Perimeter Road' },
  'south trail': { lat: 29.5105, lng: 78.7685, sector: 'South Trail' },
  'sector 3': { lat: 29.5290, lng: 78.7495, sector: 'Sanctuary Sector 3' },
  'sector 5': { lat: 29.5465, lng: 78.7530, sector: 'Sanctuary Sector 5' }
};

export function validateGpsCoordinates(lat, lng) {
  const latNum = typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : lat;
  const lngNum = typeof lng === 'string' && lng.trim() !== '' ? Number(lng) : lng;
  if (typeof latNum !== 'number' || Number.isNaN(latNum) || latNum < -90 || latNum > 90) {
    throw new Error(`Invalid latitude: "${lat}". Must be between -90 and 90.`);
  }
  if (typeof lngNum !== 'number' || Number.isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
    throw new Error(`Invalid longitude: "${lng}". Must be between -180 and 180.`);
  }
  return {
    lat: Number(latNum.toFixed(6)),
    lng: Number(lngNum.toFixed(6))
  };
}

export function resolveLocationGps(location = '', explicitLat = null, explicitLng = null, { source, accuracy } = {}) {
  const hasLat = explicitLat !== null && explicitLat !== undefined && String(explicitLat).trim() !== '';
  const hasLng = explicitLng !== null && explicitLng !== undefined && String(explicitLng).trim() !== '';

  if (source === 'unavailable') {
    if (hasLat || hasLng) throw new Error('Unavailable GPS cannot include coordinates.');
    return null;
  }

  if (hasLat || hasLng || source === 'device_gps') {
    if (!hasLat || !hasLng) {
      throw new Error('Both lat and lng must be provided together when specifying GPS coordinates.');
    }
    const validated = validateGpsCoordinates(explicitLat, explicitLng);
    const gps = {
      ...validated,
      sector: location?.trim() || 'Custom GPS',
      source: source === 'device_gps' ? source : 'explicit'
    };
    if (source === 'device_gps' && accuracy !== undefined) {
      const meters = Number(accuracy);
      if (String(accuracy).trim() === '' || !Number.isFinite(meters) || meters < 0) {
        throw new Error('GPS accuracy must be a non-negative number of meters.');
      }
      gps.accuracy = Math.round(meters);
    }
    return gps;
  }

  const lower = String(location || '').toLowerCase();
  for (const [key, coords] of Object.entries(CAMERA_SECTOR_COORDS)) {
    if (lower.includes(key)) {
      return {
        lat: coords.lat,
        lng: coords.lng,
        sector: coords.sector,
        source: 'sector_registry'
      };
    }
  }

  // Deterministic offset inside reserve bounds for arbitrary camera names
  let hash = 0;
  for (const ch of lower || 'default') {
    hash = (hash * 31 + ch.charCodeAt(0)) % 10000;
  }
  const latOffset = ((hash % 100) - 50) * 0.0007;
  const lngOffset = (((Math.floor(hash / 100)) % 100) - 50) * 0.0008;
  return {
    lat: Number((RESERVE_CENTER.lat + latOffset).toFixed(6)),
    lng: Number((RESERVE_CENTER.lng + lngOffset).toFixed(6)),
    sector: location?.trim() || 'Reserve Core',
    source: 'inferred'
  };
}

export function getTimeOfDayBucket(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'day';
  const hour = date.getUTCHours();
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

export function sortEventsForTriage(events = []) {
  const weight = { high: 3, medium: 2, low: 1 };
  const triageWeight = { open: 3, acknowledged: 2, dispatched: 2, resolved: 1 };
  return [...events].sort((a, b) => {
    const tDiff = (weight[b.threatLevel] || 0) - (weight[a.threatLevel] || 0);
    if (tDiff !== 0) return tDiff;
    const trDiff = (triageWeight[b.triageStatus || 'open'] || 0) - (triageWeight[a.triageStatus || 'open'] || 0);
    if (trDiff !== 0) return trDiff;
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
  });
}
