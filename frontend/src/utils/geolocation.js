export const positionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5_000 };

export function getDeviceGeolocation() {
  return window.isSecureContext ? navigator.geolocation : undefined;
}

export function coordinatesFromPosition({ coords }) {
  return { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
}

export function appendDeviceCoordinates(body, coordinates) {
  body.append('lat', String(coordinates.lat));
  body.append('lng', String(coordinates.lng));
  body.append('gpsSource', 'device_gps');
  if (coordinates.accuracy != null && Number.isFinite(Number(coordinates.accuracy))) {
    body.append('gpsAccuracy', String(coordinates.accuracy));
  }
}
